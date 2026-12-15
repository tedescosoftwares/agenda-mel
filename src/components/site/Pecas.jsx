import { useEffect, useRef, useState } from 'react'
import { carregarCidades } from '../../lib/guiaPublico'
import { rotaDaCidade } from '../../lib/guia'
import { Link } from 'react-router-dom'
import { ChevronDown, Menu, X, LogOut, ArrowRight } from 'lucide-react'
import { MarcaIcon } from '../icons'
import { urlDoAmbiente } from '../../lib/ambiente'
import { useAuth } from '../../context/AuthContext'
import Avatar from '../Avatar'
import { useWhats } from './Whats'
import { PAGINAS_SEO } from '../../conteudo/paginasSeo'
import { paginasPublicas } from '../../lib/conteudoPublico'
import { normalizarPagina, rotuloRodape, HUB_AUTONOMA } from '../../lib/paginas'
import { InstaRodape } from '../guia/SigaInstagram'

// As peças do site público (mimo.com.vc): barra, rodapé, fotos, logo,
// coração de pincel e o "aparece ao rolar". A landing e as páginas de
// SEO/blog usam as mesmas, para o site inteiro parecer uma casa só.

export const comecarEm = (tipo) => urlDoAmbiente('pro', tipo ? `/comecar?tipo=${tipo}` : '/comecar')
export const entrarEm = () => urlDoAmbiente('pro', '/pro/entrar')

// Quem está logada, do jeito que o site mostra (2.60): nome, foto, o que
// ela é e para onde vai o botão. A landing não redireciona: vira a casa.
export function useQuemLogada() {
  const { user, role, profile, salao, negocio, professional, loading, signOut } = useAuth()
  if (loading || !user) return null
  const casa = negocio ?? salao
  const nomePessoa = profile?.full_name || user.email || 'Você'
  if (role === 'admin') return { nome: casa?.name || nomePessoa, sub: 'Salão · MIMO Pro', foto: casa?.logo_url || null, destino: urlDoAmbiente('pro', '/admin'), acao: 'Abrir meu painel', externo: true, signOut }
  if (role === 'profissional') return { nome: professional?.name || nomePessoa, sub: casa?.tipo === 'autonoma' ? 'Autônoma · MIMO Pro' : 'Profissional · MIMO Pro', foto: professional?.photo_url || null, destino: urlDoAmbiente('pro', '/pro/agenda'), acao: 'Abrir minha agenda', externo: true, signOut }
  if (role === 'plataforma') return { nome: nomePessoa, sub: 'Plataforma', foto: null, destino: '/plataforma', acao: 'Abrir a plataforma', externo: false, signOut }
  return { nome: nomePessoa, sub: 'Cliente · MIMO', foto: null, destino: '/cliente/home', acao: 'Abrir minha agenda', externo: false, signOut }
}

export function Coracao({ className }) {
  return (
    <svg viewBox="0 0 64 60" className={className} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M32 54 C 12 40, 4 29, 7 17 C 10 7, 22 5, 31 16 C 41 5, 54 7, 57 17 C 60 29, 52 40, 32 54 Z" />
      <path d="M33 51 C 15 38, 9 28, 11 19" strokeWidth="4" opacity="0.55" />
    </svg>
  )
}

// a marca como nos cartazes: MIMO em caixa alta com o coração sobre o i
export function MarcaCartaz() {
  return (
    <span className="ld-cz-marca" aria-label="mimo">
      <span className="ld-cz-marca-nome">M<b>i<Coracao /></b>MO</span>
      <small>agenda de salão</small>
    </span>
  )
}

