import { useCallback, useEffect, useRef, useState } from 'react'
import { X, Check, MessageCircle, Phone, Sparkles, Heart, Bell, Navigation, Globe, Share2 } from 'lucide-react'
import { InstagramIcon } from '../icons'
import { registrarEvento } from '../../lib/eventos'
import { useInstaGuia, deveConvidar, marcarConvite, marcarSeguiu, preencherInsta } from '../../lib/guiaInstagram'
import '../../insta.css'

// 3.99.1: o Instagram da MIMO no guia (lib/guiaInstagram.js). Três peças:
//   ConviteInstagram  o modal que aparece antes de qualquer saída da página do salão (5.18: WhatsApp, Ligar, Como
//                     chegar, Instagram do salão, site, Compartilhar) e quando a pessoa vai embora
//   useConviteAntes   o que a página do salão põe no onClickCapture: segura o toque na saída e abre o modal
//   CartaoInstagram   o cartão fixo (página do salão, lista da cidade, "Pedido anotado!", fim do artigo)
//   InstaRodape       o @ no rodapé do site
// Os toques contam (os números ficam na Plataforma › Guia › Instagram, 3.99.2): insta_convite (viu o modal), insta_seguir
// (tocou em Seguir, com a área de onde veio) e insta_direto (foi direto ao salão sem seguir). Nos cartões, data-evento + data-area passam pelo
// aoClicarNaPagina das páginas do guia; onde ele não existe (o artigo, o rodapé), o cartão conta sozinho (manual).

const ICONES = [Sparkles, Heart, Bell]
const mesmaAba = (href) => /^tel:/i.test(href)

function Avatar({ pequeno = false }) {
  return <span className={'gi-anel' + (pequeno ? ' p' : '')} aria-hidden="true"><span><img src="/favicon.svg" alt="" width="32" height="32" /></span></span>
}

// 5.18: os tipos de saída. nao: o resto do botão "Agora não, ..."; feito: o título depois de seguir; ir: o botão final
export const SAIDAS = {
  whatsapp: { Icone: MessageCircle, nao: () => 'chamar o salão', feito: (n) => `Agora é só chamar ${n}`, ir: (n) => `Chamar ${n} no WhatsApp` },
  ligar: { Icone: Phone, nao: () => 'ligar para o salão', feito: (n) => `Agora é só ligar para ${n}`, ir: (n) => `Ligar para ${n}` },
  mapa: { Icone: Navigation, nao: () => 'ver como chegar', feito: () => 'Agora é só ver como chegar', ir: () => 'Ver como chegar' },
  instagram: { Icone: InstagramIcon, nao: () => 'ver o Instagram do salão', feito: (n) => `Agora é só ver o Instagram de ${n}`, ir: (n) => `Ver o Instagram de ${n}` },
  site: { Icone: Globe, nao: () => 'abrir o site do salão', feito: (n) => `Agora é só abrir o site de ${n}`, ir: (n) => `Abrir o site de ${n}` },
  partilha: { Icone: Share2, nao: () => 'compartilhar', feito: () => 'Agora é só compartilhar', ir: (n) => `Compartilhar ${n}` },
  saida: { Icone: X, nao: () => '', feito: () => 'Que bom ter você por aqui', ir: () => 'Continuar na página' },
}
export const tamanho = (Icone, n) => (Icone === InstagramIcon ? { width: n, height: n } : { size: n })

