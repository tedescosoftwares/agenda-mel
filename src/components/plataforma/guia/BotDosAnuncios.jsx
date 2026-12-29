import { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, MessagesSquare, Smartphone, SlidersHorizontal, FlaskConical, Send, Pause, Play, Trash2, RefreshCw, Megaphone, BellRing, QrCode, Unplug } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { chamar } from '../../../lib/pagamento'
import { useDialogo } from '../../../context/DialogoContext'
import { Pilula } from '../Pecas'
import { telefoneBonito, estadoDaConexao, situacaoDaConversa, QUEM_FALA, haQuanto, horaCurta, erroDaIa } from '../../../lib/anunciosBot'

const SEM_BANCO = 'Não deu certo. Se a migração 446 ainda não foi aplicada, rode a opção B.'
const ABAS = [['conversas', 'Conversas', MessagesSquare], ['numero', 'Número', Smartphone], ['atende', 'Como atende', SlidersHorizontal], ['testar', 'Testar', FlaskConical]]
// 5.137.3: o bot usa a função Edge `comercial` com canal: 'anuncios'. Uma função antiga, de antes do bot, ignora o canal
// e age como a assistente comercial, no número comercial: o teste respondia como ela, e Conectar ou Desconectar
// mexeriam no chip errado. Por isso a função nova devolve canal: 'anuncios' em toda resposta, e a tela só faz qualquer
// ação depois de ver esse sinal no `estado` (que só lê).
const SEM_FUNCAO = 'As funções do WhatsApp no servidor ainda são de antes do bot dos anúncios. Rode a opção 9 e tente de novo.'
let funcaoNova = null   // null = ainda não conferiu
async function pede(acao, mais = {}) {
  if (acao !== 'estado' && funcaoNova !== true) {
    const e = await chamar('comercial', { canal: 'anuncios', acao: 'estado' })
    funcaoNova = e?.canal === 'anuncios'
    if (!funcaoNova) throw new Error(SEM_FUNCAO)
  }
  const r = await chamar('comercial', { canal: 'anuncios', acao, ...mais })
  if (acao === 'estado') { funcaoNova = r?.canal === 'anuncios'; if (!funcaoNova) return { estado: 'sem_funcao' } }
  return r
}

