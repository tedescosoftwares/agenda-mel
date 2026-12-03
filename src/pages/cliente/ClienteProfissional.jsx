import { Fragment, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import ClienteShell from '../../components/ClienteShell'
import { supabase } from '../../lib/supabase'
import { StarIcon } from '../../components/icons'
import { formatPreco, labelDuracao } from '../../lib/format'
import { precoEscrito, prefixoAPartir } from '../../../packages/core/salao.js'
import { iniciais } from '../../lib/booking'
import { Sparkles, Star, User } from 'lucide-react'
import { useCategorias, agruparPorCategoria } from '../../lib/categorias'

// Perfil da profissional dentro do app (tela 05): foto grande, nome,
// nota, e três abas — Serviços, Avaliações, Sobre. O botão "Agendar
// horário" fica fixo no pé: é a única razão de esta tela existir.
export default function ClienteProfissional() {
  const cats = useCategorias()
  const { id } = useParams()
  const [prof, setProf] = useState(null)
  const [preferida, setPreferida] = useState(false)
  useEffect(() => {
    if (!prof?.salon_id) return
    supabase.from('profissional_preferida').select('professional_id').eq('salon_id', prof.salon_id).maybeSingle().then(({ data }) => setPreferida(data?.professional_id === prof.id))
  }, [prof?.salon_id, prof?.id])
  const [servicos, setServicos] = useState([])
  const [nota, setNota] = useState(null)
  const [avaliacoes, setAvaliacoes] = useState([])
  const [aba, setAba] = useState('servicos')
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let vivo = true
    ;(async () => {
      const [p, vi, n, av] = await Promise.all([
        supabase.from('professionals').select('id, name, slug, bio, photo_url, salon_id, salons (name, tipo)').eq('id', id).maybeSingle(),
        supabase.from('professional_services').select('services (*)').eq('professional_id', id),
        supabase.rpc('avaliacao_da_profissional', { prof: id }),
        supabase.rpc('avaliacoes_da_profissional', { prof: id, quantas: 10 }),
      ])
      if (!vivo) return
      setProf(p.data)
      setServicos((vi.data ?? []).map((v) => v.services).filter((s) => s?.active))
      setNota(n.data?.[0] ?? null)
      setAvaliacoes(av.data ?? [])
      setLoading(false)
    })()
    return () => { vivo = false }
  }, [id])

  if (loading) return <ClienteShell voltar="/cliente/profissionais"><p className="carregando">Carregando…</p></ClienteShell>
  if (!prof) return <ClienteShell voltar="/cliente/profissionais"><div className="card empty-state"><p>Não encontramos essa profissional.</p></div></ClienteShell>

  const especialidade = servicos.slice(0, 2).map((s) => s.name).join(' e ')
  const salaoNome = prof.salons?.tipo === 'salao' ? prof.salons?.name : null
  async function alternarPreferida() {
    const nova = preferida ? null : prof.id
    setPreferida(Boolean(nova))
    await supabase.rpc('escolher_preferida', { salao: prof.salon_id, prof: nova })
  }

  // 4.15: o voltar sobe um nível (o salão dela, ou o início). Antes era "a página anterior": vindo da página de um
  // serviço, o voltar dela trazia para cá e o daqui levava de volta para ela, sem saída
  const voltar = prof.salons?.tipo === 'salao' && prof.salon_id ? `/cliente/salao/${prof.salon_id}` : '/cliente/home'

  return (
    <ClienteShell titulo={prof.name} voltar={voltar}>
      <div className="perfil-capa">
        {prof.photo_url ? <img src={prof.photo_url} alt="" /> : <span className="perfil-capa-ini">{iniciais(prof.name)}</span>}
      </div>

      <div className="perfil-cabeca">
        <h2>{prof.name}</h2>
        {especialidade && <p className="muted">{especialidade}</p>}
        {salaoNome && <p className="muted perfil-salao"><Link to={`/cliente/salao/${prof.salon_id}`}>{salaoNome}</Link> · <button type="button" className={'link-ver preferida-link' + (preferida ? ' on' : '')} onClick={alternarPreferida}><Star size={13} /> {preferida ? 'Sua preferida neste salão' : 'Marcar como minha preferida'}</button></p>}
        {nota ? (
          <p className="perfil-nota">
            <StarIcon /> <strong>{Number(nota.media).toFixed(1)}</strong>
            <span className="muted">({nota.quantas} {nota.quantas === 1 ? 'avaliação' : 'avaliações'})</span>
          </p>
        ) : (
          <p className="perfil-nota muted">Ainda sem avaliações</p>
        )}
      </div>

      <div className="abas">
        {[['servicos', 'Serviços'], ['avaliacoes', 'Avaliações'], ['sobre', 'Sobre']].map(([k, r]) => (
          <button key={k} className={aba === k ? 'aba active' : 'aba'} onClick={() => setAba(k)}>{r}</button>
        ))}
      </div>

      {aba === 'servicos' && (
        <div className="cliente-list">
          {servicos.length === 0 && <div className="card empty-state"><p>Ela ainda não cadastrou serviços.</p></div>}
          {agruparPorCategoria(servicos, cats).map((g, _, todos) => (<section key={g.id || 'outros'} className="cat-grupo">
          {todos.length > 1 && <h3 className="cat-titulo">{g.nome}</h3>}
          {g.itens.map((s, i) => (
            // 4.14: tocar no serviço já leva para a data, com ela e com ele escolhidos (antes voltava para a página do
            // serviço, que parecia pedir a profissional de novo). 4.14.1: "ver detalhes" abre a página do serviço
            // (fotos e descrição), já com ela escolhida. O cartão inteiro é o link de agendar; o de detalhes fica por cima.
            <Fragment key={s.id}>{(g.subDe?.[s.id] ?? '') !== (i > 0 ? g.subDe?.[g.itens[i - 1].id] ?? '' : null) && g.subDe?.[s.id] ? <h4 className="cat-titulo cat-sub">{g.subDe[s.id]}</h4> : null}<div className="card servico-linha servico-linha-dupla">
              <span className="servico-linha-foto" aria-hidden="true">
                {s.images?.[0] ? <img src={s.images[0]} alt="" /> : <Sparkles />}
              </span>
              <span className="cliente-info">
                <span className="cliente-nome"><span className="nome-txt">{s.name}</span></span>
                <span className="muted cliente-meta">{prefixoAPartir(s)}{precoEscrito(s.price, formatPreco)} · {labelDuracao(s)}</span>
                <Link to={`/cliente/servico/${s.id}?prof=${prof.id}&de=perfil:${prof.id}`} className="servico-linha-detalhes">ver detalhes</Link>
              </span>
              <Link to={`/cliente/agendamento/data?prof=${prof.id}&servico=${s.id}&de=perfil:${prof.id}`} className="link-ver servico-linha-agendar" aria-label={`Agendar ${s.name}`}>Agendar</Link>
            </div></Fragment>
          ))}
          </section>))}
        </div>
      )}

      {aba === 'avaliacoes' && (
        <div className="cliente-list">
          {avaliacoes.length === 0 && <div className="card empty-state"><p>Nenhuma avaliação ainda.</p><p className="muted">Seja a primeira: marque, seja atendida e conte como foi.</p></div>}
          {avaliacoes.map((a, i) => (
            <div key={i} className="card avaliacao">
              <div className="avaliacao-topo">
                <strong>{a.quem}</strong>
                <span className="estrelas" aria-label={`${a.nota} de 5`}>
                  {[1, 2, 3, 4, 5].map((n) => <StarIcon key={n} cheio={n <= a.nota} />)}
                </span>
              </div>
              {a.comentario && <p>{a.comentario}</p>}
              <span className="muted avaliacao-quando">{new Date(a.quando).toLocaleDateString('pt-BR')}</span>
            </div>
          ))}
        </div>
      )}

      {aba === 'sobre' && (
        <div className="card svc-bloco">
          <User size={16} />
          <p>{prof.bio || 'Ela ainda não escreveu sobre si.'}</p>
        </div>
      )}

      <div className="rodape-fixo">
        {/* um serviço só: não tem o que escolher, vai direto para a data */}
        <Link to={servicos.length === 1 ? `/cliente/agendamento/data?prof=${prof.id}&servico=${servicos[0].id}&de=perfil:${prof.id}` : `/cliente/profissional/${prof.id}/servicos`} className="btn btn-primary btn-block">
          {servicos.length === 1 ? `Agendar ${servicos[0].name}` : 'Agendar horário'}
        </Link>
      </div>
    </ClienteShell>
  )
}
