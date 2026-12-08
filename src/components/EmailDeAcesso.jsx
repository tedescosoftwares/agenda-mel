// O e-mail de acesso de quem entrou pela Clara (WhatsApp e senha). Dois passos: e-mail e senha atual, depois o código
// de 8 dígitos que chega no e-mail. 5.27: virou componente próprio, com cada passo na sua vez e aviso de erro separado.
import { useEffect, useState } from 'react'
import { Mail, CheckCircle2, AlertCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'

export default function EmailDeAcesso({ emailAtual, aoConfirmar }) {
  const [email, setEmail] = useState('')
  const [senha, setSenha] = useState('')
  const [codigo, setCodigo] = useState('')
  const [enviado, setEnviado] = useState(false)
  const [pronto, setPronto] = useState(false)
  const [busy, setBusy] = useState(false)
  const [erro, setErro] = useState('')
  useEffect(() => { setEmail(emailAtual ?? '') }, [emailAtual])

  async function enviar(e) {
    e.preventDefault(); setBusy(true); setErro('')
    try {
      const { data, error } = await supabase.functions.invoke('acesso', { body: { acao: enviado ? 'clara_email_confirmar' : 'clara_email_enviar', email, senha, codigo } })
      if (error || !data?.ok) { let detalhe = data?.erro; try { if (error?.context) detalhe = (await error.context.json())?.erro || detalhe } catch { /* sem JSON */ } throw Error(detalhe || 'Não foi possível confirmar o e-mail.') }
      if (enviado) { setSenha(''); setCodigo(''); setPronto(true); await supabase.auth.refreshSession(); await aoConfirmar?.() }
      else setEnviado(true)
    } catch (e) { setErro(e.message || 'Não foi possível confirmar o e-mail.') } finally { setBusy(false) }
  }
  function voltar() { setEnviado(false); setCodigo(''); setErro('') }

  return (
    <div className="card aj-codigo aj-email">
      <div className="aj-codigo-topo">
        <span className="aj-codigo-icone"><Mail size={20} /></span>
        <div className="aj-codigo-texto">
          <strong>Seu e-mail de acesso</strong>
          <span className="muted">Opcional. Você continua entrando com WhatsApp e senha; o e-mail serve para recuperar a senha.</span>
        </div>
      </div>
      {pronto ? (
        <p className="aj-email-aviso aj-email-ok" role="status"><CheckCircle2 size={18} /> <span>E-mail <strong>{email}</strong> confirmado. Você já pode usá-lo para entrar e recuperar a senha.</span></p>
      ) : (
        <form className="aj-email-form" onSubmit={enviar}>
          {!enviado ? (
            <>
              <label className="aj-email-campo"><span>E-mail</span>
                <input type="email" autoComplete="email" placeholder="voce@exemplo.com" required disabled={busy} value={email} onChange={(e) => setEmail(e.target.value)} />
              </label>
              <label className="aj-email-campo"><span>Senha atual</span>
                <input type="password" autoComplete="current-password" placeholder="A senha que você usa para entrar" required disabled={busy} value={senha} onChange={(e) => setSenha(e.target.value)} />
                <small>Pedimos a senha para ter certeza de que é você.</small>
              </label>
              <button className="btn btn-primary aj-email-botao" disabled={busy}>{busy ? 'Enviando…' : 'Enviar código para o e-mail'}</button>
            </>
          ) : (
            <>
              <p className="aj-email-enviado">Enviamos um código de 8 dígitos para <strong>{email}</strong>. Ele vale por 15 minutos.</p>
              <label className="aj-email-campo"><span>Código de confirmação</span>
                <input className="aj-email-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} placeholder="00000000" required disabled={busy} value={codigo} onChange={(e) => setCodigo(e.target.value.replace(/\D/g, ''))} />
              </label>
              <button className="btn btn-primary aj-email-botao" disabled={busy || codigo.length !== 8}>{busy ? 'Conferindo…' : 'Confirmar e-mail'}</button>
              <button type="button" className="aj-email-link" disabled={busy} onClick={voltar}>Trocar o e-mail ou pedir outro código</button>
            </>
          )}
          {erro && <p className="aj-email-aviso aj-email-erro" role="alert"><AlertCircle size={18} /> <span>{erro}</span></p>}
        </form>
      )}
    </div>
  )
}
