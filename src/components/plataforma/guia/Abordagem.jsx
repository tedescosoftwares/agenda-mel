import { enviarAbordagem } from '../../../lib/abordagemEnvio'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Portal from '../../Portal'
import { Vazio, haQuanto } from '../Pecas'
import { supabase, isDemo } from '../../../lib/supabase'
import { disparo, ESTADO_NUMERO } from '../../../lib/disparo'
import { SinaisDoSalao, DadosDoSalao, ConversaDoSalao, SolicitacoesDoSalao } from './FichaDoSalaoComercial'
import { useCopilotoAvisos } from './useCopilotoAvisos'
import { categoriaDoGuia, semAcento, linkWhatsDoTel, linkInstagram, soDigitosTel } from '../../../lib/guia'
import { urlDoAmbiente } from '../../../lib/ambiente'
import { SITE_GUIA } from '../../../lib/guiaSeo'
import { mensagemParaDono, zapDoDono, formatar, n0, PEDIDO_DE_FOTOS, paginaSemFoto, pelaMel, PITCH_AGENDA } from '../../../lib/guiaMetricas'
import { deixarRecado, pegarRecado } from '../../../lib/guiaPontes'
import { partesDaRegiao, criarLeitorDaRegiao } from '../../../lib/filaDaRegiao'
import {
  Send, Phone, AtSign, Footprints, Mail, Search, X, ExternalLink, Copy, Check, LoaderCircle, Keyboard, RotateCcw, ArrowLeft,
  ChevronUp, ChevronDown, AlarmClock, StickyNote, History, Inbox, Handshake, Info, ClipboardCheck, ArrowDownWideNarrow, MessageCircle, TrendingUp, TrendingDown, Minus, UserX,
} from 'lucide-react'
import '../../../guia-abordagem.css'

// A aba Abordagem do guia (3.12): a fila de trabalho para transformar as
// visitas e os contatos das páginas em clientes da MIMO. Um mini-CRM: com
// quem falar hoje e por quê ("3 pessoas pediram para marcar · 18 tocaram
// no WhatsApp"), mandar a mensagem com os números do período, anotar,
// mudar o status e lembrar de voltar a falar.
//
// A prioridade e os motivos vêm prontos de guia_fila_abordagem() (migração
// 158); cada ação passa por guia_abordagem_registrar(), que guarda o
// histórico e devolve a linha já recalculada. A ordem da lista fica parada
// enquanto se trabalha (para "próximo" ser o próximo de verdade) até
// "Reordenar", trocar de filtro ou de período.
//
// 3.42 (migração 190): a fila vem da cidade escolhida no topo (ou de todas) e
// em páginas de POR_PAGINA. Se a cidade cabe numa página, tudo é como antes
// (filtro e busca na hora, aqui). Se não cabe (uma cidade grande, ou "Todas"),
// o filtro e a busca vão ao banco, a lista cresce com "Mostrar mais" e os
// números das abas e do funil vêm prontos do banco (e andam aqui a cada ação).

const STATUS = [
  ['a_abordar', 'A abordar', 'cinza'],
  ['abordado', 'Abordado', 'azul'],
  ['respondeu', 'Respondeu', 'roxo'],
  ['negociando', 'Negociando', 'ambar'],
  ['cliente', 'Cliente', 'menta'],
  ['sem_interesse', 'Sem interesse', 'carmim'],
  ['nao_abordar', 'Não abordar', 'pedra'],
]
const ROTULO = Object.fromEntries(STATUS.map(([id, r]) => [id, r]))
const TOM = Object.fromEntries(STATUS.map(([id, , t]) => [id, t]))
const PERIODOS = [[7, '7 dias'], [30, '30 dias'], [90, '90 dias']]
const LEMBRAR = [[1, 'Amanhã'], [3, '3 dias'], [7, '1 semana'], [15, '15 dias'], [30, '1 mês']]
const CANAIS = [['ligacao', 'Ligação', Phone], ['instagram', 'Instagram', AtSign], ['presencial', 'Fui lá', Footprints], ['email', 'E-mail', Mail]]
const FEITO = { ligacao: 'ligação registrada', instagram: 'contato pelo Instagram registrado', presencial: 'visita ao salão registrada', email: 'e-mail registrado' }
const ACAO = {
  whatsapp: 'Mandou WhatsApp', ligacao: 'Ligou', instagram: 'Chamou no Instagram', presencial: 'Foi até o salão', email: 'Mandou e-mail',
  nota: 'Anotou', status: 'Mudou o status', lembrete: 'Lembrete',
}
const FORA = {
  cliente: 'Já é cliente da MIMO.',
  remover: 'Pediu para remover a página: não aborde. O pedido está na aba Interesses.',
  sem_interesse: 'Disse que não tem interesse.',
  nao_abordar: 'Marcado para não abordar.',
}
const DIA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

// a última leitura fica guardada: voltar para a aba mostra na hora e atualiza por trás (se for da mesma cidade)
let memoria = { dias: 30, dados: null, visao: 'fila', cidade: null }
// 5.29 (354): os filtros e a ordem da tela Comercial › Salões. Ficam guardados no navegador.
const CHAVE_FILTROS = 'mimo:plat:abordagem:filtros'
const FILTROS_SIM = [['zap', 'Tem WhatsApp'], ['insta', 'Tem Instagram'], ['pedido', 'Com pedido de cliente'], ['nunca', 'Nunca abordado'], ['solicitacao', 'Com solicitação aberta'], ['sem_clientes', 'Esconder quem já é cliente']]
const ORDENS = [['prioridade', 'Prioridade (padrão)'], ['contatos', 'Contatos, do maior para o menor'], ['visitas', 'Visitas, do maior para o menor'], ['pedidos', 'Pedidos de cliente'], ['nota', 'Nota no Google'], ['antigo', 'Mais antigo sem contato']]
function lerFiltros() { try { const j = JSON.parse(localStorage.getItem(CHAVE_FILTROS) || '{}'); return j && typeof j === 'object' ? j : {} } catch { return {} } }
// só o que está ligado vai ao banco; nada ligado = a fila de sempre
// 5.61.2: as abas de situação (A abordar, Abordado, Respondeu…) e os filtros "Situação" e "Nunca abordado" dizem a mesma
// coisa por dois caminhos. Juntos e diferentes, a lista ficava vazia sem explicação (aba "Abordado" com o filtro
// "Situação: A abordar" lembrado de antes). A aba que a pessoa acabou de clicar manda: o filtro que a contradiz sai.
const SITUACOES = new Set(STATUS.map(([id]) => id))
function semConflito(fl, visao) {
  const n = { ...(fl ?? {}) }
  if ((SITUACOES.has(visao) || visao === 'todos') && n.situacao && n.situacao !== visao) delete n.situacao
  if (SITUACOES.has(visao) && visao !== 'a_abordar' && n.nunca) delete n.nunca
  return n
}
const ROTULO_FILTRO = { zap: 'Tem WhatsApp', insta: 'Tem Instagram', pedido: 'Com pedido de cliente', nunca: 'Nunca abordado', solicitacao: 'Com solicitação aberta', sem_clientes: 'Esconder quem já é cliente' }
function filtrosEmTexto(fl) {
  const o = []
  for (const [k, v] of Object.entries(fl ?? {})) {
    if (k === 'ordem' || k === 'cidades' || !v) continue
    if (k === 'situacao') o.push(`Situação: ${STATUS.find(([id]) => id === v)?.[1] ?? v}`)
    else if (k === 'nota_min') o.push(`Nota mínima ${v}`)
    else if (k === 'bairro') o.push(`Bairro: ${v}`)
    else if (k === 'categoria') o.push(`Categoria: ${v}`)
    else if (v === true) o.push(ROTULO_FILTRO[k] ?? k)
  }
  return o
}
function filtrosLigados(fl) {
  const o = {}
  for (const [k, v] of Object.entries(fl ?? {})) { if (v === true || (typeof v === 'string' && v && !(k === 'ordem' && v === 'prioridade'))) o[k] = v }
  return Object.keys(o).length ? o : null
}
const POR_PAGINA = 100
const BUSCA_ESPERA_MS = 350
// o banco sem a 190 não conhece os parâmetros novos: a fila vem inteira, do jeito antigo
const semParametrosNovos = (erro) => /could not find the function|schema cache|function .* does not exist/i.test(erro ?? '') && /cidade_|visao_|busca_|limite|depois/.test(erro ?? '')

// ---- datas (o "hoje" vem do banco, no fuso de São Paulo) ----
const somaDias = (dia, n) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10)
const entre = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / 86400e3)
const ddmm = (dia) => { const [, m, d] = String(dia).split('-'); return `${d}/${m}` }
function quando(dia, hoje) {
  if (!dia || !hoje) return ''
  const k = entre(dia, hoje)
  if (k === 0) return 'hoje'
  if (k === 1) return 'amanhã'
  if (k === -1) return 'ontem'
  const sem = DIA_SEMANA[new Date(`${dia}T12:00:00Z`).getUTCDay()]
  return k < 0 ? `${ddmm(dia)} (há ${-k} dias)` : k < 7 ? `${sem}, ${ddmm(dia)}` : ddmm(dia)
}

