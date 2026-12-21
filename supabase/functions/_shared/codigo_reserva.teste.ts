// node --experimental-strip-types supabase/functions/_shared/codigo_reserva.teste.ts
import assert from 'node:assert/strict'
import { instanciasDaMimo, filaDeEnvio } from './codigo_reserva.ts'

let n = 0
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok', nome) }
const nomes = (l: { instancia: string }[]) => l.map((c) => c.instancia).join(',')

const evolution = [
  { name: 'guia-1', connectionStatus: 'close', ownerJid: '5511900000001@s.whatsapp.net' },
  { name: 'vendas-1', connectionStatus: 'open', ownerJid: '5511900000002@s.whatsapp.net' },
  { name: 'vendas-2', connectionStatus: 'connecting', ownerJid: '5511900000003@s.whatsapp.net' },
  { name: 'casa', connectionStatus: 'open', ownerJid: '5511900000004@s.whatsapp.net' },
  { name: 'salao-0123456789abcdef0123456789abcdef', connectionStatus: 'open', ownerJid: '5511900000005@s.whatsapp.net' },
]

t('só os números da MIMO: o do salão fica de fora', () => {
  const v = instanciasDaMimo(evolution)!
  assert.equal(v.length, 4)
  assert.ok(!v.some((x) => x.nome.startsWith('salao-')))
  assert.equal(v.find((x) => x.nome === 'vendas-1')!.numero, '+55 (11) 90000-0002')
  assert.equal(instanciasDaMimo({ erro: 'x' }), null)
})

t('o caso de hoje: o único marcado caiu, a reserva conectada assume', () => {
  const fila = filaDeEnvio([{ instancia: 'guia-1', numero: '+55 (11) 90000-0001' }], instanciasDaMimo(evolution))
  assert.equal(nomes(fila), 'vendas-1,casa,guia-1')   // conectados primeiro; o marcado caído fica por último
  assert.equal(fila[0].numero, '+55 (11) 90000-0002')
})

t('marcado conectado vai na frente da reserva, na ordem do sorteio', () => {
  const fila = filaDeEnvio([{ instancia: 'guia-1', numero: null }, { instancia: 'casa', numero: null }], instanciasDaMimo(evolution))
  assert.equal(nomes(fila), 'casa,vendas-1,guia-1')
  assert.equal(fila[0].numero, '+55 (11) 90000-0004')   // sem número no cadastro, usa o que a Evolution informa
})

t('nenhum marcado: sai por qualquer conectado', () => {
  assert.equal(nomes(filaDeEnvio([], instanciasDaMimo(evolution))), 'vendas-1,casa')
})

t('ninguém conectado: tenta os marcados mesmo assim (a leitura pode estar atrasada), sem inventar número', () => {
  const tudoFora = evolution.map((x) => ({ ...x, connectionStatus: 'close' }))
  assert.equal(nomes(filaDeEnvio([{ instancia: 'guia-1', numero: null }], instanciasDaMimo(tudoFora))), 'guia-1')
  assert.equal(nomes(filaDeEnvio([], instanciasDaMimo(tudoFora))), '')
})

t('a Evolution não respondeu: vale a lista dos marcados, como era', () => {
  const m = [1, 2, 3, 4].map((i) => ({ instancia: 'm' + i, numero: null }))
  assert.equal(nomes(filaDeEnvio(m, null)), 'm1,m2,m3')
})

t('teto de tentativas', () => {
  const muitas = Array.from({ length: 12 }, (_, i) => ({ name: 'r' + i, connectionStatus: 'open', ownerJid: `55119000001${String(i).padStart(2, '0')}@s.whatsapp.net` }))
  assert.equal(filaDeEnvio([], instanciasDaMimo(muitas)).length, 6)
})

console.log(`${n} casos, tudo certo`)
