// Categorias de serviço: o que não depende de tela (agrupar, nome, busca,
// capa padrão). A web (src/lib/categorias.js) e o app importam daqui.

// [{ id, nome, ordem, itens, subDe }] na ordem das categorias; "Outros" por último.
// Subcategoria (pai_id, migração 301): o serviço entra no grupo da categoria mãe. `itens` traz primeiro os que estão
// direto na mãe e depois os de cada subcategoria, juntos; `subDe[id do serviço]` é o nome da subcategoria dele.
export function agruparPorCategoria(servicos, cats) {
  const porId = new Map(cats.map((c) => [c.id, c]))
  const grupos = new Map()
  for (const s of servicos ?? []) {
    const dele = s?.categoria_id ? porId.get(s.categoria_id) : null
    const mae = dele?.pai_id ? porId.get(dele.pai_id) : null
    const c = mae ?? dele
    const chave = c ? c.id : ''
    if (!grupos.has(chave)) grupos.set(chave, { id: chave, nome: c ? c.nome : 'Outros', ordem: c ? c.ordem : 999, itens: [], subDe: {} })
    const g = grupos.get(chave)
    g.itens.push(s)
    if (mae) g.subDe[s.id] = dele.nome
  }
  for (const g of grupos.values()) {
    if (!Object.keys(g.subDe).length) continue
    const peso = (s) => (g.subDe[s.id] ? 1 : 0)
    g.itens = g.itens.map((s, i) => [s, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || String(g.subDe[a[0].id] ?? '').localeCompare(String(g.subDe[b[0].id] ?? '')) || a[1] - b[1]).map(([s]) => s)
  }
  return [...grupos.values()].sort((a, b) => a.ordem - b.ordem || a.nome.localeCompare(b.nome))
}

// a categoria principal de uma categoria (ela mesma, se não for subcategoria)
export function categoriaMae(cats, id) {
  const c = cats.find((x) => x.id === id)
  return c?.pai_id ? cats.find((x) => x.id === c.pai_id) ?? c : c ?? null
}
// "Cabelo › Loiras" para subcategoria; só o nome para as outras
export function nomeComMae(cats, c) {
  const mae = c?.pai_id ? cats.find((x) => x.id === c.pai_id) : null
  return mae ? `${mae.nome} › ${c.nome}` : c?.nome ?? ''
}

// 5.12.2: só as categorias principais. A subcategoria cuja mãe não está na lista fica (senão os serviços dela sumiriam).
export function soPrincipais(cats) {
  const ids = new Set(cats.map((c) => c.id))
  return cats.filter((c) => !c.pai_id || !ids.has(c.pai_id))
}
// as subcategorias de uma categoria, na ordem
export function subcategoriasDe(cats, id) {
  return cats.filter((c) => c.pai_id === id)
}
// a categoria é a `id` ou uma subcategoria dela?
export function pertenceA(cats, categoriaId, id) {
  if (!categoriaId || !id) return false
  return categoriaId === id || cats.some((c) => c.id === categoriaId && c.pai_id === id)
}
// { id da categoria: quantos serviços }. A principal soma os dela e os das subcategorias; a subcategoria conta só os dela.
export function contarPorCategoria(servicos, cats) {
  const porId = new Map(cats.map((c) => [c.id, c]))
  const n = {}
  for (const s of servicos ?? []) {
    if (!s?.categoria_id) continue
    n[s.categoria_id] = (n[s.categoria_id] ?? 0) + 1
    const mae = porId.get(s.categoria_id)?.pai_id
    if (mae && porId.has(mae)) n[mae] = (n[mae] ?? 0) + 1
  }
  return n
}

export function nomeDaCategoria(cats, id) {
  return cats.find((c) => c.id === id)?.nome ?? 'Outros'
}

// filtro de texto simples, sem acento e sem caixa
export function bate(texto, busca) {
  const n = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  return !busca || n(texto).includes(n(busca))
}

// capa padrão quando ninguém subiu imagem: um gradiente da marca que
// muda com o nome, para cada categoria ter a sua cara
const TONS = [['#FF2D7A', '#AA4CFF'], ['#AA4CFF', '#FF7BAA'], ['#FF7BAA', '#FF2D7A'], ['#1F2026', '#AA4CFF'], ['#FF9A6C', '#FF2D7A'], ['#6C4CFF', '#FF7BAA']]
export function capaPadrao(nome) {
  let h = 0
  for (const ch of String(nome ?? '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  const [a, b] = TONS[h % TONS.length]
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1200" height="400" fill="url(#g)"/><circle cx="1040" cy="60" r="150" fill="rgba(255,255,255,0.16)"/><circle cx="160" cy="380" r="200" fill="rgba(255,255,255,0.10)"/></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

// 5.105.1: as categorias da MIMO que valem para um salão. Com escolha gravada (ids que existem, fora "Outros"), é a
// escolha. Sem escolha gravada, são as que já têm serviço dele (`contagens`: id da categoria → quantos serviços, já
// somando as subcategorias). Sem escolha e sem serviço, nenhuma. Antes a tela tratava "sem escolha" como "todas".
export function escolhidasEfetivas(cats, escolhidas, contagens = {}) {
  const daMimo = (cats ?? []).filter((c) => !c.salon_id && c.slug !== 'outros')
  const ids = new Set(daMimo.map((c) => c.id))
  const gravadas = Array.isArray(escolhidas) ? escolhidas : []
  if (gravadas.some((id) => ids.has(id))) return gravadas
  return daMimo.filter((c) => !c.pai_id && (contagens[c.id] ?? 0) > 0).map((c) => c.id)
}

