import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import Portal from '../Portal'
import { ANUNCIOS_NO_GUIA, carregarAnuncios, anuncioDaVez, contarAnuncio } from '../../lib/guiaAnuncios'
import '../../guia-anuncios.css'

// O cartão do anúncio, do jeito que aparece no guia e na prévia da Plataforma. Três formatos:
//   faixa     larga, com a foto ao lado: no meio e mais abaixo das páginas de lista, no computador
//   compacto  uma linha com foto quadrada, título e botão: no alto das páginas, no computador
//   mini      o do celular, em qualquer lugar: foto quadrada, título em até duas linhas e o botão
// A palavra "Publicidade" vai sempre, com o nome de quem anuncia. O link abre em outra aba e é marcado como
// patrocinado para o buscador. 5.133.6: contorno e fundo na cor da marca, para o anúncio não passar apagado.
// 5.134.3: a foto pequena do celular (o cartão do alto e a tira presa) aparece inteira, sem corte. A caixa toma o
// formato da foto, mais larga para foto deitada e mais alta para foto em pé, mantendo mais ou menos a mesma área; a
// proporção da caixa vai só de 0,72 a 1,6, e o que passar disso é completado com a própria foto desfocada.
function Foto({ src, className, base, teto }) {
  const [r, setR] = useState(1)
  const s = Math.sqrt(Math.min(1.6, Math.max(0.72, r)))
  let largura = base * s
  let altura = base / s
  if (teto && altura > teto) { largura *= teto / altura; altura = teto }
  return (
    <span className={className + ' ga-foto-inteira'} style={{ width: Math.round(largura), height: Math.round(altura), '--ga-foto': `url(${JSON.stringify(src)})` }}>
      <img src={src} alt="" loading="lazy" decoding="async" ref={(i) => { if (i?.complete && i.naturalWidth && i.naturalHeight) setR(i.naturalWidth / i.naturalHeight) }} onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) setR(i.naturalWidth / i.naturalHeight) }} />
    </span>
  )
}

export function CartaoAnuncio({ anuncio: a, formato = 'faixa', previa = false, onClick }) {
  return (
    <a className={'ga-cartao ga-f-' + formato + (a.imagem ? '' : ' ga-sem-imagem')} href={previa ? undefined : a.link} target="_blank" rel="sponsored nofollow noopener noreferrer" onClick={onClick} data-teste="ga-cartao">
      {a.imagem && (formato === 'mini' ? <Foto src={a.imagem} className="ga-imagem" base={104} /> : <span className="ga-imagem"><img src={a.imagem} alt="" loading="lazy" decoding="async" /></span>)}
      <span className="ga-corpo">
        <span className="ga-selo"><b>Publicidade</b><span>{a.anunciante || 'Anunciante'}</span></span>
        <strong className="ga-titulo">{a.titulo || 'O título do anúncio'}</strong>
        {a.texto && <span className="ga-texto">{a.texto}</span>}
        <span className="ga-botao">{a.botao || 'Saiba mais'} <ArrowUpRight size={16} aria-hidden="true" /></span>
      </span>
    </a>
  )
}

// A tira que fica presa na tela do celular durante a rolagem (e a prévia dela na Plataforma)
export function TiraAnuncio({ anuncio: a, previa = false, onClick }) {
  return (
    <a className="ga-tira" href={previa ? undefined : a.link} target="_blank" rel="sponsored nofollow noopener noreferrer" onClick={onClick}>
      {a.imagem && <Foto src={a.imagem} className="ga-tira-foto" base={58} teto={58} />}
      <span className="ga-tira-texto"><small>Publicidade · {a.anunciante || 'Anunciante'}</small><strong>{a.titulo || 'O título do anúncio'}</strong></span>
      <span className="ga-tira-botao">Ver <ArrowUpRight size={14} aria-hidden="true" /></span>
    </a>
  )
}

