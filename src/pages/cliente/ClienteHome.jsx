import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import ClienteShell from '../../components/ClienteShell'
import AvisosNovos from '../../components/AvisosNovos'
import LigarAvisos from '../../components/LigarAvisos'
import ProximosHorarios from '../../components/ProximosHorarios'
import BannerPromocoes from '../../components/BannerPromocoes'
import { LembreteInstalar } from '../../components/InstalarApp'
import CapaGerada from '../../components/salao/CapaGerada'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { SearchIcon } from '../../components/icons'
import { formatPreco, formatDuracao } from '../../lib/format'
import { Sparkles, Store, MapPin, ChevronRight, Star, Wallet, ScanLine, Link2, CalendarCheck, BellRing, RefreshCw, Heart, MessageCircle } from 'lucide-react'
import { MODOS } from '../../lib/pagamento'
import { tomarDepois } from '../../lib/convite'
import { precoEscrito, prefixoAPartir } from '../../../packages/core/salao.js'

// 5.88.1: o início de quem entrou e ainda não está na agenda de nenhum salão. Quase sempre ela veio por causa de um
// salão e se perdeu no caminho. A tela não manda para o guia nem deixa procurar salão (mostraria salões que ela nem
// conhece): ensina a pedir o link ao salão que ela frequenta, com a mensagem pronta; o link e o QR vêm em seguida.
function BoasVindasSemSalao({ nome }) {
  const navigate = useNavigate()
  function mandar(texto) {
    if (navigator.share) navigator.share({ text: texto }).catch(() => {})
    else window.open(`https://wa.me/?text=${encodeURIComponent(texto)}`, '_blank', 'noopener')
  }
  const pedir = () => mandar('Oi! Quero marcar meus horários com vocês pelo app da MIMO. Pode me mandar o link de convite do salão?')
  const indicar = () => mandar('Oi! Eu queria marcar meus horários com você pelo app da MIMO. Dá uma olhada: https://mimo.com.vc')
  return (
    <div className="bv" data-teste="bv-sem-salao">
      <section className="bv-heroi">
        <picture>
          <source media="(min-width: 720px)" srcSet="/imagens/cliente-1400.webp" />
          <img src="/imagens/cliente-720.webp" alt="" />
        </picture>
        <div className="bv-heroi-texto">
          <span className="bv-selo"><Heart size={13} aria-hidden="true" /> Bem-vinda à MIMO</span>
          <h2>{nome ? `Oi, ${nome}! ` : ''}Sua conta está pronta.</h2>
        </div>
      </section>

      <p className="bv-oque">A MIMO é o app onde você marca horário no seu salão: vê o que está livre e marca em segundos, sem ligar e sem esperar resposta. Só falta entrar na agenda do salão que você frequenta.</p>

      <section className="bv-cartao">
        <div className="bv-cartao-topo">
          <span className="bv-cartao-icone" aria-hidden="true"><Store size={22} /></span>
          <div>
            <strong>Peça o link ao seu salão</strong>
            <p>Cada salão tem um link de convite. Peça o do salão que você frequenta e toque nele quando chegar: você entra na agenda na hora.</p>
          </div>
        </div>
        <button type="button" className="bv-principal" onClick={pedir} data-teste="bv-pedir">
          <MessageCircle size={19} aria-hidden="true" /> Pedir o link ao meu salão
        </button>
        <p className="bv-nota">A mensagem já vai pronta. É só escolher o contato do salão.</p>
        <p className="bv-ou"><span>ou</span></p>
        <button type="button" className="bv-opcao" onClick={() => navigate('/cliente/entrar?modo=link')} data-teste="bv-link">
          <span aria-hidden="true"><Link2 size={19} /></span>
          <div><b>Já recebi o link</b><small>Cole aqui o link que o salão te mandou</small></div>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
        <button type="button" className="bv-opcao" onClick={() => navigate('/cliente/entrar?modo=camera')} data-teste="bv-qr">
          <span aria-hidden="true"><ScanLine size={19} /></span>
          <div><b>Estou no salão: ler o QR</b><small>Aponte a câmera para o QR que fica no balcão</small></div>
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </section>

      <section className="bv-como" aria-label="O que você faz pela MIMO">
        <h3>O que você faz pela MIMO</h3>
        <ul>
          <li><span aria-hidden="true"><CalendarCheck size={20} /></span><b>Marca na hora</b><small>Vê o que está livre e escolhe o melhor horário.</small></li>
          <li><span aria-hidden="true"><BellRing size={20} /></span><b>Recebe o lembrete</b><small>O aviso chega no celular antes do horário.</small></li>
          <li><span aria-hidden="true"><RefreshCw size={20} /></span><b>Remarca sem ligar</b><small>Troca ou cancela o horário pelo app.</small></li>
        </ul>
      </section>

      <p className="bv-guia">Seu salão ainda não usa a MIMO? <button type="button" onClick={indicar} data-teste="bv-indicar">Indicar a MIMO para ele</button></p>
    </div>
  )
}