const ehTelefone = (c) => !!c && !String(c).includes('@') && soDigitosTel(c).length >= 10
const ehEmail = (c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(c ?? '').trim())
const juntar = (xs) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} e ${xs.at(-1)}`)
const PITCH = PITCH_AGENDA

// a mensagem: com os números do período quando a página está no ar e teve visita
// (a mesma de Desempenho, mensagemParaDono); para quem pediu contato ("É o seu
// salão?"), uma resposta ao pedido; sem números, só a apresentação. Para quem
// já é cliente (agenda pela MIMO ou marcado como cliente aqui), nunca a oferta.
// semFotos (3.16.1): a página está no ar e sem foto, então a mensagem pede as fotos
function montarMensagem(it, { dias, para, semFotos = false }) {
  const url = it.status_pagina === 'publicado' ? SITE_GUIA + it.pagina : ''
  const cidade = it.cidade || 'beleza'
  const cliente = it.na_mimo || it.status === 'cliente'
  const pedido = url && semFotos ? PEDIDO_DE_FOTOS : ''
  if (para === 'dono' && it.dono) {
    const e = it.eventos ?? {}
    const q = n0(it.pendentes?.quero_marcar)
    const partes = [
      url && n0(it.visitas) ? `a página teve ${formatar(it.visitas)} ${n0(it.visitas) === 1 ? 'visita' : 'visitas'} ${dias === 1 ? 'hoje' : `nos últimos ${dias} dias`}` : '',
      n0(e.whatsapp) ? `${e.whatsapp} ${e.whatsapp === 1 ? 'pessoa tocou' : 'pessoas tocaram'} para chamar vocês no WhatsApp` : '',
      n0(e.seguir) ? `${e.seguir} ${e.seguir === 1 ? 'cliente passou' : 'clientes passaram'} a seguir vocês pelo app da MIMO` : '',
      q ? `${q} ${q === 1 ? 'pessoa pediu' : 'pessoas pediram'} para marcar horário pelo app` : '',
    ].filter(Boolean)
    return [
      `Oi${it.dono.nome ? `, ${it.dono.nome}` : ''}! Tudo bem? Aqui é da MIMO. Você pediu contato sobre ${it.nome} no nosso guia de salões de ${cidade}.`,
      partes.length ? `Para você ter uma ideia: ${juntar(partes)}.` : '',
      pelaMel(it.mel),
      pedido,
      ...(cliente ? [] : PITCH),
      url ? `A página: ${url}` : '',
    ].filter(Boolean).join('\n\n')
  }
  if (url && n0(it.visitas) > 0) return mensagemParaDono({ ...it, na_mimo: cliente }, { dias, url, cidade, semFotos })
  return [
    `Oi! Tudo bem? Aqui é da MIMO, um guia de salões de ${cidade}.`,
    url ? `${it.nome} já tem uma página no nosso guia, com endereço, horário e serviços.` : '',
    pelaMel(it.mel),
    pedido,
    ...(cliente ? [] : PITCH),
    url ? `A página: ${url}` : '',
  ].filter(Boolean).join('\n\n')
}

// as chamadas ao banco nunca rejeitam: o erro volta em texto (no demo, a regra quebrada sobe como exceção)
// 3.67: os pedidos do app por salão (guia_lista.votos, migração 212) e, 3.68, os contatos pelo WhatsApp a partir do
// app (guia_lista.contatos_app, migração 213), colados nos itens da fila; banco sem essas migrações: fica como está
async function comVotos(r) {
  const itens = r?.data?.itens
  if (r?.erro || !Array.isArray(itens) || !itens.length) return r
  try {
    const ids = itens.map((it) => it.lugar_id)
    // 3.72: a marca "o WhatsApp do cadastro não existe" (migração 216) entra junto
    let { data, error } = await supabase.from('guia_lista').select('id, votos, contatos_app, whatsapp_invalido_em').in('id', ids).or('votos.gt.0,contatos_app.gt.0,whatsapp_invalido_em.not.is.null')
    if (error) ({ data, error } = await supabase.from('guia_lista').select('id, votos, contatos_app').in('id', ids).or('votos.gt.0,contatos_app.gt.0'))
    if (error) ({ data, error } = await supabase.from('guia_lista').select('id, votos').in('id', ids).gt('votos', 0))
    if (error || !Array.isArray(data) || !data.length) return r
    const sinais = new Map(data.map((x) => [x.id, { votos: n0(x.votos), contatos: n0(x.contatos_app), zapInvalido: Boolean(x.whatsapp_invalido_em) }]))
    return { ...r, data: { ...r.data, itens: itens.map((it) => {
      const sn = sinais.get(it.lugar_id)
      if (!sn || (!sn.votos && !sn.contatos && !sn.zapInvalido)) return it
      const motivos = []
      if (sn.votos) motivos.push({ tipo: 'pedido', peso: Math.min(60, 10 * sn.votos), texto: `${sn.votos} ${sn.votos === 1 ? 'cliente pediu' : 'clientes pediram'} no app` })
      if (sn.contatos) motivos.push({ tipo: 'contato', peso: Math.min(30, 5 * sn.contatos), texto: `${sn.contatos} ${sn.contatos === 1 ? 'cliente chamou' : 'clientes chamaram'} pelo app` })
      if (sn.zapInvalido) motivos.push({ tipo: 'sem_zap', peso: 0, texto: 'o WhatsApp do cadastro não existe' })
      return { ...it, votos: sn.votos, contatos_app: sn.contatos, whatsapp_invalido: sn.zapInvalido, motivos: [...motivos, ...(it.motivos ?? [])] }
    }) } }
  } catch { return r }
}
async function chamar(nome, args) {
  try {
    const { data, error } = await supabase.rpc(nome, args)
    if (error) return { data: null, erro: textoDoErro(error), cru: String(error?.message ?? '') }
    return { data, erro: '' }
  } catch (e) {
    return { data: null, erro: textoDoErro(e), cru: String(e?.message ?? e ?? '') }
  }
}
function textoDoErro(e) {
  const msg = String(e?.message ?? e ?? '')
  if (/guia_(fila_abordagem|abordagem)/i.test(msg) && /schema cache|does not exist|could not find/i.test(msg)) return 'A fila de abordagem ainda não existe neste banco. Rode a migração 158 (supabase/158_guia_abordagem.sql).'
  return msg || 'Não deu para falar com o banco.'
}

// ---- a lista: filtro, busca e ordem ----
function passaNaVisao(it, visao, hoje) {
  if (visao === 'todos') return true
  if (visao === 'fila') return it.fila === 'principal'
  if (visao === 'lembretes') return it.fila === 'principal' && !!it.proximo_contato && it.proximo_contato <= hoje
  if (visao === 'pedidos') return it.fila === 'principal' && n0(it.pendentes?.sou_dono) + n0(it.pendentes?.quero_marcar) > 0
  // 3.59: os sinais da Mel
  if (visao === 'mel') return it.fila === 'principal' && n0(it.mel?.pedidos) > 0
  if (visao === 'querem') return it.fila === 'principal' && n0(it.mel?.quer) > 0
  // 3.77: os salões que deixaram clientes sem resposta (o argumento do que perderam)
  if (visao === 'sem_resposta') return it.fila === 'principal' && n0(it.mel?.sem) > 0
  return it.status === visao
}
const textoDeBusca = (it) => semAcento(`${it.nome} ${it.bairro ?? ''} ${it.cidade ?? ''} ${categoriaDoGuia(it.categoria).curto} ${it.nota ?? ''} ${it.dono?.nome ?? ''}`).toLowerCase()
function ordenarIds(itens, visao, busca, hoje) {
  const termo = semAcento(busca).toLowerCase().trim()
  const lista = itens.filter((it) => passaNaVisao(it, visao, hoje) && (!termo || textoDeBusca(it).includes(termo)))
  // 3.67: os pedidos do app ("quero esse salão na MIMO") pesam na fila: 10 por pedido, até 60; 3.68: quem chamou
  // o salão pelo WhatsApp a partir do app, 5 por contato, até 30
  const peso = (it) => n0(it.prioridade) + Math.min(60, 10 * n0(it.votos)) + Math.min(30, 5 * n0(it.contatos_app))
  const porPrioridade = (a, b) => (a.fila === 'fora') - (b.fila === 'fora') || peso(b) - peso(a)
    || (b.nota_google ?? -1) - (a.nota_google ?? -1) || (b.avaliacoes ?? -1) - (a.avaliacoes ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR')
  // nos lembretes, o mais atrasado primeiro
  lista.sort(visao === 'lembretes' ? (a, b) => String(a.proximo_contato).localeCompare(String(b.proximo_contato)) || porPrioridade(a, b) : porPrioridade)
  return lista.map((it) => it.lugar_id)
}
// o que um item soma nas abas e no funil (a mesma conta do banco, migração 190)
function somar(c, f, it, hoje, sinal) {
  c.todos += sinal
  c[it.status] = (c[it.status] ?? 0) + sinal
  if (passaNaVisao(it, 'fila', hoje)) c.fila += sinal
  if (passaNaVisao(it, 'lembretes', hoje)) c.lembretes += sinal
  if (passaNaVisao(it, 'pedidos', hoje)) c.pedidos += sinal
  if (passaNaVisao(it, 'mel', hoje)) c.mel += sinal
  if (passaNaVisao(it, 'querem', hoje)) c.querem += sinal
  if (passaNaVisao(it, 'sem_resposta', hoje)) c.sem_resposta += sinal
  if (it.ja_cliente) f.ja_eram += sinal
  else if (!(it.status === 'nao_abordar' && !it.etapa)) {
    f.para_abordar += sinal
    if (it.etapa >= 1) f.abordados += sinal
    if (it.etapa >= 2) f.responderam += sinal
    if (it.etapa >= 4) f.clientes += sinal
  }
}
const contagemVazia = () => ({ fila: 0, lembretes: 0, pedidos: 0, mel: 0, querem: 0, sem_resposta: 0, todos: 0, ...Object.fromEntries(STATUS.map(([id]) => [id, 0])) })
const funilVazio = () => ({ para_abordar: 0, abordados: 0, responderam: 0, clientes: 0, ja_eram: 0 })
// 3.59: os totais da Mel na cidade (a mesma conta de resumo.mel do banco)
const melVazio = () => ({ pedidos: 0, abriram: 0, vai: 0, nao: 0, querem: 0, donas: 0, sem: 0, visitas: 0, contatos: 0 })
function somarMel(m, it, sinal) {
  const x = it.mel ?? {}
  m.pedidos += sinal * n0(x.pedidos); m.abriram += sinal * n0(x.abriram); m.vai += sinal * n0(x.vai); m.nao += sinal * n0(x.nao); m.sem += sinal * n0(x.sem)
  m.querem += sinal * (n0(x.quer) > 0 ? 1 : 0); m.donas += sinal * (x.dona_em ? 1 : 0); m.visitas += sinal * n0(it.visitas); m.contatos += sinal * n0(it.contatos)
}
function resumoDosItens(itens, hoje) {
  const contagem = contagemVazia(), funil = funilVazio(), mel = melVazio()
  for (const it of itens) { somar(contagem, funil, it, hoje, 1); somarMel(mel, it, 1) }
  return { contagem, funil, mel }
}
// uma ação trocou um item: o resumo do banco (da cidade inteira) anda junto, sem ler tudo de novo
function ajustarResumo(resumo, velho, novo, hoje) {
  if (!resumo) return resumo
  const contagem = { ...contagemVazia(), ...resumo.contagem }, funil = { ...funilVazio(), ...resumo.funil }
  if (velho) somar(contagem, funil, velho, hoje, -1)
  if (novo) somar(contagem, funil, novo, hoje, 1)
  return { contagem, funil, mel: resumo.mel }
}
const calor = (it) => (it.fila !== 'principal' ? 'fora' : it.prioridade >= 100 ? 'quente' : it.prioridade >= 30 ? 'morno' : 'frio')
const CALOR = { quente: 'Prioridade alta', morno: 'Prioridade média', frio: 'Prioridade baixa', fora: 'Fora da fila' }

function useMidia(consulta) {
  const [ok, setOk] = useState(() => typeof window !== 'undefined' && window.matchMedia(consulta).matches)
  useEffect(() => {
    const m = window.matchMedia(consulta)
    const mudar = () => setOk(m.matches)
    mudar()
    m.addEventListener('change', mudar)
    return () => m.removeEventListener('change', mudar)
  }, [consulta])
  return ok
}

export default function Abordagem({ g, periodo }) {
  const largo = useMidia('(min-width: 1100px)')
  const cidade = g.cidade || null
  // 5.52: a fila pode ser de uma região inteira (as cidades dela vão no filtro); a cidade fica vazia nesse caso
  const regiao = g.regiao ?? null
  const regiaoRef = useRef(regiao); regiaoRef.current = regiao
  const chaveLugar = regiao ? 'regiao:' + regiao.slug : cidade
  const daMemoria = memoria.cidade === chaveLugar ? memoria.dados : null
  const [dias, setDias] = useState(periodo ?? memoria.dias)
  const [dados, setDados] = useState(daMemoria)
  const [erro, setErro] = useState('')
  const [carregando, setCarregando] = useState(true)
  // 3.59: a aba WhatsApp pode mandar abrir esta com uma busca (o nome do salão)
  const [recado] = useState(() => pegarRecado('abordagem'))
  const mensagemPedida = useRef(recado?.mensagem ?? null) // 5.50: "Abordar agora" vem com o salão cuja mensagem abre sozinha
  const [visao, setVisao] = useState(recado?.busca ? 'todos' : memoria.visao)
  const [busca, setBusca] = useState(recado?.busca ?? '')
  // a ordem da lista (ids): só muda quando chega uma leitura completa, troca o filtro ou a busca, ou em "Reordenar"
  const [ordem, setOrdem] = useState(() => (daMemoria ? ordenarIds(daMemoria.itens ?? [], memoria.visao, '', daMemoria.hoje) : []))
  const [mexidos, setMexidos] = useState(() => new Set())   // mudaram desde a última ordenação
  const [selId, setSelId] = useState(null)
  const [folha, setFolha] = useState(false)      // celular: o salão aberto por cima da lista
  const [ocupado, setOcupadoJa] = useState(null) // a ação em andamento ('status', 'nota', 'desfazer'...)
  const avisosCopiloto=useCopilotoAvisos()
  // 5.65.1: a conversa abre na aba Conversas (a caixa nova, com a lista ao lado). Antes abria por cima desta tela a
  // janela antiga do Copiloto, que ficou sem entrada própria e não era a mesma tela em que a equipe trabalha.
  const irParaConversa=(id)=>{if(id)deixarRecado('conversas',{conversa:id});g.irPara('conversas')}
  const [mensagemId, setMensagemId] = useState(null) // o salão com a mensagem aberta
  const [historicos, setHistoricos] = useState({})
  const [verAtalhos, setVerAtalhos] = useState(false)
  const [rascunho, setRascunho] = useState(null) // a nota sendo escrita: { id, base, texto }
  const montado = useRef(true)
  const ocupadoRef = useRef(null) // o mesmo, para o "Desfazer" do recado (que guarda a função de quando apareceu)
  const setOcupado = useCallback((v) => { ocupadoRef.current = v; setOcupadoJa(v) }, [])
  const [filtros, setFiltros] = useState(() => (recado?.busca ? semConflito(lerFiltros(), 'todos') : lerFiltros()))
  const filtroRef = useRef({ visao, busca, filtros })
  const ultimaAcao = useRef(null)
  const buscaRef = useRef(null)
  const notaRef = useRef(null)

  useEffect(() => { if (dados) memoria = { ...memoria, dados, cidade: dados.cidadePedida } }, [dados])
  useEffect(() => { memoria = { ...memoria, dias, visao }; filtroRef.current = { visao, busca, filtros } }, [dias, visao, busca, filtros])
  useEffect(() => { montado.current = true; return () => { montado.current = false } }, [])

  // ---- ler a fila (trocar de período pede de novo; só a resposta do último pedido vale) ----
  const pedido = useRef(0)
  const custo = useRef({ fim: 0, levou: 0 }) // quando acabou e quanto levou a última leitura (a automática respeita)
  const silencio = useRef(false) // a próxima leitura é a automática: não reordena a lista
  const emVoo = useRef(false) // uma leitura completa a caminho (pode ter saído antes de uma ação)
  const [andamento, setAndamento] = useState(null) // 5.58: a região chegando em partes ({ feitas, de })
  const leitorRef = useRef(null) // quem lê a região em partes (guarda de onde o "Mostrar mais" continua)
  const emRegiao = useRef(null) // a leitura da região em andamento: sair da tela ou trocar de lugar cancela (5.60.1)
  useEffect(() => () => { emRegiao.current?.cancelar?.(); leitorRef.current?.cancelar?.() }, [])
  const resumoRef = useRef(g.resumo); resumoRef.current = g.resumo
  const ultimaConsulta = useRef(null) // a última leitura (para ler de novo a mesma coisa depois de uma ação)
  const aplicar = useCallback((n, r, { anexar = false, cidadePedida = null, parcial = false } = {}) => {
    if (!montado.current || n !== pedido.current) return
    const quieto = silencio.current
    // 5.58: a região chega em partes; a parcial mostra o que já veio e o "carregando" continua até a última
    if (!parcial) { silencio.current = false; emVoo.current = false; setCarregando(false); setAndamento(null) }
    if (r.erro) { setErro(r.erro); return }
    const veio = r.data ?? { itens: [] }
    // a cidade inteira está aqui: o filtro e a busca rodam na tela (banco sem a 190: veio tudo, também)
    const completo = r.antigo || (veio.visao === 'todos' && !veio.busca && !veio.mais && !veio.filtros)
    // uma cidade da região que não respondeu fica de fora, com aviso (o resto da região aparece)
    setErro(veio.cidadesFalhas?.length ? `Não deu para ler ${veio.cidadesFalhas.length === 1 ? 'uma cidade' : veio.cidadesFalhas.length + ' cidades'} desta região agora (${veio.cidadesFalhas.join(', ')}). O resto está na tela; toque em Atualizar para tentar de novo.` : '')
    if (anexar) {
      // a página seguinte vai para o fim, na ordem do banco (a que já está na tela não se mexe)
      const ids = (veio.itens ?? []).map((it) => it.lugar_id)
      setDados((d) => {
        if (!d) return d
        const tem = new Set(d.itens.map((it) => it.lugar_id))
        return { ...d, itens: [...d.itens, ...(veio.itens ?? []).filter((it) => !tem.has(it.lugar_id))], mais: veio.mais, total: veio.total, carregados: d.carregados + ids.length }
      })
      setOrdem((o) => { const tem = new Set(o); return [...o, ...ids.filter((id) => !tem.has(id))] })
      return
    }
    setDados({ ...veio, completo, cidadePedida, carregados: (veio.itens ?? []).length })
    // 5.36: a leitura automática troca os números sem tirar os salões do lugar (os novos entram no fim)
    if (quieto) { const ids = (veio.itens ?? []).map((it) => it.lugar_id); const tem = new Set(ids); setOrdem((o) => { const ja = new Set(o); return [...o.filter((id) => tem.has(id)), ...ids.filter((id) => !ja.has(id))] }); return }
    // com a busca no banco, o que ele achou é o que vale (a tela não filtra a busca de novo)
    // 354: com filtro ou ordem escolhida, a ordem que veio do banco é a que vale
    setOrdem(veio.filtros ? (veio.itens ?? []).map((it) => it.lugar_id) : ordenarIds(veio.itens ?? [], filtroRef.current.visao, completo ? filtroRef.current.busca : '', veio.hoje))
    setMexidos(new Set())
  }, [])
  // a fila: primeiro a cidade inteira (se couber numa página, é tudo e o resto é aqui); se não couber, o filtro e a
  // busca de agora vão ao banco
  // 5.40: cidade que não cabe numa página já vai direto ao banco com o filtro (antes eram duas consultas seguidas:
  // a cidade inteira, para descobrir que não cabia, e depois a do filtro)
  const grandeRef = useRef(false)
  grandeRef.current = Array.isArray(g.resumo) && Number(g.resumo.find((r) => r.cidade_slug === cidade)?.total ?? 0) > POR_PAGINA
  const ler = useCallback(async (d, { visao: v = filtroRef.current.visao, busca: b = filtroRef.current.busca, base = Boolean(cidade) && !grandeRef.current } = {}) => {
    const n = ++pedido.current
    emVoo.current = true
    const saiu = Date.now()
    const comum = { dias: d, cidade_: cidade, limite: POR_PAGINA, depois: 0 }
    const flTela = filtrosLigados(filtroRef.current.filtros)
    const fl = regiaoRef.current ? { ...(flTela ?? {}), cidades: regiaoRef.current.cidades } : flTela
    if (fl) base = false   // com filtro (ou região), quem filtra e ordena é o banco
    ultimaConsulta.current = { d, v, b, base }
    leitorRef.current?.cancelar?.(); emRegiao.current?.cancelar?.(); emRegiao.current = null
    leitorRef.current = null
    // 5.58: a região é lida em partes (grupos de cidades que o banco aguenta) e juntada aqui, na mesma ordem
    if (regiaoRef.current) {
      const reg = regiaoRef.current
      const totais = new Map((Array.isArray(resumoRef.current) ? resumoRef.current : []).map((c) => [c.cidade_slug, Number(c.total ?? 0)]))
      const leitor = criarLeitorDaRegiao({
        pedir: (cidades, depois, limite) => chamar('guia_fila_abordagem', { dias: d, cidade_: cidade, visao_: v, busca_: b.trim() || null, limite, depois, filtros_: { ...(flTela ?? {}), cidades } }),
        partes: partesDaRegiao(reg.cidades, (slug) => totais.get(slug)), visao: v, ordem: flTela?.ordem, filtros: fl, porPagina: POR_PAGINA,
      })
      emRegiao.current = leitor
      const calado = silencio.current
      let rr = await leitor.primeira(({ feitas, de, data }) => {
        if (n !== pedido.current || !montado.current) return
        if (de > 1) setAndamento({ feitas, de })
        if (data && de > 1 && !calado) aplicar(n, { data }, { cidadePedida: 'regiao:' + reg.slug, parcial: true })
      })
      if (n !== pedido.current) return
      if (rr.erro && /filtros_/.test(rr.cru ?? rr.erro ?? '')) rr = { erro: 'A fila por região precisa das migrações 354 e 365 (rode o bat B). Enquanto isso, escolha uma cidade.' }
      else if (!rr.erro && (rr.data?.itens ?? []).some((it) => it.cidade_slug && !reg.cidades.includes(it.cidade_slug))) rr = { erro: 'A fila por região precisa da migração 365 (rode o bat B). Enquanto isso, escolha uma cidade.' }
      else if (!rr.erro) leitorRef.current = leitor
      aplicar(n, await comVotos(rr), { cidadePedida: 'regiao:' + reg.slug })
      custo.current = { fim: Date.now(), levou: Date.now() - saiu }
      return
    }
    let r = await chamar('guia_fila_abordagem', base ? { ...comum, visao_: 'todos', busca_: null } : { ...comum, visao_: v, busca_: b.trim() || null, ...(fl ? { filtros_: fl } : {}) })
    if (n !== pedido.current) return
    if (r.erro && fl && /filtros_/.test(r.cru ?? r.erro ?? '')) r = { ...r, erro: 'Os filtros novos da fila precisam da migração 354 (rode o bat B). Limpe os filtros para ver a fila de sempre.' }
    else if (r.erro && semParametrosNovos(r.cru)) r = { ...r, erro: 'A versão paginada da fila não está disponível no banco. Atualize as migrações antes de consultar a fila; não foi feita uma consulta geral de fallback.' }
    else if (base && !r.erro && r.data?.mais && (v !== 'todos' || b.trim())) {
      r = await chamar('guia_fila_abordagem', { ...comum, visao_: v, busca_: b.trim() || null, ...(fl ? { filtros_: fl } : {}) })
    }
    // 5.52: num banco sem a migração 365 o filtro de região é ignorado e viriam salões de fora: não mostra, avisa
    if (!r.erro && regiaoRef.current && (r.data?.itens ?? []).some((it) => it.cidade_slug && !regiaoRef.current.cidades.includes(it.cidade_slug))) r = { erro: 'A fila por região precisa da migração 365 (rode o bat B). Enquanto isso, escolha uma cidade.' }
    aplicar(n, await comVotos(r), { cidadePedida: regiaoRef.current ? 'regiao:' + regiaoRef.current.slug : cidade })
    custo.current = { fim: Date.now(), levou: Date.now() - saiu }
  }, [aplicar, cidade, chaveLugar])
  const lerMais = useCallback(async () => {
    if (!dados?.mais) return
    const n = ++pedido.current
    setCarregando(true)
    const r = leitorRef.current ? await leitorRef.current.mais()
      : await chamar('guia_fila_abordagem', { dias: dados.dias, cidade_: cidade, visao_: dados.visao, busca_: dados.busca, limite: POR_PAGINA, depois: dados.carregados, ...(dados.filtros ? { filtros_: dados.filtros } : {}) })
    aplicar(n, await comVotos(r), { anexar: true })
  }, [aplicar, cidade, dados])
  const lerDeNovo = useCallback(() => { const q = ultimaConsulta.current; return ler(q?.d ?? memoria.dias, q ? { visao: q.v, busca: q.b, base: q.base } : {}) }, [ler])
  // a primeira leitura e a troca de cidade no topo
  // 5.38: com o período do topo, a primeira leitura já sai com ele (antes saíam duas: a de 30 dias e a do período)
  const periodoRef = useRef(periodo); periodoRef.current = periodo
  // 5.45: no Comercial (com período do topo) a fila nunca é pedida sem cidade
  useEffect(() => { if (periodoRef.current != null && !cidade && !regiaoRef.current) return; const d = periodoRef.current ?? memoria.dias; memoria = { ...memoria, dias: d }; setCarregando(true); ler(d) }, [ler, cidade])
  const carregar = (d) => { setDias(d); setCarregando(true); ler(d) }
  // 5.36: no Comercial o período vem do topo da página, e a fila se renova sozinha a cada 30 s (só a primeira página,
  // sem ação em andamento, sem nota sendo escrita e com a aba à vista)
  const carregarRef = useRef(carregar); carregarRef.current = carregar
  useEffect(() => { if (periodo && periodo !== memoria.dias) carregarRef.current(periodo) }, [periodo])
  const vivoRef = useRef(null); vivoRef.current = () => {
    if (document.visibilityState !== 'visible' || emVoo.current || ocupadoRef.current || rascunho || mensagemId) return
    if ((dados?.carregados ?? 0) > POR_PAGINA) return
    // banco devagar: a leitura automática espera pelo menos 10 vezes o que a última levou (nunca empilha consulta)
    // 5.49: a fila se renova sozinha no máximo de 2 em 2 minutos (e nunca se a última leitura passou de 3 s)
    if (custo.current.levou > 3000 || Date.now() - custo.current.fim < Math.max(120000, custo.current.levou * 20)) return
    silencio.current = true; lerDeNovo()
  }
  useEffect(() => { if (periodo == null) return; const t = setInterval(() => vivoRef.current?.(), 10000); return () => clearInterval(t) }, [periodo])
  // a mensagem aberta precisa saber se a página do salão tem foto: no Comercial esse salão é pedido na hora
  const garantirLugar = g.garantirLugar
  useEffect(() => { if (mensagemId) garantirLugar?.(mensagemId) }, [mensagemId, garantirLugar])
  // a busca no banco espera a pessoa parar de digitar
  const esperaBusca = useRef(null)
  useEffect(() => () => clearTimeout(esperaBusca.current), [])

  const hoje = dados?.hoje ?? new Date().toISOString().slice(0, 10)
  const itens = useMemo(() => dados?.itens ?? [], [dados])
  const porId = useMemo(() => new Map(itens.map((it) => [it.lugar_id, it])), [itens])
  // 5.68.0 (380): por salão, o último envio da equipe (quem e por qual número). Vem da caixa do Copiloto, que esta
  // tela já lê; fica o envio mais recente quando o salão tem conversa em mais de um número.
  const falouCom = useMemo(() => {
    const m = new Map()
    for (const c of avisosCopiloto.lista ?? []) {
      if (!c.lugar_id || !c.enviou_por) continue
      const antes = m.get(c.lugar_id)
      if (antes && String(antes.em) >= String(c.enviou_em)) continue
      m.set(c.lugar_id, { em: c.enviou_em, texto: [String(c.enviou_por).split(' ')[0], c.rotulo].filter(Boolean).join(' · ') })
    }
    return m
  }, [avisosCopiloto.lista])
  useEffect(() => {
    const id = mensagemPedida.current
    if (!id || !porId.has(id)) return
    mensagemPedida.current = null; setSelId(id); setMensagemId(id)
  }, [porId])
  const reordenar = (v = visao, b = busca) => { if (dados?.filtros) { setMexidos(new Set()); setCarregando(true); lerDeNovo(); return } setOrdem(ordenarIds(itens, v, dados && !dados.completo ? '' : b, hoje)); setMexidos(new Set()) }
  const lista = useMemo(() => ordem.map((id) => porId.get(id)).filter(Boolean), [ordem, porId])
  // no computador, sempre há um salão aberto ao lado da lista (o primeiro, se nenhum foi escolhido)
  const atual = porId.get(selId) ?? (largo ? lista[0] : null) ?? null
  const indice = atual ? lista.findIndex((it) => it.lugar_id === atual.lugar_id) : -1
  const folhaAberta = !largo && folha && !!atual
  const fichaAberta = largo && folha && !!atual // 5.43: a ficha no modal central
  // a folha recebe o foco ao abrir e, ao fechar, devolve ao item do salão que estava
  // aberto (folhaDe acompanha o J/K com a folha aberta)
  const folhaDe = useRef(null)
  useEffect(() => { if (folhaAberta) folhaDe.current = atual.lugar_id }, [folhaAberta, atual])
  useEffect(() => {
    if (folhaAberta) requestAnimationFrame(() => document.querySelector('.pa-folha .pa-voltar')?.focus())
    else if (folhaDe.current) {
      const id = folhaDe.current
      folhaDe.current = null
      requestAnimationFrame(() => document.querySelector(`[data-lugar="${id}"] .pa-item-corpo`)?.focus())
    }
  }, [folhaAberta])
  // a nota em edição pertence ao salão (e à nota) de quando começou a ser escrita
  const notaTexto = rascunho && atual && rascunho.id === atual.lugar_id && rascunho.base === (atual.nota ?? null) ? rascunho.texto : (atual?.nota ?? '')
  const setNotaTexto = (texto) => atual && setRascunho({ id: atual.lugar_id, base: atual.nota ?? null, texto })

  // ---- o histórico do salão aberto ----
  // geracao: quantas vezes o histórico de um salão ficou velho (uma ação nova); a leitura
  // que volta de uma geração passada é descartada e a de agora é feita de novo
  const geracao = useRef({})
  const lendo = useRef({})
  const lerHistorico = useCallback(async (id) => {
    for (;;) {
      const gen = geracao.current[id] ?? 0
      if (lendo.current[id] === gen) return
      lendo.current[id] = gen
      const r = await chamar('guia_abordagem_historico', { lugar_: id })
      if (lendo.current[id] === gen) delete lendo.current[id]
      if (!montado.current) return
      if ((geracao.current[id] ?? 0) === gen) { setHistoricos((h) => ({ ...h, [id]: r.erro ? { erro: r.erro } : (r.data ?? []) })); return }
    }
  }, [])
  useEffect(() => { if (atual && !historicos[atual.lugar_id]) lerHistorico(atual.lugar_id) }, [atual, historicos, lerHistorico])

  // ---- contadores e funil (somados dos itens) ----
  // os números das abas e do funil: dos itens quando a cidade inteira está aqui; senão, os do banco (da cidade inteira)
  const resumo = useMemo(() => (dados?.completo || !dados?.resumo ? resumoDosItens(itens, hoje) : { contagem: { ...contagemVazia(), ...dados.resumo.contagem }, funil: { ...funilVazio(), ...dados.resumo.funil }, mel: { ...melVazio(), ...(dados.resumo.mel ?? {}) } }), [dados, itens, hoje])
  const contagem = resumo.contagem

  // ---- trocar uma linha pela versão nova (sem reordenar a lista) ----
  // uma leitura completa ainda a caminho foi montada antes desta ação e a apagaria
  // da tela: pede de novo (o pedido novo invalida o velho)
  const trocarItem = useCallback((id, novo) => {
    if (emVoo.current) lerDeNovo()
    setDados((d) => {
      if (!d) return d
      const velho = d.itens.find((it) => it.lugar_id === id) ?? null
      const lista_ = novo ? (velho ? d.itens.map((it) => (it.lugar_id === id ? novo : it)) : [...d.itens, novo]) : d.itens.filter((it) => it.lugar_id !== id)
      return { ...d, itens: lista_, resumo: d.completo ? d.resumo : ajustarResumo(d.resumo, velho, novo, d.hoje) }
    })
    setMexidos((m) => new Set(m).add(id))
    geracao.current[id] = (geracao.current[id] ?? 0) + 1
    setHistoricos((h) => { if (!(id in h)) return h; const n = { ...h }; delete n[id]; return n })
  }, [lerDeNovo])

  const desfazer = useCallback(async (acaoId, nome) => {
    if (ocupadoRef.current) { g.avisar({ texto: 'Espere a ação em andamento terminar e desfaça de novo.', tom: 'erro' }); return }
    setOcupado('desfazer')
    const r = await chamar('guia_abordagem_desfazer', { acao_: acaoId, dias_: dias })
    if (montado.current) setOcupado(null)
    if (r.erro) { g.avisar({ texto: r.erro, tom: 'erro' }); return }
    trocarItem(r.data?.lugar_id, r.data?.item ?? null)
    if (ultimaAcao.current?.id === acaoId) ultimaAcao.current = null
    g.avisar(`${nome}: desfeito.`)
  }, [dias, g, trocarItem, setOcupado])

  // uma ação no salão: grava, troca a linha e oferece o "Desfazer"
  const registrar = useCallback(async (it, acao, { status = null, texto = null, proximo = null, dados: extra = null } = {}, recado) => {
    setOcupado(acao)
    const r = await chamar('guia_abordagem_registrar', {
      lugar_: it.lugar_id, acao_: acao, status_: status, texto_: texto, proximo_contato_: proximo, dados_: extra, dias_: dias,
    })
    if (montado.current) setOcupado(null)
    if (r.erro) { g.avisar({ texto: r.erro, tom: 'erro' }); return null }
    trocarItem(it.lugar_id, r.data?.item ?? null)
    const novo = r.data?.item
    if (r.data?.acao_id) {
      ultimaAcao.current = { id: r.data.acao_id, nome: it.nome }
      const texto_ = typeof recado === 'function' ? recado(novo) : recado
      g.avisar({ texto: texto_ || `${it.nome}: feito.`, acao: { rotulo: 'Desfazer', onClick: () => desfazer(r.data.acao_id, it.nome) } })
    }
    return r.data
  }, [dias, g, trocarItem, desfazer, setOcupado])

  // ---- as ações do salão aberto ----
  const mudarStatus = (it, s) => {
    if (!it || it.na_mimo || it.status === s) return
    registrar(it, 'status', { status: s }, `${it.nome}: ${ROTULO[s].toLowerCase()}.`)
  }
  const lembrar = (it, dia) => {
    if (!it) return
    registrar(it, 'lembrete', { proximo: dia }, dia ? `${it.nome}: lembrete para ${quando(dia, hoje)}.` : `${it.nome}: sem lembrete.`)
  }
  const contato = (it, canal) => registrar(it, canal, {}, (novo) => `${it.nome}: ${FEITO[canal] ?? canal}${novo && novo.status !== it.status ? ` · ${ROTULO[novo.status].toLowerCase()}` : ''}.`)
  const salvarNota = (it) => {
    if (!it || (notaTexto.trim() || null) === (it.nota ?? null)) return
    // salvo, o rascunho sai: a nota que vale é a do banco (e o desfazer não ressuscita o texto)
    registrar(it, 'nota', { texto: notaTexto }, notaTexto.trim() ? `${it.nome}: nota salva.` : `${it.nome}: nota apagada.`)
      .then((r) => { if (r && montado.current) setRascunho(null) })
  }
  // a mensagem saiu (WhatsApp aberto, ou mandada por outro canal)
  const enviou = (it, { canal, texto, para, lembrar: comLembrete }) => {
    const futuro = it.proximo_contato && it.proximo_contato > hoje
    const proximo = comLembrete && !futuro ? somaDias(hoje, 3) : null
    setMensagemId(null)
    registrar(it, canal, { texto, proximo, dados: { dias, visitas: n0(it.visitas), contatos: n0(it.contatos), para } },
      (novo) => `${it.nome}: ${ROTULO[novo?.status ?? 'abordado'].toLowerCase()}${proximo ? ` · lembrete ${quando(proximo, hoje)}` : ''}.`)
  }

  const selecionar = useCallback((id, abrirFolha = true) => {
    setSelId(id)
    // 5.43: no computador o clique também abre a ficha, num modal central (o painel do lado fica de prévia)
    if (abrirFolha) setFolha(true)
  }, [])
  const envioDiretoConcluido = (it, r) => {
    setMensagemId(null)
    if (r.item) trocarItem(it.lugar_id, r.item)
    else lerDeNovo()
    g.avisar(r.registrado ? `${it.nome}: mensagem aceita e abordagem registrada.` : { texto: 'Mensagem aceita, mas histórico não confirmado. Não reenvie sem conferir.', tom: 'erro' })
    if(r.conversa)irParaConversa(r.conversa)
  }
  const mensagemDa = useCallback((id) => { setSelId(id); setMensagemId(id) }, [])
  const mover = (passo) => {
    if (!lista.length) return
    const i = indice < 0 ? 0 : Math.min(lista.length - 1, Math.max(0, indice + passo))
    const id = lista[i].lugar_id
    setSelId(id)
    requestAnimationFrame(() => document.querySelector(`[data-lugar="${id}"]`)?.scrollIntoView({ block: 'nearest' }))
  }
  const noBanco = !dados?.completo
  const guardarFiltros = (novo) => { setFiltros(novo); try { localStorage.setItem(CHAVE_FILTROS, JSON.stringify(novo)) } catch { /* sem armazenamento */ } }
  const trocarVisao = (v) => {
    setVisao(v); if (!largo) setFolha(false)
    clearTimeout(esperaBusca.current)
    // a aba clicada manda: o filtro "Situação"/"Nunca abordado" que a contradiz sai (senão a lista vinha vazia)
    const fl = semConflito(filtros, v), mudou = JSON.stringify(fl) !== JSON.stringify(filtros)
    if (mudou) guardarFiltros(fl)
    if (noBanco || mudou) { filtroRef.current = { ...filtroRef.current, visao: v, busca, filtros: fl }; setCarregando(true); ler(dias, { visao: v, busca, base: mudou ? Boolean(cidade) && !filtrosLigados(fl) : false }) } else reordenar(v, busca)
  }
  // 354: trocar um filtro ou a ordem sempre consulta o banco (sem filtro nenhum, volta a fila de sempre)
  const mudarFiltros = (novo) => {
    guardarFiltros(novo)
    // o filtro escolhido agora manda: se a aba aberta é de outra situação, a tela passa para "Todos"
    let v = visao
    if (SITUACOES.has(visao) && ((novo.situacao && novo.situacao !== visao) || (novo.nunca && visao !== 'a_abordar'))) { v = 'todos'; setVisao(v) }
    filtroRef.current = { visao: v, busca, filtros: novo }
    setCarregando(true)
    ler(dias, { visao: v, busca, base: Boolean(cidade) && !filtrosLigados(novo) })
  }
  const buscar = (t) => {
    setBusca(t)
    if (!noBanco) { reordenar(visao, t); return }
    clearTimeout(esperaBusca.current)
    esperaBusca.current = setTimeout(() => { filtroRef.current = { ...filtroRef.current, visao, busca: t }; setCarregando(true); ler(dias, { visao, busca: t, base: false }) }, BUSCA_ESPERA_MS)
  }
  const abrirPagina = (it) => { if (it?.status_pagina === 'publicado') window.open(urlDoAmbiente('cliente', it.pagina), '_blank', 'noopener') }

  // ---- teclado ----
  const teclas = useRef(null)
  const aoTeclar = (e) => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
    if (mensagemId || document.querySelector('.modal-fundo')) return
    const alvo = e.target
    if (alvo?.closest?.('input, textarea, select, [contenteditable="true"]')) {
      if (e.key === 'Escape') alvo.blur()
      return
    }
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    const podeAgir = atual && !ocupado
    const acoes = {
      j: () => mover(1), k: () => mover(-1),
      w: () => podeAgir && atual.fora_motivo !== 'remover' && setMensagemId(atual.lugar_id),
      l: () => podeAgir && lembrar(atual, somaDias(hoje, 3)),
      n: () => { if (!atual) return; if (!largo) setFolha(true); requestAnimationFrame(() => notaRef.current?.focus()) },
      v: () => abrirPagina(atual),
      u: () => !ocupado && ultimaAcao.current && desfazer(ultimaAcao.current.id, ultimaAcao.current.nome),
      r: () => reordenar(),
      '/': () => buscaRef.current?.focus(),
      '?': () => setVerAtalhos((v) => !v),
      Escape: () => { setVerAtalhos(false); setFolha(false) },
    }
    STATUS.forEach(([s], i) => { acoes[String(i + 1)] = () => podeAgir && mudarStatus(atual, s) })
    const fn = acoes[k]
    if (!fn) return
    e.preventDefault()
    fn()
  }
  useEffect(() => { teclas.current = aoTeclar })
  useEffect(() => {
    const ouvir = (e) => teclas.current?.(e)
    window.addEventListener('keydown', ouvir)
    return () => window.removeEventListener('keydown', ouvir)
  }, [])

  // O Copiloto depende da lista de conversas, não do sucesso da fila de salões.
  const botaoCopiloto=<button type="button" className="btn btn-primary btn-mini" onClick={()=>irParaConversa(null)} title="Abre a aba Conversas" data-teste="pa-ir-conversas"><MessageCircle size={16}/> Conversas{Object.keys(avisosCopiloto.novas).length>0&&<span className="pa-copiloto-contador">{Object.keys(avisosCopiloto.novas).length}</span>}</button>
  // ---- telas de espera e de erro ----
  if (erro && !dados) return (<>
    <div className="pg-vazio-grande">
      {botaoCopiloto}
      <Handshake size={28} />
      <h3>Ainda não dá para abrir a fila</h3>
      <p>{erro}</p>
      <button type="button" className="btn btn-ghost" onClick={() => carregar(dias)}><RotateCcw size={15} /> Tentar de novo</button>
    </div>
  </>)
  if (!dados) return <><div className="pg-carregando">{botaoCopiloto}<LoaderCircle className="pg-gira" size={18} /> Montando a fila…</div></>

  const visoes = [['fila', 'Fila', ''], ['lembretes', 'Lembretes', contagem.lembretes ? 'ambar' : ''], ['pedidos', 'Com pedido', contagem.pedidos ? 'rosa' : ''],
    ['querem', 'Querem a MIMO', contagem.querem ? 'rosa' : ''], ['mel', 'Pela Mel', contagem.mel ? 'roxo' : ''], ['sem_resposta', 'Sem resposta', contagem.sem_resposta ? 'ambar' : '']]
  // 5.30: a conversa do WhatsApp com o salão aberto (a mesma lista do Copiloto)
  const conversaDoSalao = atual ? (avisosCopiloto.lista ?? []).find((c) => c.lugar_id === atual.lugar_id) ?? null : null
  // 5.31: o que chegou pelas páginas do guia sobre este salão, do mais novo para o mais antigo
  const solicitacoesDoSalao = atual ? (g.interesses ?? []).filter((i) => i.lugar_id === atual.lugar_id).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em))) : []
  const detalhe = atual && (
    <Detalhe
      solicitacoes={solicitacoesDoSalao}
      it={atual} dias={dados.dias} hoje={hoje} ocupado={ocupado} largo={largo}
      conversa={conversaDoSalao} conversaNova={!!(conversaDoSalao && avisosCopiloto.novas?.[conversaDoSalao.id])} onAbrirConversa={() => { if (conversaDoSalao) irParaConversa(conversaDoSalao.id) }}
      historico={historicos[atual.lugar_id]} notaTexto={notaTexto} setNotaTexto={setNotaTexto} notaRef={notaRef}
      posicao={indice >= 0 ? `${indice + 1} de ${lista.length}` : 'fora deste filtro'} podeVoltar={indice > 0} podeIr={indice >= 0 && indice < lista.length - 1}
      onMover={mover} onFechar={() => setFolha(false)} onMensagem={() => setMensagemId(atual.lugar_id)} onStatus={(s) => mudarStatus(atual, s)}
      onLembrar={(d) => lembrar(atual, d)} onContato={(c) => contato(atual, c)} onSalvarNota={() => salvarNota(atual)}
      onInteresses={() => g.irPara('interesses')} onRevisar={() => g.irPara('revisar', { selId: atual.lugar_id, emCidade: atual.cidade_slug })}
      onWhats={() => { deixarRecado('whatsapp', { busca: atual.nome }); g.irPara('whatsapp') }}
    />
  )

  return (<>
    <div className={'pa' + (carregando ? ' pa-recarregando' : '')} inert={folhaAberta || fichaAberta || undefined}>
      {/* 5.55: trocar de cidade, região, período ou filtro mostra que está carregando (antes a lista antiga ficava parada na tela) */}
      {carregando && (
        <div className="pa-carregando-tela" role="status" aria-live="polite" data-teste="fila-carregando">
          <div><LoaderCircle className="pg-gira" size={26} /><b>Carregando</b><span>{regiao ? `os salões da região ${regiao.nome}` : `os salões de ${(g.cidades ?? []).find((c) => c.slug === cidade)?.nome ?? 'todas as cidades'}`}…</span>
            {andamento && <small data-teste="fila-andamento">parte {Math.min(andamento.feitas + 1, andamento.de)} de {andamento.de}{andamento.feitas > 0 ? ' · o que já chegou está na tela' : ''}</small>}</div>
        </div>
      )}
      {erro && <div className="alert alert-error">{erro}</div>}

      <div className="pa-barra">
        {botaoCopiloto}
        {periodo == null && <div className="pa-seg" role="radiogroup" aria-label="Período dos números">
          {PERIODOS.map(([d, r]) => <button key={d} type="button" role="radio" aria-checked={dias === d} className={dias === d ? 'ativo' : ''} onClick={() => carregar(d)}>{r}</button>)}
        </div>}
        <label className="pa-busca">
          <Search size={15} />
          <input ref={buscaRef} value={busca} onChange={(e) => buscar(e.target.value)} placeholder="Buscar salão, bairro, nota" aria-label="Buscar salão" />
          {busca ? <button type="button" aria-label="Limpar busca" onClick={() => buscar('')}><X size={14} /></button> : <kbd>/</kbd>}
        </label>
        {carregando && <LoaderCircle size={15} className="pg-gira pa-girando" aria-label="Atualizando" />}
        <button type="button" className="pa-btn-atalhos" onClick={() => setVerAtalhos((v) => !v)} aria-label="Atalhos de teclado" title="Atalhos de teclado (?)"><Keyboard size={17} /></button>
        {verAtalhos && <Atalhos onFechar={() => setVerAtalhos(false)} />}
      </div>

      <Funil n={resumo.funil} contagem={contagem} mel={resumo.mel} dias={dados.dias} />
      {!regiao && <DemandaSemDono dias={dados.dias} cidade={cidade} />}
      {noBanco && (
        <p className="pa-parcial muted" data-teste="abordagem-parcial">
          {regiao ? `Região ${regiao.nome}` : cidade ? 'Cidade grande' : 'Todas as cidades'}: a fila vem do banco em páginas de {POR_PAGINA}, já na ordem de prioridade; o filtro e a busca vão ao banco.
          {' '}Na tela: {formatar(itens.length)} de {formatar(dados.total ?? itens.length)}{busca.trim() ? ' com essa busca' : visao !== 'todos' ? ' neste filtro' : ''}.
        </p>
      )}

      <div className="pa-visoes" role="tablist" aria-label="Filtrar a fila">
        {visoes.map(([id, r, tom]) => (
          <button key={id} type="button" role="tab" aria-selected={visao === id} className={'pa-visao ' + tom + (visao === id ? ' ativo' : '')} onClick={() => trocarVisao(id)}>
            {r} <b>{contagem[id]}</b>
          </button>
        ))}
        <span className="pa-visoes-sep" aria-hidden="true" />
        {STATUS.map(([id, r, tom]) => (
          <button key={id} type="button" role="tab" aria-selected={visao === id} className={'pa-visao pa-visao-st' + (visao === id ? ' ativo' : '')} onClick={() => trocarVisao(id)}>
            <i className={'pa-ponto ' + tom} />{r} <b>{contagem[id]}</b>
          </button>
        ))}
        <button type="button" role="tab" aria-selected={visao === 'todos'} className={'pa-visao' + (visao === 'todos' ? ' ativo' : '')} onClick={() => trocarVisao('todos')}>Todos <b>{contagem.todos}</b></button>
      </div>

      <FiltrosFila regiao={regiao?.nome} filtros={filtros} onMudar={mudarFiltros} bairros={dados.bairros} categorias={dados.categorias} cidade={dados.cidade ? (itens.find((it) => it.cidade_slug === dados.cidade || !it.cidade_slug)?.cidade || bairrosNome(dados.cidade)) : null} total={dados.total ?? itens.length} ocupado={carregando} />

      <div className={'pa-mesa' + (largo ? '' : ' estreita')}>
        <section className="pa-lista" aria-label="Salões">
          {mexidos.size > 0 && (
            <button type="button" className="pa-reordenar" onClick={() => reordenar()}>
              <ArrowDownWideNarrow size={14} /> {mexidos.size === 1 ? '1 salão mudou' : `${mexidos.size} salões mudaram`} desde a última ordem · <b>Reordenar</b> <kbd>R</kbd>
            </button>
          )}
          {lista.length === 0 ? (
            <div className="pa-vazio">
              {filtrosEmTexto(filtros).length > 0 && <p className="pa-vazio-filtros" data-teste="pa-vazio-filtros">Há filtros ligados que podem estar escondendo salões: <b>{filtrosEmTexto(filtros).join(' · ')}</b>. <button type="button" className="pa-link" onClick={() => mudarFiltros({})}>Limpar filtros</button></p>}
              <Vazio>{busca ? 'Nenhum salão com essa busca neste filtro.' : visao === 'lembretes' ? 'Nenhum lembrete vencido. Bom trabalho.' : visao === 'pedidos' ? 'Nenhum pedido aberto na fila.' : (itens.length || filtrosEmTexto(filtros).length || !['fila', 'todos'].includes(visao) || Number(contagem?.todos ?? 0) > 0) ? 'Nenhum salão neste filtro.' : 'Nenhum salão no ar ainda. A fila aparece quando as páginas forem aprovadas na aba Revisar.'}</Vazio>
            </div>
          ) : (
            <ol className="pa-itens">
              {lista.map((it, n) => (
                <Linha key={it.lugar_id} comCidade={!!regiao} it={it} n={n + 1} hoje={hoje} ativo={atual?.lugar_id === it.lugar_id}
                  saiu={!passaNaVisao(it, visao, hoje)} onSelecionar={selecionar} onMensagem={mensagemDa}
                  falou={falouCom.get(it.lugar_id)?.texto ?? ''} falouEm={falouCom.get(it.lugar_id)?.em ?? null} />
              ))}
            </ol>
          )}
          {noBanco && dados.mais && (
            <button type="button" className="btn btn-ghost pa-mais" onClick={lerMais} disabled={carregando} data-teste="abordagem-mais">
              {carregando ? <LoaderCircle size={15} className="pg-gira" /> : null} Mostrar mais {formatar(Math.min(POR_PAGINA, (dados.total ?? 0) - dados.carregados))} (faltam {formatar((dados.total ?? 0) - dados.carregados)})
            </button>
          )}
          <ComoOrdena dias={dados.dias} />
        </section>

        {largo && <aside className="pa-detalhe-col">{(!fichaAberta && detalhe) || <div className="pa-sem-selecao"><Handshake size={22} /><p>Escolha um salão da fila.</p></div>}</aside>}
      </div>

      {fichaAberta && detalhe && (
        <Portal>
          <div className="pa-ficha-fundo" onClick={() => setFolha(false)} role="presentation">
            <div className="pa-ficha" role="dialog" aria-modal="true" aria-label={atual.nome} onClick={(e) => e.stopPropagation()} data-teste="ficha-modal">
              <button type="button" className="pa-ficha-fechar" onClick={() => setFolha(false)} aria-label="Fechar a ficha"><X size={18} /></button>
              {detalhe}
            </div>
          </div>
        </Portal>
      )}

      {folhaAberta && detalhe && (
        <Portal>
          <div className="pa-folha-fundo" onClick={() => setFolha(false)} role="presentation">
            <div className="pa-folha" role="dialog" aria-modal="true" aria-label={atual.nome} onClick={(e) => e.stopPropagation()}>{detalhe}</div>
          </div>
        </Portal>
      )}

      
      {mensagemId && porId.get(mensagemId) && <ModalMensagem it={porId.get(mensagemId)} dias={dados.dias} hoje={hoje} semFotos={paginaSemFoto(g.lugarPorId(mensagemId))} onFechar={() => setMensagemId(null)} onEnviou={(o) => enviou(porId.get(mensagemId), o)} onDireto={(r) => envioDiretoConcluido(porId.get(mensagemId), r)} />}
    </div>
  </>)
}

// ---- o funil: até onde a conversa chegou (a abordar → abordado → respondeu → cliente) ----
function Funil({ n, contagem, mel, dias }) {
  const passos = [
    ['Para abordar', n.para_abordar, 'salões do guia (sem quem já era cliente)'],
    ['Abordados', n.abordados, 'a MIMO já falou com eles'],
    ['Responderam', n.responderam, contagem.negociando ? `${contagem.negociando} negociando agora` : 'sim, não ou talvez'],
    ['Clientes', n.clientes, 'viraram clientes da MIMO'],
  ]
  const base = Math.max(1, passos[0][1])
  const jaEram = n.ja_eram
  return (
    <section className="pa-funil" aria-label="Funil da abordagem">
      {passos.map(([rotulo, n, sub], i) => {
        const antes = i ? passos[i - 1][1] : null
        return (
          <div key={rotulo} className={'pa-passo p' + i}>
            {i > 0 && <span className="pa-conv" title={`${rotulo} sobre ${passos[i - 1][0].toLowerCase()}`}>{antes ? `${Math.round((n / antes) * 100)}%` : '–'}</span>}
            <strong>{formatar(n)}</strong>
            <span className="pa-passo-rot">{rotulo}</span>
            <span className="pa-passo-barra"><i style={{ width: `${Math.max(n ? 3 : 0, (n / base) * 100)}%` }} /></span>
            <small>{sub}</small>
          </div>
        )
      })}
      {jaEram > 0 && <p className="pa-funil-nota muted">{jaEram === 1 ? '1 salão já agendava pela MIMO antes de qualquer abordagem e fica fora do funil.' : `${jaEram} salões já agendavam pela MIMO antes de qualquer abordagem e ficam fora do funil.`}</p>}
      {mel && (n0(mel.pedidos) > 0 || n0(mel.querem) > 0 || n0(mel.donas) > 0) && (
        <p className="pa-funil-mel" data-teste="abordagem-funil-mel">
          <MessageCircle size={14} /> <b>Pela Mel {dias === 1 ? 'hoje' : `em ${dias} dias`}:</b>
          <span>{formatar(mel.visitas)} {n0(mel.visitas) === 1 ? 'visita' : 'visitas'}</span>
          <i>→</i><span>{formatar(mel.contatos)} {n0(mel.contatos) === 1 ? 'toque' : 'toques'}</span>
          <i>→</i><span><b>{formatar(mel.pedidos)}</b> {n0(mel.pedidos) === 1 ? 'pedido' : 'pedidos'}</span>
          <i>→</i><span><b>{formatar(mel.abriram)}</b> {n0(mel.abriram) === 1 ? 'abriu' : 'abriram'} o link</span>
          <i>→</i><span className="ok"><b>{formatar(mel.vai)}</b> {n0(mel.vai) === 1 ? 'vai' : 'vão'} atender</span>
          {n0(mel.nao) > 0 && <span className="nao">{formatar(mel.nao)} não {n0(mel.nao) === 1 ? 'vai' : 'vão'}</span>}
          {n0(mel.sem) > 0 && <span className="nao">{formatar(mel.sem)} {n0(mel.sem) === 1 ? 'ficou' : 'ficaram'} sem resposta</span>}
          {n0(mel.querem) > 0 && <span className="quer">💗 {formatar(mel.querem)} {n0(mel.querem) === 1 ? 'salão respondeu' : 'salões responderam'} QUERO</span>}
          {n0(mel.donas) > 0 && <span className="quer">{formatar(mel.donas)} {n0(mel.donas) === 1 ? 'dona testou' : 'donas testaram'} o guia</span>}
        </p>
      )}
    </section>
  )
}

// ---- 3.59: a demanda sem dono — os pedidos da Mel que não acharam quem atendesse, por bairro (a equipe oferece a outro salão) ----
function DemandaSemDono({ dias, cidade }) {
  const [dados, setDados] = useState(null)
  const [aberto, setAberto] = useState(false)
  useEffect(() => {
    let vivo = true
    chamar('guia_demanda_sem_dono', { dias_: dias, cidade_: cidade }).then((r) => { if (vivo) setDados(r.erro ? null : r.data) })
    return () => { vivo = false }
  }, [dias, cidade])
  if (!dados || !n0(dados.pedidos_n)) return null
  return (
    <section className={'pa-demanda' + (aberto ? ' aberta' : '')} data-teste="abordagem-demanda">
      <button type="button" className="pa-demanda-topo" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <UserX size={15} />
        <b>Demanda sem dono:</b> {formatar(dados.clientes_n)} {n0(dados.clientes_n) === 1 ? 'cliente pediu' : 'clientes pediram'} horário pela Mel e {n0(dados.pedidos_n) === 1 ? 'o pedido ficou' : `${formatar(dados.pedidos_n)} pedidos ficaram`} sem quem atendesse
        <span className="muted">(salão sem WhatsApp, que não respondeu, que disse não ou pediu SAIR) · {aberto ? 'fechar' : 'ver por bairro'}</span>
        {aberto ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      </button>
      {aberto && (
        <div className="pa-demanda-corpo">
          <ul className="pa-demanda-bairros">
            {(dados.por_bairro ?? []).map((b) => (
              <li key={`${b.cidade}-${b.bairro}`}><b>{b.bairro}</b>{b.cidade && <span className="muted"> · {b.cidade}</span>}<span>{b.clientes} {b.clientes === 1 ? 'cliente' : 'clientes'} · {b.pedidos} {b.pedidos === 1 ? 'pedido' : 'pedidos'} · {b.saloes} {b.saloes === 1 ? 'salão' : 'salões'}</span>{b.servicos && <small className="muted">{b.servicos}</small>}</li>
            ))}
          </ul>
          <p className="muted pa-demanda-dica">Use isto na abordagem do próximo salão do bairro ("tem gente procurando horário aqui perto") — ou ofereça a cliente a um salão que já é da MIMO ali perto. Quem decide é a equipe: a Mel não encaminha sozinha.</p>
          <ul className="pa-demanda-pedidos">
            {(dados.pedidos ?? []).slice(0, 12).map((p) => (
              <li key={p.id}><span><b>{p.cliente_nome || 'sem nome'}</b> · {[p.servico, p.preferencia].filter(Boolean).join(', ') || 'sem detalhes'} · pediu no {p.salao_nome}{p.bairro && p.bairro !== 'sem bairro' ? ` (${p.bairro})` : ''}</span><small className="muted">{p.motivo} · {haQuanto(p.criado_em)}</small><a className="pa-link" href={`https://wa.me/${String(p.cliente_tel).replace(/\D/g, '')}`} target="_blank" rel="noopener noreferrer">Falar com a cliente</a></li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

