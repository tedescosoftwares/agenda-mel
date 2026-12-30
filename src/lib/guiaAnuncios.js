import { supabase, isDemo } from './supabase'
import { podeContar } from './eventos'
import { carregarConfig } from './config'

// 5.133.0 (migração 444): o espaço publicitário do guia de salões. A equipe cadastra o anúncio na Plataforma
// (Guia › Publicidade) e ele entra nas páginas do guia, sempre com a palavra "Publicidade" à vista.
// Aprovado em 5.133.0: a aba Publicidade aparece na Plataforma e o espaço entra no guia quando há anúncio no ar.
export const ANUNCIOS_NO_GUIA = true

export const POSICOES = [['lista', 'Nas páginas de lista', 'Na cidade, na categoria e nas coleções, em três lugares: no alto da página, no meio da lista e mais abaixo.'], ['salao', 'Na página do salão', 'Uma faixa pequena no alto da página, acima do nome do salão.']]
export const LIMITES = { anunciante: 80, titulo: 70, texto: 160, botao: 26 , bot_frase: 160, bot_contexto: 40000 }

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
// origem: de onde veio (alto, lista, tira, aviso_contato, aviso_saida); a Plataforma mostra os cliques por origem (445)
export function contarAnuncio(id, o_que, origem = null) {
  const chave = id + o_que
  if (!id || contados.has(chave) || !podeContar()) return
  contados.add(chave)
  const corpo = { anuncio_: id, o_que, pagina_: window.location.pathname, ...(origem ? { origem_: origem } : {}) }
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

// 5.134.0: os avisos em tela cheia na página do salão. Ligam e desligam na Plataforma (config_publica, chave
// guia_anuncio_avisos, em JSON); sem a chave, os dois ficam desligados e a página segue como era.
//   contato  antes de a pessoa sair para o WhatsApp, a ligação, o mapa... o anúncio aparece, uma vez por visita
//   saida    quando o mouse sobe para fechar a aba (só no computador: o celular não avisa que a pessoa vai sair)
// Com um deles ligado e um anúncio no ar, o convite do Instagram não aparece naquele momento.
export const CHAVE_AVISOS = 'guia_anuncio_avisos'
// 5.134.2: de quanto em quanto o aviso volta. sempre = em todo toque (e, na saída, uma vez a cada página aberta);
// salao = uma vez em cada página de salão, por visita; visita = uma vez só enquanto a aba estiver aberta.
export const REPETIR = [['sempre', 'Toda vez'], ['salao', 'Uma vez em cada salão'], ['visita', 'Uma vez por visita']]
// 5.138.0: quantos segundos o aviso de contato fica na tela antes de levar a pessoa ao salão
export const SEGUNDOS_DO_AVISO = [3, 5, 8, 10, 15]
export const SEGUNDOS_PADRAO = 5
export function lerAvisos(valor) {
  let v = valor
  if (typeof v === 'string') { try { v = JSON.parse(v) } catch { v = null } }
  return { contato: v?.contato === true, saida: v?.saida === true, repetir: REPETIR.some(([r]) => r === v?.repetir) ? v.repetir : 'sempre', segundos: SEGUNDOS_DO_AVISO.includes(Number(v?.segundos)) ? Number(v.segundos) : SEGUNDOS_PADRAO }
}
// a marca de "já viu" vale para a visita: fica na aba e some com ela; não identifica ninguém
const MARCA_AVISO = 'mimo-anuncio-aviso'
const marcas = () => (sessionStorage.getItem(MARCA_AVISO) || '').split(',').filter(Boolean)
const aqui = (tipo) => tipo + '@' + window.location.pathname
export function avisoJaVisto(tipo, repetir = 'sempre') {
  if (repetir === 'sempre') return false
  try { return marcas().includes(repetir === 'salao' ? aqui(tipo) : tipo) } catch { return true }   // sem armazenamento, não mostra: melhor que mostrar em todo toque sem ter sido pedido
}
export function marcarAviso(tipo) { try { const v = new Set(marcas()); v.add(tipo); v.add(aqui(tipo)); sessionStorage.setItem(MARCA_AVISO, [...v].slice(-60).join(',')) } catch { /* sem armazenamento */ } }
export const carregarAvisos = () => carregarConfig().then((c) => lerAvisos(c?.[CHAVE_AVISOS]), () => lerAvisos(null))
