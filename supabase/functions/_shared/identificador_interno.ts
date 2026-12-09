// 5.60.7 (369): o contato que o WhatsApp entrega só pelo identificador interno (@lid), sem o telefone ao lado.
// A resposta do salão chegava ao número de vendas assim e não achava a conversa do Copiloto. O par (telefone +
// identificador) sai de duas fontes que sempre existem:
//  - o "eco" do que o próprio número de vendas mandou: vem endereçado pelo identificador e traz o mesmo id que o app
//    gravou ao enviar;
//  - as mensagens que a Evolution guarda daquele contato: as que nós mandamos têm ids (e textos) que o app conhece.
// Com o par na mão, a resposta que a Evolution guardou e o app tinha perdido volta para a conversa, com a hora original.

export type Guardada = { id: string; minha: boolean; texto: string; em: number }
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>
type Par = { telefone: string; novo: boolean } | null

const base = (jid: unknown) => String(jid ?? '').split('@')[0].split(':')[0]
function segundos(v: unknown): number {
  const n = Number(typeof v === 'object' && v ? (v as { low?: unknown }).low : v)
  return !Number.isFinite(n) || n <= 0 ? 0 : n > 1e12 ? n / 1000 : n
}

// a resposta de /chat/findMessages da Evolution, só o que é daquele identificador
export function lerGuardadas(j: unknown, lid: string, texto: (m: unknown) => string): Guardada[] {
  const o = j as { messages?: { records?: unknown }; records?: unknown } | null
  const recs = Array.isArray(j) ? j : (o?.messages?.records ?? o?.records ?? [])
  if (!Array.isArray(recs)) return []
  const saida: Guardada[] = []
  for (const r of recs as { key?: { id?: unknown; fromMe?: unknown; remoteJid?: unknown }; message?: unknown; messageTimestamp?: unknown }[]) {
    const jid = String(r?.key?.remoteJid ?? ''), id = String(r?.key?.id ?? '')
    if (!id || !jid.endsWith('@lid') || base(jid) !== lid) continue
    saida.push({ id, minha: r.key?.fromMe === true || r.key?.fromMe === 'true', texto: texto(r.message) || '', em: segundos(r.messageTimestamp) })
  }
  return saida
}

export async function buscarNaEvolution(instancia: string, lid: string, texto: (m: unknown) => string): Promise<Guardada[]> {
  const raiz = Deno.env.get('EVOLUTION_URL')?.replace(/\/+$/, ''), api = Deno.env.get('EVOLUTION_API_KEY')
  if (!raiz || !api || !/^\d{5,}$/.test(lid)) return []
  try {
    const r = await fetch(`${raiz}/chat/findMessages/${encodeURIComponent(instancia)}`, {
      method: 'POST', headers: { apikey: api, 'Content-Type': 'application/json' },
      body: JSON.stringify({ where: { key: { remoteJid: `${lid}@lid` } }, page: 1, offset: 60 }), signal: AbortSignal.timeout(8000),
    })
    if (!r.ok) return []
    return lerGuardadas(await r.json(), lid, texto)
  } catch { return [] }
}

function parDe(data: unknown): Par {
  const d = data as { telefone?: unknown; novo?: unknown } | null
  return d && typeof d.telefone === 'string' && d.telefone ? { telefone: d.telefone, novo: d.novo === true } : null
}

// as respostas do contato que a Evolution tem e o app não: da mais antiga para a mais nova
export async function recuperarRespostas(rpc: Rpc, instancia: string, telefone: string, lista: Guardada[], exceto: string | null): Promise<number> {
  let n = 0
  for (const g of lista.filter((x) => !x.minha && x.texto && x.em > 0 && x.id !== exceto).sort((a, b) => a.em - b.em)) {
    try {
      const r = await rpc('abordagem_recuperar', { instancia_: instancia, telefone_: telefone, msg_: g.id, texto_: g.texto, em_: new Date(g.em * 1000).toISOString() })
      if (!r.error && r.data === true) n++
    } catch { /* melhor-esforço */ }
  }
  return n
}

// o eco do que nós mandamos (ou o aviso de entregue/lida): pelo id da mensagem e, no eco, pelo texto recém-enviado.
// O eco pode chegar antes de o app gravar o envio: por isso a segunda tentativa.
export async function parearPeloEco(rpc: Rpc, instancia: string, lid: string, id: string, texto: string | null, eco: boolean, espera = 1500): Promise<Par> {
  const tentar = async () => {
    try {
      const r = await rpc('abordagem_lid_pela_mensagem', { instancia_: instancia, lid_: lid, msgs_: [id], textos_: eco && texto ? [texto] : null, minutos_: 3 })
      return r.error ? null : parDe(r.data)
    } catch { return null }
  }
  let par = await tentar()
  if (!par && eco) { await new Promise((ok) => setTimeout(ok, espera)); par = await tentar() }
  return par
}

// a resposta chegou só com o identificador e nenhuma conversa o conhece: a Evolution diz o que nós mandamos a ele
export async function parearPelaEvolution(rpc: Rpc, lista: Guardada[], instancia: string, lid: string): Promise<Par> {
  const minhas = lista.filter((x) => x.minha)
  if (!minhas.length) return null
  try {
    const r = await rpc('abordagem_lid_pela_mensagem', { instancia_: instancia, lid_: lid, msgs_: minhas.map((x) => x.id), textos_: minhas.map((x) => x.texto).filter(Boolean), minutos_: null })
    return r.error ? null : parDe(r.data)
  } catch { return null }
}
