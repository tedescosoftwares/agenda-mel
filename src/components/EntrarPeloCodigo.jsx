import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, BellRing, MessageCircle, ArrowLeft, ArrowRight, RefreshCw, BadgePercent } from 'lucide-react'
import { chamar } from '../lib/pagamento'
import { urlDoAmbiente } from '../lib/ambiente'
import { formatarFone, foneValido } from '../lib/fone'

// 4.79 (migração 293): a entrada da cliente pelo código do WhatsApp, dentro da folha da página do salão.
// Cliente nova: (apresentação, se veio pelo QR) → nome, sobrenome e WhatsApp → código de 6 dígitos → escolhe como
// segue para o salão, já dentro do app. Quem já tem conta: WhatsApp → código → segue.
// 4.88: saiu a senha daqui (criar e entrar): a cliente entra sempre pelo código do WhatsApp.
// 4.82: a MIMO manda o código direto, por um dos números marcados na Plataforma (sorteado). Sem código ninguém
// entra, salvo quando o envio falha em todos os números: aí, e só aí, a cliente nova entra sem confirmar.

const soNumeros = (t) => String(t ?? '').replace(/\D/g, '')

// 5.84: o convite de quem leu o QR dentro do salão. Ela já está lá: a janela não oferece "só quero olhar" (é a porta
// de entrada das clientes do salão) e diz, com o que o salão tem de verdade, por que vale entrar: a promoção que está
// no ar (se houver), marcar na hora, o lembrete e remarcar sem ligar. Serve às duas entradas (com e sem código).
export function ConviteDoQr({ salao, promo = null, onComecar, onJaTenho }) {
  return (
    <div className="salp-folha-form salp-convite" data-teste="epc-ola">
      <h2 id="salp-folha-titulo">Garanta o seu próximo horário no {salao.nome}</h2>
      <p>Em dez segundos você entra na agenda do salão e marca quando quiser, sem ligar e sem esperar resposta.</p>
      {promo && (
        <div className="salp-convite-promo" data-teste="salp-convite-promo">
          <span aria-hidden="true"><BadgePercent size={19} /></span>
          <div><small>Promoção da casa</small><b>{promo.titulo}</b>{promo.texto && <em>{promo.texto}</em>}</div>
        </div>
      )}
      <ul className="salp-convite-lista">
        <li><span aria-hidden="true"><CalendarCheck size={18} /></span><div><b>Horário na hora</b><small>Veja o que está livre e marque</small></div></li>
        <li><span aria-hidden="true"><BellRing size={18} /></span><div><b>Lembrete antes do horário</b><small>Para você não perder a vez</small></div></li>
        <li><span aria-hidden="true"><RefreshCw size={18} /></span><div><b>Mudou o plano?</b><small>Remarque ou cancele sem ligar</small></div></li>
      </ul>
      <div className="salp-folha-botoes">
        <button type="button" className="btn btn-primary btn-block" onClick={onComecar} data-teste="epc-comecar">Quero o meu acesso <ArrowRight size={18} aria-hidden="true" /></button>
        <button type="button" className="btn btn-ghost btn-block" onClick={onJaTenho} data-teste="epc-ja-tenho">Já tenho conta</button>
      </div>
      <p className="salp-folha-pe">Grátis para você · sem senha · leva dez segundos</p>
    </div>
  )
}

