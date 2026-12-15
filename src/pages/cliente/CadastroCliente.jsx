import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, MessageCircle } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { homeDoPapel } from '../../lib/roles'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { extrairCodigo, guardarConvite, guardarDepois } from '../../lib/convite'
import { formatarFone, foneValido } from '../../lib/fone'
import { iniciais } from '../../lib/booking'
import CascaDeEntrada, { TituloDeEntrada } from '../../components/CascaDeEntrada'

// O cadastro da cliente (5.86). O mesmo de quem chega pela página do salão: nome, sobrenome e WhatsApp, o código de 6
// números que a MIMO manda, e pronto. Sem e-mail, sem senha e sem código de salão: quem tem o salão chegou por um link
// (ele vem em ?convite= e ela já nasce na agenda dele); quem não tem acha o salão depois, por dentro. O aniversário é
// opcional; o resto dos dados o app pede depois.
// A chegada é a mesma de quem marca pela página do salão (/visita): abre a sessão, aceita os termos, liga ao salão.
const soNumeros = (t) => String(t ?? '').replace(/\D/g, '')

// "12/03/1990" enquanto ela digita só os números
function formatarData(texto) {
  const d = soNumeros(texto).slice(0, 8)
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/')
}
// devolve "1990-03-12", '' (vazio) ou null (data que não existe)
function dataParaIso(texto) {
  const d = soNumeros(texto)
  if (!d) return ''
  if (d.length !== 8) return null
  const dia = Number(d.slice(0, 2)); const mes = Number(d.slice(2, 4)); const ano = Number(d.slice(4, 8))
  const data = new Date(ano, mes - 1, dia, 12)
  if (data.getFullYear() !== ano || data.getMonth() !== mes - 1 || data.getDate() !== dia) return null
  if (ano < 1920 || data > new Date()) return null
  return `${d.slice(4, 8)}-${d.slice(2, 4)}-${d.slice(0, 2)}`
}

