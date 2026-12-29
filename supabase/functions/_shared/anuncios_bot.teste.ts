// node --experimental-strip-types supabase/functions/_shared/anuncios_bot.teste.ts
import assert from 'node:assert/strict'
import { atenderAnuncio, sistema, montarLeitura, textoDoAviso, type Deps } from './anuncios_bot.ts'

let n = 0
const ta = async (nome: string, f: () => Promise<void>) => { await f(); n++; console.log('ok', nome) }
const t = (nome: string, f: () => void) => { f(); n++; console.log('ok', nome) }

const base = () => ({
  ok: true,
  config: { ligado: true, nome: 'Nina', provedor: 'groq', modelo: null, orientacao: 'Você é a {nome}, assistente virtual.', numero_avisos: '5513988885678', instancia: 'mimo-anuncios' },
  conversa: { id: 7, primeira: true, nome: null, teste: false, calada: false, teto: false, pediu_humano: false },
  anuncio: { id: 'a1', anunciante: 'Marca Ensaio', titulo: 'Esmaltes novos', texto: '12 cores', contexto: 'Cada vidro custa R$ 19,90.' },
  ofertas: [{ anunciante: 'Marca Ensaio', titulo: 'Esmaltes novos', texto: null }, { anunciante: 'Curso Ensaio', titulo: 'Curso de unhas', texto: null }],
  historico: [{ de: 'cliente', texto: 'Oi! Vi o anúncio dos esmaltes' }],
})
type Mundo = { chegada: ReturnType<typeof base>; leitura: { resposta: string; nome: string; quer_humano: boolean } | null; avisar: boolean; chamadas: string[]; enviados: Array<[string, string, string]>; pedido?: { sistema: string; modelo: string; mensagens: unknown[] } }
const mundo = (m: Partial<Mundo> = {}): Mundo => ({ chegada: base(), leitura: { resposta: 'Oi! Sou a Nina.', nome: '', quer_humano: false }, avisar: false, chamadas: [], enviados: [], ...m })
const deps = (w: Mundo): Deps => ({
  rpc: async (nome, args) => {
    w.chamadas.push(nome + ':' + JSON.stringify(args))
    if (nome === 'anuncios_bot_entrada') return { data: w.chegada, error: null }
    if (nome === 'anuncios_bot_saida') return { data: { ok: true, avisar: w.avisar && args.quer_humano_ === true }, error: null }
    return { data: { ok: true }, error: null }
  },
  ia: async (p) => { w.pedido = p; return w.leitura ? { leitura: w.leitura, modelo: p.modelo } : { leitura: null, erro: 'fora do ar', modelo: p.modelo } },
  enviar: async (i, tel, txt) => { w.enviados.push([i, tel, txt]); return { ok: true, providerId: 'x' } },
})
const entrada = { telefone: '5513977771234', texto: 'Oi! Vi o anúncio dos esmaltes', nomePerfil: 'Cliente Ensaio' }

t('o sistema leva a oferta do anúncio e troca {nome}', () => {
  const s = sistema(base())
  assert.ok(s.includes('Você é a Nina')); assert.ok(s.includes('Esmaltes novos')); assert.ok(s.includes('R$ 19,90')); assert.ok(s.includes('primeira mensagem'))
  assert.ok(!s.includes('Curso de unhas'), 'com o anúncio identificado, as outras ofertas não entram')
})
t('sem anúncio identificado, lista o que está no ar e manda perguntar', () => {
  const c = base(); c.anuncio = null as never
  const s = sistema(c)
  assert.ok(s.includes('Curso de unhas') && s.includes('Esmaltes novos')); assert.ok(!s.includes('19,90'))
})
t('leitura sem resposta é inútil', () => { assert.equal(montarLeitura({ nome: 'x' }), null); assert.equal(montarLeitura({ resposta: '  ' }), null); assert.equal(montarLeitura({ resposta: 'oi', quer_humano: 'sim' })?.quer_humano, false) })

