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

type Registro = { key?: { id?: unknown; fromMe?: unknown; remoteJid?: unknown; remoteJidAlt?: unknown; senderPn?: unknown; participantAlt?: unknown }; senderPn?: unknown; message?: unknown; messageTimestamp?: unknown }
function registros(j: unknown): Registro[] {
  const o = j as { messages?: { records?: unknown }; records?: unknown } | null
  const recs = Array.isArray(j) ? j : (o?.messages?.records ?? o?.records ?? [])
  return Array.isArray(recs) ? recs as Registro[] : []
}
const guardada = (r: Registro, texto: (m: unknown) => string): Guardada =>
  ({ id: String(r?.key?.id ?? ''), minha: r.key?.fromMe === true || r.key?.fromMe === 'true', texto: texto(r.message) || '', em: segundos(r.messageTimestamp) })

// o texto de uma mensagem guardada (para quem não tem o leitor completo do webhook)
export function textoSimples(m: unknown): string {
  const q = m as { conversation?: unknown; extendedTextMessage?: { text?: unknown }; ephemeralMessage?: { message?: unknown } } | null
  if (!q) return ''
  if (q.ephemeralMessage?.message) return textoSimples(q.ephemeralMessage.message)
  return String(q.conversation ?? q.extendedTextMessage?.text ?? '')
}

