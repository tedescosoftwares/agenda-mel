// Bancada isolada: sem Supabase, sem Evolution e sem dados reais (telefones e identificadores inventados).
// deno test --no-check scripts/sincronizar-conversas-regressao.ts
import { sincronizarHistorico } from '../supabase/functions/_shared/identificador_interno.ts'
import { ehNumeroDeVendas } from '../supabase/functions/_shared/api_envios.ts'

const igual = (a: unknown, b: unknown, o: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${o}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`) }
const AGORA = 1_800_100_000_000
const s = (min: number) => AGORA / 1000 - min * 60
const pagina1 = { messages: { records: [
  // contato pelo número: a equipe escreveu pelo WhatsApp Web e ele respondeu
  { key: { id: 'W1', fromMe: true, remoteJid: '5511900000001@s.whatsapp.net' }, message: { conversation: 'Oi, aqui é da MIMO' }, messageTimestamp: s(50) },
  { key: { id: 'W2', fromMe: false, remoteJid: '5511900000001@s.whatsapp.net' }, pushName: 'Dona Teste', message: { conversation: 'Oi! Do que se trata?' }, messageTimestamp: s(40) },
  // grupo e mensagem sem texto: ficam de fora
  { key: { id: 'G1', fromMe: false, remoteJid: '120363000000000000@g.us' }, message: { conversation: 'no grupo' }, messageTimestamp: s(30) },
  { key: { id: 'F1', fromMe: false, remoteJid: '5511900000001@s.whatsapp.net' }, message: { imageMessage: {} }, messageTimestamp: s(29) },
  // contato só pelo identificador interno, que o app já conhece
  { key: { id: 'L1', fromMe: false, remoteJid: '999000111@lid' }, message: { conversation: 'respondi pelo identificador' }, messageTimestamp: s(20) },
  // contato só pelo identificador interno, que ninguém conhece
  { key: { id: 'X1', fromMe: false, remoteJid: '777000111@lid' }, message: { conversation: 'quem sou eu?' }, messageTimestamp: s(10) },
  // identificador com o número guardado ao lado (remoteJidAlt): entra, e junta com a conversa pelo número
  { key: { id: 'A1', fromMe: true, remoteJid: '555000111@lid', remoteJidAlt: '5511900000003@s.whatsapp.net' }, message: { conversation: 'oi pelo web' }, messageTimestamp: s(18) },
  { key: { id: 'A2', fromMe: false, remoteJid: '555000111@lid' }, pushName: 'Salão Alt', message: { conversation: 'oi, recebi' }, messageTimestamp: s(17) },
  // na mensagem nossa, senderPn é do próprio chip: não vale como número do contato
  { key: { id: 'S1', fromMe: true, remoteJid: '444000111@lid', senderPn: '5511999999999@s.whatsapp.net' }, message: { conversation: 'sem par' }, messageTimestamp: s(16) },
  // o mesmo envio guardado duas vezes (pelo número e pelo identificador): o id casa os dois
  { key: { id: 'M1', fromMe: true, remoteJid: '5511900000004@s.whatsapp.net' }, message: { conversation: 'envio pela MIMO' }, messageTimestamp: s(15) },
  { key: { id: 'M1', fromMe: true, remoteJid: '333000111@lid' }, message: { conversation: 'envio pela MIMO' }, messageTimestamp: s(15) },
  { key: { id: 'M2', fromMe: false, remoteJid: '333000111@lid' }, message: { conversation: 'resposta só pelo identificador' }, messageTimestamp: s(14) },
  // antiga demais (mais de 30 dias)
  { key: { id: 'V1', fromMe: true, remoteJid: '5511900000009@s.whatsapp.net' }, message: { conversation: 'velha' }, messageTimestamp: s(60 * 24 * 40) },
] } }

Deno.test('sincronizar: junta por contato, manda as duas direções em ordem e conta o que não tem número', async () => {
  const chamadas: { fn: string; a: Record<string, unknown> }[] = []
  const rpc = (fn: string, a: Record<string, unknown>) => {
    chamadas.push({ fn, a })
    if (fn === 'abordagem_tel_do_lid') return Promise.resolve({ data: a.lid_ === '999000111' ? '5511900000002' : null, error: null })
    if (fn === 'abordagem_lid_pela_mensagem') return Promise.resolve({ data: null, error: null })
    if (fn === 'abordagem_sincronizar_contato') return Promise.resolve({ data: { ok: true, criada: a.telefone_ === '5511900000001', inseridas: (a.itens_ as unknown[]).length }, error: null })
    return Promise.resolve({ data: null, error: null })
  }
  const pedidas: number[] = []
  const r = await sincronizarHistorico({ rpc, instancia: 'mimo-disparo', agora: AGORA, pagina: (p) => { pedidas.push(p); return Promise.resolve(p === 1 ? pagina1 : { messages: { records: [] } }) } })
  igual(pedidas, [1], 'a mensagem de 40 dias encerra a leitura na primeira página')
  igual(r, { lidas: 10, contatos: 4, criadas: 1, mensagens: 7, sem_numero: 2, identificadores: 0, parcial: false, pelo_numero_ao_lado: 1, pelo_mesmo_envio: 1 }, 'totais')
  const sinc = chamadas.filter((c) => c.fn === 'abordagem_sincronizar_contato')
  igual(sinc.map((c) => c.a.telefone_).sort(), ['5511900000001', '5511900000002', '5511900000003', '5511900000004'], 'um pedido por contato com telefone')
  const de = (tel: string) => (sinc.find((c) => c.a.telefone_ === tel)!.a.itens_ as { id: string }[]).map((x) => x.id)
  igual(de('5511900000003'), ['A1', 'A2'], 'o número ao lado vale para a conversa inteira daquele identificador')
  igual(de('5511900000004'), ['M1', 'M2'], 'o envio guardado duas vezes entra uma vez só, com a resposta que veio pelo identificador')
  igual(chamadas.filter((c) => c.fn === 'abordagem_lid').map((c) => [c.a.telefone_, c.a.lid_]).sort(), [['5511900000002', '999000111'], ['5511900000003', '555000111'], ['5511900000004', '333000111']], 'os pares aprendidos ficam guardados na conversa')
  igual((sinc[0].a.itens_ as { id: string; minha: boolean }[]).map((x) => [x.id, x.minha]), [['W1', true], ['W2', false]], 'as duas direções, da mais antiga para a mais nova')
  igual(sinc[0].a.nome_, 'Dona Teste', 'o nome que o contato mostra no WhatsApp')
  igual(sinc[0].a.so_de_fora_, true, 'o eco de um envio da própria MIMO não abre conversa')
})

Deno.test('sincronizar: sem tempo, para e avisa que ficou parcial', async () => {
  const rpc = () => Promise.resolve({ data: null, error: null })
  const r = await sincronizarHistorico({ rpc, instancia: 'mimo-disparo', agora: AGORA, ate: Date.now() - 1, pagina: () => Promise.resolve(pagina1) })
  igual([r.parcial, r.lidas], [true, 0], 'não leu nada e marcou parcial')
})

Deno.test('só número de vendas tem o envio anotado', () => {
  igual(['mimo-disparo', 'mimo-disparo-2', 'mimo-guia', 'mimo', '', null].map((i) => ehNumeroDeVendas(i)), [true, true, false, false, false, false], 'instâncias')
})
