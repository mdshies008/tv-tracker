import { Link } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

// Shown instead of a feature when you are not signed in. Renders nothing once you are.
// `action` finishes the sentence "Sign in to ...".
export default function SignInNotice({ action }: { action: string }) {
  const { state } = useAuth()

  switch (state.status) {
    case 'signed-in':
      return null
    case 'loading':
      return <p className="muted">Checking your sign-in…</p>
    case 'error':
      return <p className="muted">Couldn't check your sign-in. Open the Profile tab to try again.</p>
    case 'signed-out':
      return (
        <p className="muted">
          <Link to="/profile">Sign in</Link> to {action}.
        </p>
      )
  }
}