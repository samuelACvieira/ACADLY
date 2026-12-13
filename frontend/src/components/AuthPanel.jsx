import { useState } from 'react'
import { api } from '../lib/api.js'

function Brand({ light = false }) {
  return <div className={`brand${light ? ' brand-light' : ''}`}><span className="brand-mark">a</span><span>acadly<span className="brand-dot">.</span></span></div>
}

function CheckIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4 4L19 6" /></svg>
}

export default function AuthPanel({ onAuthenticated, initialMode = 'login', onBack }) {
  const [mode, setMode] = useState(initialMode)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const registering = mode === 'register'

  async function submit(event) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      const result = await api(registering ? '/auth/register' : '/auth/login', {
        method: 'POST',
        body: { name, email, password },
      })
      onAuthenticated(result.user)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-shell">
      <section className="auth-story" aria-label="Sobre o Acadly">
        <div className="auth-story-inner">
          <Brand light />
          <div className="story-copy">
            <span className="eyebrow eyebrow-light">SUA ROTINA, COM MAIS CLAREZA</span>
            <h1>Um semestre mais leve começa com <em>organização.</em></h1>
            <p>Reúna disciplinas, tarefas e sessões de estudo em um só lugar. Seu próximo passo fica mais simples quando tudo está no lugar.</p>
            <div className="story-points">
              <span><CheckIcon /> Planeje sua semana com intenção</span>
              <span><CheckIcon /> Acompanhe cada entrega sem ansiedade</span>
              <span><CheckIcon /> Veja seu progresso ganhar forma</span>
            </div>
          </div>
          <div className="preview-card" aria-hidden="true">
            <div className="preview-top"><span className="preview-avatar">S</span><div><b>Seu espaço de estudos</b><small>Uma semana de cada vez</small></div><span className="preview-pill">EM FOCO</span></div>
            <div className="preview-progress"><div><span>Progresso da semana</span><b>68%</b></div><i><span /></i></div>
            <div className="preview-tasks"><span className="task-check checked"><CheckIcon /></span><span>Revisar anotações de biologia</span><time>09:30</time></div>
            <div className="preview-tasks"><span className="task-check" /><span>Preparar resumo de história</span><time>14:00</time></div>
          </div>
          <p className="story-footer">FEITO PARA APRENDER NO SEU RITMO</p>
        </div>
      </section>

      <section className="auth-main">
        <div className="auth-mobile-brand"><Brand /></div>
        <div className="auth-card">
          {onBack && <button className="auth-back" type="button" onClick={onBack}>← Voltar ao início</button>}
          <span className="eyebrow">{registering ? 'COMECE POR AQUI' : 'BEM-VINDA DE VOLTA'}</span>
          <h2>{registering ? 'Crie sua conta' : 'Que bom ter você aqui'}</h2>
          <p className="auth-subtitle">{registering ? 'Organize seus estudos com mais tranquilidade.' : 'Entre para continuar de onde você parou.'}</p>

          <form className="auth-form" onSubmit={submit}>
            {registering && <label className="field-label">Nome completo<input className="text-input" required maxLength={120} autoComplete="name" placeholder="Como podemos te chamar?" value={name} onChange={(event) => setName(event.target.value)} /></label>}
            <label className="field-label">E-mail<input className="text-input" type="email" required maxLength={254} autoComplete="email" placeholder="voce@exemplo.com" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className="field-label">Senha<input className="text-input" type="password" required minLength={registering ? 12 : 1} maxLength={128} autoComplete={registering ? 'new-password' : 'current-password'} placeholder={registering ? 'Pelo menos 12 caracteres' : 'Digite sua senha'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="button button-primary auth-submit" disabled={busy} type="submit">{busy ? 'Aguarde…' : registering ? 'Criar minha conta' : 'Entrar na minha conta'}<span aria-hidden="true">→</span></button>
          </form>

          <div className="auth-switch">{registering ? 'Já tem uma conta?' : 'Ainda não tem uma conta?'} <button type="button" onClick={() => { setMode(registering ? 'login' : 'register'); setError('') }}>{registering ? 'Entrar' : 'Criar conta'}</button></div>
          <p className="auth-privacy">Seus estudos são pessoais. Seus dados também.</p>
        </div>
        <span className="auth-copyright">© {new Date().getFullYear()} ACADLY · ESTUDE NO SEU TEMPO</span>
      </section>
    </main>
  )
}
