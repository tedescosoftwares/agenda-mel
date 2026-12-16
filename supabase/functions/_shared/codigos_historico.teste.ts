// node --experimental-strip-types supabase/functions/_shared/codigos_historico.teste.ts
import assert from 'node:assert/strict'
import { codigosDoHistorico, paginaDe } from './codigos_historico.ts'

let n = 0
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok', nome) }
const DIRETO = 'Seu código da MIMO: *482913*\n\nEle vale por 10 minutos. Se não foi você que pediu, é só ignorar esta mensagem.'
const PEDIDO = 'Seu código da MIMO: *730155*\n\nEle vale por 10 minutos. Volte para a tela onde você estava e digite os 6 números.'
const msg = (id: string, jid: string, texto: unknown, extra: Record<string, unknown> = {}, fromMe = true) => {
  const { key: naChave, ...fora } = extra
  return { ...fora, key: { id, remoteJid: jid, fromMe, ...(naChave as object ?? {}) }, message: texto, messageTimestamp: 1781000000 }
}

t('acha o código do envio direto e o da resposta ao pedido', () => {
  const r = codigosDoHistorico({ messages: { total: 2, pages: 3, currentPage: 1, records: [
    msg('A1', '5513999990012@s.whatsapp.net', { conversation: DIRETO }),
    msg('A2', '5513999990002@s.whatsapp.net', { extendedTextMessage: { text: PEDIDO } }),
  ] } })
  assert.deepEqual(r.achados.map((a) => [a.id, a.telefone, a.codigo, a.modo]), [['A1', '5513999990012', '482913', 'direto'], ['A2', '5513999990002', '730155', 'pedido']])
  assert.equal(r.achados[0].em, new Date(1781000000 * 1000).toISOString())
  assert.equal(r.lidas, 2)
})
t('ignora o que não é nosso, o que não é código e mensagem sem id', () => {
  const r = codigosDoHistorico({ messages: { records: [
    msg('B1', '5513999990012@s.whatsapp.net', { conversation: DIRETO }, {}, false),            // ela repetiu o texto para nós
    msg('B2', '5513999990012@s.whatsapp.net', { conversation: 'Oi! Seu horário é às 14h.' }),
    msg('B3', '5513999990012@s.whatsapp.net', { conversation: 'O Pix é 00020126580014br.gov.bcb.pix' }),
    msg('', '5513999990012@s.whatsapp.net', { conversation: DIRETO }),
    msg('B5', '5513999990012@s.whatsapp.net', { conversation: 'Seu código da MIMO: *1234567*' }),   // 7 dígitos não é código
    msg('B6', '5513999990012@s.whatsapp.net', { imageMessage: { caption: DIRETO } }),
  ] } })
  assert.equal(r.achados.length, 0)
})
t('identificador interno (@lid): usa o número que vem ao lado; sem ele, conta como sem telefone', () => {
  const r = codigosDoHistorico({ messages: { records: [
    msg('C1', '123456789012345@lid', { conversation: DIRETO }, { key: { remoteJidAlt: '5511987900115@s.whatsapp.net' } }),
    msg('C2', '123456789012345@lid', { conversation: DIRETO }, { senderPn: '5511987900116:12@s.whatsapp.net' }),
    msg('C3', '123456789012345@lid', { conversation: DIRETO }),
    msg('C4', '120363000000000000@g.us', { conversation: DIRETO }),
  ] } })
  assert.deepEqual(r.achados.map((a) => a.telefone), ['5511987900115', '5511987900116'])
  assert.equal(r.semTelefone, 2)
})
t('mensagem temporária e carimbo em milissegundos', () => {
  const r = codigosDoHistorico({ messages: { records: [{ key: { id: 'D1', remoteJid: '5513999990012@s.whatsapp.net', fromMe: true }, message: { ephemeralMessage: { message: { conversation: DIRETO } } }, messageTimestamp: 1781000000123 }] } })
  assert.equal(r.achados[0].codigo, '482913'); assert.equal(r.achados[0].em, new Date(1781000000123).toISOString())
})
t('formatos de resposta: com páginas, lista solta e lixo', () => {
  assert.equal(paginaDe({ messages: { pages: 7, records: [] } }).paginas, 7)
  assert.equal(paginaDe({ messages: [msg('E1', '5513999990012@s.whatsapp.net', { conversation: DIRETO })] }).registros.length, 1)
  for (const lixo of [null, undefined, 'x', 3, {}, { messages: null }, { messages: { records: 'x' } }]) assert.deepEqual(codigosDoHistorico(lixo).achados, [])
})
console.log(n, 'casos')
