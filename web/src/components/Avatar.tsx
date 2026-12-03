import { useState } from 'react'
import type { User } from '../lib/types'

// The user's Google photo, or their initial if there is no photo (or it fails to load).
export default function Avatar({ user }: { user: User }) {
  const [failed, setFailed] = useState(false)

  if (user.avatarUrl && !failed) {
    return (
      <div className="avatar">
        {/* no-referrer: Google's image servers sometimes refuse images requested with a referrer */}
        <img src={user.avatarUrl} alt="" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
      </div>
    )
  }
  return (
    <div className="avatar" aria-hidden="true">
      {user.displayName.charAt(0).toUpperCase()}
    </div>
  )
}