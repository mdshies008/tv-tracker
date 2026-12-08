import { NavLink, Outlet } from 'react-router-dom'
import ApiStatus from './ApiStatus'

// The five tabs, in display order. Add or reorder tabs here (and in App.tsx).
const TABS = [
  { to: '/profile', label: 'Profile' },
  { to: '/search', label: 'Search & Import' },
  { to: '/anime', label: 'Anime' },
  { to: '/tv', label: 'TV Shows' },
  { to: '/stats', label: 'Stats' },
]

export default function Layout() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="container header-inner">
          <span className="brand">TV Tracker</span>
          <nav className="tabs" aria-label="Main">
            {TABS.map((tab) => (
              <NavLink key={tab.to} to={tab.to}>
                {tab.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="container page">
        <Outlet />
      </main>

      <footer className="container app-footer">
        <ApiStatus />
                <p className="attribution">This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
        {/* Plain pages in web/public, so they work as ordinary addresses (Google asks for these links). */}
        <p className="attribution">
          <a href="privacy.html">Privacy Policy</a> · <a href="terms.html">Terms of Service</a>
        </p>
      </footer>
    </div>
  )
}
