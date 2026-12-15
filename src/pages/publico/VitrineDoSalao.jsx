import { useEffect, useState } from 'react'
import { CalendarCheck, BellRing, RefreshCw, Compass, X, LogIn, CalendarHeart, Moon, Sun, MapPin, Star, ArrowRight, MailOpen } from 'lucide-react'
import PaginaSalao from '../../components/salao/PaginaSalao'
import BotaoGoogle, { OuLinha } from '../../components/BotaoGoogle'
import EntrarPeloCodigo, { ConviteDoQr } from '../../components/EntrarPeloCodigo'
import { MarcaIcon } from '../../components/icons'
import { supabase, isDemo } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useCategorias } from '../../lib/categorias'
import { guardarConvite } from '../../lib/convite'
import { iniciais } from '../../lib/booking'
import { urlDoAmbiente, urlDoEndereco } from '../../lib/ambiente'
import { chamar } from '../../lib/pagamento'
import { useConfig } from '../../lib/config'
import { formatarFone, foneValido } from '../../lib/fone'
import { lerTema, aplicarTema, trocarTema, ouvirTema } from '../../lib/tema'

// A página pública do salão (3.79), no endereço próprio dele (nome.mimo.com.vc): quem visita vê a página inteira,
// sem conta. Marcar um serviço, falar com o salão ou tocar numa promoção pedem a conta: abre a folha "entre para
// marcar", que leva ao cadastro (ou ao login, ou ao Google) com o código do salão (ela já nasce na agenda dele) e
// com ?depois= (o que ela escolheu); depois de entrar, a Home da cliente segue para lá. Já logada como cliente,
// entra na agenda do salão (se ainda não está) e segue direto para o fluxo de marcar de sempre.
// 4.11: com r.profissional_id a mesma página abre como a página DELA (foco), sempre dentro do salão.
// a preferida de quem ainda não tem conta: fica neste aparelho, por salão
const chavePref = (salao) => `mimo-preferida:${salao}`
function lerPreferida(salao) { try { return localStorage.getItem(chavePref(salao)) || null } catch { return null } }
function guardarPreferida(salao, id) { try { if (id) localStorage.setItem(chavePref(salao), id); else localStorage.removeItem(chavePref(salao)) } catch { /* sem storage: vale só nesta visita */ } }

// 4.69: quem leu o QR do salão está lá dentro. A marca ?via=qr (posta pelo QR de Link e QR) vale enquanto a aba
// estiver aberta, mesmo que ela navegue pela página.
// (a chave que segurou a entrada até as telas serem aprovadas; false faz o QR abrir igual ao link comum)
const ENTRADA_PELO_QR = true
// 4.76: a apresentação da MIMO antes do cadastro de quem leu o QR
const QR_APRESENTA_A_MIMO = true
const chaveQr = (salao) => `mimo-via-qr:${salao}`
function veioPeloQr(salao) {
  if (!ENTRADA_PELO_QR) return false
  try {
    if (new URLSearchParams(window.location.search).get('via') === 'qr') { sessionStorage.setItem(chaveQr(salao), '1'); return true }
    return sessionStorage.getItem(chaveQr(salao)) === '1'
  } catch { return false }
}

// 5.85: o link de convite (o que o salão manda para a cliente) abre o mesmo convite do QR, sem ela precisar tocar em
// nada. Vale enquanto a aba estiver aberta. Não é leitura de QR: a origem continua "link" e a faixa "você está no
// salão" não aparece. O link da página (bio do Instagram) segue abrindo só a página.
const chaveConvite = (salao) => `mimo-via-convite:${salao}`
function veioPorConvite(salao, peloEndereco) {
  try {
    if (peloEndereco || new URLSearchParams(window.location.search).get('via') === 'convite') { sessionStorage.setItem(chaveConvite(salao), '1'); return true }
    return sessionStorage.getItem(chaveConvite(salao)) === '1'
  } catch { return Boolean(peloEndereco) }
}