// Plataforma › Guia › Publicidade › Bot do WhatsApp (5.135.0, migração 446).
// Um número só para atender quem toca num anúncio. O que o bot sabe de cada oferta fica no próprio anúncio; aqui ficam
// o número, o jeito de atender, o teste e as conversas.
export default function BotDosAnuncios() {
  const { avisar } = useDialogo()
  const [d, setD] = useState(null)
  const [erro, setErro] = useState('')
  const [aba, setAba] = useState(null)
  const [conexao, setConexao] = useState(null)

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('plataforma_anuncios_bot')
    if (error || !data) { setErro(SEM_BANCO); return null }
    setErro(''); setD(data); return data
  }, [])
  const verConexao = useCallback(async () => { try { setConexao(await pede('estado')) } catch (e) { setConexao({ estado: 'erro', erro: e.message }) } }, [])
  // a primeira carga escolhe a aba: sem número, começa pelo número
  useEffect(() => { carregar().then((x) => { if (x) setAba((a) => a ?? (x.config.numero ? 'conversas' : 'numero')) }); verConexao() }, [carregar, verConexao])

  async function salvar(dados) {
    const { data, error } = await supabase.rpc('plataforma_anuncios_bot_salvar', { dados })
    if (error) { avisar({ titulo: 'Não deu certo', texto: SEM_BANCO }); return false }
    if (!data?.ok) { avisar({ titulo: 'Não foi possível salvar', texto: data?.motivo || 'Confira os campos e tente de novo.' }); return false }
    await carregar(); return true
  }

  if (erro) return <div className="alert alert-error">{erro}</div>
  if (!d) return <p className="muted">Carregando…</p>
  const c = d.config
  const [rotulo, tom] = estadoDaConexao(conexao?.estado)
  const pronto = Boolean(c.numero) && conexao?.estado === 'open'

  return (
    <div className="gab" data-teste="gab">
      <div className="gab-topo">
        <span className="gab-icone"><Bot size={22} /></span>
        <div className="gab-titulo">
          <h2>Bot do WhatsApp dos anúncios</h2>
          <p className="muted">Quando o botão de um anúncio chama no WhatsApp, quem atende é {c.nome}, neste número. O bot responde só com o que você escreveu no anúncio e chama a equipe quando a pessoa quer fechar.</p>
        </div>
        <div className="gab-liga">
          <span><strong>{c.ligado ? 'Atendendo' : 'Desligado'}</strong><small>{c.numero ? telefoneBonito(c.numero) : 'sem número'} · <Pilula tom={tom}>{rotulo}</Pilula></small></span>
          <button type="button" className={'switch' + (c.ligado ? ' on' : '')} role="switch" aria-checked={c.ligado} aria-label="Bot atendendo" onClick={() => salvar({ ligado: !c.ligado })} data-teste="gab-ligado" />
        </div>
      </div>

      {conexao?.estado === 'sem_funcao' && <div className="alert alert-error" data-teste="gab-sem-funcao"><b>Falta rodar a opção 9.</b> As funções do WhatsApp no servidor ainda são de antes do bot dos anúncios. Enquanto isso o bot não responde, o teste não funciona e não dá para conectar o número por aqui.</div>}
      {c.ligado && !pronto && conexao && conexao.estado !== 'sem_funcao' && <div className="alert alert-warning">O bot está ligado, mas o número {c.numero ? 'não está conectado' : 'ainda não foi cadastrado'}. Enquanto isso ninguém é atendido. Veja em <button type="button" className="gab-link" onClick={() => setAba('numero')}>Número</button>.</div>}
      {d.anuncios.length === 0 && <div className="gab-dica"><Megaphone size={18} /><span>Nenhum anúncio chama o bot ainda. Abra um anúncio, escolha <b>Bot do WhatsApp</b> em "Para onde o botão leva" e escreva o que ele precisa saber da oferta.</span></div>}

      <div className="gan-numeros">
        <div><small>Conversas</small><strong>{d.numeros.conversas}</strong></div>
        <div><small>Com mensagem hoje</small><strong>{d.numeros.hoje}</strong></div>
        <div><small>Pediram uma pessoa</small><strong>{d.numeros.pediram_pessoa}</strong></div>
        <div className={d.numeros.esperando ? 'alerta' : ''}><small>Esperando a equipe</small><strong>{d.numeros.esperando}</strong></div>
      </div>

      <div className="pa-seg gab-abas" role="tablist" aria-label="Partes do bot">
        {ABAS.map(([id, nome, Icone]) => <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'ativo' : ''} onClick={() => setAba(id)} data-teste={'gab-aba-' + id}><Icone size={15} /> {nome}</button>)}
      </div>

      {aba === 'conversas' && <Conversas lista={d.conversas} nomeDoBot={c.nome} aoMudar={carregar} />}
      {aba === 'numero' && <Numero config={c} conexao={conexao} salvar={salvar} verConexao={verConexao} />}
      {aba === 'atende' && <Atende config={c} salvar={salvar} segredos={conexao?.segredos} />}
      {aba === 'testar' && <Testar anuncios={d.anuncios} nomeDoBot={c.nome} />}
    </div>
  )
}

