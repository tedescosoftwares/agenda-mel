import { supabase } from './supabase'
import { chamar } from './pagamento'
import { aparelho, estaInstalado } from './instalar'

// 4.91 (migração 300): o passe de instalação. No iPhone o app da tela de início não enxerga a sessão do Safari. Antes de
// a cliente instalar, o site pede um passe de uso único e troca o manifesto da página por um igual, só que com o passe
// no endereço de abertura. Ao abrir pelo ícone, o app troca o passe pela sessão (entrarComPasse) e ela já está dentro.
// Se o iPhone ignorar o manifesto trocado, nada quebra: o app abre deslogado e pede o código do WhatsApp uma vez.
let pronto = false
export async function prepararPasse() {
  if (pronto || typeof window === 'undefined') return
  if (!aparelho().ios || estaInstalado()) return
  pronto = true
  try {
    const { data } = await supabase.auth.getSession()
    const tk = data?.session?.access_token
    const link = document.querySelector('link[rel="manifest"]')
    if (!tk || !link) { pronto = false; return }
    const r = await chamar('acesso', { acao: 'passe_criar', access_token: tk })
    if (!r?.passe) return
    const origem = window.location.origin
    const abs = (u) => new URL(u, origem + '/').href
    const m = await fetch(link.href).then((x) => x.json())
    const novo = { ...m, id: abs(m.id ?? '/'), scope: abs(m.scope ?? '/'), start_url: `${origem}/?passe=${encodeURIComponent(r.passe)}`, icons: (m.icons ?? []).map((i) => ({ ...i, src: abs(i.src) })) }
    link.setAttribute('href', 'data:application/manifest+json;charset=utf-8,' + encodeURIComponent(JSON.stringify(novo)))
  } catch { pronto = false }
}

export const passeNaUrl = () => { try { return new URLSearchParams(window.location.search).get('passe') } catch { return null } }
// troca o passe da abertura pela sessão; false se não tinha passe ou se ele já foi usado
export async function entrarComPasse() {
  const passe = passeNaUrl()
  if (!passe) return false
  try {
    const r = await chamar('acesso', { acao: 'passe_entrar', passe })
    if (!r?.sessao) return false
    const { error } = await supabase.auth.setSession(r.sessao)
    return !error
  } catch { return false }
}