export default function VitrineDoSalao({ r, convite = false }) {
  const { user, role, vinculos, recarregarVinculos, profile } = useAuth()
  const cats = useCategorias()
  const salaoId = r.salao?.id ?? r.id
  const codigo = r.codigo
  // (quem toca o próprio negócio não tem "salão" acima dela: a página é a do negócio)
  const foco = r.tipo === 'profissional' && r.salao?.tipo !== 'autonoma' ? r.profissional_id : null
  const sub = r.subdominio ?? r.salao?.subdominio ?? null
  const [pg, setPg] = useState(undefined)
  const [folha, setFolha] = useState(null)   // { alvo, destino }
  const [viaQr] = useState(() => veioPeloQr(salaoId))
  const [viaConvite] = useState(() => veioPorConvite(salaoId, convite))
  const jeito = viaQr ? 'qr' : 'link'
  // 4.49: a preferida também aqui. Com conta, grava na hora; sem conta, fica neste aparelho e segue junto quando ela
  // se identifica para marcar (o /visita grava no cadastro dela).
  const [prefLocal, setPrefLocal] = useState(() => lerPreferida(salaoId) ?? undefined) // undefined: não mexeu aqui; null: tirou
  const [indo, setIndo] = useState(false)
  // 4.25: claro ou escuro, no botão da lua; vale enquanto a página está aberta (mesma escolha guardada do painel)
  const [tema, setTema] = useState(lerTema)
  useEffect(() => {
    aplicarTema(lerTema())
    const parar = ouvirTema(setTema)
    return () => { parar(); aplicarTema('claro') }
  }, [])

  useEffect(() => {
    let vivo = true
    supabase.rpc('pagina_do_salao', { salao: salaoId }).then(({ data }) => { if (vivo) setPg(data ?? null) }, () => { if (vivo) setPg(null) })
    return () => { vivo = false }
  }, [salaoId])
  useEffect(() => { if (codigo) guardarConvite(codigo) }, [codigo])
  // pelo QR: quem ainda não se identificou neste aparelho recebe o convite de entrada uma vez (dá para fechar e só
  // olhar); quem já tem conta e ainda não é da casa entra na agenda do salão na hora, com a origem "qr"
  const [convidou, setConvidou] = useState(false)
  // 4.69 (migração 290): cada leitura conta uma vez por aba. Quem já é cliente conta na chegada; quem ainda não se
  // identificou conta ao fechar o convite (se ela se identificar, a chegada no app conta como cliente, e não em dobro)
  function contarLeitura() {
    if (!viaQr || !codigo) return
    try { if (sessionStorage.getItem(`mimo-qr-contado:${salaoId}`)) return; sessionStorage.setItem(`mimo-qr-contado:${salaoId}`, '1') } catch { /* conta mesmo assim */ }
    supabase.rpc('visita_qr_registrar', { codigo_: codigo }).then(() => {}, () => {})
  }
  useEffect(() => { if (viaQr && pg?.salao && user && role === 'cliente') contarLeitura() }, [viaQr, pg, user, role]) // eslint-disable-line react-hooks/exhaustive-deps
  // 5.84: o convite do QR não fecha mais, então a leitura de quem não se identifica conta quando ela sai da página
  // (fecha a aba ou vai para outro lugar). Quem segue para o app conta lá, como cliente, e não em dobro.
  useEffect(() => {
    if (!viaQr || user || !codigo || !pg?.salao) return undefined
    const aoSair = () => {
      try {
        if (window.__mimoEntrando || sessionStorage.getItem(`mimo-qr-contado:${salaoId}`)) return
        sessionStorage.setItem(`mimo-qr-contado:${salaoId}`, '1')
      } catch { /* conta mesmo assim */ }
      if (isDemo) return
      const url = import.meta.env.VITE_SUPABASE_URL; const chave = import.meta.env.VITE_SUPABASE_ANON_KEY
      if (!url || !chave) return
      // keepalive: o pedido termina mesmo com a página indo embora
      fetch(`${url}/rest/v1/rpc/visita_qr_registrar`, { method: 'POST', keepalive: true, headers: { apikey: chave, Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ codigo_: codigo }) }).catch(() => {})
    }
    window.addEventListener('pagehide', aoSair)
    return () => window.removeEventListener('pagehide', aoSair)
  }, [viaQr, user, codigo, pg, salaoId])
  useEffect(() => {
    if (!(viaQr || viaConvite) || convidou || !pg?.salao) return
    if (!user) { setConvidou(true); setFolha({ alvo: { presenca: true, convite: !viaQr }, destino: `/cliente/salao/${salaoId}` }); return }
    if (role === 'cliente' && vinculos && codigo && !vinculos.some((v) => v.salao?.id === salaoId)) {
      setConvidou(true)
      supabase.rpc('vincular', { codigo, jeito: viaQr ? 'qr' : 'link' }).then(() => recarregarVinculos?.(), () => {})
    }
  }, [viaQr, viaConvite, convidou, pg, user, role, vinculos, codigo, salaoId, recarregarVinculos])
  useEffect(() => {
    const s = pg?.salao
    if (s) document.title = foco ? `${r.nome}, no ${s.nome} | Agende pela MIMO` : `${s.nome}${s.cidade ? ` · ${s.cidade}` : ''} | Agende pela MIMO`
  }, [pg])

  if (pg === undefined) return <div className="page-center"><p className="muted">Carregando…</p></div>
  if (!pg?.salao) return <div className="page-center"><p className="muted">Não encontramos esse salão.</p></div>
  const s = pg.salao

  const preferida = prefLocal !== undefined ? prefLocal : pg.preferida ?? null
  function escolherPreferida(id) {
    setPrefLocal(id); guardarPreferida(salaoId, id)
    if (user && role === 'cliente') { setPg((x) => ({ ...x, preferida: id })); supabase.rpc('escolher_preferida', { salao: salaoId, prof: id }).then(() => {}, () => {}) }
  }
  // para onde cada ação leva, já dentro do app da cliente
  function destinoDe(alvo) {
    // 4.48: serviço e profissional já decididos (ela tocou no serviço na página da profissional, só uma faz, ou a
    // promoção é de uma só): vai direto escolher o dia. Antes caía na página do serviço e escolhia a profissional de novo.
    const direto = (servico, prof) => `/cliente/agendamento/data?${new URLSearchParams({ prof, servico, firme: '1', de: `salao:${salaoId}` })}`
    if (alvo.servico) {
      const quem = alvo.servico.quem ?? []
      const dela = alvo.prof ?? foco ?? (preferida && quem.some((x) => x.id === preferida) ? preferida : null)
      if (dela && (!quem.length || quem.some((x) => x.id === dela))) return direto(alvo.servico.id, dela)
      if (quem.length === 1) return direto(alvo.servico.id, quem[0].id)
      return `/cliente/servico/${alvo.servico.id}?${new URLSearchParams({ de: `salao:${salaoId}` })}`
    }
    if (alvo.promo?.service_id) return alvo.promo.professional_id ? direto(alvo.promo.service_id, alvo.promo.professional_id) : `/cliente/servico/${alvo.promo.service_id}?${new URLSearchParams({ de: `salao:${salaoId}` })}`
    return `/cliente/salao/${salaoId}`
  }
  async function agir(alvo) {
    if (alvo.promo) supabase.rpc('promocao_clicada', { promo: alvo.promo.id }).then(() => {}, () => {})
    const destino = destinoDe(alvo)
    if (user && role === 'cliente') {
      setIndo(true)
      try {
        const ja = (vinculos ?? []).some((v) => v.salao?.id === salaoId)
        if (!ja && codigo) { await supabase.rpc('vincular', { codigo, jeito }); await recarregarVinculos?.() }
        if (prefLocal && prefLocal !== pg?.preferida) await supabase.rpc('escolher_preferida', { salao: salaoId, prof: prefLocal })
      } catch { /* sem vínculo, o app pede o código */ }
      window.location.href = urlDoAmbiente('cliente', destino)
      return
    }
    setFolha({ alvo, destino })
  }

  const conta = user && role === 'cliente'
  return (
    <div className="salp-wrap">
      <header className="salp-topo">
        <a className="salp-marca" href={urlDoAmbiente('cliente', '/')} aria-label="MIMO"><MarcaIcon width={20} height={18} id="salp" /> mimo</a>
        <span className="salp-topo-dir">
          <button type="button" className="salp-tema" onClick={trocarTema} aria-label={tema === 'escuro' ? 'Usar tema claro' : 'Usar tema escuro'} title={tema === 'escuro' ? 'Tema claro' : 'Tema escuro'}>{tema === 'escuro' ? <Sun size={17} /> : <Moon size={17} />}</button>
          {conta
            ? <a className="salp-entrar logada" href={urlDoAmbiente('cliente', '/cliente/home')}><CalendarHeart size={15} /> Minha agenda</a>
            : <a className="salp-entrar" href={urlDoAmbiente('cliente', `/login?convite=${codigo}&depois=${encodeURIComponent(`/cliente/salao/${salaoId}`)}`)}>Entrar</a>}
        </span>
      </header>
      {viaQr && (
        <div className="salp-presenca" role="status" data-teste="salp-presenca">
          <span className="salp-presenca-pino" aria-hidden="true"><MapPin size={18} /></span>
          <span>
            <strong>{conta && profile?.full_name ? `${profile.full_name.split(' ')[0]}, você está no ${s.nome}` : `Você está no ${s.nome}`}</strong>
            <small>Este é o espaço do salão na MIMO. Veja os serviços, escolha a profissional e já deixe o próximo horário marcado.</small>
          </span>
        </div>
      )}
      {r.saiu && <p className="salp-saiu">{r.saiu} não atende mais no {s.nome}. Veja quem faz esses serviços na equipe da casa.</p>}
      <PaginaSalao
        pg={preferida === pg.preferida ? pg : { ...pg, preferida }}
        cats={cats}
        modo="publico"
        onPreferida={escolherPreferida}
        onAgendar={agir}
        onContato={() => (conta ? agir({ contato: true }) : setFolha({ alvo: { contato: true }, destino: `/cliente/salao/${salaoId}` }))}
        onPromo={(p) => agir({ promo: p })}
        guiaUrl={urlDoAmbiente('cliente', '/saloes')}
        foco={foco}
        salaoUrl={sub ? urlDoEndereco(sub, '/') : null}
        profUrl={(p) => (sub && p.slug ? urlDoEndereco(sub, `/profissionais/${p.slug}`) : null)}
      />
      {indo && <div className="salp-folha-fundo"><p className="salp-indo">Abrindo a agenda…</p></div>}
      {folha && <EntrarParaMarcar pg={pg} jeito={jeito} salao={s} codigo={codigo} alvo={folha.alvo} destino={folha.destino} preferida={prefLocal ? { s: salaoId, p: prefLocal } : null} equipe={Boolean(user) && role !== 'cliente'} onFechar={() => { if (folha.alvo?.presenca) contarLeitura(); setFolha(null) }} />}
    </div>
  )
}

