// Bancada isolada: sem Supabase, sem Evolution e sem dados reais (telefones e identificadores inventados).
// deno test --no-check scripts/identificador-interno-regressao.ts
import { lerGuardadas, parearPeloEco, parearPelaEvolution, recuperarRespostas, varrerHistorico, textoSimples, type Guardada } from '../supabase/functions/_shared/identificador_interno.ts'

const igual = (a: unknown, b: unknown, o: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${o}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`) }
const texto = (m: unknown) => String((m as { conversation?: string } | null)?.conversation ?? '')
const LID = '111222333444555'

// o formato que a Evolution devolve em /chat/findMessages
const resposta = { messages: { total: 5, pages: 1, currentPage: 1, records: [
  { key: { id: 'R2', fromMe: false, remoteJid: `${LID}@lid` }, message: { conversation: 'pode ser amanhã' }, messageTimestamp: 1_800_000_300 },
  { key: { id: 'E1', fromMe: true, remoteJid: `${LID}@lid` }, message: { conversation: 'Oi, tudo bem?' }, messageTimestamp: 1_800_000_100 },
  { key: { id: 'R1', fromMe: false, remoteJid: `${LID}@lid` }, message: { conversation: 'oi' }, messageTimestamp: '1800000200' },
  { key: { id: 'E1', fromMe: true, remoteJid: '5511900000001@s.whatsapp.net' }, message: { conversation: 'Oi, tudo bem?' }, messageTimestamp: 1_800_000_100 },
  { key: { id: 'Z9', fromMe: false, remoteJid: '999888777666555@lid' }, message: { conversation: 'de outro contato' }, messageTimestamp: 1_800_000_400 },
  { key: { id: 'F1', fromMe: false, remoteJid: `${LID}@lid` }, message: { imageMessage: {} }, messageTimestamp: { low: 1_800_000_250, high: 0 } },
] } }

Deno.test('lê só o que é daquele identificador', () => {
  const l = lerGuardadas(resposta, LID, texto)
  igual(l.map((x) => x.id), ['R2', 'E1', 'R1', 'F1'], 'ids')
  igual(l.map((x) => x.minha), [false, true, false, false], 'de quem')
  igual(l.map((x) => x.em), [1_800_000_300, 1_800_000_100, 1_800_000_200, 1_800_000_250], 'hora')
  igual(lerGuardadas(null, LID, texto), [], 'resposta vazia')
  igual(lerGuardadas({ message: 'erro' }, LID, texto), [], 'resposta de erro')
})

Deno.test('o eco chega antes de o app gravar o envio: a segunda tentativa acha', async () => {
  const chamadas: Record<string, unknown>[] = []
  const rpc = (_f: string, a: Record<string, unknown>) => { chamadas.push(a); return Promise.resolve({ data: chamadas.length === 1 ? null : { telefone: '+5511900000001', novo: true }, error: null }) }
  const par = await parearPeloEco(rpc, 'mimo-disparo', LID, 'E1', 'Oi, tudo bem?', true, 5)
  igual(par, { telefone: '+5511900000001', novo: true }, 'par')
  igual(chamadas.length, 2, 'tentativas')
  igual(chamadas[0], { instancia_: 'mimo-disparo', lid_: LID, msgs_: ['E1'], textos_: ['Oi, tudo bem?'], minutos_: 3 }, 'pedido')
})

Deno.test('o aviso de entregue não espera nem compara texto', async () => {
  const chamadas: Record<string, unknown>[] = []
  const rpc = (_f: string, a: Record<string, unknown>) => { chamadas.push(a); return Promise.resolve({ data: null, error: null }) }
  igual(await parearPeloEco(rpc, 'mimo-disparo', LID, 'E1', null, false, 5), null, 'sem par')
  igual(chamadas.length, 1, 'uma tentativa')
  igual(chamadas[0].textos_, null, 'sem texto')
})

Deno.test('a resposta sem par: a Evolution diz o que nós mandamos', async () => {
  const lista = lerGuardadas(resposta, LID, texto)
  let pedido: Record<string, unknown> = {}
  const rpc = (_f: string, a: Record<string, unknown>) => { pedido = a; return Promise.resolve({ data: { telefone: '+5511900000001', novo: true, pelo: 'id' }, error: null }) }
  igual(await parearPelaEvolution(rpc, lista, 'mimo-disparo', LID), { telefone: '+5511900000001', novo: true }, 'par')
  igual(pedido.msgs_, ['E1'], 'só as nossas')
  igual(pedido.textos_, ['Oi, tudo bem?'], 'textos')
  // contato a quem nunca mandamos nada: nem pergunta ao banco
  let chamou = false
  igual(await parearPelaEvolution(() => { chamou = true; return Promise.resolve({ data: null, error: null }) }, lista.filter((x) => !x.minha), 'mimo-disparo', LID), null, 'sem envio nosso')
  igual(chamou, false, 'não chamou')
  igual(await parearPelaEvolution(() => Promise.resolve({ data: null, error: { code: '42883' } }), lista, 'mimo-disparo', LID), null, 'banco sem a 369')
})

Deno.test('recupera as respostas perdidas, da mais antiga para a mais nova, sem a que acabou de chegar', async () => {
  const lista: Guardada[] = lerGuardadas(resposta, LID, texto)
  const gravadas: Record<string, unknown>[] = []
  const rpc = (f: string, a: Record<string, unknown>) => { gravadas.push({ f, ...a }); return Promise.resolve({ data: true, error: null }) }
  igual(await recuperarRespostas(rpc, 'mimo-disparo', '+5511900000001', lista, 'R2'), 1, 'quantas')
  igual(gravadas, [{ f: 'abordagem_recuperar', instancia_: 'mimo-disparo', telefone_: '+5511900000001', msg_: 'R1', texto_: 'oi', em_: new Date(1_800_000_200_000).toISOString() }], 'o que gravou')
  gravadas.length = 0
  await recuperarRespostas(rpc, 'mimo-disparo', '+5511900000001', lista, null)
  igual(gravadas.map((g) => g.msg_), ['R1', 'R2'], 'ordem')
})

Deno.test('a busca manual: junta por contato, pareia o identificador e só olha número com conversa aberta', async () => {
  const AGORA = 1_800_100_000_000
  const seg = AGORA / 1000
  const m = (id: string, fromMe: boolean, jid: string, t: string, ha: number) => ({ key: { id, fromMe, remoteJid: jid }, message: { conversation: t }, messageTimestamp: seg - ha })
  const paginas: Record<number, unknown> = {
    1: { messages: { records: [
      m('R3', false, `${LID}@lid`, 'ainda tem interesse?', 60),
      m('E1', true, `${LID}@lid`, 'Oi, tudo bem?', 600),
      m('N1', false, '5511900000002@s.whatsapp.net', 'resposta pelo número', 700),
      m('X1', false, '5511977776666@s.whatsapp.net', 'de quem não tem conversa', 800),
      m('G1', false, '120363000@g.us', 'grupo', 900),
      m('S1', false, '777000111222333@lid', 'identificador a quem nunca mandamos', 950),
    ] } },
    2: { messages: { records: [
      m('R1', false, `${LID}@lid`, 'oi', 5000),
      m('E1', true, `${LID}@lid`, 'Oi, tudo bem?', 600),
      m('V1', false, `${LID}@lid`, 'velha demais', 40 * 86400),
    ] } },
    3: { messages: { records: [m('Q1', false, `${LID}@lid`, 'não deveria ler esta página', 50 * 86400)] } },
  }
  const pedidas: number[] = [], chamadas: Record<string, unknown>[] = []
  const rpc = (f: string, a: Record<string, unknown>) => {
    chamadas.push({ f, ...a })
    if (f === 'abordagem_lid_pela_mensagem') return Promise.resolve({ data: a.lid_ === LID ? { telefone: '+5511900000001', novo: true } : null, error: null })
    return Promise.resolve({ data: true, error: null })
  }
  const r = await varrerHistorico({ rpc, instancia: 'mimo-disparo', finais: new Set(['00000002']), agora: AGORA, pagina: (p) => { pedidas.push(p); return Promise.resolve(paginas[p] ?? null) } })
  igual(pedidas, [1, 2], 'para quando passa dos 30 dias')
  igual(r, { lidas: 7, conversas: 2, recuperadas: 3, identificadores: 1 }, 'resumo')
  igual(chamadas.filter((c) => c.f === 'abordagem_recuperar').map((c) => `${c.telefone_}:${c.msg_}`), ['+5511900000001:R1', '+5511900000001:R3', '+5511900000002:N1'], 'o que recuperou, em ordem')
  igual(chamadas.filter((c) => c.f === 'abordagem_lid_pela_mensagem').map((c) => c.lid_), [LID], 'só pareia identificador a quem mandamos')
  igual(textoSimples({ ephemeralMessage: { message: { extendedTextMessage: { text: 'some em 7 dias' } } } }), 'some em 7 dias', 'mensagem temporária')
})
