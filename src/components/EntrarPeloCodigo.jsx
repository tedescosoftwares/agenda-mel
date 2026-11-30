import { useEffect, useRef, useState } from 'react'
import { CalendarCheck, CalendarHeart, BellRing, KeyRound, MessageCircle, ArrowLeft } from 'lucide-react'
import { chamar } from '../lib/pagamento'
import { urlDoAmbiente } from '../lib/ambiente'
import { formatarFone, foneValido } from '../lib/fone'

// 4.79 (migração 293): a entrada da cliente pelo código do WhatsApp, dentro da folha da página do salão.
// Cliente nova: (apresentação, se veio pelo QR) → nome, sobrenome e WhatsApp → código de 6 dígitos → escolhe como
// entra das próximas vezes (sempre pelo código, ou cria uma senha) → segue para o salão, já dentro do app.
// Quem já tem conta: WhatsApp → senha ou código → segue.
// 4.80: o código vem na resposta à mensagem que ELA manda para um dos números da MIMO (menos risco para o número).
// A segunda opção é a MIMO mandar direto. Sem código ninguém entra, salvo quando o envio direto falha em todos os
// números: aí, e só aí, a cliente nova entra sem confirmar.

const soNumeros = (t) => String(t ?? '').replace(/\D/g, '')
const PEDIDO_DO_CODIGO = 'Quero meu código da MIMO'

