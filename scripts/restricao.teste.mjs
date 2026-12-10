// node scripts/restricao.teste.mjs
import assert from 'node:assert/strict'
import { faltam, ateQuando, prazoDaRestricao } from '../src/lib/restricao.js'
const AGORA = new Date('2026-12-10T03:27:00-03:00').getTime()
const em = (min) => new Date(AGORA + min * 60000).toISOString()
assert.equal(faltam(em(133), AGORA), '2 h 13 min')
assert.equal(faltam(em(60), AGORA), '1 h')
assert.equal(faltam(em(4 * 1440 + 185), AGORA), '4 d 3 h')
assert.equal(faltam(em(0.2), AGORA), 'menos de 1 min')
assert.equal(faltam(em(-30), AGORA), 'menos de 1 min')
assert.equal(prazoDaRestricao({ dias: '', horas: '2', min: '13' }, AGORA), em(133))
assert.equal(prazoDaRestricao({ dias: '4', horas: '', min: '' }, AGORA), em(4 * 1440))
assert.equal(prazoDaRestricao({ dias: '', horas: '', min: '' }, AGORA), null)
assert.equal(prazoDaRestricao({ dias: '31', horas: '', min: '' }, AGORA), null)
assert.equal(prazoDaRestricao({ dias: '', horas: 'x', min: '5' }, AGORA), null)
assert.equal(prazoDaRestricao({ dias: '', horas: '-1', min: '5' }, AGORA), null)
assert.match(ateQuando(em(133), AGORA), /^\d{2}:\d{2}$/)
assert.match(ateQuando(em(3 * 1440), AGORA), /^\d{2}\/\d{2} às \d{2}:\d{2}$/)
console.log('restricao: ok')
