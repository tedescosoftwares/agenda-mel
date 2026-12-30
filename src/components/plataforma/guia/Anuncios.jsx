import { useCallback, useEffect, useMemo, useState } from 'react'
import { Megaphone, Plus, Pencil, Pause, Play, Trash2, ImagePlus, MapPin, CalendarDays, Link2, LayoutList, Eye, Bot, MessagesSquare } from 'lucide-react'
import Portal from '../../Portal'
import { supabase } from '../../../lib/supabase'
import { useDialogo } from '../../../context/DialogoContext'
import { Pilula } from '../Pecas'
import { CartaoAnuncio, TiraAnuncio } from '../../guia/Publicidade'
import { AvisoAnuncio } from '../../guia/AvisoAnuncio'
import BotDosAnuncios from './BotDosAnuncios'
import { fraseSugerida, telefoneBonito, CONTEXTO_LONGO } from '../../../lib/anunciosBot'
import { POSICOES, LIMITES, situacaoDoAnuncio, taxaDeClique, enderecoCurto, CHAVE_AVISOS, lerAvisos, REPETIR, SEGUNDOS_DO_AVISO } from '../../../lib/guiaAnuncios'
import { GUIA_CATEGORIAS } from '../../../lib/guia'
import { carregarCidades } from '../../../lib/guiaPublico'
import '../../../guia.css'
import '../../../guia-abordagem.css'
import '../../../guia-anuncios.css'

const SEM_BANCO = 'Não deu certo. Se a migração 444 ainda não foi aplicada, rode a opção B.'
const dia = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR') : '')
const n = (v) => Number(v ?? 0).toLocaleString('pt-BR')
const hojeISO = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10) }
const NOVO = { id: null, anunciante: '', titulo: '', texto: '', imagem: '', link: 'https://', botao: 'Saiba mais', bot_ligado: false, bot_frase: '', bot_contexto: '', cidades: null, categorias: null, posicoes: ['lista', 'salao'], inicio: '', fim: '', ativo: true }

