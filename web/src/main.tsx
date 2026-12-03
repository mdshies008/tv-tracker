import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import App from './App'
import AuthProvider from './auth/AuthProvider'
import './styles.css'

// HashRouter (URLs like /#/anime) because GitHub Pages is a static host:
// it can't rewrite unknown paths back to index.html the way a normal SPA server does.
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HashRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </HashRouter>
  </StrictMode>,
)