// ---- o número e a conexão do chip ---------------------------------------------------------------------------------
function Numero({ config, conexao, salvar, verConexao }) {
  const { confirmar, avisar } = useDialogo()
  const [numero, setNumero] = useState(config.numero ? telefoneBonito(config.numero) : '')
  const [indo, setIndo] = useState('')
  const [pareamento, setPareamento] = useState(null)
  const [rotulo, tom] = estadoDaConexao(conexao?.estado)
  const conectado = conexao?.estado === 'open'

  async function guardar(e) {
    e.preventDefault(); setIndo('salvar')
    await salvar({ numero }); setIndo(''); verConexao()
  }
  async function conectar() {
    setIndo('conectar')
    try { const r = await pede('conectar', pareamento ? { novo: true } : {}); setPareamento(r.estado === 'open' ? null : r); await verConexao() } catch (e) { avisar({ titulo: 'Não conectou', texto: e.message }) }
    setIndo('')
  }
  async function desconectar() {
    if (!(await confirmar({ titulo: 'Desconectar o número do bot?', texto: 'O WhatsApp deste número sai da MIMO e o bot para de atender até você conectar de novo. As conversas ficam guardadas.', ok: 'Desconectar' }))) return
    setIndo('desconectar')
    try { await pede('desconectar'); setPareamento(null); await verConexao() } catch (e) { avisar({ titulo: 'Não desconectou', texto: e.message }) }
    setIndo('')
  }

  return (
    <div className="gab-cartoes">
      <section className="gab-cartao">
        <h3><span className="gab-passo">1</span> O número do bot</h3>
        <p className="muted">Use um chip só para isso. É ele que aparece para quem toca no anúncio, e é por ele que a equipe continua a conversa.</p>
        <form className="gab-linha-form" onSubmit={guardar}>
          <label>WhatsApp, com DDD<input type="tel" inputMode="tel" value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="(13) 98888-1234" data-teste="gab-numero" /></label>
          <button type="submit" className="btn btn-primary" disabled={indo === 'salvar'}>{indo === 'salvar' ? 'Salvando…' : 'Salvar número'}</button>
        </form>
        <small className="muted">Se você trocar o número, o link dos anúncios que chamam o bot muda junto, na hora.</small>
      </section>

      <section className="gab-cartao">
        <h3><span className="gab-passo">2</span> Conectar o WhatsApp <Pilula tom={tom}>{rotulo}</Pilula></h3>
        {!config.numero ? <p className="muted">Salve o número primeiro.</p> : conectado ? <p className="muted">O número {telefoneBonito(config.numero)} está conectado e recebendo mensagens.</p>
          : <p className="muted">No celular do chip: WhatsApp → Aparelhos conectados → Conectar aparelho. Toque em Conectar aqui para receber o código.</p>}
        {conexao?.erro && <div className="alert alert-error">{conexao.erro}</div>}
        {conexao?.segredos && !conexao.segredos.evolution && <div className="alert alert-warning">O servidor do WhatsApp não está configurado nesta instalação. Sem ele o número não conecta.</div>}
        <div className="gab-botoes">
          {config.numero && !conectado && <button type="button" className="btn btn-primary" onClick={conectar} disabled={indo === 'conectar'} data-teste="gab-conectar"><QrCode size={16} /> {indo === 'conectar' ? 'Pedindo o código…' : pareamento ? 'Pedir outro código' : 'Conectar'}</button>}
          {config.numero && conectado && <button type="button" className="btn btn-ghost" onClick={desconectar} disabled={indo === 'desconectar'}><Unplug size={16} /> Desconectar</button>}
          <button type="button" className="btn btn-ghost" onClick={verConexao}><RefreshCw size={15} /> Ver de novo</button>
        </div>
        {pareamento && !conectado && <div className="gab-pareamento" data-teste="gab-pareamento">
          {pareamento.pairingCode && <p>Escolha <b>Conectar com número de telefone</b> e digite <code>{pareamento.pairingCode}</code>. O código vale cerca de um minuto; se vencer, peça outro.</p>}
          {pareamento.qr && <img src={pareamento.qr} alt="QR code para conectar o WhatsApp" width={220} height={220} />}
          {!pareamento.pairingCode && !pareamento.qr && <p>{pareamento.erro || 'O servidor não devolveu código nem QR. Tente de novo em um minuto.'}</p>}
          {pareamento.webhook && pareamento.webhook !== 'ok' && <small className="muted">Recebimento das mensagens: {pareamento.webhook}</small>}
        </div>}
      </section>
    </div>
  )
}