// as fotos do pacote da marca: WebP em dois tamanhos, preguiçosas
// fora do herói. A alt descreve a cena, não repete o título.
export function Foto({ nome, alt, className = '', prioridade = false, largura = 'coluna' }) {
  // 'coluna': metade da tela no PC (herói, blocos lado a lado); 'cheia': a largura toda (faixas, produto real)
  // as fotos são recortadas (object-fit: cover): pedir um pouco mais largo que a caixa evita o estouro em tela 2x
  const sizes = largura === 'cheia' ? '(max-width: 700px) 100vw, min(100vw, 1200px)' : '(max-width: 700px) 100vw, min(70vw, 1000px)'
  return (
    <img
      className={'ld-foto ' + className}
      src={`/imagens/${nome}-1400.webp`}
      srcSet={`/imagens/${nome}-720.webp 720w, /imagens/${nome}-1400.webp 1400w, /imagens/${nome}-2200.webp 2200w, /imagens/${nome}-3300.webp 3300w`}
      sizes={sizes}
      alt={alt}
      loading={prioridade ? 'eager' : 'lazy'}
      fetchPriority={prioridade ? 'high' : 'auto'}
      decoding="async"
    />
  )
}

// o logo em arquivo (public/): `pro` para as páginas que falam com o salão; `claro` para fundo escuro
export function Logo({ altura = 40, pro = false, claro = false }) {
  return <img src={`/mimo${pro ? '-pro' : ''}-logo${claro ? '-claro' : ''}.svg`} alt={pro ? 'MIMO Pro' : 'MIMO'} height={altura} style={{ height: altura, width: 'auto' }} />
}