// ---- 5.29 (354): os filtros e a ordem da fila ----
function FiltrosFila({ filtros, onMudar, bairros, categorias, cidade, regiao, total, ocupado }) {
  const ligados = filtrosLigados(filtros)
  const por = (k, v) => { const n = { ...filtros }; if (v === '' || v === false || v == null) delete n[k]; else n[k] = v; onMudar(n) }
  // sem a migração 354 o banco não devolve os bairros nem as categorias: os seletores somem e o resto segue
  const temListas = Array.isArray(bairros) && Array.isArray(categorias)
  return (
    <div className="pa-filtros" data-teste="abordagem-filtros">
      <div className="pa-filtros-linha">
        <span className="pa-filtro-cidade" title="A cidade é escolhida no topo da página">{regiao ? <>Região: <b>{regiao}</b></> : cidade ? <>Cidade: <b>{cidade}</b></> : 'Todas as cidades'}</span>
        {temListas && (
          <>
            <label className="pa-sel">Bairro
              <select value={filtros.bairro ?? ''} onChange={(e) => por('bairro', e.target.value)} disabled={ocupado}>
                <option value="">todos</option>{bairros.map((b) => <option key={b} value={b.toLowerCase()}>{b}</option>)}
              </select>
            </label>
            <label className="pa-sel">Categoria
              <select value={filtros.categoria ?? ''} onChange={(e) => por('categoria', e.target.value)} disabled={ocupado}>
                <option value="">todas</option>{categorias.map((c) => <option key={c} value={c.toLowerCase()}>{categoriaDoGuia(c.toLowerCase()).curto || c}</option>)}
              </select>
            </label>
          </>
        )}
        <label className="pa-sel">Situação
          <select value={filtros.situacao ?? ''} onChange={(e) => por('situacao', e.target.value)} disabled={ocupado}>
            <option value="">todas</option>{STATUS.map(([id, r]) => <option key={id} value={id}>{r}</option>)}
          </select>
        </label>
        <label className="pa-sel">Nota mínima
          <select value={filtros.nota_min ?? ''} onChange={(e) => por('nota_min', e.target.value)} disabled={ocupado}>
            <option value="">qualquer</option><option value="4">4,0</option><option value="4.5">4,5</option><option value="4.8">4,8</option>
          </select>
        </label>
        <label className="pa-sel pa-sel-ordem">Ordenar por
          <select value={filtros.ordem ?? 'prioridade'} onChange={(e) => por('ordem', e.target.value === 'prioridade' ? '' : e.target.value)} disabled={ocupado} data-teste="abordagem-ordem">
            {ORDENS.map(([id, r]) => <option key={id} value={id}>{r}</option>)}
          </select>
        </label>
      </div>
      <div className="pa-filtros-linha">
        {FILTROS_SIM.map(([id, r]) => (
          <label key={id} className={'pa-check' + (filtros[id] ? ' ligado' : '')}>
            <input type="checkbox" checked={!!filtros[id]} onChange={(e) => por(id, e.target.checked)} disabled={ocupado} /> {r}
          </label>
        ))}
        <span className="pa-filtros-fim">
          <span><b>{formatar(total)}</b> {total === 1 ? 'salão' : 'salões'}</span>
          {ligados && <button type="button" className="pa-link" onClick={() => onMudar({})} disabled={ocupado}>Limpar filtros</button>}
        </span>
      </div>
    </div>
  )
}
const bairrosNome = (slug) => String(slug).split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ')

