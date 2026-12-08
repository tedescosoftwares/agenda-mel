// /tutoriais e /tutoriais/:id (5.44): os vídeos do Guia MIMO abertos a qualquer pessoa, sem login. Cada vídeo tem o
// próprio endereço, para mandar a quem ainda não tem acesso ao sistema. São os mesmos vídeos do Guia do painel.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { PlayCircle, Clock3, ChevronRight, ArrowLeft, Link2, Check } from 'lucide-react'
import { GUIAS } from '../../lib/guiasMimo'
import { urlDoVideo } from '../../lib/videos'
import './Tutoriais.css'

const COM_VIDEO = GUIAS.filter((g) => g.video)

export default function Tutoriais() {
  const { id } = useParams()
  const guia = id ? COM_VIDEO.find((g) => g.id === id) : null
  useEffect(() => {
    const antes = document.title
    document.title = guia ? `${guia.titulo} · MIMO` : 'Vídeos da MIMO: aprenda a usar'
    window.scrollTo(0, 0)
    return () => { document.title = antes }
  }, [guia])
  return (
    <div className="tut">
      <header className="tut-topo">
        <Link to="/" className="tut-marca" aria-label="MIMO">mimo</Link>
        <Link to="/planos" className="btn btn-primary tut-cta">Conhecer a MIMO</Link>
      </header>
      {id ? (guia ? <Video guia={guia} /> : <div className="tut-vazio"><h1>Este vídeo não existe.</h1><Link to="/tutoriais" className="btn btn-ghost">Ver todos os vídeos</Link></div>) : <Lista />}
      <footer className="tut-pe">MIMO · agenda online e assistente de WhatsApp para salões</footer>
    </div>
  )
}

function Lista() {
  const categorias = [...new Set(COM_VIDEO.map((g) => g.categoria))]
  return (
    <main className="tut-corpo">
      <h1>Vídeos da MIMO</h1>
      <p className="tut-sub">Vídeos curtos, gravados dentro da própria MIMO, mostrando como cada parte funciona.</p>
      {categorias.map((c) => (
        <section key={c} className="tut-secao">
          <h2>{c}</h2>
          <div className="tut-grade">
            {COM_VIDEO.filter((g) => g.categoria === c).map((g) => <Cartao key={g.id} g={g} />)}
          </div>
        </section>
      ))}
    </main>
  )
}

function Cartao({ g }) {
  return (
    <Link to={`/tutoriais/${g.id}`} className="tut-cartao">
      <span className="tut-capa">{(g.thumb || g.capa) ? <img src={urlDoVideo(g.thumb || g.capa)} alt="" loading="lazy" /> : <g.Icon size={26} />}<i><PlayCircle size={30} /></i></span>
      <strong>{g.titulo}</strong>
      <small>{g.descricao}</small>
      <span className="tut-cartao-pe"><span><Clock3 size={12} /> {g.duracao}</span><span>Assistir <ChevronRight size={13} /></span></span>
    </Link>
  )
}

function Video({ guia }) {
  const [copiado, setCopiado] = useState(false)
  const copiar = async () => { try { await navigator.clipboard.writeText(window.location.href); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { window.prompt('Copie o link:', window.location.href) } }
  const outros = COM_VIDEO.filter((g) => g.id !== guia.id && g.categoria === guia.categoria).concat(COM_VIDEO.filter((g) => g.id !== guia.id && g.categoria !== guia.categoria)).slice(0, 3)
  return (
    <main className="tut-corpo tut-um">
      <Link to="/tutoriais" className="tut-voltar"><ArrowLeft size={15} /> Todos os vídeos</Link>
      <div className={'tut-player' + (guia.deitado ? ' deitado' : '')}>
        <video key={guia.id} src={urlDoVideo(guia.video)} poster={urlDoVideo(guia.capa)} controls playsInline preload="metadata" />
      </div>
      <div className="tut-texto">
        <span className="tut-selo">{guia.categoria} · {guia.duracao}</span>
        <h1>{guia.titulo}</h1>
        <p>{guia.descricao}</p>
        <button type="button" className="tut-copiar" onClick={copiar}>{copiado ? <><Check size={14} /> Link copiado</> : <><Link2 size={14} /> Copiar o link deste vídeo</>}</button>
        {guia.passos?.length > 0 && <div className="tut-passos"><strong>O que o vídeo mostra</strong><ol>{guia.passos.map((p) => <li key={p}>{p}</li>)}</ol></div>}
      </div>
      {outros.length > 0 && <section className="tut-secao"><h2>Veja também</h2><div className="tut-grade">{outros.map((g) => <Cartao key={g.id} g={g} />)}</div></section>}
    </main>
  )
}