export default function CadastroCliente() {
  const { user, role, loading } = useAuth()
  const navigate = useNavigate()
  const [q] = useSearchParams()
  const convite = extrairCodigo(q.get('convite'))
  const [quem, setQuem] = useState(undefined)
  const [passo, setPasso] = useState('dados')   // dados | codigo
  const [nome, setNome] = useState('')
  const [sobrenome, setSobrenome] = useState('')
  const [fone, setFone] = useState('')
  const [nasc, setNasc] = useState('')
  const [digitos, setDigitos] = useState('')
  const [pedido, setPedido] = useState(null)   // { enviado, existe, para, pode_pular }
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const [segundos, setSegundos] = useState(0)
  const campoCodigo = useRef(null)

  useEffect(() => {
    if (!convite) { setQuem(null); return }
    guardarConvite(convite)
    supabase.rpc('resolver_codigo', { chave: convite }).then(({ data }) => setQuem(data ?? null), () => setQuem(null))
  }, [convite])
  // veio da página do salão: depois de entrar, ela segue para o que tinha escolhido
  const depois = q.get('depois')
  useEffect(() => { if (depois) guardarDepois(depois) }, [depois])
  useEffect(() => {
    if (passo !== 'codigo') return undefined
    setSegundos(0)
    campoCodigo.current?.focus()
    const t = setInterval(() => setSegundos((s) => s + 1), 1000)
    return () => clearInterval(t)
  }, [passo, pedido])

  if (loading || quem === undefined) return <CascaDeEntrada><p className="muted">Carregando…</p></CascaDeEntrada>
  if (user) return <Navigate to={homeDoPapel(role)} replace />
  const paraLogin = (convite ? `/login?convite=${convite}` : '/login') + (depois ? `${convite ? '&' : '?'}depois=${encodeURIComponent(depois)}` : '')

  async function pedirCodigo(e) {
    e?.preventDefault?.()
    setErro('')
    if (nome.trim().length < 2 || sobrenome.trim().length < 2) { setErro('Digite o nome e o sobrenome.'); return }
    if (!foneValido(fone)) { setErro('Confira o WhatsApp: DDD e número.'); return }
    if (dataParaIso(nasc) === null) { setErro('Confira o aniversário: dia, mês e ano, como 12/03/1990. Ou deixe em branco.'); return }
    setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_pedir', telefone: fone, enviar: true })
      setPedido(r); setDigitos(''); setPasso('codigo')
    } catch (er) { setErro(er.message || 'Não deu para mandar o código agora. Tente de novo.') } finally { setIndo(false) }
  }

  // a chegada é a do /visita: sessão, termos, primeiro acesso, o salão do convite (se veio) e o aniversário
  function seguir(sessao, nova) {
    const iso = dataParaIso(nasc)
    const h = new URLSearchParams({ a: sessao.access_token, r: sessao.refresh_token, c: quem ? convite : '', d: depois || '', ...(nova ? { n: '1' } : {}), ...(iso ? { b: iso } : {}) })
    navigate(`/visita#${h}`, { replace: true })
  }
  async function entrar(e) {
    e?.preventDefault?.()
    if (digitos.length !== 6) { setErro('Digite os 6 números do código.'); return }
    setErro(''); setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_entrar', telefone: fone, codigo: digitos, nome: nome.trim(), sobrenome: sobrenome.trim() })
      if (!r?.sessao) throw new Error('Não deu para entrar agora. Tente de novo.')
      seguir(r.sessao, Boolean(r.nova))
    } catch (er) { setErro(er.message || 'Não deu para conferir o código.') } finally { setIndo(false) }
  }
  // a saída de emergência: o envio falhou em todos os números da MIMO e ela é cliente nova
  async function entrarSemCodigo() {
    setErro(''); setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_pular', telefone: fone, nome: nome.trim(), sobrenome: sobrenome.trim() })
      if (!r?.sessao) throw new Error('Não deu para continuar agora. Tente de novo.')
      seguir(r.sessao, true)
    } catch (er) { setErro(er.message || 'Não deu para continuar agora.') } finally { setIndo(false) }
  }

  const naoSaiu = passo === 'codigo' && !pedido?.enviado
  return (
    <CascaDeEntrada teste="cadastro" compacta>
      {passo === 'dados' ? (
        <form onSubmit={pedirCodigo} className="ent-form" noValidate data-teste="cad-dados">
          <TituloDeEntrada titulo="Criar sua conta" sub={quem ? '' : 'Leva dez segundos, sem senha.'} />
          {quem && (
            <div className="ent-quem ent-quem-solta" data-teste="cad-quem">
              {quem.foto ? <img src={quem.foto} alt="" /> : <span aria-hidden="true">{iniciais(quem.nome)}</span>}
              <strong>Você vai entrar na agenda de {quem.nome}</strong>
            </div>
          )}
          {convite && !quem && <div className="alert alert-info">Não achamos o salão desse link. Você pode criar a conta mesmo assim e encontrar o salão depois.</div>}
          <div className="ent-dupla">
            <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="given-name" autoFocus data-teste="cad-nome" /></label>
            <label>Sobrenome<input value={sobrenome} onChange={(e) => setSobrenome(e.target.value)} autoComplete="family-name" data-teste="cad-sobrenome" /></label>
          </div>
          <label>WhatsApp
            <input value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} type="tel" inputMode="tel" autoComplete="tel" placeholder="(13) 99999-1234" data-teste="cad-fone" />
            <small>Você recebe um código de 6 números para confirmar.</small>
          </label>
          <label><span>Aniversário <em>(opcional)</em></span>
            <input value={nasc} onChange={(e) => setNasc(formatarData(e.target.value))} type="text" inputMode="numeric" autoComplete="bday" placeholder="dia/mês/ano" maxLength={10} data-teste="cad-nasc" />
          </label>
          {erro && <div className="alert alert-error" data-teste="cad-erro">{erro}</div>}
          <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="cad-seguir"><MessageCircle size={17} aria-hidden="true" /> {indo ? 'Um instante…' : 'Receber código no WhatsApp'}</button>
          <p className="ent-rodape">Já tem conta? <Link to={paraLogin} className="ent-link">Entrar</Link></p>
          <p className="ent-aceite">Ao continuar, você concorda com os <Link to="/termos">Termos</Link> e a <Link to="/privacidade">Política de Privacidade</Link>.</p>
        </form>
      ) : (
        <form onSubmit={entrar} className="ent-form" noValidate data-teste="cad-codigo">
          <button type="button" className="ent-link ent-voltar" onClick={() => { setErro(''); setPasso('dados') }}><ArrowLeft size={15} aria-hidden="true" /> Voltar</button>
          <TituloDeEntrada titulo="Digite o código" sub={naoSaiu ? 'O código não saiu agora.' : <>Mandamos 6 números para o WhatsApp <strong>{pedido?.para || formatarFone(fone)}</strong>. Pode levar alguns segundos.</>} />
          {pedido?.existe && !naoSaiu && <div className="alert alert-info">Esse número já tem conta na MIMO: com o código você entra nela.</div>}
          {!naoSaiu && <input ref={campoCodigo} className="ent-codigo" value={digitos} onChange={(e) => setDigitos(soNumeros(e.target.value).slice(0, 6))} type="text" inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="Código de 6 números" data-teste="cad-codigo-campo" />}
          {erro && <div className="alert alert-error" data-teste="cad-erro">{erro}</div>}
          {!naoSaiu && <button type="submit" className="btn btn-primary btn-block" disabled={indo || digitos.length !== 6} data-teste="cad-entrar">{indo ? 'Conferindo…' : <>Entrar <ArrowRight size={18} aria-hidden="true" /></>}</button>}
          {naoSaiu && pedido?.pode_pular && (
            <>
              <div className="alert alert-info">A confirmação pelo WhatsApp está fora do ar neste momento. Para você não ficar esperando, dá para entrar agora e confirmar o número depois.</div>
              <button type="button" className="btn btn-primary btn-block" onClick={entrarSemCodigo} disabled={indo}>{indo ? 'Um instante…' : 'Entrar agora, sem o código'}</button>
            </>
          )}
          {naoSaiu && !pedido?.pode_pular && <div className="alert alert-info">A confirmação pelo WhatsApp está fora do ar neste momento. Tente de novo em alguns minutos.</div>}
          <button type="button" className="ent-link" onClick={pedirCodigo} disabled={indo || segundos < 40}>{segundos < 40 ? `Mandar de novo em ${40 - segundos} s` : 'Mandar o código de novo'}</button>
        </form>
      )}
    </CascaDeEntrada>
  )
}
