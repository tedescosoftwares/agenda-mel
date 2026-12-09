// confere: a região lida em partes sai na mesma ordem (e com os mesmos salões) de uma leitura só
import { partesDaRegiao, compararNaFila, criarLeitorDaRegiao } from '../src/lib/filaDaRegiao.js'
let semente = 7; const rnd = () => (semente = (semente * 1103515245 + 12345) % 2147483648) / 2147483648
function mundo(tamanhos) {
  const itens = []
  tamanhos.forEach((t, c) => { for (let i = 0; i < t; i++) itens.push({ lugar_id: `c${c}-${String(i).padStart(5, '0')}`, cidade_slug: 'cid-' + c, nome: 'Salão ' + Math.floor(rnd() * 500),
    prioridade: Math.floor(rnd() * 12) * 10 - 20, nota_google: rnd() < 0.2 ? null : Math.round(rnd() * 50) / 10, avaliacoes: rnd() < 0.2 ? null : Math.floor(rnd() * 30), fila: rnd() < 0.1 ? 'fora' : 'principal',
    visitas: Math.floor(rnd() * 8), contatos: Math.floor(rnd() * 3), proximo_contato: rnd() < 0.3 ? '2026-12-' + String(1 + Math.floor(rnd() * 28)).padStart(2, '0') : null,
    ultimo_contato_em: rnd() < 0.4 ? new Date(Date.UTC(2026, 10, 1 + Math.floor(rnd() * 30), 15)).toISOString() : null, mel: { pedidos: Math.floor(rnd() * 3) }, pendentes: { quero_marcar: Math.floor(rnd() * 2) } }) })
  return itens
}
let falhou = 0
for (const [nome, tamanhos, op] of [
  ['baixada, prioridade', [3900, 2600, 1800, 900, 500, 300, 120, 60, 9], { visao: 'fila', ordem: 'prioridade' }],
  ['grande sp, 39 cidades', Array.from({ length: 39 }, (_, i) => 20 + ((i * 37) % 300)), { visao: 'todos', ordem: 'prioridade' }],
  ['lembretes', [1500, 900, 400], { visao: 'lembretes', ordem: 'prioridade' }],
  ['ordem visitas', [2500, 1200, 700, 80], { visao: 'fila', ordem: 'visitas' }],
  ['ordem antigo', [2500, 1200, 700, 80], { visao: 'fila', ordem: 'antigo' }],
  ['ordem nota', [800, 700, 80], { visao: 'todos', ordem: 'nota' }],
  ['uma cidade só', [450], { visao: 'fila', ordem: 'prioridade' }],
]) {
  const todos = mundo(tamanhos); const cmp = (a, b) => compararNaFila(a, b, op)
  const cidades = tamanhos.map((_, c) => 'cid-' + c)
  const partes = partesDaRegiao(cidades, (s) => tamanhos[Number(s.slice(4))])
  let chamadas = 0, juntas = 0, pico = 0
  const pedir = async (cs, depois, limite) => {
    chamadas++; juntas++; pico = Math.max(pico, juntas); await new Promise((r) => setTimeout(r, 1)); juntas--
    const dela = todos.filter((it) => cs.includes(it.cidade_slug)).sort(cmp)
    return { data: { itens: dela.slice(depois, depois + limite), mais: depois + limite < dela.length, total: dela.length, dias: 30, hoje: '2026-12-09', resumo: { contagem: { todos: dela.length }, funil: { para_abordar: dela.length } }, bairros: ['Centro', 'B' + cs[0]], categorias: ['Cabelo'] }, erro: '' }
  }
  const leitor = criarLeitorDaRegiao({ pedir, partes, ...op })
  let progresso = 0
  const r = await leitor.primeira(() => { progresso++ })
  const chamadasDaPrimeira = chamadas
  const veio = [...r.data.itens]; let mais = r.data.mais, voltas = 0
  while (mais && voltas < 3) { const m = await leitor.mais(); veio.push(...m.data.itens); mais = m.data.mais; voltas++ }
  const certo = [...todos].sort(cmp).slice(0, veio.length)
  const igual = veio.every((it, i) => it.lugar_id === certo[i].lugar_id)
  const ok = igual && r.data.total === todos.length && r.data.resumo.contagem.todos === todos.length && r.data.itens.length === Math.min(100, todos.length) && new Set(veio.map((x) => x.lugar_id)).size === veio.length && pico <= 3
  if (!ok) falhou++
  console.log(ok ? 'ok  ' : 'ERRO', nome, '| partes', partes.length, '(maior', Math.max(...partes.map((p) => p.n)) + ')', '| consultas na 1ª página', chamadasDaPrimeira, '| total', chamadas, '| na tela', veio.length, '| progresso', progresso, '| pico', pico)
}
// um grupo que falha é tentado cidade por cidade; uma cidade que falha fica de fora, com aviso
{
  const tamanhos = [300, 200, 100]; const todos = mundo(tamanhos); const cmp = (a, b) => compararNaFila(a, b, {})
  const pedir = async (cs, depois, limite) => { if (cs.length > 1 || cs[0] === 'cid-2') return { data: null, erro: 'canceling statement due to statement timeout', cru: 'timeout' }
    const dela = todos.filter((it) => cs.includes(it.cidade_slug)).sort(cmp); return { data: { itens: dela.slice(depois, depois + limite), mais: depois + limite < dela.length, total: dela.length, resumo: {} }, erro: '' } }
  const leitor = criarLeitorDaRegiao({ pedir, partes: [{ cidades: ['cid-0', 'cid-1', 'cid-2'], n: 600 }] })
  const r = await leitor.primeira()
  const ok = !r.erro && r.data.total === 500 && r.data.cidadesFalhas.join() === 'cid-2' && r.data.itens.length === 100
  if (!ok) falhou++
  console.log(ok ? 'ok  ' : 'ERRO', 'grupo que falha é quebrado em cidades | falhas', r.data?.cidadesFalhas)
  const tudo = await criarLeitorDaRegiao({ pedir: async () => ({ data: null, erro: 'x', cru: 'x' }), partes: [{ cidades: ['a'], n: 1 }] }).primeira()
  if (!tudo.erro) falhou++
  console.log(tudo.erro ? 'ok  ' : 'ERRO', 'tudo falhou devolve o erro')
}
process.exit(falhou ? 1 : 0)
