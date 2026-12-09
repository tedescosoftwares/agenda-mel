// 5.58: a fila de salões de uma região, lida em partes.
// A função guia_fila_abordagem() calcula a prioridade de todos os salões pedidos antes de devolver a página; numa
// região grande (10 mil salões) essa conta passa do tempo que o banco dá a uma consulta. Aqui a região é repartida em
// grupos de cidades de tamanho que o banco aguenta, cada grupo devolve a sua primeira página já em ordem, e a tela
// junta as páginas na mesma ordem do banco. "Mostrar mais" continua de onde parou, pedindo a página seguinte só dos
// grupos que podem ter salões antes do próximo da fila.

// 5.60.1: grupos menores e uma consulta por vez: o banco nunca recebe duas filas ao mesmo tempo por causa da região
export const TETO_DA_PARTE = 1500

// reparte as cidades em grupos com até `teto` salões (cidade maior que o teto vai sozinha)
export function partesDaRegiao(cidades, totalDe, teto = TETO_DA_PARTE) {
  // cidade sem total conhecido vai sozinha (não se arrisca um grupo grande demais)
  const lista = [...new Set(cidades)].map((slug) => ({ slug, n: Number(totalDe?.(slug)) || teto })).sort((a, b) => b.n - a.n || a.slug.localeCompare(b.slug))
  const partes = []
  for (const c of lista) {
    const p = partes.find((x) => x.n + c.n <= teto)
    if (p) { p.cidades.push(c.slug); p.n += c.n } else partes.push({ cidades: [c.slug], n: c.n })
  }
  return partes
}

const diaSP = (iso) => (iso ? new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) : null)
// compara dois valores que podem faltar: `sinal` 1 = crescente, -1 = decrescente; quem falta vai para o `nulos`
function comparar(a, b, sinal = 1, nulos = 'fim') {
  const fa = a == null, fb = b == null
  if (fa || fb) return fa && fb ? 0 : (fa ? 1 : -1) * (nulos === 'fim' ? 1 : -1)
  return a < b ? -sinal : a > b ? sinal : 0
}
const n = (v) => (v == null ? null : Number(v))

// a mesma ordem do "order by" de guia_fila_abordagem (CTE pagina)
export function compararNaFila(a, b, { visao = 'todos', ordem = 'prioridade' } = {}) {
  let c = 0
  if (visao === 'lembretes') { c = comparar(a.proximo_contato, b.proximo_contato, 1, 'fim'); if (c) return c }
  if (ordem === 'contatos' || ordem === 'visitas' || ordem === 'pedidos') {
    const de = (it) => (ordem === 'contatos' ? n(it.contatos) : ordem === 'visitas' ? n(it.visitas) : Number(it.mel?.pedidos ?? 0) + Number(it.pendentes?.quero_marcar ?? 0))
    c = comparar(de(a), de(b), -1, 'fim'); if (c) return c
  }
  if (ordem === 'nota') { c = comparar(n(a.nota_google), n(b.nota_google), -1, 'fim'); if (c) return c }
  // "há mais tempo sem contato": quem nunca foi contatado primeiro, depois o contato mais antigo
  if (ordem === 'antigo') { c = comparar(diaSP(a.ultimo_contato_em), diaSP(b.ultimo_contato_em), 1, 'inicio'); if (c) return c }
  c = (a.fila === 'fora' ? 1 : 0) - (b.fila === 'fora' ? 1 : 0); if (c) return c
  c = comparar(n(a.prioridade), n(b.prioridade), -1, 'fim'); if (c) return c
  c = comparar(n(a.nota_google), n(b.nota_google), -1, 'fim'); if (c) return c
  c = comparar(n(a.avaliacoes), n(b.avaliacoes), -1, 'fim'); if (c) return c
  c = String(a.nome ?? '').localeCompare(String(b.nome ?? ''), 'pt-BR'); if (c) return c
  return comparar(String(a.lugar_id), String(b.lugar_id))
}

// soma os números de dois resumos (contagem, funil, Mel), campo a campo
function somar(a, b) {
  if (typeof b === 'number') return (typeof a === 'number' ? a : 0) + b
  if (b && typeof b === 'object' && !Array.isArray(b)) { const o = { ...(a && typeof a === 'object' ? a : {}) }; for (const k of Object.keys(b)) o[k] = somar(o[k], b[k]); return o }
  return a ?? b
}
const unir = (listas, teto) => [...new Set(listas.flat().filter(Boolean))].slice(0, teto)