// ---- como ela atende ----------------------------------------------------------------------------------------------
function Atende({ config, salvar, segredos }) {
  const [f, setF] = useState({ nome: config.nome, orientacao: config.orientacao, numero_avisos: config.numero_avisos ? telefoneBonito(config.numero_avisos) : '', provedor: config.provedor, modelo: config.modelo ?? '', silencio_min: config.silencio_min, teto_dia: config.teto_dia })
  const [indo, setIndo] = useState(false)
  const [salvo, setSalvo] = useState(false)
  const p = (k) => (e) => { setSalvo(false); setF((x) => ({ ...x, [k]: e.target.value })) }
  async function guardar(e) {
    e.preventDefault(); setIndo(true)
    const ok = await salvar({ ...f, silencio_min: Number(f.silencio_min), teto_dia: Number(f.teto_dia) })
    setIndo(false); setSalvo(ok)
  }
  const semChave = segredos && !(f.provedor === 'claude' ? segredos.claude : segredos.groq)
  return (
    <form className="gab-cartoes" onSubmit={guardar}>
      <section className="gab-cartao">
        <h3>Quem atende</h3>
        <div className="gab-duas">
          <label>Nome de quem atende<input type="text" value={f.nome} onChange={p('nome')} maxLength={40} data-teste="gab-nome" /></label>
          <label>WhatsApp que recebe os avisos<input type="tel" inputMode="tel" value={f.numero_avisos} onChange={p('numero_avisos')} placeholder="(13) 98888-5678" /></label>
        </div>
        <small className="muted"><BellRing size={13} /> Quando alguém quer fechar ou pede uma pessoa, o bot manda um aviso para esse WhatsApp, com o anúncio, o nome e o link da conversa. Tem que ser outro número, não o do bot.</small>
      </section>
      <section className="gab-cartao">
        <h3>A orientação geral</h3>
        <p className="muted">Vale para todos os anúncios: o tom, o que nunca fazer, quando chamar a equipe. O que o bot sabe de cada oferta fica no próprio anúncio. <code>{'{nome}'}</code> vira o nome de quem atende.</p>
        <label className="gab-so"><span className="gan-rotulo">Orientação <span className="gan-conta">{f.orientacao.length} de 12000</span></span><textarea rows={13} value={f.orientacao} onChange={p('orientacao')} maxLength={12000} data-teste="gab-orientacao" /></label>
      </section>
      <section className="gab-cartao">
        <h3>Ajustes</h3>
        <div className="gab-quatro">
          <label>Qual IA responde<select value={f.provedor} onChange={p('provedor')}><option value="claude">Claude</option><option value="groq">Groq</option></select></label>
          <label>Modelo (opcional)<input type="text" value={f.modelo} onChange={p('modelo')} placeholder="o padrão" /></label>
          <label>Silêncio depois da equipe (min)<input type="number" min={5} max={1440} value={f.silencio_min} onChange={p('silencio_min')} /></label>
          <label>Teto de respostas por dia<input type="number" min={5} max={200} value={f.teto_dia} onChange={p('teto_dia')} /></label>
        </div>
        {semChave && <div className="alert alert-warning">A chave dessa IA não está configurada nesta instalação. Sem ela o bot responde só "uma pessoa da equipe continua a conversa" e avisa a equipe.</div>}
        <small className="muted">Quando alguém da equipe responde, o bot fica quieto naquela conversa pelo tempo do silêncio. O teto é por conversa, para ninguém ficar em laço com o bot.</small>
      </section>
      <div className="gab-salvar"><button type="submit" className="btn btn-primary" disabled={indo} data-teste="gab-salvar">{indo ? 'Salvando…' : 'Salvar'}</button>{salvo && <span className="gab-ok">Salvo</span>}</div>
    </form>
  )
}

