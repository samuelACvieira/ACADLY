import { useEffect, useState } from 'react'
import { api } from './lib/api.js'
import AuthPanel from './components/AuthPanel.jsx'
import Workspace from './components/Workspace.jsx'
import LandingPage from './components/LandingPage.jsx'

export default function App() {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)
  const [authMode, setAuthMode] = useState(null)

  useEffect(() => {
    let active = true
    api('/auth/me')
      .then((result) => { if (active) setUser(result.user) })
      .catch(() => { if (active) setUser(null) })
      .finally(() => { if (active) setReady(true) })
    return () => { active = false }
  }, [])

  if (!ready) return <main className="app-loading"><span className="loading-mark">a</span><span>Preparando seu espaço…</span></main>
  return user
    ? <Workspace user={user} onLogout={() => setUser(null)} onUserChanged={setUser} />
    : authMode
      ? <AuthPanel key={authMode} initialMode={authMode} onBack={() => setAuthMode(null)} onAuthenticated={setUser} />
      : <LandingPage onChoose={setAuthMode} />
}
