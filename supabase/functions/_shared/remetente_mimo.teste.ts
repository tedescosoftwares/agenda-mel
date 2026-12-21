// node --experimental-strip-types supabase/functions/_shared/remetente_mimo.teste.ts
import assert from 'node:assert/strict'
import { escolherRemetente, remetenteDaMimo } from './remetente_mimo.ts'

let n = 0
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok', nome) }
const com = (estado: string | null, numero: string | null = '5513999990001') => ({ numero, instancia: 'mimo-comercial', estado })
const casa = (estado: string | null) => ({ instancia: 'mimo', estado })

t('comercial conectado: sai por ele', () => assert.deepEqual(escolherRemetente(com('open'), casa('open')), { nome: 'comercial', instancia: 'mimo-comercial' }))
t('comercial caído: sai pela casa', () => {
  for (const e of ['close', 'connecting', null]) assert.deepEqual(escolherRemetente(com(e), casa('open')), { nome: 'casa', instancia: 'mimo' })
})
t('comercial sem número salvo não vale, mesmo "open"', () => assert.deepEqual(escolherRemetente(com('open', null), casa('open')), { nome: 'casa', instancia: 'mimo' }))
t('nenhum conectado: ninguém manda (a mensagem espera)', () => {
  assert.equal(escolherRemetente(com('close'), casa('close')), null)
  assert.equal(escolherRemetente(null, casa('connecting')), null)
  assert.equal(escolherRemetente(null, null), null)
  assert.equal(escolherRemetente(com(null), { instancia: null, estado: 'open' }), null)
})
t('5.122: comercial e casa fora, mas há outro número da MIMO conectado: sai pela reserva', () => {
  assert.deepEqual(escolherRemetente(com('close'), casa('close'), ['mimo-guia-2', 'mimo-vendas']), { nome: 'reserva', instancia: 'mimo-guia-2' })
  assert.deepEqual(escolherRemetente(null, null, ['mimo-guia-2']), { nome: 'reserva', instancia: 'mimo-guia-2' })
})
t('a reserva não passa na frente do comercial nem da casa', () => {
  assert.deepEqual(escolherRemetente(com('open'), casa('open'), ['mimo-guia-2']), { nome: 'comercial', instancia: 'mimo-comercial' })
  assert.deepEqual(escolherRemetente(com('close'), casa('open'), ['mimo-guia-2']), { nome: 'casa', instancia: 'mimo' })
})
t('reserva vazia: continua esperando', () => assert.equal(escolherRemetente(com('close'), casa('close'), []), null))

// a leitura inteira, com a Evolution de mentira
const vivas = (l: [string, string][]) => async () => l.map(([nome, estado]) => ({ nome, estado, numero: null }))
const semEnv = { env: { get: () => undefined } }
;(globalThis as unknown as { Deno: unknown }).Deno = semEnv
const casos = (async () => {
  const cfg = async () => ({ numero: '5513999990001', instancia: 'mimo-comercial' })
  assert.deepEqual(await remetenteDaMimo(cfg, 'mimo', vivas([['mimo-comercial', 'open'], ['mimo', 'open']])), { nome: 'comercial', instancia: 'mimo-comercial' }); n++; console.log('ok leitura: comercial conectado')
  assert.deepEqual(await remetenteDaMimo(cfg, 'mimo', vivas([['mimo-comercial', 'close'], ['mimo', 'open']])), { nome: 'casa', instancia: 'mimo' }); n++; console.log('ok leitura: casa do banco conectada')
  // o caso da tela: comercial e casa não aparecem conectados, os outros chips estão de pé
  assert.deepEqual(await remetenteDaMimo(cfg, 'mimo', vivas([['mimo-comercial', 'close'], ['mimo', 'close'], ['guia-1', 'open'], ['guia-2', 'open']])), { nome: 'reserva', instancia: 'guia-1' }); n++; console.log('ok leitura: sai pela reserva')
  assert.deepEqual(await remetenteDaMimo(async () => null, null, vivas([['guia-1', 'connecting'], ['guia-2', 'open']])), { nome: 'reserva', instancia: 'guia-2' }); n++; console.log('ok leitura: sem comercial e sem casa definidos')
  assert.equal(await remetenteDaMimo(cfg, 'mimo', vivas([['mimo-comercial', 'close'], ['guia-1', 'close']])), null); n++; console.log('ok leitura: ninguém conectado, espera')
  console.log(n, 'casos')
})()
await casos
