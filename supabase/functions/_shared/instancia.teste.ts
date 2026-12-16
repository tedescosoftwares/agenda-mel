// node --experimental-strip-types supabase/functions/_shared/instancia.teste.ts
import assert from 'node:assert/strict'
import { fichaDaInstancia, situacaoDoCanal, webhookDa, recomecarConexao, soltarSeMorta, criarComCalma } from './instancia.ts'

let n = 0
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok', nome) }
const ta = async (nome: string, f: () => Promise<void>) => { await f(); n++; console.log('ok', nome) }

t('ficha da Evolution 2', () => {
  const f = fichaDaInstancia({ name: 'salao-abc', connectionStatus: 'open', ownerJid: '5513998710002@s.whatsapp.net', profileName: 'Studio Mel', token: 'SEGREDO', createdAt: '2026-11-01T10:00:00Z', _count: { Message: 120, Chat: 9, Contact: 30 } })
  assert.equal(f.nome, 'salao-abc'); assert.equal(f.estado, 'open'); assert.equal(f.numero, '+55 (13) 99871-0002')
  assert.equal(f.mensagens, 120); assert.ok(!JSON.stringify(f).includes('SEGREDO'))
})
t('ficha da Evolution 1', () => {
  const f = fichaDaInstancia({ instance: { instanceName: 'salao-x', status: 'close', owner: '551332221000@s.whatsapp.net' } })
  assert.equal(f.nome, 'salao-x'); assert.equal(f.estado, 'close'); assert.equal(f.numero, '+55 (13) 3222-1000')
})
t('ficha vazia não quebra', () => { const f = fichaDaInstancia(null); assert.equal(f.nome, null); assert.equal(f.estado, 'desconhecido') })