// ---- uma linha da fila ----
// memo: trocar o salão aberto não redesenha as outras linhas
const Linha = memo(function Linha({ it, n, hoje, ativo, saiu, onSelecionar, onMensagem, comCidade = false, falou = '', falouEm = null }) {
  const c = calor(it)
  const motivos = (it.motivos ?? []).filter((m) => m.peso !== 0 || m.tipo === 'info').slice(0, 4)
  const atrasado = it.proximo_contato && it.proximo_contato <= hoje
  return (
    <li className={`pa-item ${c}${ativo ? ' ativo' : ''}${saiu ? ' saiu' : ''}`} data-lugar={it.lugar_id}>
      <button type="button" className="pa-item-corpo" onClick={() => onSelecionar(it.lugar_id)} aria-current={ativo ? 'true' : undefined}>
        <span className="pa-rank" title={CALOR[c]}>{n}</span>
        <span className="pa-item-meio">
          <span className="pa-item-nome">
            <b>{it.nome}</b>
            <span className={'pa-pilula ' + TOM[it.status]}>{ROTULO[it.status]}</span>
            {it.fora_motivo === 'remover' && <span className="pa-pilula carmim">pediu remoção</span>}
          </span>
          <span className="pa-item-sub">
            {[comCidade ? it.cidade : null, it.bairro, categoriaDoGuia(it.categoria).curto, it.status_pagina !== 'publicado' ? 'fora do ar' : null].filter(Boolean).join(' · ')}
            {it.nota_google != null && <span className="pa-google" title="Nota no Google: só desempata (nunca vai para o site)">{String(it.nota_google).replace('.', ',')}★</span>}
            {it.proximo_contato && <span className={'pa-quando' + (atrasado ? ' atrasado' : '')}><AlarmClock size={12} /> {quando(it.proximo_contato, hoje)}</span>}
            {saiu && <span className="pa-saiu-tag">saiu deste filtro</span>}
          </span>
          {/* 5.68.0: quem mandou a última mensagem para este salão, por qual número e há quanto tempo */}
          {falou && <span className="pa-falou" data-teste="pa-falou" title={falouEm ? new Date(falouEm).toLocaleString('pt-BR') : undefined}><MessageCircle size={12} /> {falou}{falouEm ? ' · ' + haQuanto(falouEm) : ''}</span>}
          <span className="pa-motivos">
            {motivos.map((m, i) => <span key={i} className={'pa-motivo ' + m.tipo}>{m.texto}</span>)}
          </span>
        </span>
        {/* 5.29: os números do salão, sempre à vista */}
        <span className="pa-item-nums" aria-label="Números do período">
          <span title="Toques no WhatsApp, no telefone e em “quero marcar” na página"><b>{formatar(n0(it.contatos))}</b><small>contatos</small></span>
          <span title="Visitas na página do salão"><b>{formatar(n0(it.visitas))}</b><small>visitas</small></span>
          <span title="Clientes que pediram horário pelo guia"><b>{formatar(n0(it.mel?.pedidos) + n0(it.pendentes?.quero_marcar))}</b><small>pedidos</small></span>
          <span className="pa-item-canais">
            <i className={'pa-canal ' + (it.tem_zap ? 'zap' : 'fixo')}>{it.tem_zap ? 'WhatsApp' : 'só fixo'}</i>
            {String(it.instagram ?? '').trim() && <i className="pa-canal insta">Insta</i>}
          </span>
        </span>
      </button>
      {it.fila === 'principal' && (
        <button type="button" className="pa-item-zap" onClick={() => onMensagem(it.lugar_id)} title="Mandar mensagem (W)" aria-label={`Mandar mensagem para ${it.nome}`}><Send size={15} /></button>
      )}
    </li>
  )
})