// o modal. destino: { tipo, href } para um link, { tipo, acao } para um botão (Compartilhar) ou { tipo: 'saida' } quando
// a pessoa está indo embora (sem para onde ir: "Agora não" só fecha). previa: na Plataforma, sem fundo e sem abrir nada.
export function ConviteInstagram({ insta, salao, cidade, destino, onFechar, previa = false }) {
  const [fase, setFase] = useState('convite')   // convite | seguiu
  const titulo = useRef(null)
  const c = insta?.convite
  useEffect(() => { if (!previa) titulo.current?.focus() }, [fase, previa])
  useEffect(() => {
    if (previa) return
    const tecla = (e) => { if (e.key === 'Escape') onFechar?.() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [onFechar, previa])
  if (!insta || !c) return null
  const nome = salao || 'o salão'
  const S = SAIDAS[destino?.tipo] ?? SAIDAS.whatsapp
  const saida = destino?.tipo === 'saida'
  const alvo = (href) => (mesmaAba(href) ? {} : { target: '_blank', rel: 'noopener noreferrer' })
  // fecha depois do clique: o link precisa terminar de abrir antes de sair da tela
  const fecharDepois = () => { if (!previa) setTimeout(() => onFechar?.(), 0) }
  const naPrevia = (e) => { if (previa) e.preventDefault() }
  // o botão que leva ao destino: link de verdade quando há endereço; senão roda a ação (ou só fecha, na saída)
  const Ir = ({ className, evento, children }) => (destino?.href
    ? <a className={className} href={destino.href} {...alvo(destino.href)} data-evento={evento} onClick={(e) => { naPrevia(e); fecharDepois() }}>{children}</a>
    : <button type="button" className={className} data-evento={evento} onClick={() => { if (previa) return; onFechar?.(); destino?.acao?.() }}>{children}</button>)

  const folha = (
    <div className="gd-folha gi-folha" role="dialog" aria-modal={previa ? undefined : 'true'} aria-labelledby="gi-titulo">
      {!previa && <button type="button" className="gd-folha-x" onClick={onFechar} aria-label="Fechar"><X size={20} /></button>}
      {fase === 'convite' ? (
        <>
          <div className="gi-perfil"><Avatar /><span><b>@{insta.handle}</b><small>MIMO · guia de salões</small></span></div>
          <h2 id="gi-titulo" ref={titulo} tabIndex={-1} className="gi-titulo">{preencherInsta(c.titulo, { cidade, salao: nome })}</h2>
          {c.texto && <p className="gi-texto">{preencherInsta(c.texto, { cidade, salao: nome })}</p>}
          <ul className="gi-ganhos">
            {c.ganhos.map((g, i) => { const Icone = ICONES[i % ICONES.length]; return <li key={i}><Icone size={17} aria-hidden="true" /><span>{preencherInsta(g, { cidade, salao: nome })}</span></li> })}
          </ul>
          <div className="gi-botoes" data-area="insta_modal">
            <a className="ld-btn ld-primario ld-grande" href={insta.url} target="_blank" rel="noopener noreferrer" data-evento="insta_seguir"
              onClick={(e) => { if (previa) { e.preventDefault(); return } marcarSeguiu(); setFase('seguiu') }}>
              <InstagramIcon width={19} height={19} /> Seguir @{insta.handle}
            </a>
            <Ir className="ld-btn ld-fantasma" evento="insta_direto">
              {saida ? 'Agora não' : <><S.Icone {...tamanho(S.Icone, 17)} /> Agora não, {S.nao(nome)}</>}
            </Ir>
          </div>
          <small className="gi-nota">Leva 2 segundos 💗</small>
        </>
      ) : (
        <div className="gi-feito">
          <span className="gd-folha-ok"><Check size={26} /></span>
          <h2 id="gi-titulo" ref={titulo} tabIndex={-1} className="gi-titulo">Valeu! {S.feito(nome)}</h2>
          <p className="gi-texto">Fique de olho no Instagram da MIMO: toda semana tem salão novo por lá.</p>
          {/* fora de um data-area e sem data-evento: o toque já contou na primeira vez */}
          <div className="gi-botoes">
            <Ir className="ld-btn ld-primario ld-grande">{saida ? S.ir(nome) : <><S.Icone {...tamanho(S.Icone, 19)} /> {S.ir(nome)}</>}</Ir>
          </div>
        </div>
      )}
    </div>
  )
  if (previa) return <div className="gi-previa">{folha}</div>
  return <div className="gd-folha-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar?.() }}>{folha}</div>
}

// que saída é este link? null = fica no site (não é saída)
export function tipoDaSaida(href) {
  if (/^tel:/i.test(href)) return 'ligar'
  if (/^https:\/\/(wa\.me|api\.whatsapp\.com)\//i.test(href)) return 'whatsapp'
  let u = null
  try { u = new URL(href, window.location.href) } catch { return null }
  if (!/^https?:$/.test(u.protocol) || u.host === window.location.host) return null
  if (/(^|\.)instagram\.com$/i.test(u.host)) return 'instagram'
  if (/(^|\.)(waze\.com|goo\.gl)$/i.test(u.host) || /^maps\./i.test(u.host) || (/(^|\.)google\.[a-z.]+$/i.test(u.host) && /^\/maps/i.test(u.pathname))) return 'mapa'
  return 'site'
}

// a página do salão (5.18): o toque em qualquer saída (WhatsApp, Ligar, Como chegar, Instagram do salão, site, e o
// botão Compartilhar, marcado com data-saida) abre o convite antes, em todo toque, até a pessoa tocar em Seguir. E,
// quando ela vai embora (o mouse sai pelo alto da janela, no computador), o convite aparece sempre, uma vez por visita.
// No celular o navegador não avisa que a pessoa vai sair; lá valem os botões.
// Devolve o que pôr no onClickCapture, o modal para montar na página e repassando() (o toque que o convite refaz
// depois do "Agora não" num botão: a página não deve contar de novo).
// 5.134.0: semToque e semSaida calam o convite quando o aviso do anúncio toma aquele momento (AvisoAnuncio.jsx)
export function useConviteAntes({ salao, cidade, desligado = false, semToque = false, semSaida = false } = {}) {
  const insta = useInstaGuia()
  const [destino, setDestino] = useState(null)
  const passar = useRef(false)
  const jaSaiu = useRef(false)
  const aberto = useRef(false)
  useEffect(() => { aberto.current = Boolean(destino) }, [destino])
  const aoClicar = useCallback((e) => {
    if (passar.current) { passar.current = false; return }
    if (desligado || semToque || !insta || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    const el = e.target?.closest?.('a[href], [data-saida]')
    if (!el || el.closest('.gd-folha, .ld-nav, .ld-pe, [data-sem-convite]')) return
    const botao = el.dataset?.saida
    const href = botao ? '' : (el.getAttribute('href') || '')
    // o Instagram da própria MIMO (os cartões "Seguir") não é saída: é o que a gente quer
    if (!botao && (el.dataset?.evento === 'insta_seguir' || href === insta.url)) return
    const tipo = botao || tipoDaSaida(href)
    if (!tipo || !SAIDAS[tipo] || !deveConvidar(insta.convite)) return
    e.preventDefault()
    if (botao) e.stopPropagation()
    marcarConvite()
    registrarEvento('insta_convite', { area: el.closest('[data-area]')?.dataset.area ?? null })
    setDestino(botao ? { tipo, acao: () => { passar.current = true; el.click() } } : { href, tipo })
  }, [insta, desligado, semToque])
  // indo embora: o mouse sai pelo alto da janela (a barra de endereço, as abas, o botão de fechar)
  useEffect(() => {
    if (desligado || semSaida || !insta?.convite?.ligado) return
    const saindo = (e) => {
      if (e.relatedTarget || e.clientY > 0 || jaSaiu.current || aberto.current) return
      if (!deveConvidar(insta.convite, Date.now(), { saida: true })) return
      jaSaiu.current = true
      marcarConvite()
      registrarEvento('insta_convite', { area: 'saida' })
      setDestino({ tipo: 'saida' })
    }
    document.addEventListener('mouseout', saindo)
    return () => document.removeEventListener('mouseout', saindo)
  }, [insta, desligado, semSaida])
  const fechar = useCallback(() => setDestino(null), [])
  const repassando = useCallback(() => passar.current, [])
  const modal = destino && insta ? <ConviteInstagram insta={insta} salao={salao} cidade={cidade} destino={destino} onFechar={fechar} /> : null
  return { aoClicar, modal, repassando }
}

// o cartão fixo. area: de onde veio o toque no Desempenho. manual: a página não tem o aoClicarNaPagina (conta aqui).
// secao: já vem embrulhado na seção do guia (some inteiro sem @)
export function CartaoInstagram({ titulo, texto, botao = 'Seguir', area, manual = false, empilha = false, primario = false, className = '', secao = false }) {
  const insta = useInstaGuia()
  if (!insta) return null
  const cartao = (
    <div className={'gi-cartao' + (empilha ? ' empilha' : '') + (className ? ' ' + className : '')} data-area={area}>
      <Avatar pequeno />
      <div><strong>{titulo}</strong><small>{String(texto ?? '').replaceAll('{@}', '@' + insta.handle)}</small></div>
      <a className={'ld-btn ' + (primario ? 'ld-primario' : 'ld-fantasma')} href={insta.url} target="_blank" rel="noopener noreferrer"
        data-evento="insta_seguir" onClick={() => { marcarSeguiu(); if (manual) registrarEvento('insta_seguir', { area }) }}>
        <InstagramIcon width={16} height={16} /> {botao === 'handle' ? `Seguir @${insta.handle}` : botao}
      </a>
    </div>
  )
  return secao ? <section className="gd-sec gi-sec" aria-label="A MIMO no Instagram"><div className="gd-wrap">{cartao}</div></section> : cartao
}

// o @ no rodapé do site (o aoClicarNaPagina não conta nada do rodapé: conta aqui)
export function InstaRodape() {
  const insta = useInstaGuia()
  if (!insta) return null
  return (
    <a className="gi-pe" href={insta.url} target="_blank" rel="noopener noreferrer" aria-label={`Instagram da MIMO, @${insta.handle}`}
      onClick={() => { marcarSeguiu(); registrarEvento('insta_seguir', { area: 'insta_rodape' }) }}>
      <InstagramIcon width={18} height={18} /> @{insta.handle}
    </a>
  )
}