export default function EntrarPeloCodigo({ salao, codigo: codigoDoSalao, alvo, destino, preferida = null, jeito = 'link', onFechar, comecaComConta = false }) {
  const pelaPresenca = Boolean(alvo.presenca)
  const [passo, setPasso] = useState(comecaComConta ? 'conta' : pelaPresenca ? 'ola' : 'dados')   // ola | dados | conta | senha | codigo | escolha | criar
  const [nome, setNome] = useState('')
  const [sobrenome, setSobrenome] = useState('')
  const [fone, setFone] = useState('')
  const [senha, setSenha] = useState('')
  const [digitos, setDigitos] = useState('')
  const [pedido, setPedido] = useState(null)     // { enviado, existe, para, chamar }
  const [nova, setNova] = useState(true)         // o caminho em que ela está: cadastro novo ou "já tenho conta"
  const [sessao, setSessao] = useState(null)
  const [quem, setQuem] = useState('')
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
    window.location.href = urlDoAmbiente('cliente', `/visita#${h}`)
  }

  // 4.80: por padrão a cliente chama a MIMO e recebe o código na resposta (direto = false). O envio direto é a
  // segunda opção ("receber por mensagem"); se ele falhar em todos os números, o servidor libera a entrada sem código.
  async function pedirCodigo(e, direto = false) {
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
      setSessao(r.sessao); setQuem(r.nome || nome.trim())
      if (r.nova) { setPasso('escolha'); return }
      seguirParaOApp(r.sessao, false)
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

  async function entrarComSenha(e) {
    e.preventDefault()
    setErro('')
    if (!foneValido(fone) || !senha) { setErro('Digite o WhatsApp e a senha.'); return }
    setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'entrar', telefone: fone, senha })
      if (!r?.sessao) throw new Error('WhatsApp ou senha não conferem.')
      seguirParaOApp(r.sessao, false)
    } catch (er) { setErro(er.message || 'WhatsApp ou senha não conferem.') } finally { setIndo(false) }
  }

  async function criarSenha(e) {
    e.preventDefault()
    if (senha.length < 8) { setErro('A senha precisa de pelo menos 8 caracteres.'); return }
    setErro(''); setIndo(true)
    try {
      await chamar('acesso', { acao: 'senha_definir', access_token: sessao.access_token, senha })
      seguirParaOApp(sessao, true)
    } catch (er) { setErro(er.message || 'Não deu para criar a senha agora.'); setIndo(false) }
  }

  const Erros = () => (<>{aviso && <div className="alert alert-info" data-teste="epc-aviso">{aviso}</div>}{erro && <div className="alert alert-error" data-teste="epc-erro">{erro}</div>}</>)
  const Voltar = ({ para }) => <button type="button" className="epc-voltar" onClick={() => { setErro(''); setAviso(''); setPasso(para) }}><ArrowLeft size={15} aria-hidden="true" /> Voltar</button>

  if (passo === 'ola') return (
    <div className="salp-folha-form" data-teste="epc-ola">
      <h2 id="salp-folha-titulo">O {salao.nome} está na MIMO</h2>
      <p>A MIMO é o app onde você marca horário no {salao.nome}, sem ligar e sem esperar resposta.</p>
      <ul className="salp-folha-lista">
        <li><CalendarHeart size={20} /> <span>Você passa a ter acesso aos horários do {salao.nome}</span></li>
        <li><CalendarCheck size={20} /> <span>Marca, remarca e cancela quando quiser</span></li>
        <li><BellRing size={20} /> <span>Recebe o lembrete antes do seu horário</span></li>
      </ul>
      <div className="salp-folha-botoes">
        <button type="button" className="btn btn-primary btn-block" onClick={() => setPasso('dados')} data-teste="epc-comecar">Começar</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={() => { setNova(false); setPasso('conta') }} data-teste="epc-ja-tenho">Já tenho conta</button>
        <button type="button" className="salp-folha-link" onClick={onFechar} data-teste="salp-so-olhar">Agora não, só quero olhar</button>
      </div>
    </div>
  )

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
          <small>{comCodigoNaMao ? 'Número já confirmado pelo código.' : 'No próximo passo você confirma que esse WhatsApp é seu.'}</small>
        </label>
        <Erros />
        <div className="salp-folha-botoes">
          <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="salp-seguir">{indo ? 'Um instante…' : comCodigoNaMao ? 'Criar meu acesso' : 'Continuar'}</button>
          {!comCodigoNaMao && <button type="button" className="btn btn-ghost btn-block" onClick={() => { setNova(false); setErro(''); setAviso(''); setPasso('conta') }} data-teste="epc-ja-tenho">Já tenho conta</button>}
        </div>
        <p className="salp-folha-pe">Ao continuar, você concorda com os <a href={urlDoAmbiente('cliente', '/termos')}>Termos</a> e a <a href={urlDoAmbiente('cliente', '/privacidade')}>Política de Privacidade</a>.</p>
      </form>
    )
  }

  if (passo === 'conta') return (
    <form onSubmit={(e) => { setNova(false); pedirCodigo(e) }} className="salp-folha-form" noValidate data-teste="epc-conta">
      <h2 id="salp-folha-titulo">Entrar na sua conta</h2>
      <p>Digite o WhatsApp do seu cadastro e escolha como entrar.</p>
      <label>WhatsApp<input value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="(13) 99999-1234" autoFocus data-teste="salp-fone" /></label>
      <Erros />
      <div className="salp-folha-botoes">
        <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="epc-pedir-codigo"><MessageCircle size={17} aria-hidden="true" /> {indo ? 'Um instante…' : 'Entrar com código do WhatsApp'}</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={() => { if (!foneValido(fone)) { setErro('Confira o WhatsApp: DDD e número.'); return } setErro(''); setSenha(''); setPasso('senha') }} data-teste="epc-usar-senha"><KeyRound size={17} aria-hidden="true" /> Entrar com a senha</button>
        <button type="button" className="salp-folha-link" onClick={() => { setNova(true); setErro(''); setAviso(''); setPasso('dados') }}>Não tenho conta ainda</button>
      </div>
    </form>
  )

  if (passo === 'senha') return (
    <form onSubmit={entrarComSenha} className="salp-folha-form" noValidate data-teste="epc-senha">
      <Voltar para="conta" />
      <h2 id="salp-folha-titulo">Sua senha</h2>
      <p>Conta do WhatsApp {formatarFone(fone)}.</p>
      <label>Senha<input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="current-password" autoFocus data-teste="epc-senha-campo" /></label>
      <Erros />
      <div className="salp-folha-botoes">
        <button type="submit" className="btn btn-primary btn-block" disabled={indo}>{indo ? 'Entrando…' : 'Entrar'}</button>
        <button type="button" className="salp-folha-link" onClick={(e) => { setNova(false); pedirCodigo(e) }}>Esqueci a senha: entrar com código do WhatsApp</button>
      </div>
    </form>
  )

  if (passo === 'codigo') {
    // 4.81: a mensagem leva o pedido; sem ele o número da MIMO não sabe do que se trata e não manda código
    const zap = pedido?.chamar && pedido?.pedido ? `https://wa.me/${soNumeros(pedido.chamar)}?text=${encodeURIComponent(`${PEDIDO_DO_CODIGO}. Pedido: ${pedido.pedido}`)}` : null
    const elaChama = pedido?.modo === 'cliente' && zap
    const naoSaiu = pedido?.modo === 'direto' && !pedido?.enviado
    return (
      <form onSubmit={entrarComCodigo} className="salp-folha-form" noValidate data-teste="epc-codigo">
        <Voltar para={nova ? 'dados' : 'conta'} />
        <h2 id="salp-folha-titulo">{elaChama ? 'Confirme o seu WhatsApp' : 'Digite o código'}</h2>
        {elaChama ? (
          <>
            <ol className="epc-passos">
              <li>Toque no botão e <strong>envie a mensagem</strong> que já vem escrita, sem apagar nada.</li>
              <li>A MIMO responde na hora com um <strong>código de 6 números</strong>.</li>
              <li>Volte aqui e digite o código.</li>
            </ol>
            <a className="btn btn-primary btn-block epc-zap" href={zap} target="_blank" rel="noreferrer" data-teste="epc-chamar"><MessageCircle size={18} aria-hidden="true" /> Abrir o WhatsApp</a>
          </>
        ) : (
          <p>{pedido?.enviado ? <>Mandamos 6 números para o WhatsApp <strong>{pedido.para || formatarFone(fone)}</strong>.</> : 'O código não saiu agora.'}</p>
        )}
        {nova && pedido?.existe && <p>Esse número já tem conta na MIMO: com o código você entra nela.</p>}
        {!naoSaiu && <input ref={campoCodigo} className="epc-codigo" value={digitos} onChange={(e) => setDigitos(soNumeros(e.target.value).slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" placeholder="000000" aria-label="Código de 6 números" data-teste="epc-codigo-campo" />}
        <Erros />
        <div className="salp-folha-botoes">
          {!naoSaiu && <button type="submit" className={'btn btn-block ' + (elaChama ? 'btn-ghost' : 'btn-primary')} disabled={indo || digitos.length !== 6} data-teste="epc-entrar">{indo ? 'Conferindo…' : 'Confirmar o código'}</button>}
          {naoSaiu && pedido?.pode_pular && nova && (
            <>
              <div className="alert alert-info" data-teste="epc-emergencia">A confirmação pelo WhatsApp está fora do ar neste momento. Para você não ficar esperando, dá para entrar agora e confirmar o número depois.</div>
              <button type="button" className="btn btn-primary btn-block" onClick={entrarSemCodigo} disabled={indo} data-teste="epc-pular">{indo ? 'Um instante…' : 'Entrar agora, sem o código'}</button>
            </>
          )}
          {naoSaiu && !(pedido?.pode_pular && nova) && <div className="alert alert-info">A confirmação pelo WhatsApp está fora do ar neste momento. {nova ? 'Tente de novo em alguns minutos.' : 'Entre com a sua senha, ou tente de novo em alguns minutos.'}</div>}
          {elaChama && <button type="button" className="salp-folha-link" onClick={(e) => pedirCodigo(e, true)} disabled={indo} data-teste="epc-direto">Não consigo abrir o WhatsApp aqui: receber o código por mensagem</button>}
          {!elaChama && zap && pedido?.enviado && segundos >= 20 && <a className="btn btn-ghost btn-block" href={zap} target="_blank" rel="noreferrer" data-teste="epc-plano-b"><MessageCircle size={17} aria-hidden="true" /> Não chegou? Chamar a MIMO no WhatsApp</a>}
          {!elaChama && <button type="button" className="salp-folha-link" onClick={(e) => pedirCodigo(e, true)} disabled={indo || segundos < 40} data-teste="epc-de-novo">{segundos < 40 ? `Tentar de novo em ${40 - segundos} s` : 'Tentar de novo'}</button>}
        </div>
      </form>
    )
  }

  if (passo === 'escolha') return (
    <div className="salp-folha-form" data-teste="epc-escolha">
      <h2 id="salp-folha-titulo">Pronto{quem ? `, ${quem}` : ''}! Como você quer entrar das próximas vezes?</h2>
      <div className="salp-folha-botoes">
        <button type="button" className="btn btn-primary btn-block" onClick={() => seguirParaOApp(sessao, true)} data-teste="epc-sempre-codigo"><MessageCircle size={17} aria-hidden="true" /> Sempre pelo código no WhatsApp</button>
        <button type="button" className="btn btn-ghost btn-block" onClick={() => { setErro(''); setSenha(''); setPasso('criar') }} data-teste="epc-criar-senha"><KeyRound size={17} aria-hidden="true" /> Criar uma senha</button>
      </div>
      <p className="salp-folha-pe">Sem senha, a MIMO manda um código novo no seu WhatsApp sempre que você entrar em outro aparelho.</p>
    </div>
  )

  return (
    <form onSubmit={criarSenha} className="salp-folha-form" noValidate data-teste="epc-criar">
      <Voltar para="escolha" />
      <h2 id="salp-folha-titulo">Crie a sua senha</h2>
      <p>Pelo menos 8 caracteres. Você entra com o WhatsApp e essa senha.</p>
      <label>Senha<input type="password" value={senha} onChange={(e) => setSenha(e.target.value)} autoComplete="new-password" autoFocus data-teste="epc-nova-senha" /></label>
      <Erros />
      <div className="salp-folha-botoes">
        <button type="submit" className="btn btn-primary btn-block" disabled={indo}>{indo ? 'Salvando…' : 'Salvar e continuar'}</button>
        <button type="button" className="salp-folha-link" onClick={() => seguirParaOApp(sessao, true)}>Deixar para depois</button>
      </div>
    </form>
  )
}
