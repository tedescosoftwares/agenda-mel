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
    return r.ok && (await r.json()) === true
  } catch { return false } finally { clearTimeout(timer) }
}
export function confirmarAberturaPush() {
  const url = new globalThis.URL(window.location.href)
  const token = url.searchParams.get('_mimo_push')
  if (!valido(token)) return
  url.searchParams.delete('_mimo_push')
  window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash)
  const enviar=()=>eventoPush(token,'aberta')
  enviar().then(ok=>{ if(!ok) { setTimeout(enviar,1500); window.addEventListener('online',enviar,{once:true}) } })
}