// ---- testar: conversar com o bot como se fosse a cliente, sem mandar nada a ninguém ---------------------------------
function Testar({ anuncios, nomeDoBot }) {
  const [anuncio, setAnuncio] = useState(anuncios[0]?.id ?? '')
  const [msgs, setMsgs] = useState([])
  const [texto, setTexto] = useState('')
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const fim = useRef(null)
  useEffect(() => { fim.current?.scrollIntoView({ block: 'nearest' }) }, [msgs, indo])
  const recomecar = useCallback(async () => { setMsgs([]); setErro(''); try { await pede('reiniciar') } catch { /* sem conversa de teste: tudo bem */ } }, [])
  useEffect(() => { recomecar() }, [anuncio, recomecar])

  async function mandar(e) {
    e.preventDefault()
    const t = texto.trim(); if (!t || indo) return
    setTexto(''); setErro(''); setMsgs((m) => [...m, { de: 'cliente', texto: t }]); setIndo(true)
    try {
      const r = await pede('simular', { texto: t, anuncio: anuncio || null })
      setMsgs((m) => [...m, ...(r.bolhas ?? []).map((b) => ({ de: 'bot', texto: b })), ...(r.aviso ? [{ de: 'aviso', texto: r.aviso }] : []), ...(!(r.bolhas ?? []).length ? [{ de: 'nota', texto: r.erro || `O bot não respondeu (${r.acao}).` }] : []),
        // 5.137.1: a IA falhou e o bot deu a resposta de reserva: o teste diz o motivo, para dar para consertar
        ...(r.acao === 'reserva' && r.erro ? [{ de: 'nota', texto: erroDaIa(r.erro) }] : [])])
    } catch (x) { setErro(x.message) }
    setIndo(false)
  }
  return (
    <section className="gab-cartao gab-teste" data-teste="gab-testar">
      <div className="gab-teste-topo">
        <label>De qual anúncio a pessoa veio
          <select value={anuncio} onChange={(e) => setAnuncio(e.target.value)} data-teste="gab-teste-anuncio">
            {anuncios.map((a) => <option key={a.id} value={a.id}>{a.titulo} · {a.anunciante}</option>)}
            <option value="">Sem dizer de qual anúncio veio</option>
          </select>
        </label>
        <button type="button" className="btn btn-ghost btn-mini" onClick={recomecar}><RefreshCw size={14} /> Recomeçar</button>
      </div>
      <div className="gab-chat" aria-live="polite">
        {msgs.length === 0 && <p className="gab-chat-vazio">Escreva como se fosse a cliente. Nada sai para o WhatsApp de ninguém: é só para ver como {nomeDoBot} responde com o que está escrito no anúncio.</p>}
        {msgs.map((m, i) => <Bolha key={i} m={m} />)}
        {indo && <div className="gab-bolha bot digitando"><span>escrevendo…</span></div>}
        <i ref={fim} />
      </div>
      {erro && <div className="alert alert-error">{erro}</div>}
      <form className="gab-escrever" onSubmit={mandar}>
        <input type="text" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Escreva como a cliente…" aria-label="Mensagem de teste" data-teste="gab-teste-texto" />
        <button type="submit" className="btn btn-primary" disabled={indo || !texto.trim()} aria-label="Enviar"><Send size={16} /></button>
      </form>
    </section>
  )
}

function Bolha({ m }) {
  if (m.de === 'aviso') return <div className="gab-aviso-previa"><b><BellRing size={13} /> A equipe receberia este aviso</b><pre>{m.texto}</pre></div>
  if (m.de === 'nota') return <div className="gab-nota">{m.texto}</div>
  return <div className={'gab-bolha ' + m.de}>{m.de !== 'cliente' && <small>{QUEM_FALA[m.de]}</small>}<span>{m.texto}</span>{m.em && <time>{horaCurta(m.em)}</time>}</div>
}

