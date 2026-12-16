import { supabase, isDemo } from './supabase'
import { estaInstalado, aparelho } from './instalar'

// Só uma evidência positiva por conta e sistema; abrir a web nunca a apaga.
// Não reutiliza a marca local antiga, pois ela não identifica a conta.
// 5.91.0: a mesma observação serve ao app da cliente (migração 396); só muda a função do banco que anota.
function observar(conta, funcao) {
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
      const r = await supabase.rpc(funcao, { sistema_: sistema, evidencia_: evento ? 'appinstalled' : 'standalone' })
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

export const observarInstalacaoPro = (conta) => observar(conta, 'registrar_instalacao_pro')
// a cliente que instala o app (ou que já tinha instalado e abre pelo ícone)
export const observarInstalacaoCliente = (conta) => observar(conta, 'registrar_instalacao_cliente')
