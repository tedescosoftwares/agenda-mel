// Sem cookies/sessão: o token aleatório só autoriza marcar eventos de uma entrega.
const BASE = import.meta.env.VITE_SUPABASE_URL
const CHAVE = import.meta.env.VITE_SUPABASE_ANON_KEY
const valido = t => typeof t === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t)
export async function eventoPush(token, evento) {
  if (!BASE || !CHAVE || !valido(token)) return false
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), 4000)
  try {
    const r = await fetch(BASE + '/rest/v1/rpc/push_evento', {
      method: 'POST', headers: { apikey: CHAVE, ...(CHAVE.startsWith('eyJ') ? { Authorization: 'Bearer '+CHAVE } : {}), 'Content-Type':'application/json' },
      body: JSON.stringify({token_:token,evento_:evento}), signal:ctrl.signal, keepalive:true
    })
    // null = não deu para falar com o servidor (vale tentar de novo); false = o servidor recusou o token (não adianta insistir)
    if (!r.ok) return r.status >= 500 ? null : false
    return (await r.json()) === true
  } catch { return null } finally { clearTimeout(timer) }
}
// Só registra a abertura quando a página está visível e focada por dois segundos.
// O fragmento evita enviar a credencial de rastreio ao servidor HTTP ou ao Referer.
export function confirmarAberturaPush() {
  const url = new globalThis.URL(window.location.href)
  const match = url.hash.match(/(?:^#|&)_mimo_push_v2=([0-9a-f-]+)$/i)
  const token = match?.[1]
  if (!valido(token)) return
  url.hash = url.hash.slice(0, match.index)
  window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash)
  const limite = Date.now()+120000
  let timer, ocupado=false, encerrou=false
  const visivel=()=>document.visibilityState==='visible' && document.hasFocus()
  function limpar() {
    encerrou=true; clearTimeout(timer)
    document.removeEventListener('visibilitychange',agendar)
    window.removeEventListener('focus',agendar)
    window.removeEventListener('blur',agendar)
    window.removeEventListener('online',agendar)
  }
  async function enviar() {
    if(encerrou || Date.now()>limite){limpar();return}
    if(!visivel() || ocupado)return
    ocupado=true
    try {
      // O link é exclusivo da entrega e só é navegado ao tocar na notificação.
      const ok = await eventoPush(token,'aberta_v2')
      if(ok !== null) limpar()
    } finally { ocupado=false; if(!encerrou) agendar() }
  }
  function agendar() {
    clearTimeout(timer)
    if(encerrou || Date.now()>limite){limpar();return}
    if(visivel() && !ocupado) timer=setTimeout(enviar,2000)
  }
  document.addEventListener('visibilitychange',agendar)
  window.addEventListener('focus',agendar)
  window.addEventListener('blur',agendar)
  window.addEventListener('online',agendar)
  setTimeout(limpar,120000)
  agendar()
}
