import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, X } from 'lucide-react'
import Portal from '../Portal'
import { ANUNCIOS_NO_GUIA, carregarAnuncios, anuncioDaVez, contarAnuncio } from '../../lib/guiaAnuncios'
import '../../guia-anuncios.css'

// fechar a tira presa vale para a visita (a marca fica na aba e some com ela; não identifica ninguém)
const CHAVE_FECHADA = 'mimo-anuncio-fechado'

// O cartão do anúncio, do jeito que aparece no guia e na prévia da Plataforma. Dois formatos: a faixa (na lista, no
// computador) e o compacto, com foto pequena (na página do salão sempre, e na lista quando a tela é de celular). A palavra "Publicidade" vai sempre,
// com o nome de quem anuncia. O link abre em outra aba e é marcado como patrocinado para o buscador.
export function CartaoAnuncio({ anuncio: a, compacto = false, previa = false, onClick }) {
  return (
    <a className={'ga-cartao ' + (compacto ? 'ga-salao' : 'ga-lista') + (a.imagem ? '' : ' ga-sem-imagem')} href={previa ? undefined : a.link} target="_blank" rel="sponsored nofollow noopener noreferrer" onClick={onClick} data-teste="ga-cartao">
      {a.imagem && <span className="ga-imagem"><img src={a.imagem} alt="" loading="lazy" decoding="async" /></span>}
      <span className="ga-corpo">
        <span className="ga-selo">Publicidade<span> · {a.anunciante || 'Anunciante'}</span></span>
        <strong className="ga-titulo">{a.titulo || 'O título do anúncio'}</strong>
        {a.texto && <span className="ga-texto">{a.texto}</span>}
        <span className="ga-botao"><span className="ga-botao-txt">{a.botao || 'Saiba mais'}</span> <ArrowUpRight size={15} aria-hidden="true" /></span>
      </span>
    </a>
  )
}

// O espaço numa página do guia. Sem anúncio no ar para aquela cidade, categoria e posição, não ocupa lugar nenhum.
// Conta "viu" quando metade do cartão fica um segundo na tela, e "clicou" no toque.
//   embrulho: a classe do elemento em volta ('ga-faixa' ocupa a linha inteira da grade de salões)
//   compacto: o formato pequeno (o da página do salão e o do alto das páginas de lista)
//   vez:      o lugar na página; com mais de um anúncio no ar, cada lugar mostra um diferente
//   grudar:   no celular, quando este espaço sai da tela na rolagem, uma tira fina do mesmo anúncio fica presa logo
//             abaixo do menu (como a barra "Quero marcar aqui" fica presa embaixo). Tem um X: fechou, não volta na visita.
export default function Publicidade({ cidade, categoria, posicao = 'lista', embrulho = 'ga-faixa', compacto = posicao === 'salao', vez = 0, grudar = false }) {
  const [anuncio, setAnuncio] = useState(null)
  const ref = useRef(null)
  const [passou, setPassou] = useState(false)     // o espaço do alto já rolou para cima da tela
  const [fechada, setFechada] = useState(() => { try { return sessionStorage.getItem(CHAVE_FECHADA) === '1' } catch { return false } })
  const [altoDoMenu, setAltoDoMenu] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!grudar || !anuncio || !el || typeof IntersectionObserver === 'undefined') return undefined
    const menu = document.querySelector('.ld-nav')
    const medir = () => setAltoDoMenu(menu ? Math.round(menu.getBoundingClientRect().height) : 0)
    medir()
    const olho = new IntersectionObserver(([e]) => setPassou(!e.isIntersecting && e.boundingClientRect.top < 0), { threshold: 0 })
    olho.observe(el)
    window.addEventListener('resize', medir)
    return () => { olho.disconnect(); window.removeEventListener('resize', medir) }
  }, [grudar, anuncio])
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
  return (
    <aside className={embrulho} ref={ref} aria-label="Publicidade" data-sem-convite>
      <CartaoAnuncio anuncio={anuncio} compacto={compacto} onClick={() => contarAnuncio(anuncio.id, 'clique')} />
      {grudar && <Portal>
        <div className={'ga-grudado' + (passou && !fechada ? ' on' : '')} style={{ top: altoDoMenu }} inert={!(passou && !fechada)} data-sem-convite data-teste="ga-grudado">
          <a href={anuncio.link} target="_blank" rel="sponsored nofollow noopener noreferrer" onClick={() => contarAnuncio(anuncio.id, 'clique')}>
            {anuncio.imagem && <img src={anuncio.imagem} alt="" loading="lazy" decoding="async" />}
            <span className="ga-grudado-texto"><small>Publicidade · {anuncio.anunciante}</small><strong>{anuncio.titulo}</strong></span>
            <span className="ga-grudado-seta" aria-hidden="true"><ArrowUpRight size={15} /></span>
          </a>
          <button type="button" aria-label="Fechar a publicidade" onClick={() => { setFechada(true); try { sessionStorage.setItem(CHAVE_FECHADA, '1') } catch { /* sem armazenamento: fecha só nesta página */ } }}><X size={15} /></button>
        </div>
      </Portal>}
    </aside>
  )
}