export default function EntrarPeloCodigo({ salao, codigo: codigoDoSalao, alvo, destino, preferida = null, jeito = 'link', comecaComConta = false, promo = null }) {
  const pelaPresenca = Boolean(alvo.presenca)
  const [passo, setPasso] = useState(comecaComConta ? 'conta' : pelaPresenca ? 'ola' : 'dados')   // ola | dados | conta | codigo
  const [nome, setNome] = useState('')
  const [sobrenome, setSobrenome] = useState('')
  const [fone, setFone] = useState('')
  const [digitos, setDigitos] = useState('')
  const [pedido, setPedido] = useState(null)     // { enviado, existe, para, chamar }
  const [nova, setNova] = useState(true)         // o caminho em que ela está: cadastro novo ou "já tenho conta"
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [indo, setIndo] = useState(false)
  const [segundos, setSegundos] = useState(0)    // desde o último envio: libera o "mandar de novo" e mostra o plano B
  const campoCodigo = useRef(null)

  useEffect(() => {
    if (passo !== 'codigo') return
    setSegundos(0)
    const t = setInterval(() => setSegundos((s) => s + 1), 1000)
    campoCodigo.current?.focus()
    return () => clearInterval(t)
  }, [passo, pedido])

  function seguirParaOApp(s, ehNova) {
    const h = new URLSearchParams({ a: s.access_token, r: s.refresh_token, c: codigoDoSalao ?? '', d: destino, ...(jeito === 'qr' ? { j: 'qr' } : {}), ...(ehNova ? { n: '1' } : {}), ...(preferida ? { s: preferida.s, p: preferida.p } : {}) })
    // (a página do salão conta a leitura do QR de quem vai embora sem se identificar; quem segue daqui conta no app)
    try { window.__mimoEntrando = true } catch { /* conta em dobro, no máximo */ }
    window.location.href = urlDoAmbiente('cliente', `/visita#${h}`)
  }

  // 4.82: a MIMO manda o código direto, por um dos números sorteados. Se o envio falhar em todos, o servidor libera
  // a entrada sem código (só cliente nova, só naquele momento).
  async function pedirCodigo(e, direto = true) {
    e?.preventDefault?.()
    setErro(''); setAviso('')
    if (nova && passo === 'dados' && (nome.trim().length < 2 || sobrenome.trim().length < 2)) { setErro('Digite o nome e o sobrenome.'); return }
    if (!foneValido(fone)) { setErro('Confira o WhatsApp: DDD e número.'); return }
    setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_pedir', telefone: fone, enviar: direto })
      setPedido(r); setDigitos(''); setPasso('codigo')
    } catch (er) { setErro(er.message || 'Não deu para mandar o código agora. Tente de novo.') } finally { setIndo(false) }
  }

  async function entrarComCodigo(e) {
    e?.preventDefault()
    if (digitos.length !== 6) { setErro('Digite os 6 números do código.'); return }
    setErro(''); setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_entrar', telefone: fone, codigo: digitos, ...(nova ? { nome: nome.trim(), sobrenome: sobrenome.trim() } : {}) })
      if (r?.sem_conta) { setNova(true); setPasso('dados'); setAviso('Não achamos conta com esse WhatsApp. Diga o seu nome para criar o acesso: o código que você digitou continua valendo.'); return }
      if (!r?.sessao) throw new Error('Não deu para entrar agora. Tente de novo.')
      // 4.88: sem escolher senha: a cliente entra sempre pelo código do WhatsApp
      seguirParaOApp(r.sessao, Boolean(r.nova))
    } catch (er) { setErro(er.message || 'Não deu para conferir o código.') } finally { setIndo(false) }
  }

  // a saída de emergência: o envio direto falhou em todos os números e ela é cliente nova
  async function entrarSemCodigo() {
    setErro(''); setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'codigo_pular', telefone: fone, nome: nome.trim(), sobrenome: sobrenome.trim() })
      if (!r?.sessao) throw new Error('Não deu para continuar agora. Tente de novo.')
      seguirParaOApp(r.sessao, true)
    } catch (er) { setErro(er.message || 'Não deu para continuar agora.') } finally { setIndo(false) }
  }

  // voltou do "sem conta" já com o código digitado: o cadastro usa o mesmo código
  async function concluirCadastroComCodigo(e) {
    e.preventDefault()
    if (nome.trim().length < 2 || sobrenome.trim().length < 2) { setErro('Digite o nome e o sobrenome.'); return }
    await entrarComCodigo()
  }

  const Erros = () => (<>{aviso && <div className="alert alert-info" data-teste="epc-aviso">{aviso}</div>}{erro && <div className="alert alert-error" data-teste="epc-erro">{erro}</div>}</>)
  const Voltar = ({ para }) => <button type="button" className="epc-voltar" onClick={() => { setErro(''); setAviso(''); setPasso(para) }}><ArrowLeft size={15} aria-hidden="true" /> Voltar</button>

  if (passo === 'ola') return <ConviteDoQr salao={salao} promo={promo} onComecar={() => setPasso('dados')} onJaTenho={() => { setNova(false); setPasso('conta') }} />

  if (passo === 'dados') {
    const comCodigoNaMao = digitos.length === 6 && pedido   // voltou do "sem conta"
    return (
      <form onSubmit={comCodigoNaMao ? concluirCadastroComCodigo : pedirCodigo} className="salp-folha-form" noValidate data-teste="epc-dados">
        <h2 id="salp-folha-titulo">{pelaPresenca ? 'Só falta dizer quem é você' : alvo.servico ? `Marcar ${alvo.servico.name}` : alvo.contato ? `Falar com o ${salao.nome}` : `Marcar no ${salao.nome}`}</h2>
        <p>{pelaPresenca ? `Com isso você passa a ter acesso à agenda do ${salao.nome} e já pode marcar.` : 'Diga quem é você e já escolha o dia e o horário.'}</p>
        <div className="salp-folha-dupla">
          <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="given-name" autoFocus data-teste="salp-nome" /></label>
          <label>Sobrenome<input value={sobrenome} onChange={(e) => setSobrenome(e.target.value)} autoComplete="family-name" data-teste="salp-sobrenome" /></label>
        </div>
        <label>WhatsApp<input value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="(13) 99999-1234" readOnly={Boolean(comCodigoNaMao)} data-teste="salp-fone" />
          <small>{comCodigoNaMao ? 'Número já confirmado pelo código.' : 'Vamos mandar um código de 6 números para confirmar que o WhatsApp é seu.'}</small>
        </label>
        <Erros />
        <div className="salp-folha-botoes">
          <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="salp-seguir">{indo ? 'Um instante…' : comCodigoNaMao ? 'Criar meu acesso' : <><MessageCircle size={17} aria-hidden="true" /> Receber código no WhatsApp</>}</button>
          {!comCodigoNaMao && <button type="button" className="btn btn-ghost btn-block" onClick={() => { setNova(false); setErro(''); setAviso(''); setPasso('conta') }} data-teste="epc-ja-tenho">Já tenho conta</button>}
        </div>
        <p className="salp-folha-pe">Ao continuar, você concorda com os <a href={urlDoAmbiente('cliente', '/termos')}>Termos</a> e a <a href={urlDoAmbiente('cliente', '/privacidade')}>Política de Privacidade</a>.</p>
      </form>
    )
  }

  if (passo === 'conta') return (
    <form onSubmit={(e) => { setNova(false); pedirCodigo(e) }} className="salp-folha-form" noValidate data-teste="epc-conta">
      <h2 id="salp-folha-titulo">Entrar na sua conta</h2>
      <p>Digite o WhatsApp do seu cadastro. A MIMO manda um código de 6 números para você entrar.</p>
      <label>WhatsApp<input value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="(13) 99999-1234" autoFocus data-teste="salp-fone" /></label>
      <Erros />
      <div className="salp-folha-botoes">
        <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="epc-pedir-codigo"><MessageCircle size={17} aria-hidden="true" /> {indo ? 'Um instante…' : 'Receber código no WhatsApp'}</button>
        <button type="button" className="salp-folha-link" onClick={() => { setNova(true); setErro(''); setAviso(''); setPasso('dados') }}>Não tenho conta ainda</button>
      </div>
    </form>
  )

  if (passo === 'codigo') {
    const naoSaiu = !pedido?.enviado
    return (
      <form onSubmit={entrarComCodigo} className="salp-folha-form" noValidate data-teste="epc-codigo">
        <Voltar para={nova ? 'dados' : 'conta'} />
        <h2 id="salp-folha-titulo">Digite o código</h2>
        <p>{naoSaiu ? 'O código não saiu agora.' : <>Mandamos 6 números para o WhatsApp <strong>{pedido.para || formatarFone(fone)}</strong>. Pode levar alguns segundos.</>}</p>
        {nova && pedido?.existe && !naoSaiu && <p>Esse número já tem conta na MIMO: com o código você entra nela.</p>}
        {!naoSaiu && <input ref={campoCodigo} className="epc-codigo" value={digitos} onChange={(e) => setDigitos(soNumeros(e.target.value).slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="Código de 6 números" data-teste="epc-codigo-campo" />}
        <Erros />
        <div className="salp-folha-botoes">
          {!naoSaiu && <button type="submit" className="btn btn-primary btn-block" disabled={indo || digitos.length !== 6} data-teste="epc-entrar">{indo ? 'Conferindo…' : 'Confirmar'}</button>}
          {naoSaiu && pedido?.pode_pular && nova && (
            <>
              <div className="alert alert-info" data-teste="epc-emergencia">A confirmação pelo WhatsApp está fora do ar neste momento. Para você não ficar esperando, dá para entrar agora e confirmar o número depois.</div>
              <button type="button" className="btn btn-primary btn-block" onClick={entrarSemCodigo} disabled={indo} data-teste="epc-pular">{indo ? 'Um instante…' : 'Entrar agora, sem o código'}</button>
            </>
          )}
          {naoSaiu && !(pedido?.pode_pular && nova) && <div className="alert alert-info">A confirmação pelo WhatsApp está fora do ar neste momento. Tente de novo em alguns minutos.</div>}
          <button type="button" className="salp-folha-link" onClick={(e) => pedirCodigo(e, true)} disabled={indo || segundos < 40} data-teste="epc-de-novo">{segundos < 40 ? `Mandar de novo em ${40 - segundos} s` : 'Mandar o código de novo'}</button>
        </div>
      </form>
    )
  }
  return null
}