// Plataforma › Guia › Publicidade (5.133.0, migração 444): os anúncios que aparecem nas páginas do guia.
// A lista mostra o que está no ar, o que vem e o que já passou, com quantas pessoas viram e clicaram.
export default function Anuncios() {
  const { confirmar, avisar } = useDialogo()
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [edita, setEdita] = useState(null)
  const [cidades, setCidades] = useState([])
  const [avisos, setAvisos] = useState(null)   // 5.134.0: as chaves dos avisos em tela cheia (config_publica)
  const [parte, setParte] = useState('anuncios')   // 5.135.0: anuncios | bot
  const [botNumero, setBotNumero] = useState(null)
  const [botIa, setBotIa] = useState(null)   // qual IA o bot usa: o aviso de contexto longo só vale para o Groq

  const carregar = useCallback(() => supabase.rpc('plataforma_guia_anuncios').then(({ data, error }) => { setErro(error ? SEM_BANCO : ''); setLista(error ? [] : data ?? []) }, () => { setErro(SEM_BANCO); setLista([]) }), [])
  useEffect(() => { carregar(); carregarCidades().then((c) => setCidades(c ?? []), () => {}) }, [carregar])
  useEffect(() => { if (parte === 'anuncios') supabase.rpc('plataforma_anuncios_bot').then(({ data }) => { setBotNumero(data?.config?.numero ?? null); setBotIa(data?.config?.provedor ?? null) }, () => {}) }, [parte, edita])
  useEffect(() => { supabase.rpc('config_publica').then(({ data, error }) => setAvisos(error ? null : lerAvisos(data?.[CHAVE_AVISOS])), () => setAvisos(null)) }, [])
  const mudarRepetir = (repetir) => mudarOpcao('repetir', repetir)
  // 5.138.0: as escolhas dos avisos (de quanto em quanto aparece, quantos segundos fica na tela)
  async function mudarOpcao(chave, valor) {
    if (valor === avisos[chave]) return
    const novo = { ...avisos, [chave]: valor }
    const { error } = await supabase.rpc('definir_config_publica', { chave_: CHAVE_AVISOS, valor_: JSON.stringify(novo) })
    if (error) return avisar({ titulo: 'Não deu certo', texto: 'Não foi possível salvar. Tente de novo.' })
    setAvisos(novo)
  }
  async function mudarAviso(qual) {
    const novo = { ...avisos, [qual]: !avisos[qual] }
    const TEXTO = { contato: ['Mostrar o anúncio antes de a pessoa chamar o salão?', 'Na página do salão, o primeiro toque em WhatsApp, Ligar, Como chegar, Instagram ou site abre o anúncio em tela cheia, com uma contagem de ' + avisos.segundos + ' segundos. No fim da contagem a pessoa é levada sozinha ao contato do salão; quem não quer esperar toca em "Ir agora". Enquanto isso estiver ligado e houver anúncio no ar, o convite do Instagram não aparece nesse momento. É um passo a mais entre a cliente e o salão: vale acompanhar os contatos em Desempenho.'],
      saida: ['Mostrar o anúncio quando a pessoa vai sair?', 'Na página do salão, quando o mouse sobe para fechar a aba, o anúncio aparece em tela cheia. Só no computador: o celular não avisa que a pessoa vai sair. Enquanto isso estiver ligado e houver anúncio no ar, o convite do Instagram não aparece na saída.'] }
    if (novo[qual] && !(await confirmar({ titulo: TEXTO[qual][0], texto: TEXTO[qual][1], ok: 'Ligar' }))) return
    const { error } = await supabase.rpc('definir_config_publica', { chave_: CHAVE_AVISOS, valor_: JSON.stringify(novo) })
    if (error) return avisar({ titulo: 'Não deu certo', texto: 'Não foi possível salvar. Tente de novo.' })
    setAvisos(novo)
  }

  const nomeDaCidade = useMemo(() => Object.fromEntries(cidades.map((c) => [c.cidade_slug, c.cidade])), [cidades])
  const noAr = (lista ?? []).filter((a) => a.situacao === 'no_ar')
  const soma = (k) => (lista ?? []).reduce((t, a) => t + Number(a[k] ?? 0), 0)
  const onde = (a) => `${a.cidades?.length ? a.cidades.map((c) => nomeDaCidade[c] ?? c).join(', ') : 'Todas as cidades'} · ${a.categorias?.length ? a.categorias.map((c) => GUIA_CATEGORIAS.find((k) => k.slug === c)?.rotulo ?? c).join(', ') : 'todas as categorias'}`
  const lugares = (a) => POSICOES.filter(([k]) => a.posicoes?.includes(k)).map(([, r]) => r.toLowerCase()).join(' e ')

  async function ligar(a) {
    const liga = !a.ativo
    if (!liga && !(await confirmar({ titulo: 'Pausar este anúncio?', texto: 'Ele sai das páginas do guia agora. Os números ficam guardados e dá para retomar depois.', ok: 'Pausar' }))) return
    const { data, error } = await supabase.rpc('plataforma_guia_anuncio_ligar', { id_: a.id, ligado: liga })
    if (error || !data?.ok) return avisar({ titulo: 'Não deu certo', texto: SEM_BANCO })
    carregar()
  }
  async function apagar(a) {
    if (!(await confirmar({ titulo: 'Apagar este anúncio?', texto: `"${a.titulo}" some das páginas e os números dele (${n(a.vistas)} pessoas viram, ${n(a.cliques)} clicaram) são apagados junto. Se for só para tirar do ar, prefira pausar.`, ok: 'Apagar', perigo: true }))) return
    const { data, error } = await supabase.rpc('plataforma_guia_anuncio_apagar', { id_: a.id })
    if (error || !data?.ok) return avisar({ titulo: 'Não deu certo', texto: SEM_BANCO })
    carregar()
  }

  const abas = (
    <div className="pa-seg gan-partes" role="tablist" aria-label="Publicidade">
      <button type="button" role="tab" aria-selected={parte === 'anuncios'} className={parte === 'anuncios' ? 'ativo' : ''} onClick={() => setParte('anuncios')} data-teste="gan-parte-anuncios"><Megaphone size={15} /> Anúncios</button>
      <button type="button" role="tab" aria-selected={parte === 'bot'} className={parte === 'bot' ? 'ativo' : ''} onClick={() => setParte('bot')} data-teste="gan-parte-bot"><Bot size={15} /> Bot do WhatsApp</button>
    </div>
  )
  if (parte === 'bot') return <div className="gan">{abas}<BotDosAnuncios /></div>
  return (
    <div className="gan">
      {abas}
      <div className="gan-topo">
        <div><h2>Publicidade no guia</h2><p className="muted">Os anúncios aparecem nas páginas do guia de salões, sempre com a palavra "Publicidade" e o nome de quem anuncia. Você escolhe a cidade, a categoria, o lugar na página e o período.</p></div>
        <button type="button" className="btn btn-primary" onClick={() => setEdita({ ...NOVO, inicio: hojeISO() })} data-teste="gan-novo"><Plus size={16} /> Novo anúncio</button>
      </div>
      {erro && <div className="alert alert-error">{erro}</div>}

      <div className="gan-numeros">
        <div><small>No ar agora</small><strong>{lista ? noAr.length : '…'}</strong></div>
        <div><small>Pessoas que viram, nos últimos 7 dias</small><strong>{lista ? n(soma('vistas_7')) : '…'}</strong></div>
        <div><small>Cliques nos últimos 7 dias</small><strong>{lista ? n(soma('cliques_7')) : '…'}</strong></div>
        <div><small>Taxa de clique em 7 dias</small><strong>{lista ? taxaDeClique(soma('vistas_7'), soma('cliques_7')) : '…'}</strong></div>
      </div>

      {avisos && <section className="gan-avisos" data-teste="gan-avisos">
        <h3>Avisos em tela cheia, na página do salão</h3>
        <p className="muted">O anúncio da vez aparece grande, com foto, título e botão. Vale para os anúncios marcados para a página do salão. Os dois começam desligados.</p>
        <ul>
          <li><div><strong>Antes de chamar o salão</strong><small>No toque em WhatsApp, Ligar, Como chegar, Instagram ou site. O anúncio fica {avisos.segundos} segundos na tela e depois a pessoa é levada sozinha ao contato do salão. No celular e no computador.</small></div>
            <button type="button" className={'switch' + (avisos.contato ? ' on' : '')} role="switch" aria-checked={avisos.contato} aria-label="Mostrar o anúncio antes de chamar o salão" onClick={() => mudarAviso('contato')} data-teste="gan-aviso-contato" /></li>
          <li><div><strong>Quando a pessoa vai sair</strong><small>Quando o mouse sobe para fechar a aba. Só no computador: o celular não avisa que a pessoa vai sair.</small></div>
            <button type="button" className={'switch' + (avisos.saida ? ' on' : '')} role="switch" aria-checked={avisos.saida} aria-label="Mostrar o anúncio quando a pessoa vai sair" onClick={() => mudarAviso('saida')} data-teste="gan-aviso-saida" /></li>
          <li><div><strong>De quanto em quanto aparece</strong><small>{avisos.repetir === 'sempre' ? 'Em todo toque para chamar o salão. Na saída, uma vez a cada página aberta.' : avisos.repetir === 'salao' ? 'Uma vez em cada página de salão que a pessoa abrir na visita.' : 'Uma vez só enquanto a pessoa estiver com o guia aberto.'}</small></div>
            <div className="gan-repetir" role="group" aria-label="De quanto em quanto o aviso aparece">{REPETIR.map(([r, rotulo]) => <button key={r} type="button" className={'plat-chip' + (avisos.repetir === r ? ' ativo' : '')} aria-pressed={avisos.repetir === r} onClick={() => mudarRepetir(r)} data-teste={'gan-repetir-' + r}>{rotulo}</button>)}</div></li>
          <li><div><strong>Quantos segundos fica na tela</strong><small>No aviso antes de chamar o salão: o tempo da contagem até a pessoa ser levada ao contato. Quem não quer esperar toca em "Ir agora".</small></div>
            <div className="gan-repetir" role="group" aria-label="Quantos segundos o anúncio fica na tela">{SEGUNDOS_DO_AVISO.map((n) => <button key={n} type="button" className={'plat-chip' + (avisos.segundos === n ? ' ativo' : '')} aria-pressed={avisos.segundos === n} onClick={() => mudarOpcao('segundos', n)} data-teste={'gan-segundos-' + n}>{n} s</button>)}</div></li>
        </ul>
        <small className="muted">Com um deles ligado e um anúncio no ar, o convite do Instagram não aparece naquele momento. Sem anúncio no ar, o convite volta sozinho.</small>
      </section>}

      {lista && lista.length === 0 && !erro && <div className="gan-vazio"><Megaphone size={28} /><strong>Nenhum anúncio cadastrado</strong><span>Enquanto não houver anúncio no ar, o espaço não aparece nas páginas: não fica buraco.</span><button type="button" className="btn btn-primary" onClick={() => setEdita({ ...NOVO, inicio: hojeISO() })}><Plus size={16} /> Cadastrar o primeiro</button></div>}

      <ul className="gan-lista">
        {(lista ?? []).map((a) => { const [rot, tom] = situacaoDoAnuncio(a.situacao); return (
          <li key={a.id} className={'gan-item' + (a.situacao === 'no_ar' ? '' : ' fora')} data-teste="gan-item">
            <span className="gan-mini">{a.imagem ? <img src={a.imagem} alt="" loading="lazy" /> : <Megaphone size={22} />}</span>
            <div className="gan-info">
              <div className="gan-linha"><Pilula tom={tom}>{rot}</Pilula><strong>{a.anunciante}</strong></div>
              <h3>{a.titulo}</h3>
              <div className="gan-linha"><CalendarDays size={14} /> {a.situacao === 'agendado' ? `começa em ${dia(a.inicio)}` : `desde ${dia(a.inicio)}`}{a.fim ? ` até ${dia(a.fim)}` : ', sem data para acabar'}</div>
              <div className="gan-linha"><MapPin size={14} /> {onde(a)}</div>
              <div className="gan-linha"><LayoutList size={14} /> {lugares(a)}</div>
              {a.bot_ligado ? <div className="gan-linha gan-linha-bot"><Bot size={14} /> O botão chama o bot do WhatsApp · <MessagesSquare size={13} /> {n(a.conversas)} {Number(a.conversas) === 1 ? 'conversa' : 'conversas'}</div>
                : <div className="gan-linha"><Link2 size={14} /> <a href={a.link} target="_blank" rel="noreferrer">{enderecoCurto(a.link)}</a></div>}
              <div className="gan-contas">
                <div><small>Pessoas que viram</small><strong>{n(a.vistas)}</strong></div>
                <div><small>Clicaram</small><strong>{n(a.cliques)}</strong></div>
                <div><small>Taxa de clique</small><strong>{taxaDeClique(a.vistas, a.cliques)}</strong></div>
                <div><small>Últimos 7 dias</small><strong>{n(a.vistas_7)} / {n(a.cliques_7)}</strong></div>
                {a.avisos != null && <div><small>No aviso em tela cheia</small><strong>{n(a.avisos)} viram · {n(a.cliques_aviso)} clicaram</strong></div>}
                {a.cliques_tira != null && <div><small>Cliques na tira presa</small><strong>{n(a.cliques_tira)}</strong></div>}
              </div>
            </div>
            <div className="gan-acoes">
              <button type="button" className="btn btn-ghost btn-mini" onClick={() => setEdita({ ...a, inicio: String(a.inicio ?? '').slice(0, 10), fim: String(a.fim ?? '').slice(0, 10), imagem: a.imagem || '', texto: a.texto || '', bot_ligado: Boolean(a.bot_ligado), bot_frase: a.bot_frase || '', bot_contexto: a.bot_contexto || '' })}><Pencil size={14} /> Editar</button>
              {a.situacao !== 'encerrado' && <button type="button" className="btn btn-ghost btn-mini" onClick={() => ligar(a)}>{a.ativo ? <><Pause size={14} /> Pausar</> : <><Play size={14} /> Retomar</>}</button>}
              <button type="button" className="btn btn-ghost btn-mini" onClick={() => apagar(a)}><Trash2 size={14} /> Apagar</button>
            </div>
          </li>
        ) })}
      </ul>
      {lista && lista.length > 0 && <p className="gan-nota">"Pessoas que viram" conta cada pessoa uma vez por dia, quando metade do anúncio fica um segundo na tela. Robô não conta, nem quem trabalha na Plataforma. Não guardamos IP nem dado de quem viu.</p>}

      {edita && <Formulario inicial={edita} cidades={cidades} segundos={avisos?.segundos} botNumero={botNumero} botIa={botIa} aoAbrirBot={() => { setEdita(null); setParte('bot') }} onFechar={() => setEdita(null)} onSalvo={() => { setEdita(null); carregar() }} />}
    </div>
  )
}

