import { supabase, isDemo } from './supabase'
import { estaInstalado, aparelho } from './instalar'

// Só uma evidência positiva por conta e sistema; abrir a web nunca a apaga.
// Não reutiliza a marca local antiga, pois ela não identifica a conta.
export function observarInstalacaoPro(conta) {
  if (isDemo || !supabase || !conta) return
  let ativo = true
  let evento = false
  let gravado = false
  let enviando = false
  const ap = aparelho()
  const sistema = ap.ios ? 'ios' : ap.android ? 'android' : 'computador'
  async function conferir() {
    if (!ativo || gravado || enviando || (!evento && !estaInstalado())) return
    enviando = true
    try {
      const { data } = await supabase.auth.getSession()
      if (!ativo || data?.session?.user?.id !== conta) return
      const r = await supabase.rpc('registrar_instalacao_pro', { sistema_: sistema, evidencia_: evento ? 'appinstalled' : 'standalone' })
      if (!r.error && (r.data === true || r.data === false)) gravado = true   // false = conta fora da regra: não insiste
    } catch { /* não impede a agenda; tenta novamente ao voltar */ }
    finally { enviando = false }
  }
  const instalou = () => { evento = true; conferir() }
  const voltou = () => { if (document.visibilityState === 'visible') conferir() }
  window.addEventListener('appinstalled', instalou)
  window.addEventListener('online', conferir)
  document.addEventListener('visibilitychange', voltou)
  conferir()
  return () => {
    ativo = false
    window.removeEventListener('appinstalled', instalou)
    window.removeEventListener('online', conferir)
    document.removeEventListener('visibilitychange', voltou)
  }
}
