// node --experimental-strip-types supabase/functions/_shared/remetente_mimo.teste.ts
import assert from 'node:assert/strict'
import { escolherRemetente } from './remetente_mimo.ts'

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
console.log(n, 'casos')