// ---- as conversas de verdade ---------------------------------------------------------------------------------------
function Conversas({ lista, nomeDoBot, aoMudar }) {
  const { confirmar, avisar } = useDialogo()
  const [aberta, setAberta] = useState(lista[0]?.id ?? null)
  const [c, setC] = useState(null)
  const [texto, setTexto] = useState('')
  const [indo, setIndo] = useState(false)
  const fim = useRef(null)
  const abrir = useCallback(async (id) => {
    if (!id) return setC(null)
    const { data } = await supabase.rpc('plataforma_anuncios_bot_conversa', { id_: id })
    setC(data ?? null)
  }, [])
  useEffect(() => { abrir(aberta) }, [aberta, abrir])
  useEffect(() => { fim.current?.scrollIntoView({ block: 'nearest' }) }, [c])

  async function responder(e) {
    e.preventDefault()
    const t = texto.trim(); if (!t || indo || !c) return
    setIndo(true)
    try { await pede('enviar', { conversa: c.id, texto: t }); setTexto(''); await abrir(c.id); aoMudar() } catch (x) { avisar({ titulo: 'A mensagem não saiu', texto: x.message }) }
    setIndo(false)
  }
  async function pausar(pausada) {
    await supabase.rpc('plataforma_anuncios_bot_pausar', { id_: c.id, pausada_: pausada }); await abrir(c.id); aoMudar()
  }
  async function apagar() {
    if (!(await confirmar({ titulo: 'Apagar esta conversa?', texto: 'As mensagens somem daqui e não voltam. No WhatsApp do chip a conversa continua.', ok: 'Apagar' }))) return
    await supabase.rpc('plataforma_anuncios_bot_apagar', { id_: c.id }); setAberta(null); setC(null); aoMudar()
  }

  if (lista.length === 0) return <div className="gan-vazio"><MessagesSquare size={28} /><strong>Nenhuma conversa ainda</strong><span>Quando alguém tocar num anúncio que chama o bot e mandar a mensagem, a conversa aparece aqui.</span></div>
  const parado = c && (c.pausada || c.com_a_equipe)
  return (
    <div className="gab-conversas" data-teste="gab-conversas">
      <ul className="gab-lista">
        {lista.map((x) => { const [r, tom] = situacaoDaConversa(x); return (
          <li key={x.id}><button type="button" className={aberta === x.id ? 'ativo' : ''} onClick={() => setAberta(x.id)} data-teste="gab-conversa">
            <span className="gab-lista-topo"><strong>{x.nome || telefoneBonito(x.telefone)}</strong><time>{haQuanto(x.ultima_em)}</time></span>
            <span className="gab-lista-anuncio"><Megaphone size={12} /> {x.anuncio || 'Anúncio não identificado'}</span>
            <span className="gab-lista-ultima">{x.ultima_de === 'cliente' ? '' : `${QUEM_FALA[x.ultima_de]}: `}{x.ultima_texto}</span>
            <Pilula tom={tom}>{r}</Pilula>
          </button></li>
        ) })}
      </ul>
      <div className="gab-fio">
        {!c ? <p className="gab-chat-vazio">Escolha uma conversa.</p> : <>
          <div className="gab-fio-topo">
            <div><strong>{c.nome || 'Sem nome'}</strong><small>{telefoneBonito(c.telefone)} · {c.anuncio ? `${c.anuncio} (${c.anunciante})` : 'anúncio não identificado'}</small></div>
            <div className="gab-botoes">
              {parado ? <button type="button" className="btn btn-ghost btn-mini" onClick={() => pausar(false)} data-teste="gab-devolver"><Play size={14} /> Devolver ao bot</button>
                : <button type="button" className="btn btn-ghost btn-mini" onClick={() => pausar(true)} data-teste="gab-pausar"><Pause size={14} /> Pausar o bot</button>}
              <button type="button" className="btn btn-ghost btn-mini" onClick={apagar}><Trash2 size={14} /> Apagar</button>
            </div>
          </div>
          <div className="gab-chat">{c.mensagens.map((m) => <Bolha key={m.id} m={m} />)}<i ref={fim} /></div>
          <form className="gab-escrever" onSubmit={responder}>
            <input type="text" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Responder pelo número do bot…" aria-label="Responder" data-teste="gab-responder" />
            <button type="submit" className="btn btn-primary" disabled={indo || !texto.trim()} aria-label="Enviar"><Send size={16} /></button>
          </form>
          <small className="muted gab-fio-nota">{parado ? `O bot (${nomeDoBot}) está em silêncio nesta conversa. Toque em "Devolver ao bot" para ele voltar a responder.` : `Quando você responde, o bot (${nomeDoBot}) fica em silêncio nesta conversa por um tempo. Dá para devolver a conversa a ele depois.`}</small>
        </>}
      </div>
    </div>
  )
}