// a folha "entre para marcar": quem é o salão, o que ela ganha com a conta e os três jeitos de entrar
function EntrarParaMarcar({ salao, codigo, alvo, destino, equipe, onFechar, preferida = null, jeito = 'link', pg = null }) {
  const [erro, setErro] = useState('')
  // 4.13: marcar sem criar conta (config_publica.agendar_sem_cadastro): nome, sobrenome e WhatsApp, e ela já vê os horários
  const cfg = useConfig()
  const semCadastro = cfg.agendar_sem_cadastro === 'ligado' && !equipe
  // 4.79 (migração 293): com a chave ligada, toda cliente sem conta entra pelo código do WhatsApp
  const porCodigo = cfg.entrar_por_codigo === 'ligado' && !equipe
  const [comConta, setComConta] = useState(false)   // "já tenho conta": mostra os jeitos de entrar
  // 5.84: quem leu o QR dentro do salão está na porta de entrada das clientes: a janela não fecha (sem X, sem tocar
  // fora, sem Esc). Quem chegou pelo link e tocou em marcar continua podendo fechar e seguir olhando a página.
  const fixa = Boolean(alvo.presenca) && !equipe
  useEffect(() => {
    if (fixa) return undefined
    const esc = (e) => { if (e.key === 'Escape') onFechar() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onFechar, fixa])
  const promo = (pg?.promocoes ?? [])[0] ?? null
  const capa = (salao.fotos ?? pg?.salao?.fotos ?? [])[0] ?? null
  const nota = pg?.nota?.quantas > 0 ? pg.nota : null
  const onde = [salao.bairro, salao.cidade].filter(Boolean).join(', ')
  const depois = encodeURIComponent(destino)
  const titulo = alvo.servico
    ? `Para marcar ${alvo.servico.name}, entre na MIMO`
    : alvo.contato ? `Para falar com o ${salao.nome}, entre na MIMO` : `Crie sua conta para marcar no ${salao.nome}`
  const sub = alvo.contato
    ? 'É grátis e leva um minuto. Com a conta, o WhatsApp do salão aparece e você já marca pelo app.'
    : 'É grátis e leva um minuto. Depois você escolhe o dia e o horário que estão livres.'
  return (
    <div className={'salp-folha-fundo' + (fixa ? ' salp-fixa' : '')} onClick={(e) => { if (!fixa && e.target === e.currentTarget) onFechar() }} role="presentation">
      <div className={'salp-folha' + (fixa ? ' salp-folha-qr' : '')} role="dialog" aria-modal="true" aria-labelledby="salp-folha-titulo" data-teste="salp-folha">
        {fixa ? (
          <div className={'salp-heroi' + (capa ? '' : ' sem-foto')}>
            {capa && <img src={capa} alt="" />}
            <span className="salp-heroi-aqui">{alvo.convite ? <><MailOpen size={13} aria-hidden="true" /> Convite do salão</> : <><MapPin size={13} aria-hidden="true" /> Você está aqui</>}</span>
            <div className="salp-heroi-quem">
              <span className="sal-logo">{salao.logo_url ? <img src={salao.logo_url} alt="" /> : iniciais(salao.nome)}</span>
              <span>
                <strong>{salao.nome}</strong>
                <small>{nota && <><Star size={12} aria-hidden="true" /> {String(nota.media).replace('.', ',')} ({nota.quantas}){onde ? ' · ' : ''}</>}{onde || (!nota ? 'agenda pela MIMO' : '')}</small>
              </span>
            </div>
          </div>
        ) : (
          <>
            <span className="salp-folha-alca" aria-hidden="true" />
            <button type="button" className="salp-folha-fechar" onClick={onFechar} aria-label="Fechar"><X size={17} /></button>
            <div className="salp-folha-quem">
              <span className="sal-logo">{salao.logo_url ? <img src={salao.logo_url} alt="" /> : iniciais(salao.nome)}</span>
              <span><strong>{salao.nome}</strong><small>{onde || 'agenda pela MIMO'}</small></span>
            </div>
          </>
        )}
        {porCodigo ? (
          <EntrarPeloCodigo salao={salao} codigo={codigo} alvo={alvo} destino={destino} preferida={preferida} jeito={jeito} promo={promo} />
        ) : semCadastro && !comConta ? (
          <MarcarSemCadastro jeito={jeito} salao={salao} codigo={codigo} alvo={alvo} destino={destino} preferida={preferida} promo={promo} onComConta={() => setComConta(true)} />
        ) : (<>
        <h2 id="salp-folha-titulo">{titulo}</h2>
        <p>{sub}</p>
        {equipe ? (
          <div className="alert alert-info">Você está logada como equipe. Saia da conta e entre como cliente para marcar.</div>
        ) : (
          <>
            <ul className="salp-folha-lista">
              <li><CalendarCheck size={20} /> Veja os horários livres e marque em segundos</li>
              <li><BellRing size={20} /> Lembrete antes do horário, no celular</li>
              <li><RefreshCw size={20} /> Remarque ou cancele pelo app, sem precisar ligar</li>
              <li><Compass size={20} /> E ainda o guia de salões da MIMO na sua cidade</li>
            </ul>
            {erro && <div className="alert alert-error">{erro}</div>}
            <div className="salp-folha-botoes">
              <BotaoGoogle convite={codigo} voltar={`/v/${codigo}?depois=${depois}`} onErro={setErro} />
              <OuLinha />
              <a className="btn btn-primary btn-block" href={urlDoAmbiente('cliente', `/cadastro?convite=${codigo}&depois=${depois}`)} data-teste="salp-criar">Criar minha conta grátis <ArrowRight size={18} aria-hidden="true" /></a>
              <a className="btn btn-ghost btn-block" href={urlDoAmbiente('cliente', `/login?convite=${codigo}&depois=${depois}`)} data-teste="salp-entrar"><LogIn size={16} /> Já tenho conta</a>
            </div>
          </>
        )}
        <p className="salp-folha-pe">Ao criar a conta, você entra na agenda do {salao.nome}. Seus dados seguem a <a href={urlDoAmbiente('cliente', '/privacidade')}>Política de Privacidade</a>.</p>
        </>)}
      </div>
    </div>
  )
}

// 4.13: a folha de quem marca sem criar conta. Três campos e ela segue para os horários. Um número que já tem conta
// não entra só por digitar: recebe o link no WhatsApp (ou usa a senha).
function MarcarSemCadastro({ salao, codigo, alvo, destino, onComConta, preferida = null, jeito = 'link', promo = null }) {
  const [nome, setNome] = useState('')
  const [sobrenome, setSobrenome] = useState('')
  const [fone, setFone] = useState('')
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const [existe, setExiste] = useState(false)
  const [linkPedido, setLinkPedido] = useState('')
  const depois = encodeURIComponent(destino)
  // quem leu o QR passa antes por uma apresentação curta da MIMO; o cadastro vem no segundo passo
  const [apresentou, setApresentou] = useState(!(QR_APRESENTA_A_MIMO && alvo.presenca))

  async function seguir(e) {
    e.preventDefault()
    setErro('')
    if (nome.trim().length < 2 || sobrenome.trim().length < 2) { setErro('Digite o nome e o sobrenome.'); return }
    if (!foneValido(fone)) { setErro('Confira o WhatsApp: DDD e número.'); return }
    setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'visita', nome: nome.trim(), sobrenome: sobrenome.trim(), telefone: fone })
      if (r?.existe) { setExiste(true); return }
      if (!r?.sessao) throw new Error('Não deu para continuar agora. Tente de novo.')
      const h = new URLSearchParams({ a: r.sessao.access_token, r: r.sessao.refresh_token, c: codigo ?? '', d: destino, ...(jeito === 'qr' ? { j: 'qr' } : {}), ...(preferida ? { s: preferida.s, p: preferida.p } : {}) })
      try { window.__mimoEntrando = true } catch { /* conta em dobro, no máximo */ }
      window.location.href = urlDoAmbiente('cliente', `/visita#${h}`)
    } catch (er) {
      setErro(er.message || 'Não deu para continuar agora. Tente de novo.')
    } finally {
      setIndo(false)
    }
  }
  async function pedirLink() {
    setErro(''); setIndo(true)
    try {
      const r = await chamar('acesso', { acao: 'pedir_link', telefone: fone })
      setLinkPedido(r?.mensagem || 'O link chega em instantes no seu WhatsApp.')
    } catch (er) { setErro(er.message || 'Não deu para mandar o link agora.') } finally { setIndo(false) }
  }

  if (existe) return (
    <>
      <h2 id="salp-folha-titulo">Esse WhatsApp já tem cadastro na MIMO</h2>
      <p>Para sua segurança, a gente não abre uma conta só pelo número. Receba um link no seu WhatsApp e entre com um toque, ou use a sua senha.</p>
      {erro && <div className="alert alert-error">{erro}</div>}
      {linkPedido && <div className="alert alert-info">{linkPedido}</div>}
      <div className="salp-folha-botoes">
        <button type="button" className="btn btn-primary btn-block" onClick={pedirLink} disabled={indo || Boolean(linkPedido)} data-teste="salp-link">{indo ? 'Enviando…' : 'Receber link no WhatsApp'}</button>
        <a className="btn btn-ghost btn-block" href={urlDoAmbiente('cliente', `/login?convite=${codigo}&depois=${depois}`)}><LogIn size={16} /> Entrar com a senha</a>
        <button type="button" className="salp-folha-link" onClick={() => { setExiste(false); setLinkPedido('') }}>Usar outro número</button>
      </div>
    </>
  )

  if (!apresentou) return <ConviteDoQr salao={salao} promo={promo} onComecar={() => setApresentou(true)} onJaTenho={onComConta} />

  return (
    <form onSubmit={seguir} className="salp-folha-form" noValidate>
      <h2 id="salp-folha-titulo">{alvo.presenca ? (QR_APRESENTA_A_MIMO ? 'Só falta dizer quem é você' : `Bem-vinda ao ${salao.nome}`) : alvo.servico ? `Marcar ${alvo.servico.name}` : alvo.contato ? `Falar com o ${salao.nome}` : `Marcar no ${salao.nome}`}</h2>
      <p>{alvo.presenca
        ? (QR_APRESENTA_A_MIMO
          ? `Sem senha. Com isso você passa a ter acesso à agenda do ${salao.nome} e já pode marcar.`
          : 'Primeira vez por aqui? Diga quem é você. Leva dez segundos, sem senha, e o salão passa a te reconhecer nas próximas visitas e no WhatsApp.')
        : 'Sem criar conta e sem senha. Diga quem é você e já escolha o dia e o horário.'}</p>
      <div className="salp-folha-dupla">
        <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} autoComplete="given-name" autoFocus data-teste="salp-nome" /></label>
        <label>Sobrenome<input value={sobrenome} onChange={(e) => setSobrenome(e.target.value)} autoComplete="family-name" data-teste="salp-sobrenome" /></label>
      </div>
      <label>WhatsApp<input value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} inputMode="tel" autoComplete="tel" placeholder="(13) 99999-1234" data-teste="salp-fone" />
        <small>{alvo.presenca ? 'É por ele que o salão te reconhece e lembra dos seus horários.' : 'O salão confirma e lembra do horário por aqui.'}</small>
      </label>
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="salp-folha-botoes">
        <button type="submit" className="btn btn-primary btn-block" disabled={indo} data-teste="salp-seguir">{indo ? 'Abrindo…' : alvo.presenca ? (QR_APRESENTA_A_MIMO ? 'Entrar na MIMO' : 'Entrar no espaço do salão') : 'Ver horários livres'}</button>
        <button type="button" className="salp-folha-link" onClick={onComConta}>Já tenho conta</button>
      </div>
      <p className="salp-folha-pe">Ao continuar, você concorda com os <a href={urlDoAmbiente('cliente', '/termos')}>Termos</a> e a <a href={urlDoAmbiente('cliente', '/privacidade')}>Política de Privacidade</a>.</p>
    </form>
  )
}
