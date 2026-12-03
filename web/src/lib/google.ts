import { GOOGLE_CLIENT_ID } from './config'

// Just the parts of Google's sign-in library that we use.
interface CredentialResponse {
  credential?: string
}

interface GoogleIdentity {
  initialize(config: { client_id: string; callback: (response: CredentialResponse) => void }): void
  renderButton(
    parent: HTMLElement,
    options: {
      type?: 'standard' | 'icon'
      theme?: 'outline' | 'filled_blue' | 'filled_black'
      size?: 'large' | 'medium' | 'small'
      text?: 'signin_with' | 'signup_with' | 'continue_with' | 'signin'
      shape?: 'rectangular' | 'pill'
      width?: number
    },
  ): void
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdentity } }
  }
}

const SCRIPT_URL = 'https://accounts.google.com/gsi/client'

let scriptPromise: Promise<void> | null = null

// Loads Google's sign-in script once, the first time a sign-in button is needed.
function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts.id) return Promise.resolve()
  if (!scriptPromise) {
    scriptPromise = new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = SCRIPT_URL
      script.async = true
      script.onload = () => resolve()
      script.onerror = () => {
        scriptPromise = null // allow a retry the next time the button is shown
        script.remove()
        reject(new Error('Could not load Google sign-in. Check your connection or ad blocker.'))
      }
      document.head.appendChild(script)
    })
  }
  return scriptPromise
}

// Google says initialize() must be called only once per page, but the button can be shown
// (and re-shown) many times. So we initialize once and keep the latest handler here.
let initialized = false
let currentHandler: ((credential: string) => void) | null = null

// Draws the "Sign in with Google" button inside `parent`.
// `onCredential` receives Google's ID token when the user finishes signing in.
export async function renderGoogleButton(parent: HTMLElement, onCredential: (credential: string) => void): Promise<void> {
  if (!GOOGLE_CLIENT_ID) {
    throw new Error('VITE_GOOGLE_CLIENT_ID is not set (see web/.env.development)')
  }
  await loadGoogleScript()

  const google = window.google?.accounts.id
  if (!google) throw new Error('Google sign-in did not load')

  currentHandler = onCredential
  if (!initialized) {
    google.initialize({
      client_id: GOOGLE_CLIENT_ID,
      callback: (response) => {
        if (response.credential) currentHandler?.(response.credential)
      },
    })
    initialized = true
  }

  parent.replaceChildren()
  google.renderButton(parent, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill' })
}