// a tela é de celular? (o formato "mini" e a tira presa só existem nela)
function useCelular() {
  const [sim, setSim] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 640px)').matches)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined
    const m = window.matchMedia('(max-width: 640px)')
    const muda = () => setSim(m.matches)
    m.addEventListener?.('change', muda)
    return () => m.removeEventListener?.('change', muda)
  }, [])
  return sim
}

// O espaço numa página do guia. Sem anúncio no ar para aquela cidade, categoria e posição, não ocupa lugar nenhum.
// Conta "viu" quando metade do cartão fica um segundo na tela, e "clicou" no toque.
//   embrulho: a classe do elemento em volta ('ga-faixa' ocupa a linha inteira da grade de salões)
//   compacto: no computador, o formato de uma linha (o do alto das páginas); no celular é sempre o mini
//   vez:      o lugar na página; com mais de um anúncio no ar, cada lugar mostra um diferente
//   grudar:   no celular, quando este espaço sai da tela na rolagem, uma tira do mesmo anúncio fica presa na tela.
//             'topo': logo abaixo do menu (a página do salão, que já tem a barra "Quero marcar aqui" embaixo);
//             'base': embaixo, flutuando (as páginas de lista, que já têm a busca e os bairros presos no alto).
export default function Publicidade({ cidade, categoria, posicao = 'lista', embrulho = 'ga-faixa', compacto = posicao === 'salao', vez = 0, grudar = false }) {
  const [anuncio, setAnuncio] = useState(null)
  const ref = useRef(null)
  const celular = useCelular()
  const onde = grudar === true ? 'topo' : grudar || null
  const [passou, setPassou] = useState(false)     // o espaço do alto já rolou para cima da tela
  const [altoDoMenu, setAltoDoMenu] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!onde || !anuncio || !el || typeof IntersectionObserver === 'undefined') return undefined
    const menu = document.querySelector('.ld-nav')
    const medir = () => setAltoDoMenu(menu ? Math.round(menu.getBoundingClientRect().height) : 0)
    medir()
    const olho = new IntersectionObserver(([e]) => setPassou(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 })
    olho.observe(el)
    window.addEventListener('resize', medir)
    return () => { olho.disconnect(); window.removeEventListener('resize', medir) }
  }, [onde, anuncio])
  useEffect(() => {
    if (!ANUNCIOS_NO_GUIA) return undefined
    let vivo = true
    carregarAnuncios(cidade, categoria, posicao).then((l) => { if (vivo) setAnuncio(anuncioDaVez(l, vez)) })
    return () => { vivo = false }
  }, [cidade, categoria, posicao, vez])
  useEffect(() => {
    const el = ref.current
    if (!anuncio || !el || typeof IntersectionObserver === 'undefined') return undefined
    let t = null
    const olho = new IntersectionObserver(([e]) => {
      clearTimeout(t)
      if (e.isIntersecting) t = setTimeout(() => { contarAnuncio(anuncio.id, 'visto'); olho.disconnect() }, 1000)
    }, { threshold: 0.5 })
    olho.observe(el)
    return () => { clearTimeout(t); olho.disconnect() }
  }, [anuncio])
  if (!ANUNCIOS_NO_GUIA || !anuncio) return null
  const presa = Boolean(onde) && celular && passou
  const lugar = embrulho === 'ga-acima' ? 'alto' : 'lista'   // de onde veio o clique (445)
  return (
    <aside className={embrulho} ref={ref} aria-label="Publicidade" data-sem-convite>
      <CartaoAnuncio anuncio={anuncio} formato={celular ? 'mini' : compacto ? 'compacto' : 'faixa'} onClick={() => contarAnuncio(anuncio.id, 'clique', lugar)} />
      {onde && celular && <Portal>
        <div className={'ga-grudado ga-g-' + onde + (presa ? ' on' : '')} style={onde === 'topo' ? { top: altoDoMenu } : undefined} inert={!presa} data-sem-convite data-teste="ga-grudado">
          <TiraAnuncio anuncio={anuncio} onClick={() => contarAnuncio(anuncio.id, 'clique', 'tira')} />
        </div>
      </Portal>}
    </aside>
  )
}
