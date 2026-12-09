// Looking at other people's profiles: who may see a profile, and what a visitor gets to see.
// (Editing your own profile is in profile.ts.)
import type { ShowKind } from './classify'
import { countEntries, listEntries, type LibraryEntry } from './library'
import { normalizeUsername } from './profile'

// What the address of a profile may look like. Wider than the rules for choosing a username
// (3 to 20 characters) because names made at sign-up can be a few characters longer.
const PROFILE_NAME = /^[a-z0-9_]{1,32}$/

/** The username in a profile address, cleaned up, or null if it can never be a username. */
export function readProfileName(text: string | null): string | null {
  if (text === null) return null
  const name = normalizeUsername(text)
  return PROFILE_NAME.test(name) ? name : null
}

/** What a visitor sees at the top of a profile. Never includes the Google name, photo, email or any id. */
export interface PublicProfile {
  username: string
  bio: string
  /** ISO 8601 timestamp (UTC). */
  memberSince: string
  counts: Record<ShowKind, number>
  /** True when the visitor is looking at their own profile. */
  isMe: boolean
  /** Whether other people can see it. Visitors only ever get true; an owner may see their own private profile. */
  isPublic: boolean
}

interface ProfileRow {
  id: string
  username: string
  bio: string
  created_at: string
  profile_public: number
}

// The user behind this username, if `viewerId` may look at their profile: a public profile to anyone signed in,
// any profile to its owner. Otherwise null, and it is the same null for "nobody has this username" and "it is
// private", so nobody can find out whether a private profile exists.
async function findVisibleUser(env: Env, username: string, viewerId: string): Promise<ProfileRow | null> {
  const row = await env.DB.prepare(
    'SELECT id, username, bio, created_at, profile_public FROM users WHERE username = ?',
  )
    .bind(username)
    .first<ProfileRow>()
  if (!row) return null
  return row.profile_public === 1 || row.id === viewerId ? row : null
}

export async function getPublicProfile(env: Env, username: string, viewerId: string): Promise<PublicProfile | null> {
  const row = await findVisibleUser(env, username, viewerId)
  if (!row) return null
  return {
    username: row.username,
    bio: row.bio,
    memberSince: `${row.created_at.replace(' ', 'T')}Z`,
    counts: await countEntries(env, row.id),
    isMe: row.id === viewerId,
    isPublic: row.profile_public === 1,
  }
}

/** One half of someone's library (same entries and order as their own Anime / TV Shows tab), or null if not visible. */
export async function getPublicLibrary(
  env: Env,
  username: string,
  kind: ShowKind,
  viewerId: string,
): Promise<LibraryEntry[] | null> {
  const row = await findVisibleUser(env, username, viewerId)
  if (!row) return null
  return listEntries(env, row.id, kind)
}