// Início da cliente (tela 03 do painel): saudação, busca, a fileira de
// profissionais, e os serviços em destaque. É a vitrine — tudo aqui
// leva para "marcar com alguém".
export default function ClienteHome() {
  const { profile, user, vinculos: agendas } = useAuth()
  // 3.79: entrou pela página pública do salão para marcar um serviço (ou falar com o salão): segue para lá
  const navigate = useNavigate()
  useEffect(() => { const d = tomarDepois(); if (d) navigate(d, { replace: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const nome = (profile?.full_name || user?.email || '').split(' ')[0]

  const [profissionais, setProfissionais] = useState([])
  const [vinculos, setVinculos] = useState([])
  const [busca, setBusca] = useState('')
  const [loading, setLoading] = useState(true)
  const [saloes, setSaloes] = useState({})        // id → fotos, logo, cidade (085)
  const [destaquesConfig, setDestaquesConfig] = useState(null)   // o que os salões marcaram (086)
  const [descontos, setDescontos] = useState({})
  const [pagamentos, setPagamentos] = useState({})   // salão → { modo, sinal_pct } (090)

  useEffect(() => {
    const ids = (agendas ?? []).map((a) => a.salao?.id).filter(Boolean)
    if (!ids.length) return
    supabase.from('salons').select('id, name, city, address, fotos, logo_url, tipo').in('id', ids)
      .then(({ data }) => setSaloes(Object.fromEntries((data ?? []).map((s) => [s.id, s]))))
    supabase.rpc('pagamento_dos_saloes', { ids }).then(({ data }) => setPagamentos(Object.fromEntries((data ?? []).map((x) => [x.salon_id, x]))))
    supabase.rpc('destaques_para_mim').then(async ({ data }) => {
      setDestaquesConfig(data ?? [])
      if (data?.length) {
        const [{ data: d }, { data: ap }] = await Promise.all([
          supabase.rpc('descontos_para_mim', { servicos: data.map((x) => x.id) }),
          // 3.80: o "a partir de" do serviço (destaques_para_mim não traz)
          supabase.from('services').select('id, a_partir').in('id', data.map((x) => x.id)).eq('a_partir', true),
        ])
        setDescontos(Object.fromEntries((d ?? []).map((x) => [x.service_id, x])))
        if (ap?.length) { const sim = new Set(ap.map((x) => x.id)); setDestaquesConfig((data ?? []).map((x) => ({ ...x, a_partir: sim.has(x.id) }))) }
      }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(agendas ?? []).map((a) => a.salao?.id).join(',')])

  useEffect(() => {
    let vivo = true
    ;(async () => {
      // 4.13.1: só dos salões que ela segue. Desde que a página do salão ficou pública, profissionais e serviços de
      // todos os salões são legíveis: sem este filtro a Home mostrava gente e serviços de salão que ela nunca viu.
      const meus = (agendas ?? []).map((a) => a.salao?.id).filter(Boolean)
      if (!meus.length) { if (vivo) { setProfissionais([]); setVinculos([]); setLoading(false) } return }
      const pr = await supabase.from('professionals').select('*').eq('active', true).in('salon_id', meus).order('name')
      const delas = (pr.data ?? []).map((p) => p.id)
      const vi = delas.length
        ? await supabase.from('professional_services').select('professional_id, service_id, services (*)').in('professional_id', delas)
        : { data: [] }
      if (!vivo) return
      setProfissionais(pr.data ?? [])
      setVinculos(vi.data ?? [])
      setLoading(false)
    })()
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [(agendas ?? []).map((a) => a.salao?.id).join(',')])

  // a especialidade de cada uma é o que ela faz — o primeiro serviço
  // dela, não um campo separado que ninguém preencheria
  const especialidade = (p) => {
    const nomes = vinculos.filter((v) => v.professional_id === p.id).map((v) => v.services?.name).filter(Boolean)
    return nomes.slice(0, 2).join(' e ') || p.bio || ''
  }

  const t = busca.trim().toLowerCase()
  const lista = useMemo(
    () => (t ? profissionais.filter((p) => p.name.toLowerCase().includes(t) || especialidade(p).toLowerCase().includes(t)) : profissionais),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [profissionais, vinculos, t],
  )

  // serviços em destaque: o que o salão marcou (086), TODOS — a fileira
  // rola, então não tem por que cortar. Sem nada marcado, os que mais
  // profissionais oferecem.
  const destaques = useMemo(() => {
    if (destaquesConfig?.length) {
      return destaquesConfig
        .filter((d) => !t || d.name.toLowerCase().includes(t))
        .map((d) => ({ servico: d, quem: (d.quem ?? []).map((q) => ({ id: q.id, name: q.name })), salao: d.salao }))
    }
    const mapa = new Map()
    for (const v of vinculos) {
      if (!v.services?.active) continue
      const item = mapa.get(v.service_id) ?? { servico: v.services, quem: [] }
      const p = profissionais.find((x) => x.id === v.professional_id)
      if (p) item.quem.push(p)
      mapa.set(v.service_id, item)
    }
    return [...mapa.values()]
      .filter((i) => !t || i.servico.name.toLowerCase().includes(t))
      .sort((a, b) => b.quem.length - a.quem.length)
      .slice(0, 4)
  }, [vinculos, profissionais, t, destaquesConfig])

  // 5.87: ainda não está em nenhum salão: em vez de uma tela de bloqueio, o início recebe, explica a MIMO e leva ao salão
  if (agendas && agendas.length === 0) return <ClienteShell><BoasVindasSemSalao nome={nome} /></ClienteShell>

  return (
    <ClienteShell>
      {/* 5.112: a saudação e a busca num topo de destaque, como o Início do salão */}
      <section className="cx-heroi" data-teste="home-heroi">
        <div className="cl-saudacao">
          <h2>Olá, {nome}!</h2>
          <p className="muted">O que você quer marcar hoje?</p>
        </div>
        {/* a busca fica colada na pergunta da saudação, não enterrada no meio da página */}
        <label className="cl-busca">
          <SearchIcon />
          <input
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar profissional ou serviço"
            aria-label="Buscar"
          />
        </label>
      </section>

      {/* 5.111: quem ainda não instalou vê o convite aqui também (o "Agora não" vale por 7 dias) */}
      <LembreteInstalar lembrar="inicio" titulo="Instale a MIMO no seu celular" texto="Lembrete antes do horário e aviso quando o salão confirmar. Leva 30 segundos e não baixa nada da loja." />

      <AvisosNovos />
      <ProximosHorarios />
      <BannerPromocoes />
      <LigarAvisos texto="Confirmação, lembrete de véspera e vaga na lista de espera chegam na hora, mesmo com o app fechado." />

      {/* Uma fileira por agenda em que ela entrou (053). Com uma só, o
          cabeçalho é o salão; com várias, cada uma tem o seu, e ela sabe
          por quem entrou em cada. */}
      {(agendas ?? []).map((ag) => {
        const daqui = lista.filter((p) => (ag.profissionais ?? []).some((x) => x.id === p.id))
        const autonoma = ag.salao?.tipo === 'autonoma'
        const s = saloes[ag.salao.id]
        // salão: um cartão da casa leva para a página dele; a equipe fica lá dentro.
        // Buscando, a fileira de profissionais volta para achar alguém pelo nome.
        if (!autonoma && !t) {
          return (
            <section key={ag.salao.id}>
              <Link to={`/cliente/salao/${ag.salao.id}`} className="card home-salao">
                <span className="home-salao-capa">
                  {s?.fotos?.[0] ? <img className="home-salao-foto" src={s.fotos[0]} alt="" /> : <CapaGerada nome={ag.salao.nome} mini />}
                  {s?.logo_url && <img className="home-salao-logo" src={s.logo_url} alt="" />}
                </span>
                <span className="home-salao-corpo">
                  <strong>{ag.salao.nome}</strong>
                  {pagamentos[ag.salao.id]?.modo && pagamentos[ag.salao.id].modo !== 'nao' && <span className={'selo-pag mini ' + pagamentos[ag.salao.id].modo}><Wallet size={11} /> {MODOS[pagamentos[ag.salao.id].modo].curto}</span>}
                  {(s?.address || s?.city) && <span className="muted home-salao-onde"><MapPin size={12} /><span>{[s.address, s.city].filter(Boolean).join(' · ')}</span></span>}
                  <span className="home-salao-equipe">
                    <span className="home-salao-avatares">
                      {(ag.profissionais ?? []).slice(0, 4).map((p) => p.foto ? <img key={p.id} src={p.foto} alt="" /> : <span key={p.id}>{p.nome.charAt(0)}</span>)}
                    </span>
                    <span className="muted">
                      {(ag.profissionais ?? []).length} {(ag.profissionais ?? []).length === 1 ? 'profissional' : 'profissionais'}
                      {ag.trazida_por && <span className="muted home-salao-via">via {ag.trazida_por.nome.split(' ')[0]}</span>}
                    </span>
                  </span>
                </span>
                <ChevronRight size={18} className="agdt-seta" />
              </Link>
            </section>
          )
        }
        return (
          <section key={ag.salao.id}>
            <div className="secao-cabeca">
              <h3>{autonoma ? 'Sua profissional' : <Link to={`/cliente/salao/${ag.salao.id}`} className="home-salao-link">{ag.salao.nome}</Link>}</h3>
              {!autonoma && <Link to={`/cliente/salao/${ag.salao.id}`} className="link-ver">Ver o salão</Link>}
            </div>
            {loading ? (
              <p className="carregando">Carregando…</p>
            ) : daqui.length === 0 ? (
              <div className="card empty-state"><p>{t ? 'Ninguém com esse nome.' : 'Ninguém atendendo por aqui ainda.'}</p></div>
            ) : (
              <div className="fileira-prof">
                {daqui.slice(0, 8).map((p) => (
                  <Link key={p.id} to={`/cliente/profissional/${p.id}`} className="prof-bolha">
                    {p.photo_url ? (
                      <img src={p.photo_url} alt="" />
                    ) : (
                      <span className="prof-bolha-ini">{p.name.charAt(0)}</span>
                    )}
                    <strong>{p.name.split(' ')[0]}</strong>
                    <span className="muted">{(p.especialidade || especialidade(p)).split(' · ')[0].split(' e ')[0]}</span>
                  </Link>
                ))}
              </div>
            )}
          </section>
        )
      })}

      <div className="secao-cabeca">
        <h3>Serviços em destaque</h3>
        {destaques.length > 2 && <span className="muted secao-conta">{destaques.length} serviços</span>}
      </div>

      {destaques.length === 0 ? <div className="card empty-state"><p>{t ? 'Nada em destaque com esse nome.' : 'Nada em destaque por enquanto.'}</p></div> : (
        <div className="vitrine">
          {/* de=home: a página do serviço sabe voltar para cá, e não para
              a lista de serviços da profissional */}
          {destaques.map(({ servico, quem, salao }, i) => (
            <Link
              key={servico.id}
              to={`/cliente/servico/${servico.id}?${new URLSearchParams({ ...(quem.length === 1 ? { prof: quem[0].id } : {}), de: 'home' })}`}
              className={'vitrine-item' + (servico.images?.[0] ? '' : ' tom-' + (i % 4))}
            >
              {servico.images?.[0] ? <img src={servico.images[0]} alt="" loading="lazy" /> : <span className="vitrine-brilho" aria-hidden="true"><Sparkles size={44} /></span>}
              <span className="vitrine-selo"><Star size={11} /> Destaque</span>
              <span className="vitrine-veu">
                <span className="vitrine-preco">{prefixoAPartir(servico)}{descontos[servico.id] ? <><s>{formatPreco(servico.price)}</s> {formatPreco(descontos[servico.id].preco_com_desconto_cents / 100)}</> : precoEscrito(servico.price, formatPreco)}</span>
                <strong>{servico.name}</strong>
                <span>{formatDuracao(servico.duration_minutes)}{quem.length > 1 ? ` · ${quem.length} profissionais` : quem.length === 1 ? ` · com ${quem[0].name.split(' ')[0]}` : ''}</span>
                {salao && (agendas ?? []).length > 1 && <small>{salao}</small>}
              </span>
            </Link>
          ))}
        </div>
      )}

    </ClienteShell>
  )
}
