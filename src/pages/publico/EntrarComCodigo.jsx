import { useEffect, useRef, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { formatarFone, foneValido } from '../../lib/fone'
import { homeDoPapel } from '../../lib/roles'
import { LogoMimo } from '../../components/icons'
import { MessageCircle, ArrowLeft } from 'lucide-react'

// 4.91: entrar na MIMO com o código do WhatsApp, sem passar pela página de um salão. É a porta do app instalado quando
// ninguém está logado (antes ele ficava parado na tela de abertura) e o atalho da tela de login para quem não tem senha.
// WhatsApp → código de 6 números → dentro. Só para quem já tem conta; quem não tem começa pelo link ou QR do salão.
const soNumeros = (t) => String(t ?? '').replace(/\D/g, '')

export default function EntrarComCodigo() {
  const { user, role, loading } = useAuth()
  const [passo, setPasso] = useState('fone')   // fone | codigo
  const [fone, setFone] = useState('')
  const [pedido, setPedido] = useState(null)
  const [digitos, setDigitos] = useState('')
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const [segundos, setSegundos] = useState(0)
  const campo = useRef(null)

  useEffect(() => {
    if (passo !== 'codigo') return
    campo.current?.focus()
    const t = setInterval(() => setSegundos((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [passo, pedido])

  if (!loading && user) return <Navigate to={homeDoPapel(role)} replace />

  async function pedir(e) {
    e?.preventDefault?.()
    setErro('')
    if (!foneValido(fone)) { setErro('Confira o WhatsApp: DDD e número.'); return }
    setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_pedir', telefone: fone })
      setPedido(r); setDigitos(''); setSegundos(0); setPasso('codigo')
    } catch (er) { setErro(er.message || 'Não deu para mandar o código agora.') } finally { setIndo(false) }
  }
  async function entrar(e) {
    e?.preventDefault?.()
    if (digitos.length !== 6) { setErro('Digite os 6 números do código.'); return }
    setErro(''); setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_entrar', telefone: fone, codigo: digitos })
      if (r?.sem_conta) { setErro('Não achamos conta com esse WhatsApp. Para criar o seu acesso, abra o link ou leia o QR do seu salão.'); return }
      if (!r?.sessao) throw new Error('Não deu para entrar agora. Tente de novo.')
      const { error } = await supabase.auth.setSession(r.sessao)
      if (error) throw new Error('Não deu para entrar agora. Tente de novo.')
      // a conta entra pelo contexto e a tela sai sozinha (o Navigate lá de cima)
    } catch (er) { setErro(er.message || 'Não deu para conferir o código.') } finally { setIndo(false) }
  }

  const naoSaiu = passo === 'codigo' && !pedido?.enviado
  return (
    <div className="page-center login-bg">
      <div className="card login-card" data-teste="entrar-codigo">
        <div className="brand"><LogoMimo altura={68} className="brand-logo" /><p className="brand-assinatura">Agenda Mel</p></div>
        {passo === 'fone' ? (
          <form onSubmit={pedir} className="form" noValidate>
            <h2 className="login-titulo">Entrar na MIMO</h2>
            <p className="muted login-sub">Digite o WhatsApp do seu cadastro. A MIMO manda um código de 6 números para você entrar.</p>
            <label>WhatsApp<input value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="(13) 99999-1234" autoFocus data-teste="ec-fone" /></label>
            {erro && <div className="alert alert-error">{erro}</div>}
            <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="ec-pedir"><MessageCircle size={17} aria-hidden="true" /> {indo ? 'Um instante…' : 'Receber código no WhatsApp'}</button>
            <p className="login-troca"><Link to="/login">Entrar com e-mail e senha</Link></p>
          </form>
        ) : (
          <form onSubmit={entrar} className="form" noValidate>
            <button type="button" className="link-ver" onClick={() => { setErro(''); setPasso('fone') }}><ArrowLeft size={15} aria-hidden="true" /> Voltar</button>
            <h2 className="login-titulo">Digite o código</h2>
            <p className="muted login-sub">{naoSaiu ? 'O código não saiu agora. Tente de novo em alguns minutos.' : <>Mandamos 6 números para o WhatsApp <strong>{pedido?.para || formatarFone(fone)}</strong>. Pode levar alguns segundos.</>}</p>
            {!naoSaiu && <input ref={campo} className="ec-codigo" value={digitos} onChange={(e) => setDigitos(soNumeros(e.target.value).slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="Código de 6 números" data-teste="ec-codigo" />}
            {erro && <div className="alert alert-error" data-teste="ec-erro">{erro}</div>}
            {!naoSaiu && <button type="submit" className="btn btn-primary btn-block" disabled={indo || digitos.length !== 6} data-teste="ec-entrar">{indo ? 'Conferindo…' : 'Entrar'}</button>}
            <button type="button" className="link-ver" onClick={pedir} disabled={indo || segundos < 40}>{segundos < 40 ? `Mandar de novo em ${40 - segundos} s` : 'Mandar o código de novo'}</button>
          </form>
        )}
      </div>
    </div>
  )
}
