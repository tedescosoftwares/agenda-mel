// 5.93.0: de que número a MIMO fala com a dona do salão sobre a mensalidade (a cobrança à mão da Plataforma e os
// avisos automáticos). O comercial, se estiver conectado; senão, o da casa, se estiver conectado; senão, nenhum:
// a mensagem espera. A escolha é pura (dá para testar); a leitura do estado fala com a Evolution.

export type Remetente = { nome: 'comercial' | 'casa'; instancia: string }
export type Numero = { instancia: string | null; estado: string | null }

export function escolherRemetente(comercial: (Numero & { numero?: string | null }) | null, casa: Numero | null): Remetente | null {
  if (comercial?.numero && comercial.instancia && comercial.estado === 'open') return { nome: 'comercial', instancia: comercial.instancia }
  if (casa?.instancia && casa.estado === 'open') return { nome: 'casa', instancia: casa.instancia }
  return null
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
export async function remetenteDaMimo(lerComercial: () => Promise<{ numero?: string | null; instancia?: string | null } | null>): Promise<Remetente | null> {
  let cfg: { numero?: string | null; instancia?: string | null } | null = null
  try { cfg = await lerComercial() } catch { cfg = null }
  const comercial = cfg?.numero && cfg?.instancia ? { numero: cfg.numero, instancia: String(cfg.instancia), estado: await estadoDa(String(cfg.instancia)) } : null
  const direto = escolherRemetente(comercial, null)
  if (direto) return direto
  const daCasa = Deno.env.get('EVOLUTION_INSTANCIA') ?? null
  return escolherRemetente(null, { instancia: daCasa, estado: await estadoDa(daCasa) })
}