// ---- o salão aberto ----
function Detalhe({
  it, dias, hoje, ocupado, largo, historico, notaTexto, setNotaTexto, notaRef, posicao, podeVoltar, podeIr,
  onMover, onFechar, onMensagem, onStatus, onLembrar, onContato, onSalvarNota, onInteresses, onRevisar, onWhats,
  conversa, conversaNova, onAbrirConversa, solicitacoes,
}) {
  const cat = categoriaDoGuia(it.categoria)
  const e = it.eventos ?? {}
  const pedidos = n0(it.pendentes?.quero_marcar) + n0(it.pendentes?.sou_dono)
  const notaMudou = (notaTexto.trim() || null) !== (it.nota ?? null)
  const ig = String(it.instagram ?? '').replace(/^@/, '').trim()
  const fone = it.whatsapp || it.telefone
  // 3.73: os toques do site e do app somados (o app manda os mesmos tipos; seguir só existe no app)
  const toques = [['whatsapp', 'WhatsApp'], ['ligar', 'Ligar'], ['mapa', 'Rota'], ['instagram', 'Instagram'], ['site', 'Site'], ['agendar_mimo', 'Agendar'], ['seguir', 'Seguiu no app'], ['email', 'E-mail']]
    .filter(([t]) => n0(e[t]) > 0).map(([t, r]) => `${r} ${n0(e[t])}`)
  return (
    <div className="pa-detalhe">
      <header className="pa-det-topo">
        {!largo && <button type="button" className="pa-voltar" onClick={onFechar}><ArrowLeft size={16} /> Fila</button>}
        <div className="pa-det-nav">
          <span>{posicao}</span>
          <button type="button" onClick={() => onMover(-1)} disabled={!podeVoltar} aria-label="Anterior (K)" title="Anterior (K)"><ChevronUp size={16} /></button>
          <button type="button" onClick={() => onMover(1)} disabled={!podeIr} aria-label="Próximo (J)" title="Próximo (J)"><ChevronDown size={16} /></button>
        </div>
      </header>

      <div className="pa-det-cab">
        <h2>{it.nome}</h2>
        <p className="pa-det-sub">{[it.bairro, cat.curto, it.cidade].filter(Boolean).join(' · ')}{it.status_pagina !== 'publicado' && <span className="pa-pilula pedra">página fora do ar</span>}</p>
        <div className="pa-det-links">
          {it.status_pagina === 'publicado' && <a href={urlDoAmbiente('cliente', it.pagina)} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver a página</a>}
          <button type="button" onClick={onRevisar}><ClipboardCheck size={13} /> Abrir na revisão</button>
          {ig && <a href={linkInstagram(ig)} target="_blank" rel="noopener noreferrer"><AtSign size={13} /> {ig}</a>}
          {fone && <span className="pa-fone"><Phone size={13} /> {fone}{!it.tem_zap && ' (fixo)'}</span>}
        </div>
        <div className="pa-motivos pa-det-motivos">
          {(it.motivos ?? []).filter((m) => m.peso !== 0 || m.tipo === 'info').map((m, i) => <span key={i} className={'pa-motivo ' + m.tipo}>{m.texto}</span>)}
        </div>
      </div>

      <SinaisDoSalao it={it} dias={dias} />

      {it.fora_motivo && <p className={'pa-fora ' + it.fora_motivo}><Info size={14} /> {FORA[it.fora_motivo]}{it.na_mimo && ' Agenda pela MIMO.'}</p>}

      <div className="pa-det-acoes">
        {it.fora_motivo !== 'remover' && (
          <button type="button" className="btn btn-primary pa-btn-msg" onClick={onMensagem} disabled={!!ocupado}><Send size={16} /> Mandar mensagem <kbd>W</kbd></button>
        )}
        <div className="pa-canais" role="group" aria-label="Registrar um contato feito por outro canal">
          <span className="muted">Registrar contato:</span>
          {CANAIS.map(([c, r, Ic]) => <button key={c} type="button" onClick={() => onContato(c)} disabled={!!ocupado}><Ic size={13} /> {r}</button>)}
        </div>
      </div>

      <ConversaDoSalao conversa={conversa} nova={conversaNova} onAbrir={onAbrirConversa} onAbordar={onMensagem} podeAbordar={it.fora_motivo !== 'remover' && it.tem_zap} />

      <SolicitacoesDoSalao lista={solicitacoes} onVer={onInteresses} />

      <DadosDoSalao it={it} />

      <section className="pa-bloco">
        <h4>Status {ocupado === 'status' && <LoaderCircle size={13} className="pg-gira" />}</h4>
        <div className="pa-status" role="radiogroup" aria-label="Status da abordagem">
          {STATUS.map(([s, r, tom], i) => (
            <button key={s} type="button" role="radio" aria-checked={it.status === s} className={'pa-status-op ' + tom + (it.status === s ? ' ativo' : '')}
              onClick={() => onStatus(s)} disabled={!!ocupado || it.na_mimo}>
              {r}<kbd>{i + 1}</kbd>
            </button>
          ))}
        </div>
        {it.na_mimo && <small className="muted">Este salão agenda pela MIMO, então fica como cliente.</small>}
        {it.atualizado_em && <small className="muted pa-quem">Mexido {haQuanto(it.atualizado_em)}{it.atualizado_por_nome ? ` por ${it.atualizado_por_nome}` : ''}{it.tentativas ? ` · ${it.tentativas} ${it.tentativas === 1 ? 'contato' : 'contatos'} da MIMO` : ''}</small>}
      </section>

      <section className="pa-bloco">
        <h4><AlarmClock size={14} /> Lembrete {ocupado === 'lembrete' && <LoaderCircle size={13} className="pg-gira" />}</h4>
        <p className={'pa-lembrete-atual' + (it.proximo_contato && it.proximo_contato <= hoje ? ' atrasado' : '')}>
          {it.proximo_contato ? <>Voltar a falar <b>{quando(it.proximo_contato, hoje)}</b></> : 'Sem lembrete.'}
          {it.proximo_contato && <button type="button" className="pa-link" onClick={() => onLembrar(null)} disabled={!!ocupado}>Tirar</button>}
        </p>
        <div className="pa-lembrar">
          {LEMBRAR.map(([k, r]) => (
            <button key={k} type="button" onClick={() => onLembrar(somaDias(hoje, k))} disabled={!!ocupado} title={quando(somaDias(hoje, k), hoje)}>{r}{k === 3 && <kbd>L</kbd>}</button>
          ))}
          <label className="pa-data">
            <span className="sr-only">Outra data</span>
            {/* o Chrome entrega um valor a cada dígito do ano (0002-11-20, 0020-11-20…): só vale o completo e no
                intervalo; e o campo nunca fica desligado, para o foco não cair na página e os dígitos virarem atalhos */}
            <input type="date" min={hoje} max={somaDias(hoje, 365)} onChange={(ev) => {
              const v = ev.target.value
              if (v && v >= hoje && v <= somaDias(hoje, 365)) { onLembrar(v); ev.target.value = '' }
            }} />
          </label>
        </div>
      </section>

      <section className="pa-bloco">
        <h4><StickyNote size={14} /> Nota interna {ocupado === 'nota' && <LoaderCircle size={13} className="pg-gira" />}</h4>
        <textarea ref={notaRef} className="pa-nota" rows={3} value={notaTexto} maxLength={2000} placeholder="O que ficou combinado, com quem falou, o melhor horário… (só a Plataforma vê)"
          onChange={(ev) => setNotaTexto(ev.target.value)} onKeyDown={(ev) => { if (ev.key === 'Enter' && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); onSalvarNota() } }} aria-label="Nota interna" />
        <div className="pa-nota-pe">
          <small className="muted">Ctrl+Enter salva · N vem para cá</small>
          <button type="button" className="btn btn-ghost pa-btn-peq" onClick={onSalvarNota} disabled={!notaMudou || !!ocupado}><Check size={14} /> Salvar nota</button>
        </div>
      </section>

      {(pedidos > 0 || it.pendentes?.remover > 0 || it.pendentes?.corrigir > 0) && (
        <section className="pa-bloco">
          <h4><Inbox size={14} /> Pedidos abertos</h4>
          {it.dono && (
            <div className="pa-dono">
              <span><b>{it.dono.nome || 'Sem nome'}</b> disse que é do salão · <span className="muted">{haQuanto(it.dono.em)}</span></span>
              <span className="pa-dono-contato">{[it.dono.contato, it.dono.email].filter(Boolean).join(' · ')}</span>
              {it.dono.mensagem && <q>{it.dono.mensagem}</q>}
            </div>
          )}
          <p className="pa-pedidos-linha">
            {[
              n0(it.pendentes?.quero_marcar) ? `${it.pendentes.quero_marcar} "quero marcar"` : '',
              n0(it.pendentes?.sou_dono) > (it.dono ? 1 : 0) ? `${it.pendentes.sou_dono} de dono` : '',
              n0(it.pendentes?.corrigir) ? `${it.pendentes.corrigir} de correção` : '',
              n0(it.pendentes?.remover) ? `${it.pendentes.remover} de remoção` : '',
            ].filter(Boolean).join(' · ')}
            <button type="button" className="pa-link" onClick={onInteresses}>Ver em Interesses</button>
          </p>
        </section>
      )}

      <section className="pa-bloco">
        <h4>{dias === 1 ? 'Hoje' : `Nos últimos ${dias} dias`}</h4>
        <div className="pa-nums">
          <span><b>{formatar(it.visitas)}</b> visitas</span>
          <span><b>{formatar(it.visitantes)}</b> visitantes</span>
          <span><b>{formatar(it.contatos)}</b> contatos</span>
          <span><b>{formatar(n0(it.interesses?.quero_marcar))}</b> "quero marcar"</span>
          {n0(it.votos) > 0 && <span title="Clientes que pediram esse salão na MIMO pelo app (desde sempre)"><b>{formatar(n0(it.votos))}</b> {n0(it.votos) === 1 ? 'pedido no app' : 'pedidos no app'}</span>}
          {n0(it.contatos_app) > 0 && <span title="Clientes que foram ao WhatsApp (Mel ou salão) a partir do app (desde sempre)"><b>{formatar(n0(it.contatos_app))}</b> {n0(it.contatos_app) === 1 ? 'chamou pelo app' : 'chamaram pelo app'}</span>}
        </div>
        {toques.length > 0 && <p className="muted pa-toques">{toques.join(' · ')}</p>}
        {(it.visitas_7 != null) && <Tendencia7 agora={n0(it.visitas_7)} antes={n0(it.visitas_7_antes)} />}
        {it.nota_google != null && <p className="muted pa-google-det">Google: {String(it.nota_google).replace('.', ',')}★{it.avaliacoes ? ` com ${formatar(it.avaliacoes)} avaliações` : ''}. Só desempata a fila; nunca vai para o site.</p>}
      </section>

      {it.mel && (n0(it.mel.pedidos) > 0 || n0(it.mel.quer) > 0 || it.mel.dona_em || it.mel.sair) && (
        <section className="pa-bloco pa-mel" data-teste="abordagem-mel">
          <h4><MessageCircle size={14} /> Pela Mel (o WhatsApp da MIMO)</h4>
          {n0(it.mel.pedidos) > 0 && (
            <div className="pa-nums">
              <span><b>{formatar(it.mel.pedidos)}</b> {n0(it.mel.pedidos) === 1 ? 'pedido' : 'pedidos'}</span>
              <span><b>{formatar(it.mel.abriram)}</b> {n0(it.mel.abriram) === 1 ? 'abriu' : 'abriram'} o link</span>
              <span className="ok"><b>{formatar(it.mel.vai)}</b> {n0(it.mel.vai) === 1 ? 'vai' : 'vão'} atender</span>
              {n0(it.mel.nao) > 0 && <span className="nao"><b>{formatar(it.mel.nao)}</b> não vai</span>}
              {n0(it.mel.sem) > 0 && <span className="nao" data-teste="abordagem-mel-sem"><b>{formatar(it.mel.sem)}</b> {n0(it.mel.sem) === 1 ? 'ficou' : 'ficaram'} sem resposta</span>}
            </div>
          )}
          {n0(it.mel.pedidos) > 0 && <p className="muted pa-toques">{n0(it.mel.da_pagina) ? `${it.mel.da_pagina} ${it.mel.da_pagina === 1 ? 'veio' : 'vieram'} de um toque na página do guia` : 'nenhum veio de um toque na página (chegaram pelo nome ou pelo link direto)'}{it.mel.ultimo ? ` · último ${haQuanto(it.mel.ultimo)}` : ''}</p>}
          {n0(it.mel.quer) > 0 && <p className="pa-mel-sinal quer">💗 Respondeu <b>QUERO</b> à Mel{it.mel.quer_em ? ` · ${haQuanto(it.mel.quer_em)}` : ''} — quer conhecer a MIMO. Já entrou aqui como "respondeu", com lembrete.</p>}
          {it.mel.dona_em && <p className="pa-mel-sinal dona">A dona testou o próprio salão pela Mel · {haQuanto(it.mel.dona_em)}. Boa hora para falar da MIMO Agenda.</p>}
          {it.mel.sair && <p className="pa-mel-sinal sair">Pediu SAIR dos pedidos da Mel: pelo número da Mel não vai mais nada; a abordagem pela equipe continua valendo.</p>}
          <button type="button" className="pa-link" onClick={onWhats}><MessageCircle size={13} /> Ver os pedidos na aba WhatsApp</button>
        </section>
      )}

      <section className="pa-bloco">
        <h4><History size={14} /> Histórico</h4>
        <Historico lista={historico} hoje={hoje} />
      </section>
    </div>
  )
}

