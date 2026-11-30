// O código de entrada numa agenda (ANA7K2) viaja de três jeitos: dentro
// do QR, num link (/v/ANA7K2) ou digitado. Aqui fica o que é comum:
// reconhecer o código em qualquer um deles e guardá-lo enquanto a pessoa
// ainda não tem conta.
//
// Guardar aqui é só conforto para quem já tem conta e vai logar: o
// caminho que NÃO pode falhar (cadastro novo) manda o código nos
// metadados da conta, e o servidor cria o vínculo. Ver 053.

const CHAVE = 'mimo-convite'

// reconhecer o código vive em packages/core (o app usa igual)
export { CODIGO_RE, extrairCodigo } from '../../packages/core/convite.js'
import { extrairCodigo as codigoNoTexto } from '../../packages/core/convite.js'
import { supabase } from './supabase'

// 4.72: o QR e o link de hoje são o endereço do salão (nome.mimo.com.vc/?via=qr) ou o da profissional
// (nome.mimo.com.vc/profissionais/ana, mimo.com.vc/p/ana), sem o código escrito. Quem lê pelo leitor do app ou cola
// o link precisa chegar no mesmo código de seis letras: primeiro o jeito de sempre (letras ou /v/CÓDIGO), depois
// pergunta ao banco de quem é o endereço. Devolve { codigo, viaQr } ou null.
export async function codigoDoQueLeu(texto) {
  const direto = codigoNoTexto(texto)
  const viaQr = /[?&]via=qr(?:&|#|$)/.test(String(texto ?? ''))
  if (direto) return { codigo: direto, viaQr }
  let u
  try { u = new URL(String(texto ?? '').trim()) } catch { return null }
  const partes = u.hostname.toLowerCase().split('.')
  if (!u.hostname.toLowerCase().endsWith('mimo.com.vc')) {
    // no PC de desenvolvimento o endereço do salão vem em ?endereco=
    if (!u.searchParams.get('endereco')) return null
  }
  const sub = u.searchParams.get('endereco') || (partes.length > 3 ? partes[0] : null)
  const noSalao = u.pathname.match(/^\/(?:profissionais\/)?([a-z0-9-]+)\/?$/i)
  const naRaiz = u.pathname.match(/^\/p\/([a-z0-9-]+)\/?$/i)
  try {
    if (sub && !['www', 'pro', 'app'].includes(sub)) {
      const { data } = await supabase.rpc('resolver_endereco', { nome: sub, prof: u.pathname === '/' ? null : (noSalao ? noSalao[1].toLowerCase() : null) })
      return data?.codigo ? { codigo: data.codigo, viaQr } : null
    }
    if (naRaiz) {
      const { data } = await supabase.rpc('pagina_da_profissional', { link: naRaiz[1].toLowerCase() })
      return data?.codigo ? { codigo: data.codigo, viaQr } : null
    }
  } catch { /* sem rede: quem chamou avisa */ }
  return null
}

export function guardarConvite(codigo) {
  try { localStorage.setItem(CHAVE, codigo) } catch { /* sem storage: segue */ }
}
export function lerConvite() {
  try { return localStorage.getItem(CHAVE) } catch { return null }
}
export function limparConvite() {
  try { localStorage.removeItem(CHAVE) } catch { /* nada */ }
}

export function linkDoCodigo(codigo) {
  return `${window.location.origin}/v/${codigo}`
}

// 3.79: para onde ela ia quando o cadastro foi pedido (a página pública do salão: "marcar Escova" → entrar →
// a página do serviço). Viaja na URL (?depois=/cliente/servico/…), porque o endereço do salão é outro domínio,
// e fica guardado aqui até a Home da cliente usar. Só caminhos da cliente; vale 2 horas.
const CHAVE_DEPOIS = 'mimo-depois'
const DEPOIS_OK = /^\/cliente\/[a-z0-9][a-z0-9/_\-?=&:%.]{0,280}$/i
export function depoisValido(caminho) {
  const c = String(caminho ?? '')
  return DEPOIS_OK.test(c) && !c.includes('//') ? c : null
}
export function guardarDepois(caminho) {
  const c = depoisValido(caminho)
  if (!c) return
  try { localStorage.setItem(CHAVE_DEPOIS, JSON.stringify({ c, em: Date.now() })) } catch { /* sem storage: ela cai na Home */ }
}
// lê e apaga (uma vez só)
export function tomarDepois() {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE_DEPOIS) || 'null')
    localStorage.removeItem(CHAVE_DEPOIS)
    if (!v || Date.now() - Number(v.em) > 2 * 3600e3) return null
    return depoisValido(v.c)
  } catch { return null }
}
