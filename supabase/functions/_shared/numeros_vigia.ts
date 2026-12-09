// 5.61.0 (370): o vigia dos números de WhatsApp da MIMO (do guia e de vendas).
// O relógio de 5 minutos pergunta à Evolution o estado de cada número e anota no banco; o banco decide quando avisar
// (número que estava conectado e aparece fora em duas passadas seguidas) e devolve os avisos criados.
// Se a Evolution não responde, nada é anotado: silêncio da Evolution não é queda de número.

type Rpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>
export type Leitura = { estado: string; motivo: string | null }
export type Aviso = { tipo: string; instancia: string; titulo: string; texto: string }

// a resposta de /instance/fetchInstances: nome -> estado (open, close, connecting) e o código do motivo da queda, se houver
export function lerInstancias(j: unknown): Map<string, Leitura> | null {
  if (!Array.isArray(j)) return null
  const mapa = new Map<string, Leitura>()
  for (const x of j as Record<string, unknown>[]) {
    const i = (x?.instance ?? {}) as Record<string, unknown>
    const nome = String(x?.name ?? i.instanceName ?? '')
    const estado = String(x?.connectionStatus ?? i.state ?? i.status ?? '').toLowerCase()
    if (!nome) continue
    const codigo = x?.disconnectionReasonCode ?? i.disconnectionReasonCode
    mapa.set(nome, { estado: ['open', 'close', 'connecting'].includes(estado) ? estado : 'desconhecido', motivo: codigo == null || codigo === '' ? null : String(codigo).slice(0, 20) })
  }
  return mapa
}

export async function estadosNaEvolution(): Promise<Map<string, Leitura> | null> {
  const raiz = Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/, ''), api = Deno.env.get('EVOLUTION_API_KEY')
  if (!raiz || !api) return null
  try {
    const r = await fetch(`${raiz}/instance/fetchInstances`, { headers: { apikey: api }, signal: AbortSignal.timeout(10_000) })
    return r.ok ? lerInstancias(await r.json()) : null
  } catch { return null }
}

export async function vigiarNumeros(rpc: Rpc, estados: () => Promise<Map<string, Leitura> | null> = estadosNaEvolution): Promise<{ conferidos: number; avisos: Aviso[] } | null> {
  const lista = await rpc('numeros_vigia_lista')
  if (lista.error || !Array.isArray(lista.data) || !lista.data.length) return null
  const mapa = await estados()
  if (!mapa) return null
  const leituras = (lista.data as { instancia: string; papel: string; rotulo: string }[]).map((n) => {
    const e = mapa.get(n.instancia)
    return { instancia: n.instancia, papel: n.papel, rotulo: n.rotulo, estado: e ? e.estado : 'nao_existe', motivo: e && e.estado !== 'open' ? e.motivo : null }
  })
  const r = await rpc('numeros_vigia_anotar', { leituras_: leituras })
  if (r.error) return null
  return { conferidos: leituras.length, avisos: Array.isArray(r.data) ? r.data as Aviso[] : [] }
}
