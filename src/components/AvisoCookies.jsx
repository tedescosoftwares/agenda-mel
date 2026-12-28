import { ANUNCIOS_NO_GUIA } from '../lib/guiaAnuncios'
import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

// O aviso de armazenamento. O MIMO não usa cookie de rastreio nem
// anúncio: guarda no aparelho só a sessão (para não pedir senha toda
// hora), preferências de tela e o cache do app para abrir sem sinal.
// A localização, só quando a pessoa ativa no guia de salões (3.13), e
// com o aviso dizendo que o ponto fica guardado.
// Um "Entendi" basta, e não volta mais neste aparelho.
const CHAVE = 'mimo-armazenamento-ok'

export default function AvisoCookies() {
  const [visivel, setVisivel] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => {
    try { setVisivel(!localStorage.getItem(CHAVE)) } catch { setVisivel(false) }
  }, [])

  // 4.2.1/4.4: /instagram e /c/<token> (o link de um disparo) são só uma passagem até o destino; o aviso ali só pisca
  if (!visivel || pathname === '/privacidade' || pathname === '/instagram' || pathname.startsWith('/c/') || pathname.startsWith('/termos') || pathname.startsWith('/plataforma')) return null

  function ok() {
    try { localStorage.setItem(CHAVE, new Date().toISOString()) } catch { /* sem storage */ }
    setVisivel(false)
  }

  return (
    <div className="aviso-cookies" role="dialog" aria-live="polite" aria-label="Aviso sobre armazenamento">
      <p>O MIMO guarda no seu aparelho só o necessário: sua sessão, suas preferências e o cache do app. {ANUNCIOS_NO_GUIA ? 'Sem rastreio e sem cookie de anúncio.' : 'Sem rastreio, sem anúncio.'} A localização, só se você ativar no guia de salões. <Link to="/privacidade">Saiba mais</Link></p>
      <button className="btn btn-primary" onClick={ok}>Entendi</button>
    </div>
  )
}