function Formulario({ inicial, cidades, segundos, botNumero, botIa, aoAbrirBot, onFechar, onSalvo }) {
  const [f, setF] = useState(inicial)
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const [enviando, setEnviando] = useState(false)
  const [previa, setPrevia] = useState('lista')
  const p = (campo) => (e) => setF((x) => ({ ...x, [campo]: e.target.value }))
  const alterna = (campo, valor) => setF((x) => { const atual = new Set(x[campo] ?? []); if (atual.has(valor)) atual.delete(valor); else atual.add(valor); return { ...x, [campo]: [...atual] } })

  async function enviarImagem(e) {
    const arq = e.target.files?.[0]; e.target.value = ''
    if (!arq) return
    if (!/^image\/(jpeg|png|webp)$/.test(arq.type)) return setErro('Use uma imagem JPG, PNG ou WebP.')
    if (arq.size > 5 * 1024 * 1024) return setErro('A imagem passa de 5 MB. Diminua e tente de novo.')
    setErro(''); setEnviando(true)
    try {
      const caminho = `anuncios/${crypto.randomUUID()}.${arq.type === 'image/png' ? 'png' : arq.type === 'image/webp' ? 'webp' : 'jpg'}`
      const { error } = await supabase.storage.from('guia').upload(caminho, arq, { contentType: arq.type, cacheControl: '31536000', upsert: false })
      if (error) throw error
      setF((x) => ({ ...x, imagem: supabase.storage.from('guia').getPublicUrl(caminho).data.publicUrl }))
    } catch { setErro('Não deu para enviar a imagem. Tente de novo.') }
    setEnviando(false)
  }
  async function salvar(e) {
    e.preventDefault(); setErro(''); setIndo(true)
    const dados = { anunciante: f.anunciante, titulo: f.titulo, texto: f.texto, imagem: f.imagem, link: f.bot_ligado ? '' : f.link, botao: f.botao, bot_ligado: Boolean(f.bot_ligado), bot_frase: f.bot_ligado ? f.bot_frase : '', bot_contexto: f.bot_contexto ?? '', cidades: f.cidades ?? [], categorias: f.categorias ?? [], posicoes: f.posicoes, inicio: f.inicio, fim: f.fim, ativo: f.ativo }
    const { data, error } = await supabase.rpc('plataforma_guia_anuncio_salvar', { id_: f.id, dados })
    setIndo(false)
    if (error) return setErro(SEM_BANCO)
    if (!data?.ok) return setErro(data?.motivo || 'Não foi possível salvar.')
    onSalvo()
  }
  // 5.135.0: para onde o botão leva. Ao escolher o bot, a frase já vem sugerida pelo título e o botão vira "Chamar no WhatsApp"
  const comBot = (liga) => setF((x) => ({ ...x, bot_ligado: liga, ...(liga ? { bot_frase: x.bot_frase || fraseSugerida(x.titulo), botao: !x.botao || x.botao === 'Saiba mais' ? 'Chamar no WhatsApp' : x.botao } : { botao: x.botao === 'Chamar no WhatsApp' ? 'Saiba mais' : x.botao }) }))
  const conta = (campo) => <span className="gan-conta">{String(f[campo] ?? '').length} de {LIMITES[campo]}</span>

  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <form className="modal-caixa plat-modal gan-form" onClick={(e) => e.stopPropagation()} onSubmit={salvar} role="dialog" aria-modal="true" aria-label={f.id ? 'Editar anúncio' : 'Novo anúncio'}>
        <div className="gan-campos">
          <h3>{f.id ? 'Editar anúncio' : 'Novo anúncio'}</h3>
          <label><span className="gan-rotulo">Quem anuncia {conta('anunciante')}</span><input type="text" value={f.anunciante} onChange={p('anunciante')} maxLength={LIMITES.anunciante} placeholder="Nome da marca ou da loja" autoFocus data-teste="gan-anunciante" /></label>
          <label><span className="gan-rotulo">Título {conta('titulo')}</span><input type="text" value={f.titulo} onChange={p('titulo')} maxLength={LIMITES.titulo} placeholder="O que a pessoa lê primeiro" data-teste="gan-titulo" /></label>
          <label><span className="gan-rotulo">Texto (opcional) {conta('texto')}</span><textarea value={f.texto} onChange={p('texto')} maxLength={LIMITES.texto} placeholder="Uma ou duas frases" data-teste="gan-texto" /></label>
          <div className="gan-grupo">Para onde o botão leva
            <div className="gan-destino" role="radiogroup" aria-label="Para onde o botão leva">
              <button type="button" role="radio" aria-checked={!f.bot_ligado} className={f.bot_ligado ? '' : 'ativo'} onClick={() => comBot(false)} data-teste="gan-destino-link"><Link2 size={17} /><span><b>Um link</b><small>O site, a loja ou o WhatsApp do próprio anunciante.</small></span></button>
              <button type="button" role="radio" aria-checked={Boolean(f.bot_ligado)} className={f.bot_ligado ? 'ativo' : ''} onClick={() => comBot(true)} data-teste="gan-destino-bot"><Bot size={17} /><span><b>Bot do WhatsApp</b><small>O nosso bot atende, com o que você escrever aqui.</small></span></button>
            </div>
          </div>
          {f.bot_ligado ? <div className="gan-bot" data-teste="gan-bot">
            {botNumero ? <small className="gan-bot-numero"><Bot size={13} /> Abre o WhatsApp do bot, {telefoneBonito(botNumero)}.</small>
              : <div className="alert alert-warning">O bot ainda não tem número. <button type="button" className="gab-link" onClick={aoAbrirBot}>Cadastrar o número</button> antes de salvar este anúncio.</div>}
            <label><span className="gan-rotulo">Mensagem que já vai pronta no WhatsApp {conta('bot_frase')}</span><input type="text" value={f.bot_frase ?? ''} onChange={p('bot_frase')} maxLength={LIMITES.bot_frase} data-teste="gan-bot-frase" /></label>
            <small className="gan-bot-dica">É por essa frase que o bot sabe de qual anúncio a pessoa veio. Deixe diferente em cada anúncio.</small>
            <label><span className="gan-rotulo">O que o bot precisa saber desta oferta {conta('bot_contexto')}</span><textarea rows={12} value={f.bot_contexto ?? ''} onChange={p('bot_contexto')} maxLength={LIMITES.bot_contexto} placeholder={'Escreva como se explicasse a uma atendente nova:\n- o que é a oferta e para quem é\n- preço, formas de pagamento e prazo\n- como comprar ou reservar\n- endereço, horário e região de entrega\n- o que ela não pode prometer\n- quando chamar uma pessoa da equipe'} data-teste="gan-bot-contexto" /></label>
            <small className="gan-bot-dica">O bot responde só com o que estiver escrito aqui. O que faltar, ele passa para a equipe.</small>
            {botIa === 'groq' && String(f.bot_contexto ?? '').length > CONTEXTO_LONGO && <div className="alert alert-warning gan-bot-longo" data-teste="gan-bot-longo">Contexto longo. O texto inteiro vai para a IA a cada mensagem: com o Groq no plano gratuito, mensagens desse tamanho costumam ser recusadas. Faça um teste em Bot do WhatsApp › Testar; se o bot responder só "uma pessoa da equipe continua", troque a IA para Claude em "Como ela atende".</div>}
            <label><span className="gan-rotulo">Texto do botão {conta('botao')}</span><input type="text" value={f.botao} onChange={p('botao')} maxLength={LIMITES.botao} /></label>
          </div> : <div className="gan-duas">
            <label>Link do anunciante<input type="url" value={f.link} onChange={p('link')} placeholder="https://" data-teste="gan-link" /></label>
            <label><span className="gan-rotulo">Texto do botão {conta('botao')}</span><input type="text" value={f.botao} onChange={p('botao')} maxLength={LIMITES.botao} /></label>
          </div>}
          <div className="gan-grupo">Imagem (opcional)<small>JPG, PNG ou WebP, até 5 MB. No celular ela aparece pequena e inteira, sem corte. No computador, o alto da página do salão corta num quadrado: deixe o assunto no centro.</small>
            <div className="gan-arquivo">
              <span className="gan-mini">{f.imagem ? <img src={f.imagem} alt="" /> : <ImagePlus size={22} />}</span>
              <label className="btn btn-ghost btn-mini">{enviando ? 'Enviando…' : f.imagem ? 'Trocar imagem' : 'Escolher imagem'}<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={enviarImagem} disabled={enviando} /></label>
              {f.imagem && <button type="button" className="plat-link" onClick={() => setF((x) => ({ ...x, imagem: '' }))}>Tirar</button>}
            </div>
          </div>
          <div className="gan-grupo">Onde na página
            <div className="gan-posicoes">{POSICOES.map(([k, r, d]) => <label key={k}><input type="checkbox" checked={f.posicoes.includes(k)} onChange={() => alterna('posicoes', k)} /><span>{r}<small>{d}</small></span></label>)}</div>
          </div>
          <div className="gan-grupo">Cidades<small>Sem nenhuma marcada, aparece em todas.</small>
            <div className="gan-marcas">{cidades.length === 0 ? <small>As cidades do guia não carregaram.</small> : cidades.map((c) => <label key={c.cidade_slug}><input type="checkbox" checked={(f.cidades ?? []).includes(c.cidade_slug)} onChange={() => alterna('cidades', c.cidade_slug)} />{c.cidade}</label>)}</div>
          </div>
          <div className="gan-grupo">Categorias<small>Sem nenhuma marcada, aparece em todas. Marcando uma, o anúncio só entra nas páginas dela e nas dos salões dela.</small>
            <div className="gan-marcas">{GUIA_CATEGORIAS.map((c) => <label key={c.slug}><input type="checkbox" checked={(f.categorias ?? []).includes(c.slug)} onChange={() => alterna('categorias', c.slug)} />{c.rotulo}</label>)}</div>
          </div>
          <div className="gan-duas">
            <label>Começa em<input type="date" value={f.inicio} onChange={p('inicio')} /></label>
            <label>Termina em (opcional)<input type="date" value={f.fim} onChange={p('fim')} min={f.inicio || undefined} /></label>
          </div>
          {erro && <div className="alert alert-error">{erro}</div>}
          <div className="gan-acoes-form"><button type="button" className="btn btn-ghost" onClick={onFechar}>Voltar</button><button className="btn btn-primary" disabled={indo || enviando || !f.posicoes.length} data-teste="gan-salvar">{indo ? 'Salvando…' : f.id ? 'Salvar' : 'Cadastrar anúncio'}</button></div>
        </div>
        <div className="gan-previa">
          <h4><Eye size={14} /> Como vai aparecer</h4>
          <div className="plat-chips">{[['lista', 'No meio da lista'], ['salao', 'No alto da página'], ['celular', 'No celular'], ['tira', 'Presa na rolagem'], ['aviso', 'Aviso em tela cheia']].map(([k, r]) => <button type="button" key={k} className={'plat-chip' + (previa === k ? ' ativo' : '')} onClick={() => setPrevia(k)}>{r}</button>)}</div>
          <div className={'gan-previa-fundo' + (previa === 'celular' ? ' celular' : previa === 'tira' ? ' tira' : previa === 'aviso' ? ' aviso' : '')}>{previa === 'aviso' ? <AvisoAnuncio anuncio={f} destino={{ tipo: 'whatsapp', href: '#' }} salao="Studio Lírio" previa segundos={segundos} /> : previa === 'tira' ? <TiraAnuncio anuncio={f} previa /> : <CartaoAnuncio anuncio={f} formato={previa === 'celular' ? 'mini' : previa === 'salao' ? 'compacto' : 'faixa'} previa />}</div>
          <p className="gan-nota">{previa === 'tira' ? 'No celular, quando o anúncio do alto sai da tela, esta tira fica presa enquanto a pessoa rola a página. ' : previa === 'aviso' ? 'Aparece na página do salão, se o aviso estiver ligado na lista de anúncios. ' : ''}O link abre em outra aba e vai marcado como patrocinado para o Google. A palavra "Publicidade" não sai.</p>
        </div>
      </form>
    </div></Portal>
  )
}
