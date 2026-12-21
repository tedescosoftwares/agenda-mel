// 5.93.0: de que número a MIMO fala com a dona do salão sobre a mensalidade (a cobrança à mão da Plataforma e os
// avisos automáticos). O comercial, se estiver conectado; senão, o da casa, se estiver conectado.
// 5.122: e, se nenhum dos dois estiver de pé, QUALQUER outro número da MIMO conectado (a reserva; os números dos
// salões nunca entram). Só fica sem remetente quando não há nenhum número da MIMO conectado: aí a mensagem espera.
// A escolha é pura (dá para testar); a leitura do estado fala com a Evolution.
import { vivasNaEvolution, type Viva } from './codigo_reserva.ts'

export type Remetente = { nome: 'comercial' | 'casa' | 'reserva'; instancia: string }
export type Numero = { instancia: string | null; estado: string | null }

export function escolherRemetente(comercial: (Numero & { numero?: string | null }) | null, casa: Numero | null, reserva: string[] = []): Remetente | null {
  if (comercial?.numero && comercial.instancia && comercial.estado === 'open') return { nome: 'comercial', instancia: comercial.instancia }
  if (casa?.instancia && casa.estado === 'open') return { nome: 'casa', instancia: casa.instancia }
  const outra = reserva.find((r) => r && r !== comercial?.instancia && r !== casa?.instancia)
  return outra ? { nome: 'reserva', instancia: outra } : null
}

async function estadoDa(instancia: string | null): Promise<string | null> {
  const base = (Deno.env.get('EVOLUTION_URL') ?? '').replace(/\/$/, ''), chave = Deno.env.get('EVOLUTION_API_KEY') ?? ''
  if (!instancia || !base || !chave) return null
  try {
    const r = await fetch(`${base}/instance/connectionState/${encodeURIComponent(instancia)}`, { headers: { apikey: chave }, signal: AbortSignal.timeout(8000) })
    const j = r.ok ? await r.json().catch(() => null) : null
    return typeof j?.instance?.state === 'string' ? j.instance.state : null
  } catch { return null }
}

// lerComercial: devolve { numero, instancia } do comercial_config (cada função lê com o cliente que tem)
// casaDoBanco: a instância escolhida na Plataforma como "número da MIMO" (config whatsapp_instancia_casa); sem ela, a do ambiente
export async function remetenteDaMimo(
  lerComercial: () => Promise<{ numero?: string | null; instancia?: string | null } | null>,
  casaDoBanco: string | null = null,
  vivas: () => Promise<Viva[] | null> = vivasNaEvolution,
): Promise<Remetente | null> {
  let cfg: { numero?: string | null; instancia?: string | null } | null = null
  try { cfg = await lerComercial() } catch { cfg = null }
  const daCasa = (casaDoBanco && casaDoBanco.trim()) || Deno.env.get('EVOLUTION_INSTANCIA') || null
  // uma leitura só diz o estado de todos os números; se ela falhar, pergunta um por um (como era) e fica sem reserva
  const lista = await vivas().catch(() => null)
  const estado = async (inst: string | null) => (!inst ? null : lista ? lista.find((v) => v.nome === inst)?.estado ?? null : await estadoDa(inst))
  const comercial = cfg?.numero && cfg?.instancia ? { numero: cfg.numero, instancia: String(cfg.instancia), estado: await estado(String(cfg.instancia)) } : null
  const casa = { instancia: daCasa, estado: await estado(daCasa) }
  return escolherRemetente(comercial, casa, (lista ?? []).filter((v) => v.estado === 'open').map((v) => v.nome))
}
