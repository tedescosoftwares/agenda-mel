import { supabase, isDemo } from './supabase'
import { podeContar } from './eventos'

// 5.133.0 (migração 444): o espaço publicitário do guia de salões. A equipe cadastra o anúncio na Plataforma
// (Guia › Publicidade) e ele entra nas páginas do guia, sempre com a palavra "Publicidade" à vista.
// Aprovado em 5.133.0: a aba Publicidade aparece na Plataforma e o espaço entra no guia quando há anúncio no ar.
export const ANUNCIOS_NO_GUIA = true

export const POSICOES = [['lista', 'Nas páginas de lista', 'Na cidade, na categoria e nas coleções, em três lugares: no alto da página, no meio da lista e mais abaixo.'], ['salao', 'Na página do salão', 'Uma faixa pequena no alto da página, acima do nome do salão.']]
export const LIMITES = { anunciante: 80, titulo: 70, texto: 160, botao: 26 }

// os anúncios no ar para uma página; uma ida ao banco por cidade, categoria e posição enquanto a aba está aberta
const guardados = new Map()
export function carregarAnuncios(cidade, categoria, posicao) {
  const chave = [cidade || '', categoria || '', posicao].join('|')
  if (!guardados.has(chave)) {
    guardados.set(chave, supabase.rpc('guia_anuncios_da_pagina', { cidade_: cidade || null, categoria_: categoria || null, posicao_: posicao })
      .then(({ data, error }) => (error || !Array.isArray(data) ? [] : data), () => []))
  }
  return guardados.get(chave)
}

// qual mostrar quando há mais de um: roda por hora, para todos terem vez sem trocar a cada rolagem da página
// vez: o lugar na página (0 no alto, 1 no meio, 2 mais abaixo). Com mais de um anúncio no ar, cada lugar mostra um.
export const anuncioDaVez = (lista, vez = 0) => (lista.length ? lista[(Math.floor(Date.now() / 3600e3) + vez) % lista.length] : null)

// 5.133.3: os lugares do anúncio numa página de lista, pelo número de salões à mostra. Sempre no alto da página;
// no meio da lista, depois do sexto salão; e mais abaixo: depois do décimo oitavo salão, ou, quando a lista é
// curta, entre as seções de baixo da página (antes das perguntas frequentes). (meio e baixo contam os itens da grade, que tem a faixa do Instagram depois do quarto salão.)
// Lista com até sete salões não tem "meio": aí o segundo lugar é logo depois dela (depoisDaLista).
export const lugaresNaLista = (saloes) => ({ meio: saloes > 7 ? 7 : null, depoisDaLista: saloes > 0 && saloes <= 7, baixo: saloes > 19 ? 19 : null, fim: saloes <= 19 })

// "viu" e "clicou": manda e esquece. Robô e quem trabalha na Plataforma não contam (o banco confere o robô de novo).
const contados = new Set()
const URL_BANCO = import.meta.env.VITE_SUPABASE_URL
const CHAVE = import.meta.env.VITE_SUPABASE_ANON_KEY
export function contarAnuncio(id, o_que) {
  const chave = id + o_que
  if (!id || contados.has(chave) || !podeContar()) return
  contados.add(chave)
  const corpo = { anuncio_: id, o_que, pagina_: window.location.pathname }
  if (isDemo || !URL_BANCO || !CHAVE) { try { supabase.rpc('guia_anuncio_contar', corpo).then(() => {}, () => {}) } catch { /* contar nunca atrapalha a página */ } return }
  // 5.133.7: com keepalive, como as métricas do site. O toque abre o anunciante em outra aba e o celular põe esta página
  // em segundo plano na hora; sem keepalive o navegador pode largar o pedido no meio e o clique não chega ao banco.
  try {
    fetch(`${URL_BANCO}/rest/v1/rpc/guia_anuncio_contar`, { method: 'POST', keepalive: true, headers: { apikey: CHAVE, Authorization: `Bearer ${CHAVE}`, 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) }).catch(() => {})
  } catch { /* navegador sem fetch: segue a vida */ }
}

const SITUACOES = { no_ar: ['No ar', 'menta'], agendado: ['Agendado', 'azul'], pausado: ['Pausado', 'ambar'], encerrado: ['Encerrado', 'cinza'] }
export const situacaoDoAnuncio = (s) => SITUACOES[s] ?? [s, 'cinza']
export const taxaDeClique = (vistas, cliques) => (vistas > 0 ? ((cliques / vistas) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—')
// o endereço sem o https://, para mostrar
export const enderecoCurto = (link) => String(link || '').replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')