const proprio = { canal: 'evolution', ativo: true, numero_proprio: true }
const casa = { canal: 'evolution', ativo: true, numero_proprio: false }
t('situações', () => {
  assert.equal(situacaoDoCanal(null, null, null, true), 'sem_canal')
  assert.equal(situacaoDoCanal({ ...proprio, ativo: false }, 'open', null, true), 'desligado')
  assert.equal(situacaoDoCanal(proprio, 'open', null, true), 'proprio_ok')
  assert.equal(situacaoDoCanal(proprio, 'close', 'open', true), 'proprio_caido')
  assert.equal(situacaoDoCanal(proprio, null, 'open', true), 'proprio_caido')   // a instância sumiu
  assert.equal(situacaoDoCanal(proprio, null, null, false), 'sem_resposta')     // a Evolution não respondeu: não acusa queda
  assert.equal(situacaoDoCanal(casa, 'connecting', 'open', true), 'conectando')
  assert.equal(situacaoDoCanal(casa, null, 'open', true), 'casa')
  assert.equal(situacaoDoCanal(casa, null, 'close', true), 'casa_caida')
  assert.equal(situacaoDoCanal({ canal: 'manual', ativo: true, numero_proprio: false }, null, null, true), 'manual')
})
t('webhook', () => {
  const base = 'https://x.supabase.co'
  const bom = webhookDa({ enabled: true, url: `${base}/functions/v1/whatsapp-webhook?token=abc`, events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE'] }, base)
  assert.deepEqual([bom.existe, bom.ligado, bom.certo, bom.falta_mensagens], [true, true, true, false])
  assert.ok(!JSON.stringify(bom).includes('abc'))
  const outro = webhookDa({ webhook: { enabled: true, url: 'https://outro.com/hook', events: [] } }, base)
  assert.deepEqual([outro.existe, outro.certo, outro.falta_mensagens], [true, false, true])
  assert.equal(webhookDa(null, base).existe, false)
})

// ---- 5.90.3: a conexão que sobrou morta nos números da casa
t('recomeçar: só quando a conexão morreu de vez', () => {
  assert.equal(recomecarConexao('open', null), 'nao')
  assert.equal(recomecarConexao('open', null, true), 'nao')
  assert.equal(recomecarConexao('connecting', null), 'nao')
  for (const m of ['401', '402', '403', '406']) assert.equal(recomecarConexao('close', { motivo_queda: m }), 'sim')
  for (const m of ['428', '408', '515', '440', null]) assert.equal(recomecarConexao('close', { motivo_queda: m }), 'nao')
  assert.equal(recomecarConexao('close', null), 'nao')
})
t('recomeçar: pedir outro código recomeça do zero', () => {
  assert.equal(recomecarConexao('connecting', null, true), 'sim')
  assert.equal(recomecarConexao('close', { motivo_queda: '428' }, true), 'sim')
})
t('recomeçar: sem estado na memória', () => {
  assert.equal(recomecarConexao('', { estado: 'close' }), 'sim')
  assert.equal(recomecarConexao('', null), 'sim')
  // a Evolution acabando de reiniciar: nem com "outro código" apaga uma conexão boa
  for (const e of ['open', 'connecting']) { assert.equal(recomecarConexao('', { estado: e }), 'esperar'); assert.equal(recomecarConexao('', { estado: e }, true), 'esperar') }
})

// uma Evolution de mentira: guarda as instâncias e anota o que foi chamado
function evolutionFalsa(inicio: Record<string, Record<string, unknown>>, opcoes: { demoraParaSumir?: number; fichaFora?: boolean; emUso?: number } = {}) {
  const inst = { ...inicio }
  const chamadas: string[] = []
  let sumindo = 0, emUso = opcoes.emUso ?? 0
  const evo = (caminho: string, metodo = 'GET', corpo?: unknown) => {
    chamadas.push(`${metodo} ${caminho}`)
    const nome = decodeURIComponent(caminho.split(/[/=]/).pop() ?? '')
    if (caminho.startsWith('/instance/fetchInstances')) {
      if (opcoes.fichaFora) return Promise.resolve({ ok: false, status: 500, json: null, erro: 'fora' })
      if (sumindo > 0) { sumindo--; return Promise.resolve({ ok: true, status: 200, json: [{ name: nome, connectionStatus: 'close' }] }) }
      return Promise.resolve(inst[nome] ? { ok: true, status: 200, json: [inst[nome]] } : { ok: true, status: 200, json: [] })
    }
    if (caminho.startsWith('/instance/delete/')) { delete inst[nome]; sumindo = opcoes.demoraParaSumir ?? 0; return Promise.resolve({ ok: true, status: 200, json: {} }) }
    if (caminho.startsWith('/instance/logout/')) return Promise.resolve({ ok: true, status: 200, json: {} })
    if (caminho === '/instance/create') {
      if (emUso > 0) { emUso--; return Promise.resolve({ ok: false, status: 403, json: null, erro: 'This name "x" is already in use.' }) }
      const c = corpo as { instanceName: string }
      inst[c.instanceName] = { name: c.instanceName, connectionStatus: 'connecting' }
      return Promise.resolve({ ok: true, status: 201, json: {} })
    }
    return Promise.resolve({ ok: false, status: 404, json: null })
  }
  return { evo, chamadas, inst }
}
const semPausa = () => Promise.resolve()
const apagou = (c: string[]) => c.some((x) => x.startsWith('DELETE /instance/delete/'))

await ta('celular restaurado (close com 401): apaga, espera sumir e manda criar de novo', async () => {
  const e = evolutionFalsa({ 'mimo-comercial': { name: 'mimo-comercial', connectionStatus: 'close', disconnectionReasonCode: 401 } }, { demoraParaSumir: 2 })
  assert.equal(await soltarSeMorta(e.evo, 'mimo-comercial', 'close', false, semPausa), 'recomecou')
  const iLogout = e.chamadas.indexOf('DELETE /instance/logout/mimo-comercial'), iDelete = e.chamadas.indexOf('DELETE /instance/delete/mimo-comercial')
  assert.ok(iLogout >= 0 && iDelete > iLogout)
  // conferiu até sumir: 2 vezes ainda lá, na terceira já não
  assert.equal(e.chamadas.slice(iDelete + 1).filter((x) => x.startsWith('GET /instance/fetchInstances')).length, 3)
  assert.equal(e.inst['mimo-comercial'], undefined)
})
await ta('queda passageira (close com 428): não mexe', async () => {
  const e = evolutionFalsa({ a: { name: 'a', connectionStatus: 'close', disconnectionReasonCode: 428 } })
  assert.equal(await soltarSeMorta(e.evo, 'a', 'close', false, semPausa), 'ficou'); assert.ok(!apagou(e.chamadas)); assert.ok(e.inst.a)
})
await ta('conectada ou pareando: não mexe e nem pergunta a ficha', async () => {
  for (const est of ['open', 'connecting']) {
    const e = evolutionFalsa({ a: { name: 'a', connectionStatus: est } })
    assert.equal(await soltarSeMorta(e.evo, 'a', est, false, semPausa), 'ficou'); assert.equal(e.chamadas.length, 0)
  }
  const e = evolutionFalsa({ a: { name: 'a', connectionStatus: 'open' } })
  assert.equal(await soltarSeMorta(e.evo, 'a', 'open', true, semPausa), 'ficou'); assert.ok(!apagou(e.chamadas))
})
await ta('outro código com um na tela (pareando ou fechada): recomeça', async () => {
  for (const est of ['connecting', 'close']) {
    const e = evolutionFalsa({ a: { name: 'a', connectionStatus: est, disconnectionReasonCode: 428 } })
    assert.equal(await soltarSeMorta(e.evo, 'a', est, true, semPausa), 'recomecou'); assert.ok(apagou(e.chamadas))
  }
})
await ta('Evolution reiniciando (sem estado, ficha conectada): espera, mesmo pedindo outro código', async () => {
  for (const novo of [false, true]) {
    const e = evolutionFalsa({ a: { name: 'a', connectionStatus: 'open' } })
    assert.equal(await soltarSeMorta(e.evo, 'a', '', novo, semPausa), 'esperar'); assert.ok(!apagou(e.chamadas))
  }
})
await ta('a Evolution não respondeu pela ficha: não apaga às cegas', async () => {
  const e = evolutionFalsa({ a: { name: 'a', connectionStatus: 'close', disconnectionReasonCode: 401 } }, { fichaFora: true })
  assert.equal(await soltarSeMorta(e.evo, 'a', 'close', false, semPausa), 'ficou'); assert.ok(!apagou(e.chamadas))
})
await ta('nome com caractere especial vai codificado', async () => {
  const e = evolutionFalsa({ 'a b': { name: 'a b', connectionStatus: 'close', disconnectionReasonCode: 403 } })
  assert.equal(await soltarSeMorta(e.evo, 'a b', 'close', false, semPausa), 'recomecou')
  assert.ok(e.chamadas.includes('DELETE /instance/delete/a%20b'))
})
await ta('criar: "nome já em uso" logo depois de apagar tenta de novo; outro erro não', async () => {
  const e = evolutionFalsa({}, { emUso: 2 })
  const c = await criarComCalma(e.evo, { instanceName: 'a' }, semPausa)
  assert.equal(c.ok, true); assert.equal(e.chamadas.filter((x) => x === 'POST /instance/create').length, 3)
  const f = evolutionFalsa({}, { emUso: 5 })
  const d = await criarComCalma(f.evo, { instanceName: 'a' }, semPausa)
  assert.equal(d.ok, false); assert.equal(f.chamadas.length, 3)
  const g = await criarComCalma(() => Promise.resolve({ ok: false, status: 500, json: null, erro: 'quebrou' }), { instanceName: 'a' }, semPausa)
  assert.equal(g.erro, 'quebrou')
})
console.log(n, 'casos')
