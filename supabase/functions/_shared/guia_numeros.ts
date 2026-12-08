// 5.28 (353): o guia com mais de um número. Todo envio do guia passa por aqui: o banco diz por qual número falar com
// aquele contato (sempre o mesmo) e, se o número tiver caído, o contato é reatribuído e o envio é refeito uma vez.
// Sem a migração 353, tudo segue pelo número de sempre.
import { enviarPor, type Envio, type Resultado } from './canais.ts'
type DB = { rpc: (nome: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> }

let pool: { lista: string[]; em: number } | null = null
export async function numerosDoGuia(db: DB, principal?: string | null): Promise<string[]> {
  if (pool && Date.now() - pool.em < 60_000) return pool.lista
  let lista: string[] = []
  try { const r = await db.rpc('guia_whats_instancias'); if (!r.error && Array.isArray(r.data)) lista = (r.data as unknown[]).map(String).filter(Boolean) } catch { /* sem a 353 */ }
  if (!lista.length && principal) return [principal]
  pool = { lista, em: Date.now() }
  return lista
}
export function esquecerNumerosDoGuia() { pool = null }

// quem escreveu para um número do guia fica nele
export async function fixarRotaDoGuia(db: DB, telefone: string, instancia: string): Promise<void> {
  try { await db.rpc('guia_whats_rota', { tel_: telefone, recebida_: instancia }) } catch { /* melhor-esforço */ }
}

async function estaDePe(instancia: string): Promise<boolean | null> {
  const raiz = Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/, ''), api = Deno.env.get('EVOLUTION_API_KEY')
  if (!raiz || !api) return null
  try {
    const r = await fetch(raiz + '/instance/connectionState/' + encodeURIComponent(instancia), { headers: { apikey: api }, signal: AbortSignal.timeout(8000) })
    if (r.status === 404) { await r.body?.cancel(); return false }
    if (!r.ok) { await r.body?.cancel(); return null }
    const j = await r.json() as { instance?: { state?: string } }
    return j?.instance?.state === 'open'
  } catch { return null }
}

// envio do guia: `envio.identificador` é o número de sempre; se ele é do guia, a rota do contato decide
export async function enviarDoGuia(db: DB, envio: Envio, enviar: (e: Envio) => Promise<Resultado> = (e) => enviarPor('evolution', e)): Promise<Resultado> {
  const padrao = String(envio.identificador ?? '')
  const lista = await numerosDoGuia(db, padrao)
  if (lista.length < 2 || !lista.includes(padrao)) return enviar(envio)
  const rota = async () => { try { const r = await db.rpc('guia_whats_rota', { tel_: envio.telefone }); return !r.error && typeof r.data === 'string' && r.data ? r.data : padrao } catch { return padrao } }
  const primeira = await rota()
  const r = await enviar({ ...envio, identificador: primeira })
  if (r.ok) return r
  // falhou: só troca de número se este estiver mesmo fora do ar (assim a mensagem não sai duas vezes)
  if (await estaDePe(primeira) !== false) return r
  try { await db.rpc('guia_whats_numero_estado', { instancia_: primeira, estado_: 'caiu' }) } catch { /* segue */ }
  const segunda = await rota()
  if (segunda === primeira) return r
  return enviar({ ...envio, identificador: segunda })
}
