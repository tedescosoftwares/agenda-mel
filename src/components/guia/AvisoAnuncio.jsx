import { useCallback, useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, X } from 'lucide-react'
import { SAIDAS, tamanho, tipoDaSaida } from './SigaInstagram'
import { ANUNCIOS_NO_GUIA, carregarAnuncios, anuncioDaVez, contarAnuncio, carregarAvisos, avisoJaVisto, marcarAviso, SEGUNDOS_PADRAO } from '../../lib/guiaAnuncios'
import '../../guia-anuncios.css'

const mesmaAba = (href) => /^tel:/i.test(href)
// 5.134.1: no aviso de contato, a página leva a pessoa sozinha depois da contagem
const INDO = {
  whatsapp: (n) => `o WhatsApp de ${n}`, ligar: (n) => `a ligação para ${n}`, mapa: (n) => `o caminho até ${n}`,
  instagram: (n) => `o Instagram de ${n}`, site: (n) => `o site de ${n}`,
}

// 5.134.0: o anúncio em tela cheia, na página do salão. Aparece antes de a pessoa sair para o WhatsApp (ou a ligação,
// o mapa, o site...) e, no computador, quando o mouse sobe para fechar a aba. O botão para seguir o caminho dela fica
// sempre à vista, logo abaixo do botão do anúncio: nada de contagem regressiva nem de esconder a saída.
// 5.134.1: no aviso de contato não há mais dois botões lado a lado (o anúncio também pode levar a um WhatsApp, e dois
// "chamar no WhatsApp" na mesma tela confundem). No lugar, uma contagem no alto (5 segundos por padrão; desde a 5.138.0 a Plataforma escolhe de 3 a 15): "Abrindo o WhatsApp de
// tal salão em 5", a frase dos anunciantes, o anúncio, e no fim da contagem a página leva a pessoa ao contato. O "Ir
// agora" fica ao lado da contagem para quem não quer esperar. Se ela toca no anúncio, a contagem para (senão o
// WhatsApp abriria por cima do anunciante) e, na volta, a tela mostra o botão do salão.
// A ida automática é na mesma aba: depois de 5 segundos o navegador não deixa mais abrir aba nova sem um toque. No
// celular isso abre o aplicativo do WhatsApp e a página do guia continua onde estava.
//   destino  { tipo, href } para um link, { tipo: 'saida' } quando ela está indo embora
//   origem   aviso_contato | aviso_saida (para a Plataforma saber de onde veio o clique)
//   previa   na Plataforma: sem fundo e sem abrir nada
export function AvisoAnuncio({ anuncio: a, destino, salao, origem = 'aviso_contato', onFechar, previa = false, segundos = SEGUNDOS_PADRAO }) {
  const [fase, setFase] = useState('anuncio')   // anuncio | viu (tocou no anúncio; falta seguir o caminho dela)
  const contando = destino?.tipo !== 'saida' && Boolean(destino?.href)
  const [resta, setResta] = useState(segundos)   // 5.138.0: a duração é escolha da Plataforma (avisos.segundos)
  const foi = useRef(false)
  const [razao, setRazao] = useState(null)   // largura ÷ altura da foto, para a caixa do celular
  useEffect(() => {
    if (!contando || previa || fase !== 'anuncio') return undefined
    // com a página em segundo plano a contagem espera: ninguém é levada sem estar olhando
    const t = setInterval(() => { if (!document.hidden) setResta((r) => r - 1) }, 1000)
    return () => clearInterval(t)
  }, [contando, previa, fase])
  useEffect(() => {
    if (!contando || previa || fase !== 'anuncio' || resta > 0 || foi.current) return
    foi.current = true
    onFechar?.()
    window.location.assign(destino.href)
  }, [resta, contando, previa, fase, destino, onFechar])
  const titulo = useRef(null)
  useEffect(() => { if (!previa) titulo.current?.focus() }, [fase, previa])
  useEffect(() => {
    if (previa) return undefined
    const tecla = (e) => { if (e.key === 'Escape') onFechar?.() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [onFechar, previa])
  const nome = salao || 'o salão'
  const saida = destino?.tipo === 'saida'
  const S = SAIDAS[destino?.tipo] ?? SAIDAS.whatsapp
  const alvo = (href) => (mesmaAba(href) ? {} : { target: '_blank', rel: 'noopener noreferrer' })
  const fecharDepois = () => { if (!previa) setTimeout(() => onFechar?.(), 0) }
  // (trocar de fase também espera o clique terminar: se o link some da tela antes, o navegador não abre a aba)
  // o botão que segue o caminho dela: link de verdade quando há endereço; senão roda a ação (ou só fecha, na saída)
  const seguir = (className, conteudo) => (destino?.href
    ? <a className={className} href={destino.href} {...alvo(destino.href)} onClick={(e) => { if (previa) { e.preventDefault(); return } fecharDepois() }} data-teste="ga-aviso-seguir">{conteudo}</a>
    : <button type="button" className={className} onClick={() => { if (previa) return; onFechar?.(); destino?.acao?.() }} data-teste="ga-aviso-seguir">{conteudo}</button>)
  const folha = (
    <div className={'gd-folha ga-aviso' + (a.imagem ? '' : ' ga-aviso-sem-imagem') + (contando && fase === 'anuncio' ? ' ga-aviso-contando' : '')} role="dialog" aria-modal={previa ? undefined : 'true'} aria-labelledby="ga-aviso-t" data-teste="ga-aviso">
      {!previa && <button type="button" className="gd-folha-x" onClick={onFechar} aria-label="Fechar"><X size={20} /></button>}
      {fase === 'anuncio' ? <>
        {contando && <div className="ga-aviso-indo" data-teste="ga-aviso-indo">
          <span className="ga-aviso-conta" aria-hidden="true">{Math.max(resta, 0)}</span>
          <p><strong>Abrindo {(INDO[destino.tipo] ?? INDO.whatsapp)(nome)}</strong><small>Enquanto isso, aproveite as ofertas dos nossos anunciantes.</small></p>
          {seguir('ga-aviso-agora', 'Ir agora')}
          <i className="ga-aviso-barra" aria-hidden="true"><b style={previa ? { animation: 'none' } : { animationDuration: segundos + 's' }} /></i>
        </div>}
        {/* 5.134.2: no celular a foto aparece inteira, sem corte; a caixa toma o formato dela (e o fundo é a própria foto, desfocada, quando sobra lado) */}
        {a.imagem && <div className="ga-aviso-imagem" style={{ '--ga-razao': razao || undefined, '--ga-foto': `url(${JSON.stringify(a.imagem)})` }}>
          <img src={a.imagem} alt="" decoding="async" onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth && i.naturalHeight) setRazao(i.naturalWidth / i.naturalHeight) }} />
        </div>}
        <div className="ga-aviso-corpo">
          <span className="ga-selo"><b>Publicidade</b><span>{a.anunciante || 'Anunciante'}</span></span>
          <h2 id="ga-aviso-t" ref={titulo} tabIndex={-1} className="ga-aviso-titulo">{a.titulo || 'O título do anúncio'}</h2>
          {a.texto && <p className="ga-aviso-texto">{a.texto}</p>}
          <div className="ga-aviso-botoes">
            <a className="ga-botao ga-aviso-ver" href={previa ? undefined : a.link} target="_blank" rel="sponsored nofollow noopener noreferrer" data-teste="ga-aviso-ver"
              onClick={() => { if (previa) return; contarAnuncio(a.id, 'clique', origem); if (saida) fecharDepois(); else setTimeout(() => setFase('viu'), 0) }}>
              {a.botao || 'Saiba mais'} <ArrowUpRight size={18} aria-hidden="true" />
            </a>
            {!contando && seguir('ga-aviso-seguir', saida ? 'Agora não' : <><S.Icone {...tamanho(S.Icone, 18)} /> {S.ir(nome)}</>)}
          </div>
        </div>
      </> : (
        <div className="ga-aviso-corpo ga-aviso-feito">
          <span className="gd-folha-ok"><Check size={26} /></span>
          <h2 id="ga-aviso-t" ref={titulo} tabIndex={-1} className="ga-aviso-titulo">{S.feito(nome)}</h2>
          <p className="ga-aviso-texto">O anúncio abriu em outra aba. O seu caminho continua aqui.</p>
          <div className="ga-aviso-botoes">{seguir('ga-botao ga-aviso-ver', <><S.Icone {...tamanho(S.Icone, 19)} /> {S.ir(nome)}</>)}</div>
        </div>
      )}
    </div>
  )
  if (previa) return <div className="ga-aviso-previa">{folha}</div>
  return <div className="gd-folha-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) onFechar?.() }}>{folha}</div>
}

