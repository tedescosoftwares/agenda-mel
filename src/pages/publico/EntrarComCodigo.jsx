import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { formatarFone, foneValido } from '../../lib/fone'
import { homeDoPapel } from '../../lib/roles'
import { ehPro, urlDoAmbiente } from '../../lib/ambiente'
import CascaDeEntrada, { TituloDeEntrada, CampoDeEntrada } from '../../components/CascaDeEntrada'
import { MessageCircle, ArrowLeft } from 'lucide-react'

// 4.91: entrar na MIMO com o código do WhatsApp, sem passar pela página de um salão. É a porta do app instalado quando
// ninguém está logado (antes ele ficava parado na tela de abertura) e o atalho da tela de login para quem não tem senha.
// WhatsApp → código de 6 números → dentro. Só para quem já tem conta; quem não tem começa pelo link ou QR do salão.
const soNumeros = (t) => String(t ?? '').replace(/\D/g, '')

export default function EntrarComCodigo() {
  const { user, role, loading } = useAuth()
  const [passo, setPasso] = useState('fone')   // fone | codigo
  const [q] = useSearchParams()
  const [fone, setFone] = useState(() => formatarFone(q.get('fone') || ''))
  const jaMandou = useRef(false)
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

  // 5.83: veio da tela de entrar com o WhatsApp já digitado e o toque em "Receber código": manda uma vez, sem pedir de novo
  useEffect(() => {
    if (jaMandou.current || q.get('enviar') !== '1' || !foneValido(fone)) return
    jaMandou.current = true
    pedir()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
  // 5.83: a senha é o segundo caminho; o número já digitado vai junto
  const comSenha = `/login?email=${soNumeros(fone)}&senha=1`
  const pe = ehPro
    ? <>É cliente? <a href={urlDoAmbiente('cliente', '/login')}>Entrar como cliente</a></>
    : <>É do salão? <a href={urlDoAmbiente('pro', '/pro/entrar')}>Entrar no MIMO Pro</a></>
  return (
    <CascaDeEntrada pro={ehPro} teste="entrar-codigo" pe={pe}>
        {passo === 'fone' ? (
          <form onSubmit={pedir} className="ent-form" noValidate>
            <TituloDeEntrada titulo="Entrar com código" sub="A MIMO manda 6 números para o seu WhatsApp e você entra sem senha." />
            <CampoDeEntrada Icone={MessageCircle} rotulo="WhatsApp" value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="WhatsApp com DDD" autoFocus data-teste="ec-fone" />
            {erro && <div className="alert alert-error">{erro}</div>}
            <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="ec-pedir"><MessageCircle size={17} aria-hidden="true" /> {indo ? 'Um instante…' : 'Receber código'}</button>
            <p className="ent-rodape">Tem senha? <Link to="/login" className="ent-link">Entrar com e-mail e senha</Link></p>
          </form>
        ) : (
          <form onSubmit={entrar} className="ent-form" noValidate>
            <button type="button" className="ent-link ent-voltar" onClick={() => { setErro(''); setPasso('fone') }}><ArrowLeft size={15} aria-hidden="true" /> Voltar</button>
            <TituloDeEntrada titulo="Digite o código" sub={naoSaiu ? 'O código não saiu agora. Tente de novo em alguns minutos.' : <>Mandamos 6 números para o WhatsApp <strong>{pedido?.para || formatarFone(fone)}</strong>. Pode levar alguns segundos.</>} />
            {!naoSaiu && <input ref={campo} className="ec-codigo ent-codigo" value={digitos} onChange={(e) => setDigitos(soNumeros(e.target.value).slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="Código de 6 números" data-teste="ec-codigo" />}
            {erro && <div className="alert alert-error" data-teste="ec-erro">{erro}</div>}
            {!naoSaiu && <button type="submit" className="btn btn-primary btn-block" disabled={indo || digitos.length !== 6} data-teste="ec-entrar">{indo ? 'Conferindo…' : 'Entrar'}</button>}
            <button type="button" className="ent-link" onClick={pedir} disabled={indo || segundos < 40}>{segundos < 40 ? `Mandar de novo em ${40 - segundos} s` : 'Mandar o código de novo'}</button>
            <p className="ent-rodape">Tem senha? <Link to={comSenha} className="ent-link" data-teste="ec-com-senha">Entrar com senha</Link></p>
          </form>
        )}
    </CascaDeEntrada>
  )
}
