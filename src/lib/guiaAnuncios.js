import { supabase } from './supabase'
import { podeContar } from './eventos'

// 5.133.0 (migração 444): o espaço publicitário do guia de salões. A equipe cadastra o anúncio na Plataforma
// (Guia › Publicidade) e ele entra nas páginas do guia, sempre com a palavra "Publicidade" à vista.
// Aprovado em 5.133.0: a aba Publicidade aparece na Plataforma e o espaço entra no guia quando há anúncio no ar.
export const ANUNCIOS_NO_GUIA = true

export const POSICOES = [['lista', 'Na lista de salões', 'Uma faixa entre os salões da cidade, da categoria e das coleções.'], ['salao', 'Na página do salão', 'Um cartão logo depois do topo da página, antes das fotos e do texto.']]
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
export const anuncioDaVez = (lista) => (lista.length ? lista[Math.floor(Date.now() / 3600e3) % lista.length] : null)

// "viu" e "clicou": manda e esquece. Robô e quem trabalha na Plataforma não contam (o banco confere o robô de novo).
const contados = new Set()
export function contarAnuncio(id, o_que) {
  const chave = id + o_que
  if (!id || contados.has(chave) || !podeContar()) return
  contados.add(chave)
  try { supabase.rpc('guia_anuncio_contar', { anuncio_: id, o_que, pagina_: window.location.pathname }).then(() => {}, () => {}) } catch { /* contar nunca atrapalha a página */ }
}

const SITUACOES = { no_ar: ['No ar', 'menta'], agendado: ['Agendado', 'azul'], pausado: ['Pausado', 'ambar'], encerrado: ['Encerrado', 'cinza'] }
export const situacaoDoAnuncio = (s) => SITUACOES[s] ?? [s, 'cinza']
export const taxaDeClique = (vistas, cliques) => (vistas > 0 ? ((cliques / vistas) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—')
// o endereço sem o https://, para mostrar
export const enderecoCurto = (link) => String(link || '').replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')