// aparece quando entra na tela (uma vez só)
// `chave` muda quando a página passa de 'carregando' para 'com conteúdo':
// aí o ref existe e os observadores nascem de verdade
export function useRevelar(chave = true) {
  const ref = useRef(null)
  useEffect(() => {
    const raiz = ref.current
    if (!raiz || !('IntersectionObserver' in window) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
    raiz.classList.add('ld-anima')
    const io = new IntersectionObserver((es) => {
      for (const e of es) if (e.isIntersecting) { e.target.classList.add('ld-vis'); io.unobserve(e.target) }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 })
    const olhar = () => raiz.querySelectorAll('.ld-rv:not(.ld-vis)').forEach((el) => io.observe(el))
    olhar()
    // o conteúdo que chega depois (artigos do banco, fotos) também entra
    const mo = new MutationObserver(olhar)
    mo.observe(raiz, { childList: true, subtree: true })
    return () => { io.disconnect(); mo.disconnect(); raiz.classList.remove('ld-anima') }
  }, [chave])
  return ref
}

// como='h1' quando o cabeçalho é o título da página (blog, planos, sobre): toda página precisa de um H1
export function Cabeca({ kicker, titulo, children, centro = false, claro = false, como: Tag = 'h2' }) {
  return (
    <div className={'ld-cabeca ld-rv' + (centro ? ' ld-centro' : '') + (claro ? ' ld-cabeca-clara' : '')}>
      <span className="ld-kicker">{kicker}</span>
      <Tag>{titulo.map((l, i) => <span key={i}>{l}</span>)}</Tag>
      {children && <p>{children}</p>}
    </div>
  )
}


// os links da barra apontam para as seções da landing; fora dela viram
// endereço completo (/#saloes), e "Conteúdos" vai para o blog
const LINKS = [['/#saloes', 'Para salões'], ['/#assistente', 'Assistente'], ['/#funcionalidades', 'Funcionalidades'], ['/#planos', 'Planos'], ['/blog', 'Conteúdos'], ['/saloes', 'Guia de salões']]

export function NavSite() {
  const [menu, setMenu] = useState(false)
  const [entrarAberto, setEntrarAberto] = useState(false)
  const entrarRef = useRef(null)
  const logada = useQuemLogada()
  const comecar = comecarEm
  const entrar = entrarEm()

  useEffect(() => {
    if (!menu && !entrarAberto) return
    const tecla = (e) => { if (e.key === 'Escape') { setMenu(false); setEntrarAberto(false) } }
    const fora = (e) => { if (entrarRef.current && !entrarRef.current.contains(e.target)) setEntrarAberto(false) }
    window.addEventListener('keydown', tecla)
    document.addEventListener('pointerdown', fora)
    return () => { window.removeEventListener('keydown', tecla); document.removeEventListener('pointerdown', fora) }
  }, [menu, entrarAberto])
  const links = LINKS

  return (
      <header className="ld-nav">
        <div className="ld-wrap ld-nav-in">
          <Link to="/" className="ld-logo" aria-label="MIMO, início"><Logo altura={64} pro /></Link>
          <nav className="ld-links" aria-label="Seções">{links.map(([h, t]) => (h.startsWith('/#') ? <a key={h} href={h}>{t}</a> : <Link key={h} to={h}>{t}</Link>))}</nav>
          <div className="ld-acoes">
            {logada ? (
              <div className="ld-entrar ld-conta" ref={entrarRef}>
                <button className="ld-conta-chip" aria-haspopup="menu" aria-expanded={entrarAberto} onClick={() => setEntrarAberto((a) => !a)}>
                  <Avatar nome={logada.nome} foto={logada.foto} />
                  <span className="ld-conta-texto"><b>{logada.nome}</b><small>{logada.sub}</small></span>
                  <ChevronDown size={16} />
                </button>
                {entrarAberto && (
                  <div className="ld-entrar-menu ld-conta-menu" role="menu">
                    {logada.externo ? <a role="menuitem" href={logada.destino}><ArrowRight size={18} /><span><b>{logada.acao}</b><small>{logada.sub}</small></span></a> : <Link role="menuitem" to={logada.destino}><ArrowRight size={18} /><span><b>{logada.acao}</b><small>{logada.sub}</small></span></Link>}
                    <button role="menuitem" type="button" onClick={() => { setEntrarAberto(false); logada.signOut() }}><LogOut size={18} /><span><b>Sair</b><small>desta conta, nos dois endereços</small></span></button>
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="ld-entrar" ref={entrarRef}>
                  <button className="ld-btn ld-fantasma" aria-haspopup="menu" aria-expanded={entrarAberto} onClick={() => setEntrarAberto((a) => !a)}>Entrar <ChevronDown size={16} /></button>
                  {entrarAberto && (
                    <div className="ld-entrar-menu" role="menu">
                      <a role="menuitem" href={entrar}><MarcaIcon width={22} height={19} id="ld-en-pro" /><span><b>MIMO Pro</b><small>Salão e profissional · pro.mimo.com.vc</small></span></a>
                      <Link role="menuitem" to="/entrar"><MarcaIcon width={22} height={19} id="ld-en-cli" /><span><b>MIMO</b><small>Cliente: entrar com o código · mimo.com.vc</small></span></Link>
                    </div>
                  )}
                </div>
                <a className="ld-btn ld-primario" href={comecar()}>Começar agora</a>
              </>
            )}
            <button className="ld-menu-btn" aria-label={menu ? 'Fechar menu' : 'Abrir menu'} aria-expanded={menu} onClick={() => setMenu((m) => !m)}>{menu ? <X size={22} /> : <Menu size={22} />}</button>
          </div>
        </div>
        {menu && (
          <div className="ld-menu" onClick={() => setMenu(false)}>
            {links.map(([h, t]) => (h.startsWith('/#') ? <a key={h} href={h}>{t}</a> : <Link key={h} to={h}>{t}</Link>))}
            {logada ? (
              <div className="ld-menu-entrar ld-menu-conta">
                <span className="ld-menu-conta-quem"><Avatar nome={logada.nome} foto={logada.foto} /><span><b>{logada.nome}</b><small>{logada.sub}</small></span></span>
                {logada.externo ? <a className="ld-btn ld-primario" href={logada.destino}>{logada.acao}</a> : <Link className="ld-btn ld-primario" to={logada.destino}>{logada.acao}</Link>}
                <button type="button" className="ld-btn ld-fantasma" onClick={() => logada.signOut()}><LogOut size={16} /> Sair</button>
              </div>
            ) : (
              <>
                <a className="ld-btn ld-primario" href={comecar()}>Começar agora</a>
                <div className="ld-menu-entrar">
                  <span>Entrar</span>
                  <a href={entrar}><b>MIMO Pro</b><small>salão e profissional</small></a>
                  <Link to="/entrar"><b>MIMO</b><small>cliente, com o código</small></Link>
                </div>
              </>
            )}
          </div>
        )}
      </header>
  )
}

// as soluções e as páginas por profissão, no rodapé de todas as páginas:
// é por aqui que o Google (e a dona do salão) chegam em cada uma
// as cidades publicadas no guia, para o rodapé (até 8, as com mais salões primeiro)
let cidadesLembradas = null
function useCidadesDoGuia() {
  const [cidades, setCidades] = useState(cidadesLembradas ?? [])
  useEffect(() => {
    if (cidadesLembradas) return
    let vivo = true
    carregarCidades().then((c) => { cidadesLembradas = (Array.isArray(c) ? c : []).slice(0, 8); if (vivo) setCidades(cidadesLembradas) }).catch(() => {})
    return () => { vivo = false }
  }, [])
  return cidades
}

export function PeSite() {
  // as cidades do guia (3.14): lidas uma vez por sessão; sem banco (ou no demo vazio), só o link do guia
  const cidadesDoGuia = useCidadesDoGuia()
  const entrar = entrarEm()
  const zap = useWhats('contato')
  // o rodapé lista tudo que existe: as páginas do código abrem na hora, as da Plataforma chegam logo depois
  const [todas, setTodas] = useState(() => PAGINAS_SEO.map(normalizarPagina))
  useEffect(() => { let vivo = true; paginasPublicas().then((t) => vivo && setTodas(t)); return () => { vivo = false } }, [])
  const ordenar = (l) => [...l].sort((a, b) => a.ordem - b.ordem)
  const solucoes = ordenar(todas.filter((p) => p.rodapeMostrar && p.tipo !== 'profissao' && p.rota !== HUB_AUTONOMA))
  const profissionais = ordenar(todas.filter((p) => p.rodapeMostrar && (p.tipo === 'profissao' || p.rota === HUB_AUTONOMA)))
  return (
      <footer className="ld-pe">
        <div className="ld-wrap ld-pe-in">
          <div>
            <Logo altura={64} pro />
            <p>Beleza, organização e relacionamento.</p>
            <InstaRodape />
          </div>
          <nav className="ld-pe-colunas" aria-label="Rodapé">
            <div>
              <strong>Soluções</strong>
              {solucoes.map((p) => <Link key={p.rota} to={p.rota}>{rotuloRodape(p)}</Link>)}
            </div>
            <div>
              <strong>Por especialidade</strong>
              {profissionais.map((p) => <Link key={p.rota} to={p.rota}>{rotuloRodape(p)}</Link>)}
            </div>
            <div>
              <strong>MIMO</strong>
              <Link to="/planos">Planos</Link>
              <Link to="/sobre">Sobre</Link>
              <Link to="/blog">Blog</Link>
              <Link to="/saloes">Guia de salões</Link>
              {cidadesDoGuia.map((c) => <Link key={c.cidade_slug} to={rotaDaCidade(c.cidade_slug)}>Salões em {c.cidade}</Link>)}
              <Link to="/contato">Contato</Link>
              <a href={zap.href} target="_blank" rel="noopener noreferrer">WhatsApp {zap.bonito}</a>
              <Link to="/termos">Termos de uso</Link>
              <Link to="/privacidade">Privacidade</Link>
              <Link to="/entrar">Sou cliente</Link>
              <a href={entrar}>Sou profissional</a>
            </div>
          </nav>
          <div className="ld-pe-fim">mimo.com.vc<br />© {new Date().getFullYear()} MIMO Desenvolvimento Ltda</div>
        </div>
      </footer>
  )
}