// 3.59: as visitas desta semana contra a anterior
function Tendencia7({ agora, antes }) {
  const Ic = agora > antes ? TrendingUp : agora < antes ? TrendingDown : Minus
  const tom = agora > antes ? 'sobe' : agora < antes ? 'desce' : 'igual'
  return <p className={'pa-tend ' + tom} data-teste="abordagem-tendencia"><Ic size={13} /> Esta semana: <b>{formatar(agora)}</b> {agora === 1 ? 'visita' : 'visitas'} <span className="muted">· na anterior, {formatar(antes)}{antes ? ` (${agora >= antes ? '+' : ''}${Math.round(((agora - antes) / antes) * 100)}%)` : ''}</span></p>
}

function Historico({ lista, hoje }) {
  if (!lista) return <p className="muted pa-hist-vazio"><LoaderCircle size={13} className="pg-gira" /> Carregando…</p>
  if (lista.erro) return <p className="muted pa-hist-vazio">{lista.erro}</p>
  if (!lista.length) return <p className="muted pa-hist-vazio">Nada ainda. O que você fizer aqui fica registrado.</p>
  return (
    <ol className="pa-hist">
      {lista.map((h) => {
        const titulo = h.tipo === 'status' ? `Mudou para ${ROTULO[h.para_status] ?? h.para_status}`
          : h.tipo === 'lembrete' ? (h.proximo_contato ? `Lembrete para ${quando(h.proximo_contato, hoje)}` : 'Tirou o lembrete')
          : ACAO[h.tipo] ?? h.tipo
        return (
          <li key={h.id} className={'pa-hist-item ' + h.tipo}>
            <span className="pa-hist-ponto" />
            <div>
              <p><b>{titulo}</b>{h.tipo !== 'status' && h.para_status && <> · virou <b>{ROTULO[h.para_status]}</b></>}{['whatsapp', 'ligacao', 'instagram', 'presencial', 'email'].includes(h.tipo) && h.proximo_contato && <> · lembrete {quando(h.proximo_contato, hoje)}</>}</p>
              {h.texto && (h.tipo === 'nota' ? <p className="pa-hist-texto">{h.texto}</p> : <details className="pa-hist-msg"><summary>ver a mensagem</summary><p className="pa-hist-texto">{h.texto}</p></details>)}
              <small className="muted" title={new Date(h.em).toLocaleString('pt-BR')}>{haQuanto(h.em)}{h.por_nome ? ` · ${h.por_nome}` : ''}</small>
            </div>
          </li>
        )
      })}
    </ol>
  )
}