await ta('responde e grava', async () => {
  const w = mundo(); const r = await atenderAnuncio(deps(w), entrada)
  assert.equal(r.acao, 'respondeu'); assert.deepEqual(r.bolhas, ['Oi! Sou a Nina.']); assert.equal(r.anuncio, 'Esmaltes novos')
  assert.equal(w.pedido?.modelo, 'openai/gpt-oss-120b'); assert.equal(w.enviados.length, 0)
  assert.ok(w.chamadas[1].startsWith('anuncios_bot_saida:'))
})
await ta('bot desligado, conversa calada e teto: grava a mensagem e não responde nem gasta IA', async () => {
  for (const [mexe, acao] of [[(c: ReturnType<typeof base>) => { c.config.ligado = false }, 'desligado'], [(c: ReturnType<typeof base>) => { c.conversa.calada = true }, 'calada'], [(c: ReturnType<typeof base>) => { c.conversa.teto = true }, 'teto']] as const) {
    const w = mundo(); mexe(w.chegada); const r = await atenderAnuncio(deps(w), entrada)
    assert.equal(r.acao, acao); assert.equal(r.bolhas.length, 0); assert.equal(w.pedido, undefined); assert.equal(w.chamadas.length, 1)
  }
})
await ta('no simulador o bot desligado responde mesmo assim', async () => {
  const w = mundo(); w.chegada.config.ligado = false
  const r = await atenderAnuncio(deps(w), entrada, { teste: true, anuncio: 'a1' })
  assert.equal(r.acao, 'respondeu'); assert.ok(w.chamadas[0].includes('"teste_":true') && w.chamadas[0].includes('"anuncio_":"a1"'))
})
await ta('quer uma pessoa: avisa a equipe pelo número do bot, uma vez', async () => {
  const w = mundo({ leitura: { resposta: 'Vou chamar a equipe.', nome: 'Carla', quer_humano: true }, avisar: true })
  const r = await atenderAnuncio(deps(w), { ...entrada, texto: 'quero comprar' })
  assert.equal(r.acao, 'chamou_equipe'); assert.equal(w.enviados.length, 1)
  const [inst, tel, txt] = w.enviados[0]
  assert.equal(inst, 'mimo-anuncios'); assert.equal(tel, '5513988885678')
  assert.ok(txt.includes('Esmaltes novos') && txt.includes('Carla') && txt.includes('(13) 97777-1234') && txt.includes('quero comprar'))
  const w2 = mundo({ leitura: { resposta: 'Já chamei.', nome: '', quer_humano: true }, avisar: false })
  await atenderAnuncio(deps(w2), entrada); assert.equal(w2.enviados.length, 0)
})
await ta('no simulador o aviso volta como prévia e não sai', async () => {
  const w = mundo({ leitura: { resposta: 'Vou chamar.', nome: '', quer_humano: true }, avisar: true })
  const r = await atenderAnuncio(deps(w), entrada, { teste: true })
  assert.equal(w.enviados.length, 0); assert.ok(r.aviso?.includes('Esmaltes novos'))
})
await ta('a IA falhou: resposta de reserva e a equipe assume', async () => {
  const w = mundo({ leitura: null, avisar: true }); const r = await atenderAnuncio(deps(w), entrada)
  assert.equal(r.acao, 'reserva'); assert.ok(r.bolhas[0].includes('equipe')); assert.equal(r.erro, 'fora do ar'); assert.equal(w.enviados.length, 1)
})
await ta('apagar meus dados não passa pela IA', async () => {
  const w = mundo(); const r = await atenderAnuncio(deps(w), { ...entrada, texto: 'quero apagar os meus dados' })
  assert.equal(r.acao, 'apagou'); assert.equal(w.pedido, undefined); assert.ok(w.chamadas[0].startsWith('anuncios_bot_apagar:'))
})
await ta('o histórico vira a conversa, com os lados certos', async () => {
  const w = mundo(); w.chegada.historico = [{ de: 'cliente', texto: 'oi' }, { de: 'bot', texto: 'olá' }, { de: 'equipe', texto: 'aqui é a Ana' }, { de: 'cliente', texto: 'e o preço?' }]
  await atenderAnuncio(deps(w), entrada)
  assert.deepEqual((w.pedido?.mensagens as Array<{ role: string }>).map((m) => m.role), ['user', 'assistant', 'assistant', 'user'])
})
t('o aviso nunca leva o contexto inteiro, só o necessário', () => {
  const a = textoDoAviso(base(), entrada, '')
  assert.ok(a.includes('Cliente Ensaio') && a.includes('https://wa.me/5513977771234')); assert.ok(!a.includes('19,90'))
})
console.log(`\n${n} testes passaram`)