// O que a página do salão põe no onClickCapture, o modal para montar nela, repassando() (o toque que o aviso refaz num
// botão: a página não conta de novo) e o que ele toma do convite do Instagram (toque e saída).
// 5.134.2: de quanto em quanto ele volta é escolha da Plataforma (avisos.repetir): toda vez, uma vez em cada salão ou
// uma vez por visita.
export function useAvisoAnuncio({ salao, cidade, categoria, desligado = false } = {}) {
  const [anuncio, setAnuncio] = useState(null)
  const [avisos, setAvisos] = useState({ contato: false, saida: false, repetir: 'sempre', segundos: SEGUNDOS_PADRAO })
  const saiu = useRef(false)   // a saída aparece no máximo uma vez a cada página aberta, mesmo em "toda vez"
  const [destino, setDestino] = useState(null)
  const passar = useRef(false)
  const aberto = useRef(false)
  useEffect(() => { aberto.current = Boolean(destino) }, [destino])
  useEffect(() => {
    if (!ANUNCIOS_NO_GUIA || desligado || !cidade) return undefined
    let vivo = true
    carregarAvisos().then((v) => { if (vivo) setAvisos(v) })
    carregarAnuncios(cidade, categoria, 'salao').then((l) => { if (vivo) setAnuncio(anuncioDaVez(l, 0)) })
    return () => { vivo = false }
  }, [cidade, categoria, desligado])
  const noToque = Boolean(anuncio) && avisos.contato && !desligado
  const naSaida = Boolean(anuncio) && avisos.saida && !desligado

  // devolve true quando segurou o toque (a página não precisa fazer mais nada com ele)
  const aoClicar = useCallback((e) => {
    if (passar.current) { passar.current = false; return false }
    if (!noToque || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false
    const el = e.target?.closest?.('a[href], [data-saida]')
    if (!el || el.closest('.gd-folha, .ld-nav, .ld-pe, [data-sem-convite]')) return false
    const botao = el.dataset?.saida
    const href = botao ? '' : (el.getAttribute('href') || '')
    // 5.134.1: só os links. O Compartilhar (botão) passa direto: a ação dele precisa do toque e não espera contagem
    const tipo = botao ? null : tipoDaSaida(href)
    if (!tipo || !SAIDAS[tipo] || avisoJaVisto('contato', avisos.repetir)) return false
    e.preventDefault()
    marcarAviso('contato')
    contarAnuncio(anuncio.id, 'aviso', 'aviso_contato')
    setDestino({ href, tipo, origem: 'aviso_contato' })
    return true
  }, [noToque, anuncio, avisos.repetir])

  // indo embora: o mouse sai pelo alto da janela (a barra de endereço, as abas, o botão de fechar). Só no computador.
  useEffect(() => {
    if (!naSaida) return undefined
    const saindo = (e) => {
      if (e.relatedTarget || e.clientY > 0 || aberto.current || saiu.current || avisoJaVisto('saida', avisos.repetir)) return
      saiu.current = true
      marcarAviso('saida')
      contarAnuncio(anuncio.id, 'aviso', 'aviso_saida')
      setDestino({ tipo: 'saida', origem: 'aviso_saida' })
    }
    document.addEventListener('mouseout', saindo)
    return () => document.removeEventListener('mouseout', saindo)
  }, [naSaida, anuncio, avisos.repetir])

  const fechar = useCallback(() => setDestino(null), [])
  const repassando = useCallback(() => passar.current, [])
  const modal = destino && anuncio ? <AvisoAnuncio anuncio={anuncio} destino={destino} origem={destino.origem} salao={salao} onFechar={fechar} segundos={avisos.segundos} /> : null
  return { aoClicar, modal, repassando, noToque, naSaida }
}