// pedir(cidades, depois, limite) → { data, erro, cru } (a resposta de guia_fila_abordagem para aquele grupo)
export function criarLeitorDaRegiao({ pedir, partes, visao, ordem, filtros = null, porPagina = 100, simultaneas = 1 }) {
  let cancelado = false   // a tela trocou de cidade, de região ou de aba: nenhuma consulta nova sai
  const cmp = (a, b) => compararNaFila(a, b, { visao, ordem })
  const nova = (p) => ({ cidades: p.cidades, carregados: 0, mais: true, total: 0, cabeca: null, fronteira: null, erro: '', cru: '' })
  let est = partes.map(nova)
  let fila = []        // carregados e ainda não entregues à tela
  let arrumada = true
  let entregues = 0

  async function carregar(e) {
    const r = await pedir(e.cidades, e.carregados, porPagina)
    if (r.erro) { e.erro = r.erro; e.cru = r.cru ?? ''; e.mais = false; return }
    const itens = r.data?.itens ?? []
    e.erro = ''; e.carregados += itens.length; e.total = Number(r.data?.total ?? 0); e.mais = !!r.data?.mais && itens.length > 0
    if (!e.cabeca) e.cabeca = r.data
    if (itens.length) { e.fronteira = itens.at(-1); fila.push(...itens); arrumada = false }
  }
  // vários de uma vez, mas nunca mais que `simultaneas` consultas no banco ao mesmo tempo
  async function emLotes(lista, aCada) {
    let i = 0
    const um = async () => { while (i < lista.length && !cancelado) { const e = lista[i++]; await carregar(e); if (!cancelado) aCada?.() } }
    await Promise.all(Array.from({ length: Math.min(simultaneas, lista.length) }, um))
  }
  const arrumar = () => { if (!arrumada) { fila.sort(cmp); arrumada = true } }

  // os próximos `quantos` da região, na ordem: só entrega um salão quando nenhum grupo pode ter outro antes dele
  async function tirar(quantos) {
    const saida = []
    while (saida.length < quantos && !cancelado) {
      arrumar()
      const h = fila[0]
      const travam = h ? est.filter((e) => e.mais && e.fronteira && cmp(e.fronteira, h) < 0) : est.filter((e) => e.mais)
      if (travam.length) { await emLotes(travam); continue }
      if (!h) break
      saida.push(fila.shift())
    }
    entregues += saida.length
    return saida
  }
  const falhas = () => est.filter((e) => e.erro)
  function montar(itens, { parcial = false } = {}) {
    const boas = est.filter((e) => e.cabeca)
    const base = boas[0]?.cabeca ?? {}
    const ruins = falhas()
    return {
      dias: base.dias, de: base.de, ate: base.ate, hoje: base.hoje, cidade: null, visao: base.visao ?? visao, busca: base.busca ?? null,
      filtros: filtros ?? base.filtros ?? { cidades: partes.flatMap((p) => p.cidades) }, ordem: base.ordem ?? ordem,
      bairros: unir(boas.map((e) => e.cabeca.bairros ?? []), 120), categorias: unir(boas.map((e) => e.cabeca.categorias ?? []), 60),
      total: est.reduce((s, e) => s + e.total, 0), depois: 0, limite: porPagina,
      mais: parcial ? true : fila.length > 0 || est.some((e) => e.mais),
      resumo: boas.reduce((s, e) => somar(s, e.cabeca.resumo ?? {}), {}),
      itens,
      partes: { de: est.length, feitas: est.filter((e) => e.cabeca || e.erro).length },
      cidadesFalhas: ruins.flatMap((e) => e.cidades),
    }
  }

  return {
    cancelar: () => { cancelado = true },
    partes: () => est.length,
    // a primeira página; aoProgredir({ feitas, de, data }) a cada grupo que chega (data = o que já dá para mostrar)
    async primeira(aoProgredir) {
      let feitas = 0
      const avisar = () => { feitas += 1; arrumar(); aoProgredir?.({ feitas, de: est.length, data: fila.length ? montar(fila.slice(0, porPagina), { parcial: true }) : null }) }
      await emLotes(est, avisar)
      // um grupo de várias cidades que não respondeu é tentado de novo, cidade por cidade
      const quebrar = est.filter((e) => e.erro && !e.cabeca && e.cidades.length > 1)
      if (quebrar.length) {
        const soltas = quebrar.flatMap((e) => e.cidades.map((c) => nova({ cidades: [c] })))
        est = [...est.filter((e) => !quebrar.includes(e)), ...soltas]
        await emLotes(soltas, avisar)
      }
      if (cancelado) return { data: null, erro: '', cancelado: true }
      const boas = est.filter((e) => e.cabeca)
      if (!boas.length) { const f = est.find((e) => e.erro); return { data: null, erro: f?.erro || 'Não deu para ler a fila da região.', cru: f?.cru ?? '' } }
      return { data: montar(await tirar(porPagina)), erro: '' }
    },
    // a página seguinte (para "Mostrar mais")
    async mais() {
      const itens = await tirar(porPagina)
      return { data: { itens, mais: fila.length > 0 || est.some((e) => e.mais), total: est.reduce((s, e) => s + e.total, 0), cidadesFalhas: falhas().flatMap((e) => e.cidades) }, erro: '' }
    },
    entregues: () => entregues,
  }
}