// ---- a mensagem: monta, deixa mudar, abre o WhatsApp e já registra ----
function ModalMensagem({ it, dias, hoje, semFotos = false, onFechar, onEnviou, onDireto }) {
  const temDono = !!(it.dono?.contato || it.dono?.email)
  const [para, setPara] = useState(temDono ? 'dono' : 'salao')
  const [texto, setTexto] = useState(() => montarMensagem(it, { dias, para: temDono ? 'dono' : 'salao', semFotos }))
  const [copiado, setCopiado] = useState(false)
  const [enviandoDireto,setEnviandoDireto]=useState(false)
  const [erroDireto,setErroDireto]=useState('')
  const fecharRef = useRef(null) // o fechar de agora, para o Esc
  const [remetente,setRemetente]=useState(null)
  const [gerando,setGerando]=useState(false)
  // 5.64.0 (375): por qual número de vendas este salão já está conversando (o mais recente primeiro)
  const [jaFala,setJaFala]=useState(null)
  const vivoJa=useRef(true)
  useEffect(()=>{vivoJa.current=true;return()=>{vivoJa.current=false}},[])
  const lerJaFala=useCallback(async()=>{
    if(isDemo){setJaFala(demoJaFala(it));return}
    const {data,error}=await supabase.rpc('abordagem_chips_do_lugar',{lugar_:it.lugar_id})
    if(vivoJa.current)setJaFala(error||!Array.isArray(data)?[]:data)
  },[it])
  useEffect(()=>{lerJaFala()},[lerJaFala])
  // 5.65.0 (376): o salão está em implantação com a assistente: o envio manual fica travado, e a janela diz isso antes
  // (com desde quando e a etapa) e oferece interromper e chamar. Antes só o erro na hora de enviar avisava.
  const emImplantacao=(jaFala??[]).find(c=>['ativa','iniciando'].includes(c.implantacao_estado))??null
  // 5.75.0 (387): "sem interesse" e "não abordar" são marcas da equipe: avisam, não impedem. Remoção pedida e cliente continuam fora.
  const foraSoAviso=['sem_interesse','nao_abordar'].includes(it.fora_motivo)
  const foraBarra=!!it.fora_motivo&&!foraSoAviso
  const [interrompendo,setInterrompendo]=useState(false)
  const [interrompida,setInterrompida]=useState(false)
  async function interromperImplantacao(){
    if(!emImplantacao||interrompendo)return
    setInterrompendo(true);setErroDireto('')
    try{
      if(isDemo)setJaFala(v=>(v??[]).map(c=>c.conversa===emImplantacao.conversa?{...c,implantacao_estado:'pausada'}:c))
      else{await disparo('implantacao_controle',{conversa:emImplantacao.conversa,modo:'pausar'});await lerJaFala()}
      if(vivoJa.current)setInterrompida(true)
    }catch(e){if(vivoJa.current)setErroDireto(`Não deu para interromper a implantação: ${e.message}`)}
    finally{if(vivoJa.current)setInterrompendo(false)}
  }
  const pedidoDireto=useRef(null)
  const travaDireto=useRef(false)
  const futuro = it.proximo_contato && it.proximo_contato > hoje
  const [comLembrete, setComLembrete] = useState(!futuro)
  const caixa = useRef(null)
  const contatoDono = it.dono?.contato ?? ''
  const emailDono = it.dono?.email || (ehEmail(contatoDono) ? contatoDono.trim() : '')
  const zap = para === 'dono' ? (ehTelefone(contatoDono) ? linkWhatsDoTel(contatoDono, texto) : null) : zapDoDono(it, texto)
  const email = para === 'dono' && ehEmail(emailDono) ? `mailto:${emailDono}?subject=${encodeURIComponent(`${it.nome} no guia da MIMO`)}&body=${encodeURIComponent(texto)}` : null

  useEffect(() => {
    const antes = document.activeElement
    caixa.current?.focus({ preventScroll: true })
    caixa.current?.setSelectionRange(0, 0)
    return () => antes?.focus?.()
  }, [])
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape' && !travaDireto.current) { e.preventDefault(); fecharRef.current?.() } }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])
  // 5.60.4: clicar fora não fecha mais (um toque sem querer jogava fora o que estava escrito). Fecha pelo X ou pelo Esc;
  // se o texto foi mexido (à mão ou pela IA), pergunta antes
  const fechar = () => {
    if (travaDireto.current) return
    const mexido = texto.trim() !== montarMensagem(it, { dias, para, semFotos }).trim()
    if (mexido && !window.confirm('Fechar e perder o texto que está escrito?')) return
    onFechar()
  }
  fecharRef.current = fechar

  async function enviarDireto() {
    if(travaDireto.current||gerando||!remetente||!texto.trim()||isDemo)return
    travaDireto.current=true;setEnviandoDireto(true);setErroDireto('')
    const chave=JSON.stringify([remetente,para,texto.trim()])
    if(pedidoDireto.current?.chave!==chave)pedidoDireto.current={chave,id:crypto.randomUUID()}
    try { const r=await enviarAbordagem(disparo,{instancia:remetente,pedido:pedidoDireto.current.id,lugar:it.lugar_id,para,texto,dias,proximo:comLembrete&&!futuro?somaDias(hoje,3):null});onDireto(r) }
    catch(e){setErroDireto(e.message||'Envio não confirmado.')}
    finally{travaDireto.current=false;setEnviandoDireto(false)}
  }
  function trocarPara(p) { if(travaDireto.current||gerando)return; setPara(p); setTexto(montarMensagem(it, { dias, para: p, semFotos })) }
  async function copiar() {
    try { await navigator.clipboard.writeText(texto); setCopiado(true); setTimeout(() => setCopiado(false), 2000) } catch { /* sem área de transferência */ }
  }
  // fecha depois do clique (o link do WhatsApp abre primeiro) e uma vez só, mesmo com clique duplo
  const saiu = useRef(false)
  const sair = (canal) => {
    if (saiu.current) return
    saiu.current = true
    setTimeout(() => onEnviou({ canal, texto, para, lembrar: comLembrete }), 0)
  }

  return (
    <Portal>
      <div className="modal-fundo plat-modal-fundo pa-modal-fundo" role="presentation" data-teste="modal-mensagem-fundo">
        <div className="modal-caixa plat-modal pa-modal" role="dialog" aria-modal="true" aria-labelledby="pa-msg-t" onClick={(e) => e.stopPropagation()}>
          <div className="pa-modal-topo">
            <h3 id="pa-msg-t">Mensagem para {it.nome}</h3>
            <button type="button" onClick={fechar} disabled={enviandoDireto} aria-label="Fechar"><X size={16} /></button>
          </div>
          <div className="pa-modal-corpo">
          {temDono && (
            <div className="pa-seg pa-para" role="radiogroup" aria-label="Para quem">
              <button type="button" role="radio" aria-checked={para === 'dono'} className={para === 'dono' ? 'ativo' : ''} onClick={() => trocarPara('dono')}>Quem pediu contato{it.dono.nome ? ` (${it.dono.nome})` : ''}</button>
              <button type="button" role="radio" aria-checked={para === 'salao'} className={para === 'salao' ? 'ativo' : ''} onClick={() => trocarPara('salao')}>WhatsApp do salão</button>
            </div>
          )}
          <p className="muted pa-modal-sub">
            {para === 'dono' ? `Para ${[contatoDono, emailDono !== contatoDono.trim() && emailDono].filter(Boolean).join(' ou ')}. ` : ''}
            {it.status_pagina === 'publicado' && n0(it.visitas) ? `Com os números ${dias === 1 ? 'de hoje' : `dos últimos ${dias} dias`}. ` : ''}{semFotos && it.status_pagina === 'publicado' ? 'A página ainda não tem foto: o texto pede. ' : ''}Dá para mudar o texto antes.
          </p>
          {zap && <RemetenteAbordagem onEscolher={setRemetente} bloqueado={enviandoDireto} jaFala={jaFala}/>}
          {emImplantacao && (
            <div className="pa-em-implantacao" role="alert" data-teste="pa-em-implantacao">
              <p><b>Este salão está em implantação com a assistente{emImplantacao.implantacao_desde ? ` desde ${new Date(emImplantacao.implantacao_desde).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : ''}</b>{emImplantacao.implantacao_passo ? `, na etapa "${ETAPA_IMPL[emImplantacao.implantacao_passo] ?? emImplantacao.implantacao_passo}"` : ''}, pelo {emImplantacao.rotulo}{emImplantacao.implantacao_ultimo_contato ? `. Último contato ${haQuanto(emImplantacao.implantacao_ultimo_contato)}` : ''}. Para não atravessar a assistente, o envio manual fica travado.</p>
              {emImplantacao.implantacao_estado === 'ativa'
                ? <p>Deseja interromper a implantação e chamar? <button type="button" className="btn btn-ghost btn-mini" onClick={interromperImplantacao} disabled={interrompendo || enviandoDireto} data-teste="pa-interromper">{interrompendo ? 'Interrompendo…' : 'Interromper e chamar'}</button></p>
                : <p>A assistente está começando neste instante. Feche e abra de novo em um minuto.</p>}
            </div>
          )}
          {interrompida && !emImplantacao && <p className="pa-ja-fala ok" data-teste="pa-interrompida">Implantação pausada: pode enviar. Para a assistente voltar a conduzir, abra a conversa em Conversas e toque em Retomar.</p>}
          {erroDireto && <div className="alert alert-error">{erroDireto}</div>}
          {foraSoAviso&&<p className="pa-ja-fala" data-teste="pa-fora-aviso"><Info size={14} /> {FORA[it.fora_motivo]} É só um aviso: dá para enviar mesmo assim.</p>}
          {!foraBarra&&!it.mel?.sair&&<GeradorAbordagem key={para} it={it} dias={dias} para={para} texto={texto} onTexto={setTexto} onGerando={setGerando} bloqueado={enviandoDireto}/>}
          <textarea disabled={enviandoDireto||gerando} maxLength={2000} ref={caixa} className="pa-msg-texto" rows={10} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Texto da mensagem" />
          <label className="pa-check">
            <input type="checkbox" checked={comLembrete && !futuro} disabled={futuro||enviandoDireto} onChange={(e) => setComLembrete(e.target.checked)} />
            <span>{futuro ? `O lembrete de ${quando(it.proximo_contato, hoje)} continua.` : `Lembrar de voltar a falar em 3 dias (${quando(somaDias(hoje, 3), hoje)})`}</span>
          </label>
          </div>
          <div className="pa-modal-rodape">
          <div className="pa-modal-botoes">
            <button type="button" className="btn btn-ghost" onClick={copiar}>{copiado ? <><Check size={15} /> Copiado</> : <><Copy size={15} /> Copiar</>}</button>
            {zap && <button type="button" className="btn btn-primary" disabled={!remetente||enviandoDireto||gerando||!texto.trim()||isDemo||foraBarra||!!it.mel?.sair||!!emImplantacao} title={emImplantacao?'O salão está em implantação com a assistente: interrompa antes de enviar.':undefined} onClick={enviarDireto}>{enviandoDireto?<LoaderCircle className="pg-gira" size={15}/>:<Send size={15}/>} Enviar pela MIMO</button>}
            {zap && <a className="btn btn-ghost" href={zap} target="_blank" rel="noopener noreferrer" onClick={(e) => {if(enviandoDireto)e.preventDefault();else sair('whatsapp')}}><ExternalLink size={15} /> Abrir no WhatsApp</a>}
            {!zap && email && <a className="btn btn-primary" href={email} onClick={() => sair('email')}><Mail size={15} /> Abrir no e-mail</a>}
          </div>
          {!zap && (
            <div className="pa-outro-canal">
              <span className="muted">{para === 'dono' ? 'Sem WhatsApp neste contato.' : 'O salão não divulga WhatsApp.'} Copie, mande e registre por onde foi:</span>
              <div>
                {CANAIS.filter(([c]) => c !== 'presencial').map(([c, r, Ic]) => <button key={c} type="button" onClick={() => sair(c)}><Ic size={13} /> {r}</button>)}
              </div>
            </div>
          )}
          <p className="pa-modal-pe muted">{zap ? 'No envio direto, o histórico só é registrado após aceite. Abrir WhatsApp manualmente registra a abordagem' : email ? 'Ao abrir o e-mail' : 'Ao registrar'}, o salão vira "abordado" e entra no histórico. O envio direto não pode ser desfeito.</p>
          </div>
        </div>
      </div>
    </Portal>
  )
}

let modeloAbordagem='claude-haiku-5-5'
function GeradorAbordagem({it,dias,para,texto,onTexto,onGerando,bloqueado}){
  const [aberto,setAberto]=useState(false),[modelos,setModelos]=useState(null),[modelo,setModelo]=useState(modeloAbordagem),[intencao,setIntencao]=useState('guia'),[instrucao,setInstrucao]=useState(''),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false),[anterior,setAnterior]=useState(null)
  const vivo=useRef(true),trava=useRef(false)
  useEffect(()=>{vivo.current=true;return()=>{vivo.current=false;onGerando(false)}},[onGerando])
  async function abrir(){
    setAberto(v=>!v)
    if(modelos!==null||isDemo)return
    try{const r=await disparo('abordagem_modelos');if(vivo.current)setModelos(r.modelos??[])}catch(e){if(vivo.current)setErro(e.message)}
  }
  async function gerar(){
    if(trava.current||bloqueado||isDemo||!modelos?.some(m=>m.id===modelo)||(intencao==='livre'&&!instrucao.trim()))return
    trava.current=true;setOcupado(true);onGerando(true);setErro('')
    try{const r=await disparo('abordagem_escrever',{lugar:it.lugar_id,dias,para,modelo,intencao,instrucao,atual:texto});if(vivo.current){setAnterior(texto);onTexto(r.texto)}}
    catch(e){if(vivo.current)setErro(e.message||'Não foi possível gerar a mensagem.')}
    finally{trava.current=false;if(vivo.current){setOcupado(false);onGerando(false)}}
  }
  return <section className="pa-gerador">
    <button type="button" className="pa-gerador-topo" onClick={abrir} disabled={ocupado||bloqueado} aria-expanded={aberto}><span>✦ <b>Escrever com IA</b><small>Claude · personalize a abordagem</small></span>{aberto?<ChevronUp size={16}/>:<ChevronDown size={16}/>}</button>
    {aberto&&<div className="pa-gerador-corpo">
      <label>Modelo de IA<select value={modelo} disabled={ocupado||bloqueado} onChange={e=>{setModelo(e.target.value);modeloAbordagem=e.target.value}}>{(modelos??[]).map(m=><option key={m.id} value={m.id}>{m.nome} · {m.descricao}</option>)}{!modelos?.length&&<option value="">Nenhum modelo disponível</option>}</select></label>
      <label>Objetivo<select value={intencao} disabled={ocupado||bloqueado} onChange={e=>setIntencao(e.target.value)}>{[["Primeiro contato",[["guia","Primeiro contato pelo guia"],["apresentacao","Apresentar a MIMO"],["apos_bot","Após resposta automática do WhatsApp"],["responsavel","Pedir contato da responsável"],["autonoma","Abordar profissional autônoma"]]],["Benefícios da MIMO",[["oportunidade","Oportunidade de agendamento"],["agenda","Agenda online e link de agendamento"],["assistente","Assistente de WhatsApp"],["equipe","Organização da equipe"],["lembretes","Confirmações e lembretes"],["tempo","Economizar tempo no atendimento"],["demonstracao","Explicar como funciona"],["teste","Convidar para teste grátis"]]],["Guia e oportunidades",[["visitas","Mostrar visitas da página"],["cliques","Mostrar interesse pelo WhatsApp"],["fotos","Solicitar fotos para o guia"],["cadastro","Revisar informações do guia"]]],["Retorno comercial",[["retorno","Retorno comercial"],["pos_ligacao","Após ligação"],["sem_resposta","Retorno sem resposta"],["objecao","Responder a uma objeção"],["fechamento","Convidar para próximo passo"],["encerrar","Encerrar contato educadamente"]]],["Estilo e personalização",[["curto","Encurtar e humanizar"],["formal","Mais profissional e formal"],["conversacional","Mais natural e informal"],["livre","Personalizado"]]]].map(([grupo,opcoes])=><optgroup key={grupo} label={grupo}>{opcoes.map(([id,n])=><option key={id} value={id}>{n}</option>)}</optgroup>)}</select></label>
      <label>Instrução adicional<textarea rows={2} maxLength={600} value={instrucao} disabled={ocupado||bloqueado} onChange={e=>setInstrucao(e.target.value)} placeholder="O que você quer dizer. Ex.: ela respondeu que quer conhecer, retome daí; curta, sem emoji"/></label>
      {erro&&<small role="alert" className="pa-remetente-erro">{erro}</small>}
      {modelos?.length===0&&<small className="muted">Configure a chave Claude nas funções da MIMO.</small>}
      <div className="pa-remetente-acoes"><button type="button" className="btn btn-primary btn-mini" disabled={ocupado||bloqueado||!modelos?.length||isDemo||(intencao==='livre'&&!instrucao.trim())} onClick={gerar}>{ocupado?<LoaderCircle className="pg-gira" size={15}/>:<>✦</>} {ocupado?'Gerando…':'Gerar mensagem'}</button>{anterior!==null&&<button type="button" className="pa-link" disabled={ocupado||bloqueado} onClick={()=>{onTexto(anterior);setAnterior(null)}}><RotateCcw size={13}/> Restaurar texto anterior</button>}</div>
      <small className="muted">A IA só gera o rascunho. Revise antes de enviar.</small>
    </div>}
  </section>
}

// Usa somente os chips próprios da área Disparo, sem mexer nos números dos salões.
let remetentePreferido=''
// o nome da etapa da implantação, como a assistente guarda, em palavras de tela
const ETAPA_IMPL={documento:'documento',dados:'dados cadastrais',servicos:'serviços',profissionais:'profissionais',equipe:'equipe',horarios:'horários',link:'link de cadastro',confirmando:'confirmação'}
// na demonstração, o aviso só aparece quando pedido (sessionStorage)
const demoJaFala=(it)=>{try{if(sessionStorage.getItem('demo-em-implantacao')==='1')return [{conversa:'demo',instancia:'mimo-disparo',rotulo:'Chip 1',ultima_em:new Date(Date.now()-50*60e3).toISOString(),mensagens:9,no_ar:true,implantacao_estado:'ativa',implantacao_passo:'servicos',implantacao_desde:new Date(Date.now()-26*3600e3).toISOString(),implantacao_ultimo_contato:new Date(Date.now()-50*60e3).toISOString()}];return sessionStorage.getItem('demo-ja-fala')==='1'?[{conversa:'demo',instancia:'mimo-disparo-2',rotulo:'Chip 2',ultima_em:new Date(Date.now()-26*3600e3).toISOString(),mensagens:3,no_ar:true}]:[]}catch{return []}}
const DEMO_NUMEROS=[{instancia:'mimo-disparo',rotulo:'Chip 1',numero:'5513990000001',estado:'open'},{instancia:'mimo-disparo-2',rotulo:'Chip 2',numero:'5513990000002',estado:'close'}]
function RemetenteAbordagem({onEscolher,bloqueado,jaFala=null}) {
  const [numeros,setNumeros]=useState(()=>(isDemo?DEMO_NUMEROS:[])),[selecionado,setSelecionado]=useState(isDemo?'mimo-disparo':remetentePreferido),[erro,setErro]=useState(''),[ocupado,setOcupado]=useState(false),[form,setForm]=useState(false),[rotulo,setRotulo]=useState(''),[numero,setNumero]=useState(''),[qr,setQr]=useState(null)
  async function carregar(){
    if(isDemo)return
    try{const r=await disparo('abordagem_estado');setNumeros(r.numeros??[]);setSelecionado(v=>v||r.numeros?.find(n=>n.estado==='open')?.instancia||'');setErro('')}
    catch(e){setErro(e.message);setNumeros([])}
  }
  useEffect(()=>{carregar();const t=setInterval(carregar,10000);return()=>clearInterval(t)},[])
  useEffect(()=>{const n=numeros.find(x=>x.instancia===selecionado);onEscolher(n?.estado==='open'?n.instancia:null);if(qr&&n?.estado==='open'){setQr(null);setForm(false)}},[numeros,selecionado,qr,onEscolher])
  const escolhido=numeros.find(x=>x.instancia===selecionado)
  // 5.64.0 (375): o salão já conversa por um número: a janela já abre nele e avisa antes de sair por outro
  const daConversa=jaFala?.[0]??null
  const chipDaConversa=daConversa?numeros.find(x=>x.instancia===daConversa.instancia):null
  const mexeu=useRef(false)
  useEffect(()=>{if(daConversa&&chipDaConversa&&!mexeu.current)setSelecionado(daConversa.instancia)},[daConversa,chipDaConversa])
  async function conectar(n){
    if(ocupado||bloqueado||isDemo)return
    setOcupado(true);setErro('');setQr(null)
    try{const r=await disparo('conectar',n?{instancia:n.instancia,rotulo:n.rotulo,numero:n.numero,novo:!!qr}:{rotulo:rotulo.trim(),numero:numero.replace(/\D/g,'')});setSelecionado(r.instancia);remetentePreferido=r.instancia;setQr(r.qr||r.pairingCode?{qr:r.qr,codigo:r.pairingCode}:null);if(r.estado==='open')setForm(false);await carregar()}
    catch(e){setErro(e.message)}finally{setOcupado(false)}
  }
  return <section className="pa-remetente">
    <header><strong><MessageCircle size={17}/> WhatsApp de envio</strong><button type="button" className="pa-link" onClick={carregar} disabled={ocupado||bloqueado}><RotateCcw size={13}/> Atualizar</button></header>
    <select aria-label="Número de envio" value={selecionado} disabled={ocupado||bloqueado} onChange={e=>{mexeu.current=true;setSelecionado(e.target.value);remetentePreferido=e.target.value;setQr(null);setForm(false)}}>
      <option value="">Selecione um número</option>{numeros.map(n=><option key={n.instancia} value={n.instancia}>{n.rotulo} · {n.numero||n.instancia} · {ESTADO_NUMERO[n.estado]?.[0]||n.estado}</option>)}
    </select>
    <div className="pa-remetente-acoes">{escolhido&&<span className={'pa-remetente-estado '+(escolhido.estado==='open'?'online':'')}>{ESTADO_NUMERO[escolhido.estado]?.[0]||escolhido.estado}</span>}
      {escolhido&&escolhido.estado!=='open'&&<button type="button" className="btn btn-ghost btn-mini" onClick={()=>conectar(escolhido)} disabled={ocupado||bloqueado}>Conectar / QR Code</button>}
      <button type="button" className="pa-link" onClick={()=>{setForm(v=>!v);setQr(null)}} disabled={ocupado||bloqueado}>+ Conectar outro número</button>
    </div>
    {daConversa&&(selecionado===daConversa.instancia
      ? (escolhido?.estado==='open'
        ? <p className="pa-ja-fala ok" data-teste="pa-ja-fala">As mensagens com este salão estão sendo trocadas pelo <b>{daConversa.rotulo}</b>. Esta sai por ele também, na mesma conversa.</p>
        : <p className="pa-ja-fala" role="alert" data-teste="pa-ja-fala">As mensagens com este salão estão no <b>{daConversa.rotulo}</b>, que não está conectado agora. Conecte-o para continuar a mesma conversa. Se escolher outro número acima, o salão recebe de um número que ele não conhece e abre uma segunda conversa.</p>)
      : <p className="pa-ja-fala" role="alert" data-teste="pa-ja-fala">As mensagens com este salão estão sendo trocadas pelo <b>{daConversa.rotulo}</b>{daConversa.ultima_em?` (última ${haQuanto(daConversa.ultima_em)})`:''}. Quer chamar por esse mesmo? <button type="button" className="btn btn-ghost btn-mini" onClick={()=>{mexeu.current=true;setSelecionado(daConversa.instancia)}} disabled={ocupado||bloqueado} data-teste="pa-ja-fala-usar">Chamar pelo {daConversa.rotulo}</button><small>Se enviar pelo {escolhido?.rotulo||'número escolhido'}, o salão recebe de outro número e abre uma segunda conversa.</small></p>)}
    {form&&<div className="pa-remetente-form"><input placeholder="Nome do número (ex.: Comercial)" maxLength={40} value={rotulo} onChange={e=>setRotulo(e.target.value)}/><input placeholder="WhatsApp com DDD" inputMode="tel" value={numero} onChange={e=>setNumero(e.target.value)}/><button type="button" className="btn btn-primary btn-mini" disabled={ocupado||bloqueado||!rotulo.trim()||numero.replace(/\D/g,'').length<10} onClick={()=>conectar(null)}>Gerar QR Code</button></div>}
    {qr&&<div className="pa-remetente-qr">{qr.qr&&<img src={qr.qr} alt="QR Code para conectar WhatsApp"/>}{qr.codigo&&<b>Código: {qr.codigo}</b>}<small>WhatsApp → Aparelhos conectados → Conectar aparelho. Aguarde o estado Conectado.</small></div>}
    {erro&&<small role="alert" className="pa-remetente-erro">{erro}</small>}
    {!numeros.length&&!erro&&<small className="muted">Conecte um número próprio de abordagem. Os números dos salões não são usados aqui.</small>}
  </section>
}
function Atalhos({ onFechar }) {
  const lista = [['J  K', 'próximo e anterior'], ['W', 'mandar mensagem'], ['1 a 7', 'mudar o status'], ['L', 'lembrar em 3 dias'], ['N', 'escrever a nota'], ['V', 'ver a página'], ['U', 'desfazer a última ação'], ['R', 'reordenar a fila'], ['/', 'buscar'], ['Esc', 'sair do campo ou fechar']]
  return (
    <div className="pa-atalhos" role="dialog" aria-label="Atalhos de teclado">
      <div className="pa-atalhos-topo"><b>Atalhos de teclado</b><button type="button" onClick={onFechar} aria-label="Fechar"><X size={14} /></button></div>
      <ul>{lista.map(([k, t]) => <li key={k}><kbd>{k}</kbd><span>{t}</span></li>)}</ul>
    </div>
  )
}

function ComoOrdena({ dias }) {
  return (
    <details className="pa-como">
      <summary><Info size={14} /> Como a fila ordena</summary>
      <ul>
        <li><b>Pedido aberto do dono</b> ("É o seu salão?") vale mais que tudo; cada <b>"quero marcar"</b> aberto vale muito (até cinco contam).</li>
        <li><b>Toques</b> em WhatsApp, Ligar, Rota, Instagram e site {dias === 1 ? 'hoje' : `nos últimos ${dias} dias`} somam, e as <b>visitas</b> também, um pouco menos.</li>
        <li><b>Lembrete vencido</b> sobe (mais a cada dia de atraso). Quem <b>respondeu</b> ou está <b>negociando</b> sobe: falta o próximo passo.</li>
        <li><b>Lembrete para depois</b> e <b>abordado há até 2 dias</b> sem resposta descem: é hora de esperar. Sem WhatsApp divulgado desce um pouco.</li>
        <li>A <b>nota do Google</b> só desempata (e nunca vai para o site).</li>
        <li>Saem da fila: quem já é <b>cliente</b>, quem está <b>sem interesse</b> ou <b>não abordar</b>, e quem <b>pediu para remover</b> a página. Continuam nos filtros de cada status.</li>
        <li>A ordem fica parada enquanto você trabalha; "Reordenar" (R) aplica as mudanças.</li>
      </ul>
    </details>
  )
}