// a resposta de /chat/findMessages da Evolution, só o que é daquele identificador
export function lerGuardadas(j: unknown, lid: string, texto: (m: unknown) => string): Guardada[] {
  const saida: Guardada[] = []
  for (const r of registros(j)) {
    const jid = String(r?.key?.remoteJid ?? '')
    if (!r?.key?.id || !jid.endsWith('@lid') || base(jid) !== lid) continue
    saida.push(guardada(r, texto))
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

// 5.60.8: a busca manual ("Buscar respostas perdidas"). Percorre o que a Evolution guardou do número de vendas, da mais
// nova para a mais antiga, junta por contato e devolve às conversas abertas as respostas que o app não tem.
//  - contato pelo identificador interno: o par sai do que nós mandamos a ele (id ou texto);
//  - contato pelo número: só os que têm conversa aberta (finais = os 8 últimos dígitos dos telefones delas).
export type Varredura = { lidas: number; conversas: number; recuperadas: number; identificadores: number }
export async function varrerHistorico(o: {
  rpc: Rpc; pagina: (p: number) => Promise<unknown>; instancia: string; finais: Set<string>
  agora?: number; dias?: number; paginas?: number; texto?: (m: unknown) => string
}): Promise<Varredura> {
  const texto = o.texto ?? textoSimples, limite = (o.agora ?? Date.now()) / 1000 - (o.dias ?? 30) * 86400
  const porJid = new Map<string, Map<string, Guardada>>()
  const total: Varredura = { lidas: 0, conversas: 0, recuperadas: 0, identificadores: 0 }
  for (let p = 1; p <= (o.paginas ?? 30); p++) {
    const recs = registros(await o.pagina(p))
    if (!recs.length) break
    let antiga = Infinity
    for (const r of recs) {
      const jid = String(r?.key?.remoteJid ?? '')
      const g = guardada(r, texto)
      if (g.em > 0) antiga = Math.min(antiga, g.em)
      if (!g.id || !(jid.endsWith('@lid') || jid.endsWith('@s.whatsapp.net')) || g.em < limite) continue
      total.lidas++
      const chave = jid.endsWith('@lid') ? 'lid:' + base(jid) : 'tel:' + base(jid)
      if (!porJid.has(chave)) porJid.set(chave, new Map())
      porJid.get(chave)!.set(g.id, g)
    }
    if (antiga < limite) break
  }
  for (const [chave, mapa] of porJid) {
    const lista = [...mapa.values()], quem = chave.slice(4)
    if (!lista.some((x) => !x.minha && x.texto)) continue
    let telefone: string | null = null
    if (chave.startsWith('lid:')) {
      const par = await parearPelaEvolution(o.rpc, lista, o.instancia, quem)
      if (par) { telefone = par.telefone; if (par.novo) total.identificadores++ }
    } else if (o.finais.has(quem.replace(/\D/g, '').slice(-8))) telefone = '+' + quem
    if (!telefone) continue
    const n = await recuperarRespostas(o.rpc, o.instancia, telefone, lista, null)
    if (n > 0) { total.conversas++; total.recuperadas += n }
  }
  return total
}

// 5.71.0 (383): "Sincronizar conversas". A mesma leitura, mas trazendo tudo o que foi falado com cada contato (as duas
// direções) e abrindo a conversa que ainda não existe na MIMO. O banco decide o que é novo, liga ao salão do guia quando
// o telefone é dele e marca como "de fora" a mensagem nossa que não saiu pela MIMO.
//  - contato pelo número: entra sempre;
//  - contato só pelo identificador interno: entra se o app já conhece o par ou consegue achá-lo; senão fica contado em
//    sem_numero (não dá para abrir conversa sem o telefone).
export type Sincronia = { lidas: number; contatos: number; criadas: number; mensagens: number; sem_numero: number; identificadores: number; parcial: boolean; pelo_numero_ao_lado: number; pelo_mesmo_envio: number }
// 5.71.1: o número que a Evolution guardou ao lado do identificador interno. Na mensagem nossa, senderPn é do próprio
// chip, então só vale o par da conversa (remoteJidAlt); na recebida valem também senderPn e participantAlt.
function numeroAoLado(r: Registro, minha: boolean): string {
  const k = r?.key ?? {}
  const fontes = minha ? [k.remoteJidAlt] : [k.remoteJidAlt, k.senderPn, k.participantAlt, r?.senderPn]
  const jid = fontes.map((x) => String(x ?? '')).find((x) => x.endsWith('@s.whatsapp.net'))
  return jid ? base(jid).replace(/\D/g, '') : ''
}
export async function sincronizarHistorico(o: {
  rpc: Rpc; pagina: (p: number) => Promise<unknown>; instancia: string
  agora?: number; dias?: number; paginas?: number; ate?: number; texto?: (m: unknown) => string
}): Promise<Sincronia> {
  const texto = o.texto ?? textoSimples, agora = o.agora ?? Date.now(), limite = agora / 1000 - (o.dias ?? 30) * 86400
  const semTempo = () => o.ate != null && Date.now() > o.ate
  const porJid = new Map<string, { nome: string; msgs: Map<string, Guardada> }>()
  // de onde sai o telefone de um identificador interno, sem perguntar nada ao WhatsApp:
  const aoLado = new Map<string, string>()          // lid -> telefone guardado ao lado, em alguma mensagem da conversa
  const idNoNumero = new Map<string, string>()      // id da mensagem -> telefone (o envio que saiu endereçado ao número)
  const total: Sincronia = { lidas: 0, contatos: 0, criadas: 0, mensagens: 0, sem_numero: 0, identificadores: 0, parcial: false, pelo_numero_ao_lado: 0, pelo_mesmo_envio: 0 }
  const paginas = o.paginas ?? 30
  for (let p = 1; p <= paginas; p++) {
    if (semTempo()) { total.parcial = true; break }
    const recs = registros(await o.pagina(p))
    if (!recs.length) break
    let antiga = Infinity
    for (const r of recs) {
      const jid = String(r?.key?.remoteJid ?? '')
      const g = guardada(r, texto)
      if (g.em > 0) antiga = Math.min(antiga, g.em)
      if (!g.id || !(jid.endsWith('@lid') || jid.endsWith('@s.whatsapp.net')) || g.em < limite) continue
      // os pares valem mesmo em mensagem sem texto (foto, áudio): ela não entra, mas diz de quem é o identificador
      if (jid.endsWith('@lid')) { const n = numeroAoLado(r, g.minha); if (n && !aoLado.has(base(jid))) aoLado.set(base(jid), n) }
      else if (g.minha) idNoNumero.set(g.id, base(jid).replace(/\D/g, ''))
      if (!g.texto) continue
      total.lidas++
      const chave = jid.endsWith('@lid') ? 'lid:' + base(jid) : 'tel:' + base(jid).replace(/\D/g, '')
      if (!porJid.has(chave)) porJid.set(chave, { nome: '', msgs: new Map() })
      const c = porJid.get(chave)!
      c.msgs.set(g.id, g)
      const nome = String((r as { pushName?: unknown }).pushName ?? '').trim()
      if (!g.minha && nome && !c.nome) c.nome = nome
    }
    if (antiga < limite) break
    if (p === paginas) total.parcial = true      // ainda havia histórico dentro do prazo e o limite de páginas acabou
  }
  // junta por telefone: a conversa pelo número e a mesma conversa pelo identificador viram uma só
  const porTel = new Map<string, { nome: string; msgs: Map<string, Guardada>; lid: string | null }>()
  const juntar = (tel: string, c: { nome: string; msgs: Map<string, Guardada> }, lid: string | null) => {
    if (!porTel.has(tel)) porTel.set(tel, { nome: '', msgs: new Map(), lid: null })
    const d = porTel.get(tel)!
    for (const [id, g] of c.msgs) d.msgs.set(id, g)
    if (!d.nome && c.nome) d.nome = c.nome
    if (lid && !d.lid) d.lid = lid
  }
  for (const [chave, c] of porJid) {
    if (semTempo()) { total.parcial = true; break }
    const quem = chave.slice(4)
    if (chave.startsWith('tel:')) { if (quem) juntar(quem, c, null); continue }
    let telefone = aoLado.get(quem) ?? ''
    if (telefone) total.pelo_numero_ao_lado++
    if (!telefone) { for (const id of c.msgs.keys()) { const t = idNoNumero.get(id); if (t) { telefone = t; total.pelo_mesmo_envio++; break } } }
    if (!telefone) {
      const lista = [...c.msgs.values()]
      let par: Par = null
      try { const r = await o.rpc('abordagem_tel_do_lid', { instancia_: o.instancia, lid_: quem }); if (!r.error && typeof r.data === 'string' && r.data) par = { telefone: r.data, novo: false } } catch { /* segue para a outra forma */ }
      if (!par) { par = await parearPelaEvolution(o.rpc, lista, o.instancia, quem); if (par?.novo) total.identificadores++ }
      if (par) telefone = par.telefone.replace(/\D/g, '')
    }
    if (!telefone) { total.sem_numero++; continue }
    juntar(telefone, c, quem)
  }
  for (const [telefone, c] of porTel) {
    if (semTempo()) { total.parcial = true; break }
    const lista = [...c.msgs.values()].sort((a, b) => a.em - b.em)
    try {
      const r = await o.rpc('abordagem_sincronizar_contato', {
        instancia_: o.instancia, telefone_: telefone, nome_: c.nome || null, so_de_fora_: true,
        itens_: lista.slice(-300).map((x) => ({ id: x.id, minha: x.minha, texto: x.texto, em: x.em })),
      })
      const d = r.data as { ok?: boolean; criada?: boolean; inseridas?: number; ignorada?: boolean } | null
      if (r.error || !d?.ok || d.ignorada) continue
      // a conversa passa a conhecer o identificador: a próxima resposta que vier só com ele já é reconhecida
      if (c.lid) { try { await o.rpc('abordagem_lid', { instancia_: o.instancia, telefone_: telefone, lid_: c.lid }) } catch { /* melhor-esforço */ } }
      if (d.criada) total.criadas++
      if (Number(d.inseridas ?? 0) > 0) { total.contatos++; total.mensagens += Number(d.inseridas) }
    } catch { /* melhor-esforço: um contato que falha não para os outros */ }
  }
  return total
}
