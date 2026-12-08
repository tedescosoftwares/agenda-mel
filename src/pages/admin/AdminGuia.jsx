import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BookOpen, Search, PlayCircle, Clock3, ChevronRight, Sparkles, CalendarDays, Users, Scissors, QrCode, MessageCircle, Settings2, Smartphone, Monitor } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import { MEL_PADRAO } from '../../lib/mel'
import { urlDoVideo } from '../../lib/videos'
import { GUIAS, CATEGORIAS } from '../../lib/guiasMimo'
import { urlDoAmbiente } from '../../lib/ambiente'

export default function AdminGuia() {
  const [busca, setBusca] = useState('')
  const [categoria, setCategoria] = useState('Todos')
  // /admin/guia?guia=servico abre direto aquele tutorial (a agenda vazia manda pra cá)
  const [busca_] = useSearchParams()
  const [aberto, setAberto] = useState(() => GUIAS.find((g) => g.id === busca_.get('guia')) ?? null)

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase()
    return GUIAS.filter((g) => (categoria === 'Todos' || g.categoria === categoria) && (!q || [g.titulo,g.categoria,g.descricao,...g.passos].join(' ').toLowerCase().includes(q)))
  }, [busca,categoria])

  const destaque = GUIAS.find((g) => g.destaque)

  return (
    <AdminShell amplo>
      <div className="guia-mimo">
        <section className="guia-hero">
          <div>
            <span className="guia-selo"><BookOpen size={13}/> Guia MIMO</span>
            <h1>Aprenda quando precisar.<br/><strong>Sem depender de ninguém.</strong></h1>
            <p>Vídeos rápidos, gravados dentro da própria MIMO, para você resolver uma dúvida e voltar ao trabalho.</p>
          </div>
          <div className="guia-lado">
            <div className="guia-mel">
              <span className="guia-mel-balao">Oi! Me diz o que você quer fazer que eu acho o guia. 💗</span>
              <img src={MEL_PADRAO} alt="Mel, assistente da MIMO" />
            </div>
            <div className="guia-busca">
              <Search size={18}/>
              <input value={busca} onChange={(e)=>setBusca(e.target.value)} placeholder="O que você quer aprender?" />
            </div>
          </div>
        </section>

        {destaque && !busca && categoria === 'Todos' && (
          <button type="button" className="guia-destaque" onClick={()=>setAberto(destaque)}>
            <span className="guia-destaque-play"><PlayCircle size={28}/></span>
            <span><em>Comece por aqui</em><strong>{destaque.titulo}</strong><small>{destaque.descricao}</small></span>
            <span className="guia-duracao"><Clock3 size={13}/>{destaque.duracao}</span>
          </button>
        )}

        <div className="guia-categorias">
          {CATEGORIAS.map((c)=><button key={c} type="button" className={categoria===c?'ativa':''} onClick={()=>setCategoria(c)}>{c}</button>)}
        </div>

        <div className="guia-topo-lista">
          <div><span>Biblioteca</span><h2>{categoria === 'Todos' ? 'Todos os guias' : categoria}</h2></div>
          <small>{filtrados.length} {filtrados.length === 1 ? 'guia' : 'guias'}</small>
        </div>

        <div className="guia-grid">
          {filtrados.map((g)=>(
            <button key={g.id} type="button" className={'guia-card' + (g.thumb ? ' com-thumb' : '')} onClick={()=>setAberto(g)}>
              {g.thumb
                ? <span className="guia-card-thumb"><img src={urlDoVideo(g.thumb)} alt="" loading="lazy" /></span>
                : <span className="guia-card-icone"><g.Icon size={19}/><i><PlayCircle size={13}/></i></span>}
              <span className="guia-card-conteudo"><em>{g.categoria}</em><strong>{g.titulo}</strong><small>{g.descricao}</small></span>
              <span className="guia-card-rodape"><span><Clock3 size={12}/>{g.duracao}</span><span>{g.video ? 'Assistir' : 'Ver passos'} <ChevronRight size={13}/></span></span>
            </button>
          ))}
          {filtrados.length === 0 && <div className="guia-vazio"><Search size={22}/><strong>Nada com esse nome.</strong><span>Tente procurar por “agenda”, “profissional”, “QR” ou outra tarefa.</span></div>}
        </div>

        <section className="guia-ajuda card">
          <div><span className="guia-card-icone pequeno"><MessageCircle size={18}/></span><span><strong>Não achou o que precisava?</strong><small>Essa biblioteca vai crescer junto com a MIMO. Enquanto isso, use a busca ou volte para o painel.</small></span></div>
          <Link to="/admin" className="btn btn-ghost">Voltar ao painel</Link>
        </section>

        {aberto && <GuiaModal guia={aberto} fechar={()=>setAberto(null)} />}
      </div>
    </AdminShell>
  )
}

function GuiaModal({ guia, fechar }) {
  return (
    <div className="guia-modal-fundo" onClick={fechar}>
      <div className={guia.deitado ? 'guia-modal guia-modal-deitado' : 'guia-modal'} onClick={(e)=>e.stopPropagation()}>
        <button type="button" className="guia-modal-fechar" onClick={fechar}>×</button>
        {guia.video ? (
          <div className={guia.deitado ? 'guia-video deitado' : 'guia-video'}>
            <video src={urlDoVideo(guia.video)} poster={urlDoVideo(guia.capa)} controls playsInline preload="metadata" autoPlay />
          </div>
        ) : (
          <div className="guia-video-placeholder">
            <span><PlayCircle size={42}/></span>
            <strong>Vídeo em produção</strong>
            <small>Aqui entra a gravação de tela narrada pela voz da MIMO.</small>
          </div>
        )}
        <div className="guia-modal-conteudo">
          <span className="guia-selo">{guia.categoria}</span>
          <h2>{guia.titulo}</h2>
          <p>{guia.descricao}</p>
          <div className="guia-modal-meta"><Clock3 size={13}/> {guia.duracao}{guia.video && <CopiarLinkPublico id={guia.id} />}</div>
          <div className="guia-passos">
            <strong>Em poucos passos</strong>
            <ol>{guia.passos.map((p)=><li key={p}>{p}</li>)}</ol>
          </div>
        </div>
      </div>
    </div>
  )
}

// 5.44: o endereço público do vídeo (abre sem login), para mandar a quem ainda não tem acesso
function CopiarLinkPublico({ id }) {
  const [copiado, setCopiado] = useState(false)
  const link = urlDoAmbiente('cliente', `/tutoriais/${id}`)
  const copiar = async () => { try { await navigator.clipboard.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { window.prompt('Copie o link:', link) } }
  return <button type="button" className="guia-copiar-link" onClick={copiar} title={link}>{copiado ? 'Link copiado' : 'Copiar link público'}</button>
}
