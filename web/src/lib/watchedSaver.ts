import type { WatchedResponse, WatchOp } from './types'

// Collects the episodes you tick and saves them together.
//
// Ticking comes in bursts (tap, tap, tap through a season), and the Worker allows only so many saves per minute, so
// one request per tap would be wasteful and could hit that limit. Instead each tick is shown at once and queued here,
// and the queue is sent in one request after a short quiet moment (or after a longer wait, if you never stop tapping).
//
//   QUIET_MS     send this long after your last tick
//   LONGEST_MS   ...but never keep a tick waiting longer than this
//   FLUSH_AT     send at once when this many separate changes are waiting
//
// At most one request is in flight at a time, and changes are always sent in the order you made them.
export const QUIET_MS = 1000
export const LONGEST_MS = 2500
const FLUSH_AT = 100
// The Worker takes at most 200 changes per request.
const MAX_PER_REQUEST = 200

// Requests that have started and not finished yet, across the whole site. The pages that show numbers made of your
// ticks (the library, the stats) wait for these, so they never show the numbers from before your last tap.
let inFlight = 0
let waiters: Array<() => void> = []

function sendStarted() {
  inFlight += 1
}

function sendFinished() {
  inFlight -= 1
  if (inFlight === 0) {
    const ready = waiters
    waiters = []
    for (const resolve of ready) resolve()
  }
}

// A request that hangs must not hold the library back for ever.
const LONGEST_WAIT_FOR_SAVES_MS = 8000

/** Resolves once no tick is being saved (straight away when none is), or after a few seconds at the latest. */
export function waitForTickSaves(): Promise<void> {
  if (inFlight === 0) return Promise.resolve()
  return new Promise((resolve) => {
    const giveUp = setTimeout(resolve, LONGEST_WAIT_FOR_SAVES_MS)
    waiters.push(() => {
      clearTimeout(giveUp)
      resolve()
    })
  })
}

export interface WatchedSaverOptions {
  /** Sends the changes to the server. */
  send: (ops: WatchOp[]) => Promise<WatchedResponse>
  /** true while anything is waiting to be saved or being saved; false when everything is saved (or a save failed). */
  onBusy: (busy: boolean) => void
  /** Everything you ticked so far is saved. The answer is how the server now sees the series. */
  onSaved: (response: WatchedResponse) => void
  /** A save failed. The changes still waiting were thrown away too, so reload the series from the server. */
  onFailed: (error: unknown) => void
  quietMs?: number
  longestMs?: number
}

export class WatchedSaver {
  private readonly options: WatchedSaverOptions
  private readonly quietMs: number
  private readonly longestMs: number
  private queue: WatchOp[] = []
  private sending = false
  // Set when a save was asked for "now" while another was still on its way: send the rest as soon as that one is done.
  private urgent = false
  private busy = false
  private detached = false
  private quietTimer: ReturnType<typeof setTimeout> | null = null
  private longestTimer: ReturnType<typeof setTimeout> | null = null

  constructor(options: WatchedSaverOptions) {
    this.options = options
    this.quietMs = options.quietMs ?? QUIET_MS
    this.longestMs = options.longestMs ?? LONGEST_MS
  }

  /** Nothing is waiting and nothing is on its way. */
  get idle(): boolean {
    return this.queue.length === 0 && !this.sending
  }

  /** Queues one change (the screen has already shown it). */
  add(op: WatchOp): void {
    const last = this.queue[this.queue.length - 1]
    if (last && last.season === op.season && last.watched === op.watched && last.episodes !== 'all' && op.episodes !== 'all') {
      // Same season, same direction as the change just before it: one change is enough.
      last.episodes = [...new Set([...last.episodes, ...op.episodes])]
    } else {
      this.queue.push({ season: op.season, watched: op.watched, episodes: op.episodes === 'all' ? 'all' : [...op.episodes] })
    }
    this.setBusy(true)
    if (this.queue.length >= FLUSH_AT) {
      this.flush()
      return
    }
    this.arm()
  }

  /** Sends what is waiting right now (or the moment the save that is on its way is done). Used when you leave. */
  flush(): void {
    this.disarm()
    if (this.queue.length === 0) return
    if (this.sending) this.urgent = true
    else this.sendNext()
  }

  /** The screen is gone: keep saving what is waiting, but tell nobody about it. */
  detach(): void {
    this.detached = true
  }

  private setBusy(busy: boolean): void {
    if (this.busy === busy) return
    this.busy = busy
    if (!this.detached) this.options.onBusy(busy)
  }

  private arm(): void {
    if (this.quietTimer !== null) clearTimeout(this.quietTimer)
    this.quietTimer = setTimeout(() => this.onTimer(), this.quietMs)
    if (this.longestTimer === null) this.longestTimer = setTimeout(() => this.onTimer(), this.longestMs)
  }

  private disarm(): void {
    if (this.quietTimer !== null) clearTimeout(this.quietTimer)
    if (this.longestTimer !== null) clearTimeout(this.longestTimer)
    this.quietTimer = null
    this.longestTimer = null
  }

  // A timer ran out. If a save is still on its way the waiting changes go in the next one (see sendNext).
  private onTimer(): void {
    this.disarm()
    if (this.queue.length > 0 && !this.sending) this.sendNext()
  }

  private sendNext(): void {
    const ops = this.queue.splice(0, MAX_PER_REQUEST)
    this.sending = true
    this.urgent = false
    sendStarted()

    this.options.send(ops).then(
      (response) => {
        this.sending = false
        try {
          if (this.queue.length > 0) {
            // More ticks came in while this one was on its way.
            if (this.urgent) this.sendNext()
            else this.arm()
          } else {
            this.setBusy(false)
            if (!this.detached) this.options.onSaved(response)
          }
        } finally {
          sendFinished()
        }
      },
      (error: unknown) => {
        this.sending = false
        try {
          // Whatever is still waiting was made on top of the change that failed, so it is dropped as well.
          this.queue = []
          this.urgent = false
          this.disarm()
          this.setBusy(false)
          if (!this.detached) this.options.onFailed(error)
        } finally {
          sendFinished()
        }
      },
    )
  }
}
