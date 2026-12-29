// Modo demonstração: o app inteiro rodando com dados fictícios, sem
// Supabase. Liga com VITE_DEMO=1 no build (ou ?demo=cliente na URL em
// dev). Serve para duas coisas: tirar print de qualquer tela sem banco,
// e mostrar o produto para alguém antes de existir conta.
//
// É uma IMITAÇÃO do cliente do Supabase: .from().select().eq()… e
// .rpc(). Cada tabela e cada função devolvem uma lista fixa. Escrita
// (insert/update) devolve sucesso e não guarda nada.
//
// Nunca entra num build de produção: o supabase.js só importa isto
// quando a variável está ligada, e o Vite descarta o resto.

import { ARTIGOS, CATEGORIAS as CATS_BLOG, minutosDeLeitura } from '../conteudo/artigos'
import { PAGINAS_SEO, PAGINAS_INSTITUCIONAIS } from '../conteudo/paginasSeo'
import CATALOGO_V1 from '../../supabase/catalogo/catalogo_v1.json'
import { arvoreParaLinhas } from './catalogoBusca'
import { GUIA_LUGARES, GUIA_PAGINAS, GUIA_INTERESSES, GUIA_CATEGORIAS_IMAGENS, GUIA_REGIOES, GUIA_CIDADES_REGIAO, GUIA_RPC } from './demoGuia'
import { pontosDoLugar, fotosDoLugar, semAcento } from './guia'
import { ABORDAGEM_RPC } from './demoAbordagem'
import { REIVINDICAR_RPC } from './demoReivindicar'
import { BUSCAS_RPC } from './demoBuscas'
import { publicarRpc } from './demoPublicar'
import { AO_VIVO_RPC } from './demoAoVivo'
import { GUIA_WHATS_RPC } from './demoGuiaWhats'
import { DISPARO_RPC } from './demoDisparo'
import { GUIA_ONBOARDING_RPC } from './demoGuiaOnboarding'
import { COMERCIAL_RPC } from './demoComercial'
import { assistenteDoSalaoDemo, assistenteSalvarDemo, assistenteNumerosDemo } from './demoAssistente'
import { RESPOSTAS_RPC } from './demoRespostas'
import { demoBotRpc, demoBot } from './demoAnunciosBot'

const hoje = new Date()
const iso = (d) => d.toISOString().slice(0, 10)
// dias espalhados pelo mês corrente (do dia 1 até hoje) e pelo anterior
const diaDoMes = (i) => {
  const d = new Date(hoje.getFullYear(), hoje.getMonth(), 1)
  const ate = hoje.getDate()
  const passo = Math.max(1, Math.floor(ate / 8))
  d.setDate(1 + ((i * passo) % Math.max(1, ate)))
  if (i >= 8) d.setMonth(d.getMonth() - 1)
  return iso(d)
}
const mais = (dias) => { const d = new Date(hoje); d.setDate(d.getDate() + dias); return iso(d) }

export const PAPEL = (() => {
  try {
    const q = new URLSearchParams(window.location.search).get('demo')
    if (q) localStorage.setItem('mimo-demo-papel', q)
    return localStorage.getItem('mimo-demo-papel') || 'cliente'
  } catch { return 'cliente' }
})()

// 3.90: localStorage mimo-demo-autonoma=1 faz a Ana ser dona do negócio (autônoma): a área pro completa
const DEMO_AUTONOMA = typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-autonoma') === '1'
const UID = { cliente: 'c1', profissional: 'p1', admin: 'a1', plataforma: 'pl1', google: 'g1', 'google-dona': 'a1' }[PAPEL] || 'c1'   // google-dona (3.61.2): a dona entrando pelo Google no app da cliente
const SALAO = 's1'

// foto fictícia: um retrato abstrato em SVG, para não depender de rede
const FOTO = (n) => {
  const tons = [['#ff7bb5', '#aa4cff'], ['#ffb27a', '#ff2d7a'], ['#b8a7f7', '#ff7baa'], ['#ffd27a', '#ff7bb5']]
  const [a, b] = tons[n % tons.length]
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 200 200'>
    <defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'><stop offset='0' stop-color='${a}'/><stop offset='1' stop-color='${b}'/></linearGradient></defs>
    <rect width='200' height='200' fill='url(#g)'/>
    <circle cx='100' cy='78' r='34' fill='rgba(255,255,255,.85)'/>
    <path d='M40 190c6-46 30-66 60-66s54 20 60 66z' fill='rgba(255,255,255,.85)'/></svg>`
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg)
}

const profissionais = [
  { id: 'pr1', user_id: 'p1', codigo: 'ANA7K2', categorias: ['ct2'], name: 'Ana Oliveira', slug: 'ana-oliveira', bio: 'Especialista em unhas decoradas e cuidados completos. Atendo com hora marcada, num cantinho tranquilo no Gonzaga — café, música baixa e capricho em cada detalhe.', especialidade: 'Nail designer · gel e decoradas', instagram: 'ana.oliveira.nails', whatsapp_publico: '5513998710002', photo_url: FOTO(47), active: true, salon_id: SALAO, aceite_manual: true, minutos_para_aceitar: 120, ao_expirar: 'confirma', buffer_minutes: 0, reminder_hours_before: 24, followup_active: true, winback_after_days: 45, winback_cooldown_days: 45, no_show_tolerance_minutes: 15, phone: '(13) 99871-0002' },
  { id: 'pr2', user_id: 'p2', codigo: 'CAM3XR', categorias: ['ct1'], name: 'Camila Rocha', slug: 'camila-rocha', bio: 'Cabeleireira e colorista.', photo_url: FOTO(32), active: true, salon_id: SALAO, aceite_manual: true, minutos_para_aceitar: 120, ao_expirar: 'confirma' },
  { id: 'pr3', user_id: 'p3', categorias: ['ct7', 'ct8'], name: 'Fernanda Lima', slug: 'fernanda-lima', bio: 'Esteticista facial e corporal.', photo_url: FOTO(44), active: true, salon_id: SALAO, aceite_manual: false },
  { id: 'pr4', user_id: 'p4', categorias: ['ct5', 'ct4'], name: 'Roberta Souza', slug: 'roberta-souza', bio: 'Maquiagem e sobrancelhas.', photo_url: FOTO(20), active: true, salon_id: SALAO, aceite_manual: true },
  { id: 'pr5', user_id: null, name: 'Carla Mendes', slug: 'carla-mendes', phone: '(11) 98765-4321', especialidade: 'Cabeleireira', photo_url: null, active: true, salon_id: SALAO, aceite_manual: true, vinculo: 'parceira', situacao: 'configurada', cota_pct: 30, permissoes: { confirmar: true, bloquear: true, clientes: 'proprias', servicos: false, ver_repasse: true }, token: 'demo0123456789ab' },
].map((p) => ({ sem_app: p.id === 'pr5' && typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-sem-app') === '1', situacao: p.user_id ? 'ativa' : 'configurada', vinculo: 'funcionaria', permissoes: { confirmar: true, bloquear: true, clientes: 'salao', servicos: true, ver_repasse: true }, usa_horario_salao: true, ...p }))

// as categorias da plataforma como ficam depois da 143 (slug, descrição, ativa; a Barba saiu na 230) e uma do salão
const CATS = [
  ...CATALOGO_V1.categorias.map((c, i) => ({ id: 'ct' + (i + 1), salon_id: null, nome: c.nome, slug: c.slug, descricao: c.descricao, aliases: c.aliases, ordem: c.ordem, ativa: true })),
  { id: 'ct99', salon_id: null, nome: 'Outros', slug: 'outros', descricao: null, aliases: [], ordem: 999, ativa: true },
  { id: 'ct11', salon_id: SALAO, nome: 'Noivas', ordem: 500 },
]
// a árvore do catálogo (catalogo_visivel) montada do mesmo JSON que semeia o banco
const CATALOGO_LINHAS = arvoreParaLinhas(CATALOGO_V1, CATS)
const servicos = [
  { id: 'sv1', name: 'Manicure', description: 'Cutilagem, lixamento e esmaltação.', duration_minutes: 45, price: 35, categoria_id: 'ct2', active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 15 },
  { id: 'sv2', name: 'Manicure + Pedicure', description: 'O combo completo.', duration_minutes: 90, price: 85, categoria_id: 'ct2', destaque: true, active: true, images: [], salon_id: SALAO, is_combo: true, combo_service_ids: ['sv1', 'sv3'], return_days: 15 },
  { id: 'sv3', name: 'Pedicure', description: '', duration_minutes: 45, price: 40, categoria_id: 'ct2', active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 20 },
  { id: 'sv4', name: 'Spa dos pés', description: 'Hidratação profunda e massagem.', duration_minutes: 60, price: 65, categoria_id: 'ct2', active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 30 },
  { id: 'sv5', name: 'Esmaltação em gel', description: 'Dura até 3 semanas.', duration_minutes: 60, price: 75, categoria_id: 'ct2', destaque: true, active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 21 },
  { id: 'sv6', name: 'Corte feminino', description: '', duration_minutes: 60, price: 80, categoria_id: 'ct1', active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 45 },
  { id: 'sv7', name: 'Escova', description: '', duration_minutes: 45, price: 60, categoria_id: 'ct1', active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 10 },
  { id: 'sv8', name: 'Design de sobrancelhas', description: '', duration_minutes: 30, price: 45, categoria_id: 'ct4', catalogo_item_id: 'ci-sobrancelhas-design-design-de-sobrancelhas', destaque: true, active: true, images: [], salon_id: SALAO, is_combo: false, return_days: 20 },
]

const vinculos = [
  ['pr1', 'sv1'], ['pr1', 'sv2'], ['pr1', 'sv3'], ['pr1', 'sv4'], ['pr1', 'sv5'],
  ['pr2', 'sv6'], ['pr2', 'sv7'], ['pr3', 'sv4'], ['pr4', 'sv8'],
].map(([professional_id, service_id]) => ({ professional_id, service_id }))

// 5.97.0: o Sinal por Pix em teste, no demo. localStorage mimo-demo-sinal: "novo" (liberado, sem termo), "analise" e
// "troca" (5.98.0: chave esperando a Plataforma), "pronto"
// (cobrando, com saldo e histórico); sem a chave, liberado e pronto também (para a tela aparecer no demo do salão).
let _sinal = null
function demoSinal() {
  if (_sinal) return _sinal
  let modo = 'pronto'
  try { modo = localStorage.getItem('mimo-demo-sinal') || 'pronto' } catch { /* sem armazenamento */ }
  const pronto = modo !== 'novo' && modo !== 'fechado' && modo !== 'analise' && modo !== 'zerada'
  const ha = (h) => new Date(Date.now() - h * 3600e3).toISOString()
  _sinal = {
    liberado: modo !== 'fechado', ativo: pronto, no_ar: pronto, termo_aceito_em: pronto ? ha(200) : null,
    chave: pronto ? { tipo: 'CPF', chave: '11144477735', titular_nome: 'Mel Ramos Duarte', titular_doc: '***.444.777-**', banco: 'Banco Exemplo S.A.', confere: true, conferida_em: ha(199), registrada_em: ha(199) } : null,
    // 5.98.0 (403): a chave é uma proposta até a dona declarar e registrar; depois, trocar é um pedido à Plataforma
    proposta: null, troca: null, troca_liberada: false,
    eventos: pronto ? [{ id: 1, salao: 'Studio Mel', evento: 'registrada', chave_tipo: 'CPF', chave: '11144477735', titular_nome: 'Mel Ramos Duarte', titular_doc: '***.444.777-**', detalhe: 'conferida por: banco', em: ha(199) }] : [],
    config: { taxa_modo: 'pct', taxa_pct: 5, taxa_fixo_cents: 200, saque_tarifa_cents: 200, pix_tarifa_cents: 199 },
    saldo_cents: pronto ? 13463 : 0, outros: {},
    sinal: { pagamento_modo: pronto ? 'obrigatorio' : 'nao', sinal_modo: 'pct', sinal_pct: 30, sinal_fixo_cents: null, politica: 'moderada' },
    saques: pronto ? [{ id: 'sq1', salon_id: 's1', salao: 'Studio Mel', valor_cents: 8720, tarifa_cents: 200, liquido_cents: 8520, status: 'pago', chave_tipo: 'CPF', chave: '11144477735', titular_nome: 'Mel Ramos Duarte', chave_banco: 'Banco Exemplo S.A.', solicitado_em: ha(72), resolvido_em: ha(70), nota: null, erro: null, transfer_id: 'tra_demo' }] : [],
    extrato: pronto ? [
      { id: 'e1', status: 'pago', quando: ha(3), valor_cents: 4500, tarifa_pix_cents: 199, taxa_mimo_cents: 225, liquido_cents: 4076, cancelado: false, cliente: 'Juliana Silva', servico: 'Escova modelada', dia: null, hora: null },
      { id: 'e2', status: 'pago', quando: ha(20), valor_cents: 6000, tarifa_pix_cents: 199, taxa_mimo_cents: 300, liquido_cents: 5501, cancelado: true, cliente: 'Carla Mendes', servico: 'Progressiva', dia: null, hora: null },
      { id: 'e3', status: 'pago', quando: ha(28), valor_cents: 4300, tarifa_pix_cents: 199, taxa_mimo_cents: 215, liquido_cents: 3886, cancelado: false, cliente: 'Mariana Souza', servico: 'Corte e hidratação', dia: null, hora: null },
      { id: 'e4', status: 'estornado', quando: ha(50), valor_cents: 3000, tarifa_pix_cents: 199, taxa_mimo_cents: 150, liquido_cents: 2651, cancelado: false, cliente: 'Beatriz Costa', servico: 'Manicure', dia: null, hora: null },
    ] : [],
  }
  // "saque": a dona acabou de pedir o saque do saldo todo (para a Plataforma ter o que enviar)
  if (modo === 'saque') {
    _sinal.saques.unshift({ id: 'sq2', salon_id: 's1', salao: 'Studio Mel', valor_cents: 13463, tarifa_cents: 200, liquido_cents: 13263, status: 'solicitado', chave_tipo: 'CPF', chave: '11144477735', titular_nome: 'Mel Ramos Duarte', chave_banco: 'Banco Exemplo S.A.', solicitado_em: new Date(Date.now() - 4 * 60000).toISOString(), resolvido_em: null, nota: null, erro: null, transfer_id: null })
    _sinal.saldo_cents = 0
  }
  // 5.109: as outras situações do saque no topo: "saque-enviando" (aprovado, o Pix saindo), "saque-pago" (concluído há
  // 10 minutos) e "saque-falhou" (não saiu: o valor voltou ao saldo)
  if (modo === 'saque-enviando' || modo === 'saque-pago' || modo === 'saque-falhou') {
    const min = (m) => new Date(Date.now() - m * 60000).toISOString()
    const st = modo === 'saque-enviando' ? 'aguardando_aprovacao' : modo === 'saque-pago' ? 'pago' : 'recusado'
    _sinal.saques.unshift({ id: 'sq3', salon_id: 's1', salao: 'Studio Mel', valor_cents: 13463, tarifa_cents: 200, liquido_cents: 13263, status: st, chave_tipo: 'CPF', chave: '11144477735', titular_nome: 'Mel Ramos Duarte', chave_banco: 'Banco Exemplo S.A.',
      solicitado_em: min(st === 'aguardando_aprovacao' ? 6 : 22), resolvido_em: st === 'aguardando_aprovacao' ? null : min(10), nota: st === 'recusado' ? 'a chave Pix mudou de titular' : null, erro: null, transfer_id: 'tra_demo2' })
    if (st !== 'recusado') _sinal.saldo_cents = 0
  }
  // "analise": termo aceito, e a chave informada espera a conferência da Plataforma (o banco não mostrou o titular)
  if (modo === 'analise') {
    _sinal.termo_aceito_em = ha(3)
    _sinal.proposta = { tipo: 'EVP', chave: '7d9f0335-8dcc-4054-9bf9-0dbd61d36906', titular_nome: null, titular_doc: null, situacao: 'analise', em: ha(2), declarada_em: ha(2) }
    _sinal.eventos.unshift({ id: 3, salao: 'Studio Mel', evento: 'em_analise', chave_tipo: 'EVP', chave: '7d9f0335-8dcc-4054-9bf9-0dbd61d36906', titular_nome: null, titular_doc: null, detalhe: 'o banco não informou o titular; enviada para a Plataforma', em: ha(2) })
  }
  // "zerada" (5.99.1): a Plataforma retirou a chave; a titular lê o motivo e registra outra
  if (modo === 'zerada') { _sinal.termo_aceito_em = ha(100); _sinal.zerada = { em: ha(1), motivo: 'A chave foi cadastrada errada.' } }
  // "troca": a dona pediu para trocar a chave e a Plataforma ainda não respondeu
  if (modo === 'troca') {
    _sinal.troca = { id: 'tr1', status: 'pedido', motivo: 'Mudei de banco e encerrei a conta antiga.', nota: null, pedido_em: ha(2), resolvido_em: null }
    _sinal.eventos.unshift({ id: 2, salao: 'Studio Mel', evento: 'troca_pedida', chave_tipo: 'CPF', chave: '11144477735', titular_nome: null, titular_doc: null, detalhe: 'Mudei de banco e encerrei a conta antiga.', em: ha(2) })
  }
  return _sinal
}
function sinalEvento(x, evento, c, detalhe) { x.eventos.unshift({ id: Date.now() + Math.random(), salao: 'Studio Mel', evento, chave_tipo: c?.tipo ?? null, chave: c?.chave ?? null, titular_nome: c?.titular_nome ?? null, titular_doc: c?.titular_doc ?? null, banco: c?.banco ?? null, detalhe: detalhe ?? null, em: new Date().toISOString() }) }
function sinalEfetivar(x, por) {
  const p = x.proposta
  sinalEvento(x, 'registrada', p, (x.chave ? `no lugar de ${x.chave.tipo} ${x.chave.chave}; ` : '') + 'conferida por: ' + por)
  x.chave = { tipo: p.tipo, chave: p.chave, titular_nome: p.titular_nome, titular_doc: p.titular_doc, banco: p.banco ?? null, confere: true, conferida_em: new Date().toISOString(), registrada_em: new Date().toISOString() }
  x.proposta = null; x.troca_liberada = false
  if (x.troca?.status === 'liberado') x.troca = null
}
function painelDoSinal() {
  const x = demoSinal()
  globalThis.__demoSinalPropor = (p) => { if (p.situacao === 'recusada') sinalEvento(x, 'recusada', p, 'o titular não tem o CPF/CNPJ do cadastro'); else x.proposta = { ...p, em: new Date().toISOString(), declarada_em: null } }
  if (!x.liberado) return { liberado: false }
  const motivo = !x.chave?.confere ? 'Registre a chave Pix do saque primeiro.' : x.saldo_cents <= x.config.saque_tarifa_cents ? 'O saldo precisa ser maior que a tarifa do saque.' : null
  return { liberado: true, ativo: x.ativo, no_ar: x.no_ar, termo_versao: 'sinal-2026-12b', termo_aceito_em: x.termo_aceito_em, eh_titular: true, pela_plataforma: (() => { try { return localStorage.getItem('mimo-demo-sinal-master') === '1' } catch { return false } })(), documento: '11144477735', documento_tipo: 'CPF', chave: x.chave,
    composicao: (() => { const v = x.saldo_cents > 0 ? x.extrato.filter((m) => m.status === 'pago') : []
      const soma = (c) => v.reduce((t, m) => t + m[c], 0)
      return { usos_cents: (x.usos ?? []).reduce((t2, u) => t2 + u.valor_cents, 0), desde: x.saques.find((q) => q.status === 'pago')?.solicitado_em ?? null, quantos: v.length, bruto_cents: soma('valor_cents'), pix_cents: soma('tarifa_pix_cents'), mimo_cents: soma('taxa_mimo_cents'), liquido_cents: soma('liquido_cents'), sinais: v } })(),
    proposta: x.proposta, troca_liberada: x.troca_liberada, troca: x.troca, chave_zerada: !x.chave && !x.proposta ? (x.zerada ?? null) : null,
    taxa: { modo: x.config.taxa_modo, pct: x.config.taxa_pct, fixo_cents: x.config.taxa_fixo_cents }, saque_tarifa_cents: x.config.saque_tarifa_cents, pix_tarifa_cents: x.config.pix_tarifa_cents,
    saldo_cents: x.saldo_cents, pode_sacar: !motivo, motivo_saque: motivo, sinal: x.sinal, saques: x.saques, usos: x.usos ?? [], extrato: x.extrato }
}
function sinalDaPlataforma() {
  const x = demoSinal()
  return { config: { ...x.config, atualizado_em: null }, saldo_total_cents: x.saldo_cents,
    saloes: [
      { id: 's1', nome: 'Studio Mel', liberado: x.liberado, ativo: x.ativo, termo_aceito_em: x.termo_aceito_em, chave_tipo: x.chave?.tipo ?? null, chave: x.chave?.chave ?? null, chave_confere: Boolean(x.chave?.confere), titular_nome: x.chave?.titular_nome ?? null, chave_banco: x.chave?.banco ?? null, chave_registrada_em: x.chave?.registrada_em ?? null, troca_liberada: x.troca_liberada, documento: x.liberado ? '11144477735' : null,
        analise: x.proposta?.situacao === 'analise' && x.proposta.declarada_em ? { tipo: x.proposta.tipo, chave: x.proposta.chave, declarada_em: x.proposta.declarada_em } : null, no_ar: x.no_ar, saldo_cents: x.saldo_cents, apresentacao: x.liberado ? { vista_em: '2026-12-17T14:10:00-03:00', concluida_em: '2026-12-17T14:12:00-03:00', pessoas: 2, quem: 'Mel Tedesco' } : null },
      { id: 's2', nome: 'Espaço Bela', apresentacao: x.outros.s2 === true ? { vista_em: '2026-12-18T09:30:00-03:00', concluida_em: null, pessoas: 1, quem: 'Paula Reis' } : null, liberado: x.outros.s2 === true, ativo: false, termo_aceito_em: null, chave_tipo: null, chave_confere: false, titular_nome: null, no_ar: false, saldo_cents: 0 },
      { id: 's6', nome: 'Agenda Mel', liberado: x.outros.s6 === true, ativo: false, termo_aceito_em: null, chave_tipo: null, chave_confere: false, titular_nome: null, no_ar: false, saldo_cents: 0 },
    ], saques: x.saques, eventos: x.eventos.slice(0, 40),
    resumo: (() => { const v = x.extrato.filter((m) => m.status === 'pago'); const soma = (c) => v.reduce((t, m) => t + m[c], 0)
      return { sinais: v.length, bruto_cents: soma('valor_cents'), mimo_cents: soma('taxa_mimo_cents'), pix_cents: soma('tarifa_pix_cents'), pix_asaas_cents: v.length * 99, saques_pagos: x.saques.filter((q) => q.status === 'pago').length, saques_tarifa_cents: x.saques.filter((q) => q.status === 'pago').reduce((t2, q) => t2 + q.tarifa_cents, 0), saques_pagos_cents: x.saques.filter((q) => q.status === 'pago').reduce((t, q) => t + q.liquido_cents, 0) } })(),
    trocas: x.troca?.status === 'pedido' ? [{ id: x.troca.id, salon_id: 's1', salao: 'Studio Mel', motivo: x.troca.motivo, status: 'pedido', pedido_em: x.troca.pedido_em, chave_tipo: x.chave?.tipo, chave: x.chave?.chave, titular_nome: x.chave?.titular_nome, chave_registrada_em: x.chave?.registrada_em, pedido_por: 'Mel Tedesco' }] : [] }
}

const clientes = [
  { id: 'c1', full_name: 'Juliana Silva', phone: '(11) 98790-0115', role: 'cliente', accepts_reminders: true, referral_code: 'JULIANA10', nascimento: '1994-08-23', created_at: '2025-01-10', primeiro_acesso_em: '2025-01-10', aceitou_termos_em: '2025-01-10', termos_versao: '2026-09-10' },
  { id: 'c2', full_name: 'Carla Mendes', phone: '(13) 99999-0002', role: 'cliente', accepts_reminders: true, created_at: '2025-02-01' },
  { id: 'c3', full_name: 'Mariana Souza', phone: '(13) 99999-0003', role: 'cliente', accepts_reminders: false, created_at: '2025-03-05' },
  { id: 'c4', full_name: 'Beatriz Costa', phone: '(13) 99999-0004', role: 'cliente', accepts_reminders: true, created_at: '2025-03-20' },
  { id: 'c5', full_name: 'Patrícia Nunes', phone: '(13) 99999-0005', role: 'cliente', accepts_reminders: true, created_at: '2025-06-12' },
  { id: 'p1', full_name: 'Ana Oliveira', phone: '(13) 99871-0002', role: 'profissional', accepts_reminders: true, created_at: '2024-12-01', primeiro_acesso_em: '2024-11-01', aceitou_termos_em: '2024-11-01', termos_versao: '2026-09-10' },
  { id: 'a1', full_name: 'Mel Tedesco', phone: '(13) 99120-3410', role: 'admin', accepts_reminders: true, created_at: '2024-11-01', primeiro_acesso_em: '2024-11-01', aceitou_termos_em: '2024-11-01', termos_versao: '2026-09-10' },
  { id: 'pl1', full_name: 'Bruno Tedesco', phone: '(13) 99871-0000', role: 'plataforma', accepts_reminders: true, created_at: '2024-10-01' },
  // 3.60: a conta que acabou de nascer pelo Google (?demo=google): sem WhatsApp, sem aceite; completar_perfil preenche
  { id: 'g1', full_name: 'Larissa Google', phone: null, avatar_url: FOTO(5), role: 'cliente', accepts_reminders: true, referral_code: 'LARISS10', created_at: mais(0), primeiro_acesso_em: mais(0) + 'T12:00:00', aceitou_termos_em: null, termos_versao: null },
]

const jn = (a, todos) => ({ ...a, services: servicos.find((s) => s.id === a.service_id), professionals: profissionais.find((p) => p.id === a.professional_id), profiles: clientes.find((c) => c.id === a.client_id), appointment_offers: [], origem: a.remarca_de ? (todos.find((o) => o.id === a.remarca_de) ?? null) : null })

const DEMO_FUTUROS = { n: 3 }
const ACESSOS_DEMO = [{ id: 'acp1', papel: 'recepcao', nome: 'Rita Souza', email: 'rita@exemplo.com', telefone: '(13) 99888-1122', ativo: true, token: null, criado_em: '2026-11-10T12:00:00Z' }]
const agendamentos = [
  { id: 'ap1', client_id: 'c1', professional_id: 'pr1', service_id: 'sv2', salon_id: SALAO, date: mais(2), start_time: '14:00:00', end_time: '15:30:00', status: 'pendente', price_cents: 8500, created_at: mais(0) },
  { id: 'ap2', client_id: 'c1', professional_id: 'pr2', service_id: 'sv7', salon_id: SALAO, date: mais(9), start_time: '10:30:00', end_time: '11:15:00', status: 'confirmado', price_cents: 6000, pago_cents: 3000, created_at: mais(-1), visita_id: 'v1' },
  { id: 'ap3', client_id: 'c1', professional_id: 'pr1', service_id: 'sv1', salon_id: SALAO, date: mais(-12), start_time: '09:00:00', end_time: '10:45:00', status: 'concluido', price_cents: 11000, service_name: 'Manicure + Esmaltação em gel', created_at: mais(-14) },
  { id: 'ap4', client_id: 'c1', professional_id: 'pr3', service_id: 'sv4', salon_id: SALAO, date: mais(-30), start_time: '16:00:00', end_time: '17:00:00', status: 'concluido', price_cents: 6500, created_at: mais(-33) },
  // cancelado pelo salão com sinal devolvido (095): aparece no histórico com o comprovante da devolução
  { id: 'apdev', client_id: 'c1', professional_id: 'pr2', service_id: 'sv7', salon_id: SALAO, date: mais(4), start_time: '15:00:00', end_time: '15:45:00', status: 'cancelado', cancelado_por: 'salao', cancelado_em: mais(-1) + 'T18:20:00', price_cents: 6000, pago_cents: 3000, created_at: mais(-3) },
  // 4.0: a semana da Agenda com a equipe toda (cada uma na sua cor)
  { id: 'aps1', client_id: 'c3', professional_id: 'pr2', service_id: 'sv7', salon_id: SALAO, date: mais(-2), start_time: '10:00:00', end_time: '10:45:00', status: 'concluido', price_cents: 6000, created_at: mais(-6) },
  { id: 'aps2', client_id: 'c4', professional_id: 'pr3', service_id: 'sv4', salon_id: SALAO, date: mais(-1), start_time: '14:00:00', end_time: '15:00:00', status: 'concluido', price_cents: 6500, baixa_por: 'salao', created_at: mais(-5) },
  { id: 'aps3', client_id: 'c2', professional_id: 'pr4', service_id: 'sv1', salon_id: SALAO, date: mais(-1), start_time: '09:30:00', end_time: '10:15:00', status: 'faltou', price_cents: 3500, created_at: mais(-5) },
  { id: 'aps4', client_id: 'c5', professional_id: 'pr2', service_id: 'sv3', salon_id: SALAO, date: mais(1), start_time: '15:30:00', end_time: '16:30:00', status: 'confirmado', price_cents: 12000, created_at: mais(-2) },
  { id: 'aps5', client_id: 'c3', professional_id: 'pr5', service_id: 'sv7', salon_id: SALAO, date: mais(1), start_time: '13:00:00', end_time: '13:45:00', status: 'confirmado', price_cents: 6000, created_at: mais(-2) },
  { id: 'aps6', client_id: 'c4', professional_id: 'pr3', service_id: 'sv4', salon_id: SALAO, date: mais(1), start_time: '10:00:00', end_time: '11:00:00', status: 'confirmado', price_cents: 6500, created_at: mais(-3) },
  { id: 'aps7', client_id: 'c2', professional_id: 'pr4', service_id: 'sv1', salon_id: SALAO, date: mais(2), start_time: '11:00:00', end_time: '11:45:00', status: 'confirmado', price_cents: 3500, created_at: mais(-1) },
  { id: 'aps8', client_id: 'c5', professional_id: 'pr2', service_id: 'sv7', salon_id: SALAO, date: mais(0), start_time: '10:30:00', end_time: '11:15:00', status: 'confirmado', price_cents: 6000, created_at: mais(-3) },
  { id: 'aps9', client_id: 'c3', professional_id: 'pr3', service_id: 'sv4', salon_id: SALAO, date: mais(0), start_time: '14:00:00', end_time: '15:00:00', status: 'confirmado', price_cents: 6500, created_at: mais(-3) },
  { id: 'ap5', client_id: 'c2', professional_id: 'pr1', service_id: 'sv1', salon_id: SALAO, date: mais(0), start_time: '09:00:00', end_time: '09:45:00', status: 'confirmado', price_cents: 3500, created_at: mais(-2) },
  { id: 'ap6', client_id: 'c3', professional_id: 'pr1', service_id: 'sv5', salon_id: SALAO, date: mais(0), start_time: '10:30:00', end_time: '11:30:00', status: 'confirmado', price_cents: 7500, created_at: mais(-2) },
  { id: 'ap7', client_id: 'c4', professional_id: 'pr1', service_id: 'sv2', salon_id: SALAO, date: mais(0), start_time: '14:00:00', end_time: '15:30:00', status: 'pendente', price_cents: 8500, created_at: mais(0) },
  { id: 'ap8', client_id: 'c2', professional_id: 'pr1', service_id: 'sv4', salon_id: SALAO, date: mais(0), start_time: '16:30:00', end_time: '17:30:00', status: 'confirmado', price_cents: 6500, created_at: mais(-1) },
  // pedido de troca aberto: a cliente quer mudar o ap2 para outro dia
  { id: 'ap9', client_id: 'c1', professional_id: 'pr2', service_id: 'sv7', salon_id: SALAO, date: mais(11), start_time: '15:00:00', end_time: '15:45:00', status: 'pendente', price_cents: 6000, created_at: mais(0), remarca_de: 'ap2' },
].concat(
  Array.from({ length: 16 }, (_, i) => ({
    id: 'h' + i, client_id: ['c2', 'c3', 'c4', 'c1'][i % 4], professional_id: 'pr1', service_id: ['sv1', 'sv2', 'sv5', 'sv4'][i % 4],
    salon_id: SALAO, date: diaDoMes(i), start_time: ['09:00:00', '10:30:00', '14:00:00', '16:00:00'][i % 4],
    end_time: '11:00:00', status: i === 5 ? 'faltou' : 'concluido', price_cents: [3500, 8500, 7500, 6500][i % 4], created_at: mais(-(i * 2 + 3)),
  })),
).map((a, _i, todos) => jn(a, todos))

// 3.90: a profissional da equipe vê recado do salão e o que mudou na agenda dela
const AVISOS_PRO = [
  { id: 'np1', user_id: UID, kind: 'recado', title: 'Studio Mel: Reunião de equipe no sábado', body: 'Oi, gente! Sábado às 8h30, antes de abrir, vamos alinhar a agenda de dezembro e as folgas de fim de ano. Café por nossa conta ☕', data: { remetente: 'Studio Mel' }, created_at: new Date(Date.now() - 40 * 60e3).toISOString(), read_at: null },
  { id: 'np2', user_id: UID, kind: 'novo_agendamento', title: 'Horário novo na sua agenda', body: 'Juliana Silva · Esmaltação em gel · amanhã às 10:30', action_url: '/pro/agenda', created_at: new Date(Date.now() - 3 * 3600e3).toISOString(), read_at: null },
  { id: 'np3', user_id: UID, kind: 'agendamento_cancelado', title: 'Horário cancelado', body: 'Carla Mendes cancelou a manicure de sexta às 14:00.', action_url: '/pro/agenda', created_at: new Date(Date.now() - 26 * 3600e3).toISOString(), read_at: new Date().toISOString() },
  { id: 'np4', user_id: UID, kind: 'recado', title: 'Studio Mel: Produtos novos chegaram', body: 'Chegou a linha nova de esmaltes em gel. Está no armário da sala 2.', data: { remetente: 'Studio Mel' }, created_at: new Date(Date.now() - 3 * 86400e3).toISOString(), read_at: new Date().toISOString() },
]
try { if (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-sinal-pedido') === '1') { const h = agendamentos.find((x) => x.id === 'ap1'); if (h) h.sinal_pedido_em = new Date(Date.now() - 3600e3).toISOString() } } catch { /* sem armazenamento */ }
function demoPolitica() { try { return localStorage.getItem('mimo-demo-politica') || null } catch { return null } }
// 5.128.0: as clientes da Plataforma no demo: as contas de sempre e fichas sem conta (tudo fictício)
function demoClientesPlat() {
  const contas = clientes.filter((c) => c.role === 'cliente').map((c, i) => ({
    tipo: 'conta', id: c.id, nome: c.full_name, telefone: c.phone, email: c.full_name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '') + '@exemplo.com', desde: c.created_at, de_teste: false,
    saloes: ['Studio Mel, Espaço Bela', 'Studio Mel', 'Studio Mel', 'Espaço Bela', null][i] ?? null, salao_ids: [['s1', 's2'], ['s1'], ['s1'], ['s2'], []][i] ?? [],
    app_loja: [['android'], [], [], ['ios'], []][i] ?? [], app_web: [[], ['ios'], [], [], []][i] ?? [],
    logada: [true, true, false, true, false][i] ?? false, aparelhos: [2, 1, 0, 1, 0][i] ?? 0, vista_em: [0.1, 30, null, 5, null][i] != null ? new Date(Date.now() - [0.1, 30, null, 5, null][i] * 3600e3).toISOString() : null, ultimo_login: [2, 9, 41, 6, null][i] != null ? new Date(Date.now() - [2, 9, 41, 6, null][i] * 86400e3).toISOString() : null,
    atendimentos: [14, 6, 3, 9, 0][i] ?? 0, faltas: [0, 1, 2, 0, 0][i] ?? 0, ultimo: [mais(-12), mais(-20), mais(-64), mais(-8), null][i] ?? null, proximo: [mais(6), null, null, mais(2), null][i] ?? null,
  }))
  const fichas = [
    ['f1', 'Dona Lourdes Pereira', '(13) 98888-1234', 's1', 'Studio Mel', -210, 22, 0, -9, 5],
    ['f2', 'Rosângela Martins', '(13) 98888-2040', 's1', 'Studio Mel', -95, 7, 1, -30, null],
    ['f3', 'Tatiane Rocha', '(13) 98888-3155', 's2', 'Espaço Bela', -60, 4, 0, -15, 12],
    ['f4', 'Dona Cida', null, 's3', 'Léa Solo', -40, 2, 0, -22, null],
    ['f5', 'Simone Andrade', '(13) 98888-5521', 's3', 'Léa Solo', -18, 1, 0, -18, 3],
    ['f6', 'Vanessa Lima', '(13) 98888-6610', 's4', 'Nail da Vi', -7, 0, 0, null, 1],
  ].map(([id, nome, telefone, sid, salao, d, at, fa, ult, prox]) => ({ tipo: 'ficha', id, nome, telefone, email: null, desde: mais(d), de_teste: false, app_loja: [], app_web: [], logada: false, aparelhos: 0, vista_em: null, ultimo_login: null, saloes: salao, salao_ids: [sid], atendimentos: at, faltas: fa, ultimo: ult == null ? null : mais(ult), proximo: prox == null ? null : mais(prox) }))
  return [...fichas.slice(4), ...contas.slice(3), ...fichas.slice(0, 4), ...contas.slice(0, 3)]
}
// 5.129.0: as avaliações da cliente no demo (só quem tem conta avalia)
const DEMO_NOTAS = { c1: [5, 5, 4, 5, 2, 5], c2: [4, 3], c3: [2, 1], c4: [5, 5, 5] }
const DEMO_COMENTARIOS = { 5: ['Amei! A Ana é um amor e a unha durou mais de três semanas.', null, 'Atendimento impecável, saí me sentindo outra.'], 4: ['Gostei bastante, só atrasou uns minutinhos.'], 3: ['Ficou bom, mas esperava um pouco mais de capricho no acabamento.'], 2: ['Fiquei esperando 40 minutos e ninguém avisou do atraso.'], 1: ['Cancelaram em cima da hora e não remarcaram.'] }
function demoAvaliacoesPlat(c, concluidos) {
  const notas = c.tipo === 'conta' ? DEMO_NOTAS[c.id] ?? [] : []
  const avaliacoes = notas.slice(0, concluidos.length).map((nota, i) => { const a = concluidos[i]; const op = DEMO_COMENTARIOS[nota]; return { id: 'av' + i, quando: new Date(new Date(a.data + 'T12:00').getTime() + 86400e3).toISOString(), nota, comentario: op[i % op.length], salao_id: a.salao_id, salao: a.salao, profissional: a.profissional, servico: a.servico, atendimento: a.data } })
  const por = {}; avaliacoes.forEach((a) => { por[a.nota] = (por[a.nota] ?? 0) + 1 })
  return { avaliacoes, avaliacoes_total: avaliacoes.length, nota_media: avaliacoes.length ? Math.round((avaliacoes.reduce((t, a) => t + a.nota, 0) / avaliacoes.length) * 10) / 10 : null, avaliacoes_por_nota: por, avaliacoes_a_fazer: c.id === 'c1' ? 2 : c.id === 'c5' ? 0 : c.tipo === 'conta' ? 1 : 0 }
}
export const demoAnunciosDoBot = () => demoAnuncios
const TRAVAS_DEMO = { agora: {}, historico: [] }
// 5.133.0: os anúncios do guia no demo (marcas inventadas); o que a equipe cadastra vale enquanto a página está aberta
const demoAnuncios = [
  { id: 'an1', anunciante: 'Esmaltes Aurora', titulo: 'Coleção Verão 2027: 12 cores que duram 3 semanas', texto: 'Linha profissional em gel, com frete grátis para salões da Baixada Santista.', imagem: '/imagens/lifestyle-1400.webp', link: 'https://exemplo.com/aurora', botao: 'Ver a coleção', cidades: null, categorias: null, posicoes: ['lista', 'salao'], inicio: mais(-12), fim: mais(18), ativo: true, criado_em: mais(-12), vistas: 1840, cliques: 96, vistas_7: 620, cliques_7: 31, avisos: 412, cliques_aviso: 38, cliques_tira: 21 },
  { id: 'an2', anunciante: 'Curso Mãos de Ouro', titulo: 'Formação em alongamento de unhas, turma de fevereiro', texto: 'Aulas aos sábados em Mongaguá. Certificado e kit inicial.', imagem: '/imagens/equipe-1400.webp', link: 'https://wa.me/5513988881234?text=Quero%20saber%20do%20curso%20de%20alongamento', bot_ligado: true, bot_frase: 'Quero saber do curso de alongamento', bot_contexto: 'Formação em alongamento de unhas (fibra e gel). Turma de fevereiro, aos sábados, das 9h às 16h, em Mongaguá. Valor: R$ 690,00 em até 6x. Inclui certificado e kit inicial. Vagas limitadas a 8 alunas. Para reservar a vaga, chame a equipe.', conversas: 1, botao: 'Garantir vaga', cidades: ['mongagua'], categorias: ['unhas'], posicoes: ['lista'], inicio: mais(9), fim: mais(40), ativo: true, criado_em: mais(-2), vistas: 0, cliques: 0, vistas_7: 0, cliques_7: 0 },
  { id: 'an3', anunciante: 'Distribuidora Bela Praia', titulo: 'Tudo para o seu salão, com entrega no mesmo dia', texto: null, imagem: null, link: 'https://exemplo.com/bela-praia', botao: 'Saiba mais', cidades: null, categorias: ['cabelo'], posicoes: ['salao'], inicio: mais(-60), fim: mais(-5), ativo: true, criado_em: mais(-60), vistas: 5210, cliques: 143, vistas_7: 0, cliques_7: 0 },
]
const demoSituacaoAnuncio = (a) => (!a.ativo ? 'pausado' : a.inicio > mais(0) ? 'agendado' : a.fim && a.fim < mais(0) ? 'encerrado' : 'no_ar')
// 5.130.0: o que a equipe mexe na ficha no demo vale enquanto a página está aberta (nada é gravado)
const demoMexidas = { avisos: {}, nomes: {}, fones: {}, juntadas: {}, reenviadas: {}, registro: [] }
const demoAnota = (acao, id, detalhe = null) => { demoMexidas.registro.unshift({ id: 'r' + demoMexidas.registro.length, em: new Date().toISOString(), acao, por: 'Bruno Tedesco', detalhe, alvo: id }) }
function demoExtrasPlat(c, agendamentos, quando) {
  const conta = c.tipo === 'conta', feitos = agendamentos.filter((a) => a.status === 'concluido'), fut = agendamentos.find((a) => a.futuro)
  const pix = !conta || c.id === 'c5' ? [] : [
    ...(fut ? [{ id: 'px0', criado_em: quando(-1, 3), valor_cents: 2250, total_cents: 7500, status: 'pago', pago_em: quando(-1, 2.9), salao: fut.salao, salao_id: fut.salao_id, atendimento: fut.data, hora: fut.hora, servico: fut.servico }] : []),
    ...(feitos[1] ? [{ id: 'px1', criado_em: quando(-34, 2), valor_cents: 2700, total_cents: 9000, status: 'pago', pago_em: quando(-34, 1.8), salao: feitos[1].salao, salao_id: feitos[1].salao_id, atendimento: feitos[1].data, hora: feitos[1].hora, servico: feitos[1].servico }] : []),
    ...(c.id === 'c1' ? [{ id: 'px2', criado_em: quando(-98, 4), valor_cents: 2400, total_cents: 8000, status: 'estornado', pago_em: quando(-98, 3.9), estorno_cents: 2400, estornado_em: quando(-96, 1), motivo_estorno: 'o salão cancelou o horário', salao: 'Studio Mel', salao_id: 's1', atendimento: mais(-95), hora: '14:30', servico: 'Corte feminino' }] : []),
    ...(c.id === 'c3' ? [{ id: 'px3', criado_em: quando(-2, 5), valor_cents: 1800, total_cents: 6000, status: 'estorno_pendente', pago_em: quando(-2, 4.9), salao: 'Studio Mel', salao_id: 's1', atendimento: mais(1), hora: '16:00', servico: 'Escova' }] : []),
  ]
  const recebidas = !c.telefone || !agendamentos.length ? [] : [
    { id: 'in1', quando: quando(-10, 19.4), texto: 'Oi! Consigo chegar uns 10 minutinhos atrasada amanhã?', via: 'ia', salao: agendamentos[0].salao },
    { id: 'in2', quando: quando(-9, 0.5), texto: 'Amei, obrigada! 😍', via: 'regra', salao: agendamentos[0].salao },
    ...(c.id === 'c3' ? [{ id: 'in3', quando: quando(-1, 6), texto: 'Por favor parem de me mandar mensagem, não quero mais receber.', via: 'regra', salao: 'Studio Mel' }] : []),
  ]
  const retornos = feitos.length < 2 ? [] : [
    { id: 'rt2', quando: quando(-31, 5), tipo: 'auto', com_horario: false, salao: feitos[0].salao, servico: 'Esmaltação em gel' },
    ...(conta ? [{ id: 'rt1', quando: quando(-29, 2), tipo: 'marcou', com_horario: true, salao: feitos[0].salao, servico: 'Esmaltação em gel' }] : []),
  ]
  const fila = c.id === 'c1' ? [{ id: 'fl1', criada_em: quando(-3, 1), status: 'aguardando', de: mais(2), ate: mais(9), das: '09:00', as_: '12:00', profissional: 'Ana Oliveira', salao: 'Studio Mel', servico: 'Alongamento em gel' }]
    : c.id === 'c4' ? [{ id: 'fl2', criada_em: quando(-40, 1), status: 'convertida', de: mais(-38), ate: mais(-33), das: '14:00', as_: '18:00', profissional: 'Carla Mendes', salao: 'Espaço Bela', servico: 'Escova' }] : []
  const acessos = [...demoMexidas.registro.filter((r) => r.alvo === c.id),
    { id: 'ac1', em: quando(0, 0.2), acao: 'abriu', por: 'Bruno Tedesco', detalhe: null },
    ...(c.id === 'c1' ? [{ id: 'ac2', em: quando(-6, 3), acao: 'corrigiu', por: 'Larissa Prado', detalhe: { antes: { nome: 'Juliana S.', telefone: '(11) 98790-0115' } } }, { id: 'ac3', em: quando(-6, 3.1), acao: 'abriu', por: 'Larissa Prado', detalhe: null }] : []),
  ]
  return { pagamentos: pix, pagamentos_resumo: { pago_cents: pix.filter((p) => p.pago_em).reduce((t, p) => t + p.valor_cents, 0), estornado_cents: pix.reduce((t, p) => t + (p.estornado_em ? p.estorno_cents : 0), 0), aguardando: 0, estorno_pendente: pix.filter((p) => p.status === 'estorno_pendente').length, total: pix.length },
    recebidas, recebidas_total: recebidas.length, retornos, fila, acessos }
}
function demoFichaPlat(tipo, id) {
  const base = demoClientesPlat().find((x) => x.tipo === tipo && x.id === id)
  if (!base) return null
  const c = { ...base, nome: demoMexidas.nomes[id] ?? base.nome, telefone: id in demoMexidas.fones ? demoMexidas.fones[id] : base.telefone }
  const conta = tipo === 'conta', casa = (i) => (conta && i % 3 === 2 && c.salao_ids[1] ? ['s2', 'Espaço Bela'] : [c.salao_ids[0] ?? 's1', (c.saloes || 'Studio Mel').split(', ')[0]])
  const svc = ['Esmaltação em gel', 'Manicure + Pedicure', 'Escova', 'Design de sobrancelhas', 'Corte feminino'], prof = ['Ana Oliveira', 'Camila Rocha', 'Carla Mendes']
  const n = Math.min(c.atendimentos + c.faltas + 1, 9)
  const passados = Array.from({ length: n }, (_, i) => { const [sid, sn] = casa(i); return {
    id: 'ap' + i, data: mais(-(9 + i * 21)), hora: ['09:00', '14:30', '16:00'][i % 3], fim: ['10:00', '15:30', '17:00'][i % 3], futuro: false, salao_id: sid, salao: sn, servico: svc[i % svc.length], profissional: prof[i % 3],
    status: i === 2 && c.faltas ? 'faltou' : i === 4 ? 'cancelado' : 'concluido', preco_cents: [7500, 9000, 6000, 4500, 8000][i % 5], cancelado_por: i === 4 ? 'cliente' : null, motivo: i === 4 ? 'Imprevisto no trabalho' : null, remarcado: false } })
  const futuros = c.proximo ? [{ id: 'af1', data: c.proximo, hora: '10:30', fim: '11:30', futuro: true, salao_id: casa(0)[0], salao: casa(0)[1], servico: svc[0], profissional: prof[0], status: 'confirmado', preco_cents: 7500, remarcado: false }] : []
  const agendamentos = [...futuros, ...(c.atendimentos || c.faltas ? passados : [])].map((a) => ({ ...a, marcado_em: new Date(new Date(a.data + 'T15:20').getTime() - 6 * 86400e3).toISOString() }))
  const quando = (d, h) => new Date(Date.now() + d * 86400e3 - h * 3600e3).toISOString()
  const mensagens = !c.telefone ? [] : [
    ...(c.proximo ? [{ id: 'm1', quando: quando(-1, 2), tipo: 'agendamento_confirmado', status: 'lido', erro: null, salao: casa(0)[1], corpo: `Oi, ${c.nome.split(' ')[0]}! Seu horário está confirmado ✅\n\n${svc[0]} com ${prof[0]}\n${new Date(c.proximo + 'T12:00').toLocaleDateString('pt-BR')} às 10:30\n\nAté lá! 💖` }] : []),
    ...(agendamentos.length > 1 ? [
      { id: 'm2', quando: quando(-10, 20), tipo: 'lembrete_agendamento', status: c.id === 'f2' ? 'falhou' : 'entregue', erro: c.id === 'f2' ? 'O número não tem WhatsApp' : null, salao: casa(0)[1], corpo: `Oi, ${c.nome.split(' ')[0]}! Passando para lembrar do seu horário amanhã às 09:00 🕘\n\nSe não puder vir, avise a gente.` },
      { id: 'm3', quando: quando(-9, 1), tipo: 'pos_atendimento', status: 'enviado', erro: null, salao: casa(0)[1], corpo: 'Obrigada pela visita! 💖 Conta pra gente como foi o atendimento?' },
      { id: 'm4', quando: quando(-31, 5), tipo: 'convite_retorno', status: 'lido', erro: null, salao: casa(1)[1], corpo: `Oi, ${c.nome.split(' ')[0]}! Já faz um tempinho da sua esmaltação. Quer marcar o retorno?` },
    ] : []),
  ]
  const ok = agendamentos.filter((a) => a.status === 'concluido')
  const cadastro = conta
    ? { tipo: 'conta', id, nome: c.nome, papel: 'cliente', telefone: c.telefone, telefone_verificado: id !== 'c3', email: c.email, nascimento: id === 'c1' ? '1994-08-23' : null, desde: c.desde, primeiro_acesso: c.desde, ultimo_acesso: c.ultimo_login, logada: c.logada, aparelhos: c.aparelhos, vista_em: c.vista_em, cpf_informado: id === 'c1', de_teste: false, termos_em: c.desde, termos_versao: '2026-09-10', aceita_lembretes: demoMexidas.avisos[id]?.lembretes ?? id !== 'c3', aceita_email: demoMexidas.avisos[id]?.emails ?? true, aceita_ofertas: demoMexidas.avisos[id]?.ofertas ?? (id === 'c1' || id === 'c4'), app: c.app_web, app_loja: c.app_loja.map((p) => ({ plataforma: p, aparelho: p === 'android' ? 'Samsung SM-A546E, Android 14' : 'iPhone 13, iOS 18', visto: quando(-2, 3) })) }
    : { tipo: 'ficha', id, nome: c.nome, telefone: c.telefone, sem_whatsapp: demoMexidas.avisos[id]?.whatsapp === false || !c.telefone, email: null, nascimento: id === 'f1' ? '1961-03-14' : null, cidade: 'Santos / SP', desde: c.desde, salao_id: c.salao_ids[0], salao: c.saloes, cadastrada_por: 'Mel Tedesco' }
  return {
    cadastro,
    resumo: { concluidos: c.atendimentos, faltas: c.faltas, cancelados: agendamentos.filter((a) => a.status === 'cancelado').length, proximos: futuros.length, primeiro: ok.length ? ok[ok.length - 1].data : null, ultimo: c.ultimo, gasto_cents: c.atendimentos * 7200 },
    saloes: c.salao_ids.map((sid, i) => ({ salao_id: sid, nome: (c.saloes || '').split(', ')[i], como: conta ? ['link', 'qr'][i] : null, vinculo_em: conta ? mais(-(300 - i * 120)) : null, saiu_em: null, ficha_id: conta ? (id === 'c4' && demoMexidas.juntadas.f3 ? 'f3' : null) : id, atendimentos: i ? Math.floor(c.atendimentos / 3) : c.atendimentos - Math.floor((c.salao_ids[1] ? c.atendimentos : 0) / 3), ultimo: c.ultimo, proximo: i ? null : c.proximo })),
    agendamentos_total: Math.max(agendamentos.length, c.atendimentos + c.faltas + futuros.length), agendamentos,
    mensagens_total: mensagens.length, mensagens: mensagens.map((m) => (demoMexidas.reenviadas[id + m.id] ? { ...m, status: 'na_fila', erro: null } : m)).sort((x, y) => (x.quando < y.quando ? 1 : -1)),
    mesmo_telefone: demoMexidas.juntadas.f3 ? [] : id === 'f3' ? [{ tipo: 'conta', id: 'c4', nome: 'Beatriz Costa', salao: null }] : id === 'c4' ? [{ tipo: 'ficha', id: 'f3', nome: 'Tatiane Rocha', salao: 'Espaço Bela' }] : [],
    ...demoAvaliacoesPlat(c, ok),
    ...demoExtrasPlat(c, agendamentos, quando),
  }
}
function demoSoSalao() { try { return localStorage.getItem('mimo-demo-so-salao') === '1' } catch { return false } }
function demoQuedas() {
  let modo = ''
  try { modo = localStorage.getItem('mimo-demo-quedas') || '' } catch { /* sem armazenamento */ }
  const ligado = globalThis.__demoQuedasLigado ?? true
  const ha = (min) => new Date(Date.now() - min * 60e3).toISOString()
  const fora = modo === 'vazio' ? [] : [
    { salon_id: 's1', salao: 'Studio Bela', fora_desde: ha(18), motivo: null, avisos: ligado ? 1 : 0, avisado_em: ha(4), tem_telefone: true, aceita: true, whatsapp: ligado ? 'enviado' : null },
    { salon_id: 's2', salao: 'Espaço Jasmim', fora_desde: ha(11), motivo: '401', avisos: 0, avisado_em: null, tem_telefone: true, aceita: true, whatsapp: null },
    { salon_id: 's3', salao: 'Ateliê das Unhas', fora_desde: ha(26 * 60), motivo: null, avisos: ligado ? 2 : 0, avisado_em: ha(110), tem_telefone: true, aceita: true, whatsapp: ligado ? 'enviado' : null },
    { salon_id: 's4', salao: 'Salão Flor de Lis', fora_desde: ha(55), motivo: null, avisos: ligado ? 1 : 0, avisado_em: ha(42), tem_telefone: false, aceita: true, whatsapp: null },
    { salon_id: 's5', salao: 'Casa Aurora Beleza', fora_desde: null, motivo: null, avisos: 0, avisado_em: null, tem_telefone: true, aceita: true, whatsapp: null },
  ]
  // 5.124.0: o aviso à mão. Quem já estava fora pode ser avisado; depois de avisado, fica "na fila"
  const avisados = globalThis.__demoQuedasAvisados ?? new Set()
  for (const f of fora) {
    if (avisados.has(f.salon_id)) Object.assign(f, { avisos: Math.max(1, f.avisos), avisado_em: ha(0), whatsapp: 'na_fila', pode_avisar: false })
    else f.pode_avisar = !f.fora_desde || (f.salon_id === 's3' && modo === 'de-novo')
  }
  return { avisar: ligado, atualizado_em: null, relogio_em: ha(3), segurado: modo === 'massa', acompanhados: 23, enviados_7d: ligado ? 6 : 0, fora }
}

const avisos = PAPEL === 'profissional' ? AVISOS_PRO : [
  ...((typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-whats-caiu') === '1') ? [{ id: 'n0', user_id: UID, kind: 'whats_desconectado', title: 'O WhatsApp do salão desconectou', body: 'O WhatsApp de Studio Bela está desconectado da MIMO desde as 14:32. Os lembretes das clientes não saem pelo seu número e a assistente não responde. Toque para reconectar: leva 1 minuto.', action_url: '/admin/whatsapp', created_at: new Date(Date.now() - 4 * 60e3).toISOString(), read_at: null }] : []),
  { id: 'n1', user_id: UID, kind: 'agendamento_confirmado', title: 'Agendamento confirmado', body: 'Corte feminino · ' + mais(9) + ' às 10:30', created_at: new Date(Date.now() - 3600e3).toISOString(), read_at: null },
  { id: 'n2', user_id: UID, kind: 'lembrete_agendamento', title: 'Lembrete', body: 'Seu horário é amanhã às 14:00.', created_at: new Date(Date.now() - 86400e3).toISOString(), read_at: null },
  { id: 'n3', user_id: UID, kind: 'vaga_disponivel', title: 'Abriu uma vaga', body: 'Ana Oliveira tem horário livre dia ' + mais(1) + ' às 15:00.', created_at: new Date(Date.now() - 2 * 86400e3).toISOString(), read_at: new Date().toISOString() },
  { id: 'n4', user_id: UID, kind: 'indicacao_creditada', title: 'Novidade', body: 'Indique amigas e ganhe créditos.', created_at: new Date(Date.now() - 4 * 86400e3).toISOString(), read_at: new Date().toISOString() },
]

const fila = [
  { id: 'w1', client_id: 'c1', professional_id: 'pr1', service_id: 'sv5', date_from: mais(0), date_to: mais(7), window_start: '15:00:00', window_end: '18:00:00', status: 'aguardando', created_at: mais(-1), services: servicos[4], professionals: profissionais[0] },
]

const avaliacoes = [
  { nota: 5, comentario: 'Atendimento impecável, saí renovada!', quem: 'Carla', quando: mais(-3) },
  { nota: 5, comentario: 'Super atenciosa e caprichosa.', quem: 'Mariana', quando: mais(-9) },
  { nota: 4, comentario: 'Ficou lindo, só atrasou um pouquinho.', quem: 'Beatriz', quando: mais(-20) },
]

const PROMO_IMG = (a, b, txt) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="600"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="1200" height="600" fill="url(#g)"/><circle cx="980" cy="120" r="160" fill="rgba(255,255,255,0.18)"/><circle cx="200" cy="520" r="220" fill="rgba(255,255,255,0.12)"/><text x="80" y="330" font-family="Poppins, Arial" font-size="96" font-weight="700" fill="rgba(255,255,255,0.32)">${txt}</text></svg>`)
const promocoes = [
  { id: 'pm1', salon_id: SALAO, professional_id: 'pr1', service_id: 'sv5', titulo: 'Esmaltação em gel com 20% off', texto: 'Só esta semana, com a Ana', imagem_url: PROMO_IMG('#FF2D7A', '#AA4CFF', '-20%'), inicio: mais(-2), fim: mais(5), ativa: true, desconto_pct: 20, vistas: 128, cliques: 23, created_at: mais(-2) },
  { id: 'pm2', salon_id: SALAO, professional_id: null, service_id: 'sv8', titulo: 'Semana da sobrancelha', texto: 'Design por R$ 39 no Studio Mel', imagem_url: PROMO_IMG('#AA4CFF', '#FF7BAA', 'R$ 39'), inicio: mais(-1), fim: null, ativa: true, vistas: 310, cliques: 41, created_at: mais(-1) },
  { id: 'pm3', salon_id: null, professional_id: null, service_id: null, titulo: 'Indique uma amiga e ganhe', texto: 'Crédito na próxima visita', imagem_url: PROMO_IMG('#1F2026', '#FF2D7A', 'MIMO'), inicio: mais(-10), fim: null, ativa: true, vistas: 2040, cliques: 96, created_at: mais(-10) },
  { id: 'pm5', salon_id: SALAO, professional_id: 'pr2', service_id: 'sv6', titulo: 'Corte + escova com 15% off', texto: 'Terças e quartas', imagem_url: PROMO_IMG('#AA4CFF', '#1F2026', '-15%'), inicio: mais(0), fim: mais(20), ativa: true, desconto_pct: 15, aprovacao: 'pendente', vistas: 0, cliques: 0, created_at: mais(0) },
  { id: 'pm4', salon_id: SALAO, professional_id: null, service_id: null, titulo: 'Dia das Mães', texto: 'Encerrada', imagem_url: PROMO_IMG('#FF7BAA', '#FFC2D8', '❤'), inicio: mais(-40), fim: mais(-20), ativa: true, vistas: 900, cliques: 120, created_at: mais(-40) },
]
// só pra demonstrar: ?demo com localStorage mimo-demo-passo=4 abre o cadastro nesse passo; mimo-demo-vazio=1 mostra o painel antes de serviços e equipe
const DEMO_PASSO = (typeof localStorage !== 'undefined' && Number(localStorage.getItem('mimo-demo-passo'))) || null
const DEMO_VAZIO = typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-vazio') === '1'
let DEMO_DONA_ATENDE = false   // a dona que também atende (2.99), só enquanto a página vive
// mimo-demo-sem-equipe=1 (3.86): o salão começa sem ninguém na equipe (para ver a configuração destravar quando a dona cria a agenda dela)
// mimo-demo-configurado=1 (4.19): o salão já terminou a configuração (a Home do dia a dia, sem os primeiros passos em cima)
const DEMO_CONFIGURADO = typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-configurado') === '1'
const DEMO_SEM_EQUIPE = typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-sem-equipe') === '1'
// mimo-demo-acesso = teste | leitura | bloqueado | ativa (126); mimo-demo-metodo = cartao | pix_automatico | pix (128)
const DEMO_METODO = (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-metodo')) || null
// mimo-demo-ativar=1: o salão ainda não foi ativado (mostra o cartão de ativar)
const DEMO_ATIVADO = !(typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-ativar') === '1')
const DEMO_ACESSO = (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-acesso')) || 'teste'
// o endereço próprio do salão (2.80): ?demo=admin + localStorage mimo-demo-endereco=studiomel
// 5.115: ?mimo-demo-sem-capa=1 no localStorage mostra o salão sem foto de capa (a capa desenhada com o nome)
const DEMO_SEM_CAPA = typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-sem-capa') === '1'
const DEMO_ENDERECO = (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-endereco')) || null
const diasDepois = (n) => new Date(Date.now() + n * 86400000).toISOString()
// 3.94.1: localStorage mimo-demo-agendas muda o tamanho da equipe (padrão 5: R$ 49,90 + 2 × R$ 9,90 = R$ 69,70)
const agendasDemo = () => Math.max(1, Number((typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-agendas')) || 5))
const valorDemo = () => 4990 + Math.max(0, Math.min(agendasDemo(), 10) - 3) * 990
const mensalidadeDemo = () => ({ agendas: agendasDemo(), plano: 'pro', valor_cents: valorDemo(), desconto_cents: DEMO_METODO === 'pix_automatico' ? Math.round(valorDemo() / 10) : 0, total_cents: DEMO_METODO === 'pix_automatico' ? valorDemo() - Math.round(valorDemo() / 10) : valorDemo(), desconto_pct: DEMO_METODO === 'pix_automatico' ? 10 : 0 })
const extraDemo = () => ({ metodo: DEMO_METODO, desconto_pct: DEMO_METODO === 'pix_automatico' ? 10 : 0, cartao_final: DEMO_METODO === 'cartao' ? '4242' : null, cartao_bandeira: DEMO_METODO === 'cartao' ? 'VISA' : null, autorizacao_status: DEMO_METODO === 'pix_automatico' ? 'ACTIVE' : null, bonus_usado: false, cancelada: false, mensalidade: mensalidadeDemo(), pendente: DEMO_METODO === 'pix' ? { id: 'cm-pend', status: 'aguardando', metodo: 'pix', copia_cola: '00020126580014br.gov.bcb.pix0136demo-mimo-pendente5204000053039865406069.705802BR5904MIMO6006Santos62070503***6304ABCD', total_cents: 6970, vencimento: new Date().toISOString().slice(0, 10), periodo_fim: new Date(Date.now() + 37 * 86400e3).toISOString().slice(0, 10) } : null, cobrar_em: ['cartao', 'pix_automatico'].includes(DEMO_METODO) ? diasDepois(5) : null })
// 3.94: os planos (mensal, semestral 10%, anual 15%; na ativação o mensal leva 20%)
export function planosDemo(inicial = false, mes = valorDemo()) {
  return [[1, 'Mensal', inicial ? 20 : 0], [6, 'Semestral', 10], [12, 'Anual', 15]].map(([meses, nome, pct]) => {
    const total = Math.floor((mes * meses * (100 - pct)) / 100)
    return { meses, nome, desconto_pct: pct, mes_cents: mes, sem_desconto_cents: mes * meses, total_cents: total, economia_cents: mes * meses - total, por_mes_cents: Math.floor(total / meses) }
  })
}
const ativadoDemo = () => !(typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-ativar') === '1')
// para ensaiar o bloqueio caindo em quem já está com o painel aberto
const demoTravouAgora = () => { try { return localStorage.getItem('mimo-demo-travou-agora') === '1' } catch { return false } }
const acessoDemo = () => !ativadoDemo() ? { fase: 'configurando', tipo: 'salao', recorrente: false, ativacao_pendente: true, teste_dias: 7, desconto_inicial_pct: 20, mensalidade: mensalidadeDemo() }
  : DEMO_ACESSO === 'leitura' ? { fase: 'leitura', tipo: 'salao', situacao: 'teste', teste: true, ate: diasDepois(-1), tolerancia_ate: diasDepois(6), dias: 0, dias_tolerancia: 6, ...extraDemo() }
  : DEMO_ACESSO === 'bloqueado' ? { fase: 'bloqueado', tipo: 'salao', situacao: 'teste', teste: true, ate: diasDepois(-8), tolerancia_ate: diasDepois(-1), dias: 0, dias_tolerancia: 0, ...extraDemo() }
  : DEMO_ACESSO === 'travado' || demoTravouAgora() ? { fase: 'leitura', fase_real: 'ativa', travado: true, travado_em: diasDepois(-2), travado_recado: 'A mensalidade de novembro está em aberto. Assim que o Pix cair, liberamos na hora.', tipo: 'salao', situacao: 'ativa', ate: diasDepois(-12), dias: 0, ...extraDemo() }
  : DEMO_ACESSO === 'ativa' ? { fase: 'ativa', tipo: 'salao', situacao: 'ativa', ate: diasDepois(20), dias: 20, ...extraDemo() }
  : { fase: 'teste', tipo: 'salao', situacao: 'teste', teste: true, ate: diasDepois(5), tolerancia_ate: diasDepois(12), dias: 5, dias_tolerancia: 12, ...extraDemo() }
const TABELAS = {
  // o guia de salões (153): salões fictícios de Itanhaém, em src/lib/demoGuia.js
  guia_lugares: GUIA_LUGARES,
  // a view magra (171): a mesma linha sem conteudo e rascunho, com as flags; o texto vem de guia_lugares ao abrir.
  // 3.38 (183): pontos, fotos_n e busca (sem acento), para a lista de todas as cidades ordenar e buscar no "banco"
  get guia_lista() {
    return GUIA_LUGARES.map(({ conteudo, rascunho, ...r }) => ({ ...r, tem_conteudo: !!conteudo, tem_rascunho: !!rascunho, resumo: rascunho?.resumo ?? conteudo?.resumo ?? null, meta: conteudo?._meta ?? null, meta_rascunho: rascunho?._meta ?? null, tem_horario: Array.isArray(r.horarios) && r.horarios.length > 0, servicos_n: (r.servicos ?? []).length, pontos: pontosDoLugar(r), fotos_n: fotosDoLugar(r).length, busca: semAcento(`${r.nome} ${r.bairro ?? ''}`).toLowerCase() }))
  },
  guia_paginas: GUIA_PAGINAS,
  guia_interesses: GUIA_INTERESSES,
  guia_categorias: GUIA_CATEGORIAS_IMAGENS, // 3.33: a imagem de cada categoria (migração 180)
  guia_regioes: GUIA_REGIOES, // 3.37: as regiões e o vínculo das cidades (migração 182)
  guia_cidades_regiao: GUIA_CIDADES_REGIAO,
  pagamentos: [
    { id: 'pg5', appointment_id: 'apdev', client_id: 'c1', salon_id: SALAO, status: 'estornado', valor_cents: 3000, total_cents: 6000, sinal_pct: 50, liquido_cents: 2801, estorno_cents: 2801, pago_em: mais(-3) + 'T10:12:00', estornado_em: mais(-1) + 'T18:25:00', motivo_estorno: 'cancelado pela casa', cobranca_id: 'pay_demo_2k9x1', termos_aceitos_em: mais(-3) + 'T10:10:00', criado_em: mais(-3) },
    { id: 'pg0', appointment_id: 'ap3', client_id: 'c1', salon_id: SALAO, status: 'pago', valor_cents: 3500, total_cents: 3500, sinal_pct: 100, pago_em: mais(-13) + 'T18:02:00', criado_em: mais(-13), cobranca_id: 'pay_demo_2m9q1', termos_aceitos_em: mais(-13) + 'T18:00:00', appointments: { service_name: 'Manicure', date: mais(-12), start_time: '09:00:00', profiles: { full_name: 'Juliana Silva' } } },
    { id: 'pg1', appointment_id: 'ap2', client_id: 'c1', salon_id: SALAO, status: 'pago', valor_cents: 3000, total_cents: 6000, sinal_pct: 50, pago_em: mais(-1) + 'T14:32:00', criado_em: mais(-1), cobranca_id: 'pay_demo_8f3k2', termos_aceitos_em: mais(-1) + 'T14:30:00', appointments: { service_name: 'Escova', date: mais(9), start_time: '10:30:00', profiles: { full_name: 'Juliana Silva' } } }],
  vinculos: [{ id: 'vc1', client_id: 'c1', salon_id: SALAO, saiu_em: null, trazida_por: 'pr1' }],
  contas_de_recebimento: [{ salon_id: SALAO, conta_id: 'acc_demo', wallet_id: 'wal_demo', status: 'aprovada', nome: 'Studio Mel', tipo_pessoa: 'juridica', documento: '12.345.678/0001-90', pix_pronto: true, pix_chave: '3b1c2d4e-demo-4f5a-9b8c-7d6e5f4a3b2c', situacao: { saldo_cents: 141230, saldo_em: new Date().toISOString() }, documentos: [] }],
  profiles: clientes,
  professionals: profissionais,
  services: servicos,
  catalogo_visivel: CATALOGO_LINHAS,
  catalogo_itens: CATALOGO_LINHAS,
  // a página do serviço pede `professionals (…)` aninhado; sem isso "Quem faz" saía vazio na demo
  professional_services: vinculos.map((v) => ({ ...v, services: servicos.find((s) => s.id === v.service_id), professionals: profissionais.find((p) => p.id === v.professional_id) })),
  professional_hours: [1, 2, 3, 4, 5, 6].map((weekday) => ({ professional_id: 'pr1', weekday, open: weekday !== 6 || true, start_time: '09:00:00', end_time: weekday === 6 ? '14:00:00' : '18:00:00' })).concat([{ professional_id: 'pr1', weekday: 0, open: false, start_time: '09:00:00', end_time: '18:00:00' }])
    // 4.0: a jornada das outras, para a Agenda sombrear o fora do horário e a folga
    .concat([1, 2, 3, 4, 5, 6].map((weekday) => ({ professional_id: 'pr2', weekday, open: true, start_time: '10:00:00', end_time: '19:00:00' })))
    .concat([1, 2, 3, 4, 5, 6].map((weekday) => ({ professional_id: 'pr3', weekday, open: weekday !== 6, start_time: '09:00:00', end_time: '17:00:00' })))
    .concat([1, 2, 3, 4, 5, 6].map((weekday) => ({ professional_id: 'pr4', weekday, open: weekday !== 1, start_time: '09:00:00', end_time: '18:00:00' })))
    .concat([1, 2, 3, 4, 5, 6].map((weekday) => ({ professional_id: 'pr5', weekday, open: true, start_time: '13:00:00', end_time: '20:00:00' }))),
  professional_blocks: [1, 2, 3, 4, 5].map((weekday) => ({ id: 'b' + weekday, professional_id: 'pr1', kind: 'semanal', weekday, all_day: false, start_time: '12:00:00', end_time: '13:00:00', reason: 'Almoço' }))
    .concat([1, 2, 3, 4, 5, 6].map((weekday) => ({ id: 'bc' + weekday, professional_id: 'pr2', kind: 'semanal', weekday, all_day: false, start_time: '13:00:00', end_time: '14:00:00', reason: 'Almoço' }))),
  business_hours: [1, 2, 3, 4, 5, 6].map((weekday) => ({ salon_id: SALAO, weekday, open: true, start_time: '09:00:00', end_time: '18:00:00' })),
  appointments: agendamentos,
  waitlist_entries: fila,
  waitlist_offers: [],
  notifications: avisos,
  cobrancas_mimo: [{ id: 'cm1', salon_id: SALAO, tipo: 'primeira', periodo_inicio: '2026-08-28', periodo_fim: '2026-09-27', total_cents: 6970, desconto_cents: 0, metodo: 'cartao', status: 'pago', vencimento: '2026-08-28', pago_em: '2026-08-28T12:00:00Z', criado_em: '2026-08-28T12:00:00Z' }],
  credit_transactions: [
    { id: 't1', client_id: 'c1', amount_cents: 2000, kind: 'indicacao', description: 'Carla agendou pela sua indicação', created_at: mais(-5) },
    { id: 't2', client_id: 'c1', amount_cents: 1000, kind: 'boas_vindas', description: 'Crédito de boas-vindas', created_at: mais(-40) },
  ],
  client_favorites: [{ client_id: 'c1', professional_id: 'pr1' }, { client_id: 'c1', professional_id: 'pr3' }],
  reviews: [],
  appointment_services: [{ id: 'as1', appointment_id: 'ap3', name: 'Manicure', price_cents: 3500, preco_cheio_cents: 3500, duration_minutes: 45, ordem: 1 }, { id: 'as2', appointment_id: 'ap3', name: 'Esmaltação em gel', price_cents: 7500, preco_cheio_cents: 7500, duration_minutes: 60, ordem: 2 }],
  categorias_de_servico: (DEMO_VAZIO ? CATS.filter((c) => !c.salon_id) : CATS).map((c) => ({ pai_id: null, ...c })),   // 4.95: pai_id (subcategoria)
  //    // vazio: sem categoria sua ainda
  capas_de_categoria: [],
  profissional_preferida: [{ client_id: 'c1', salon_id: SALAO, professional_id: 'pr1' }],
  promocoes: promocoes.map((p) => ({ ...p, aprovacao: p.aprovacao ?? 'aprovada', services: servicos.find((s) => s.id === p.service_id) ? { name: servicos.find((s) => s.id === p.service_id).name } : null, salons: p.salon_id ? { name: 'Studio Mel' } : null, professionals: p.professional_id ? { name: profissionais.find((x) => x.id === p.professional_id)?.name } : null })),
  servicos_juntos: [{ service_id: 'sv1', sugerido_id: 'sv3' }],
  parcerias: [],
  comandas: [{ id: 'cmv', appointment_id: 'ap3', appointment_ids: ['ap3'], status: 'fechada' }],
  salons: [{ id: SALAO, name: 'Studio Mel', slug: 'studio-mel', subdominio: DEMO_ENDERECO, aceite_modo: (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-aceite')) || 'casa', minutos_para_aceitar: 60, ao_expirar: 'confirma', ativado_em: DEMO_ATIVADO ? '2025-01-10' : null, onboarding_passo: DEMO_PASSO ?? 1, onboarding_concluido_em: (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-onboarding') === '1') ? null : '2025-01-10', codigo_equipe: 'EQ7P2M', owner_id: DEMO_AUTONOMA ? 'p1' : 'a1', email: 'contato@studiomel.com.br', uf: 'SP', bairro: 'Gonzaga', cnpj: '12.345.678/0001-95', responsavel_nome: 'Mel Tedesco', antecedencia_min_minutos: 60, permite_remarcar: true, sinal_modo: 'fixo', sinal_fixo_cents: 5000, equipe_prevista: 4, pagamento_modo: 'opcional', sinal_pct: 50, politica_cancelamento: 'moderada', app_url: 'https://mimo.app', city: 'Santos', address: 'Rua das Flores, 120 · Gonzaga', cep: '11060300', lat: -23.9668, lng: -46.3325, codigo: 'MEL2K5', tipo: DEMO_AUTONOMA ? 'autonoma' : 'salao', categorias_escolhidas: DEMO_VAZIO ? [] : ['ct1', 'ct2', 'ct4'], descricao: 'Um cantinho no Gonzaga para você se cuidar com calma: café, música baixa e uma equipe que capricha em cada detalhe.', fotos: DEMO_SEM_CAPA ? [] : [PROMO_IMG('#FF7BAA', '#AA4CFF', ''), PROMO_IMG('#FFC2D8', '#FF2D7A', '')], logo_url: null, phone: '(13) 3333-0000', whatsapp: '(13) 99120-3410', instagram: 'studiomel' }],
  salon_members: [{ salon_id: SALAO, user_id: 'a1', papel: 'admin', salons: { id: SALAO, name: 'Studio Mel', slug: 'studio-mel', subdominio: DEMO_ENDERECO, codigo: 'MEL2K5', tipo: 'salao', equipe_prevista: 4, categorias_escolhidas: DEMO_VAZIO ? [] : ['ct1', 'ct2', 'ct4'], city: 'Santos', owner_id: 'a1', ativado_em: DEMO_ATIVADO ? '2025-01-10' : null, onboarding_passo: DEMO_PASSO ?? 3, onboarding_concluido_em: (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-onboarding') === '1') ? null : '2025-01-10', codigo_equipe: 'EQ7P2M' } }],
  whatsapp_channels: [{ salon_id: SALAO, canal: 'evolution', identificador: '11', ativo: true, usa_ia: true, usa_bot: true, silencio_inicio: '21:00', silencio_fim: '08:00', teto_diario: 300 }],
  affiliate_settings: [{ id: true, ativo: true, platform_fee_bps: 300, affiliate_share_bps: 50 }],
  message_outbox: [],
}

const HORAS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, open: weekday > 0, start_time: '09:00:00', end_time: weekday === 6 ? '14:00:00' : '18:00:00' }))
// 5.67.0: a equipe da Plataforma no demo (nomes fictícios)
const EQUIPE_DEMO = [
  { id: 'eq-1', nome: 'Bruno Tedesco', email: 'bruno@exemplo.com', eu: true, entrou: true, ultimo_acesso: new Date(Date.now() - 4 * 60000).toISOString() },
  { id: 'eq-2', nome: 'Marina Lopes', email: 'marina@exemplo.com', eu: false, entrou: true, ultimo_acesso: new Date(Date.now() - 3 * 3600000).toISOString() },
]
export function demoEquipeIncluir({ email, nome, confirma }) {
  const em = String(email ?? '').trim().toLowerCase(), quem = String(nome ?? '').trim()
  const ja = EQUIPE_DEMO.find((p) => p.email === em)
  if (ja) return { ok: true, criada: false, ja: true, nome: ja.nome, email: em }
  // no demo: "dona@..." é conta de salão (recusa) e "cliente@..." é conta só de cliente (pede confirmação)
  if (/^dona@/.test(em)) return { ok: false, de_salao: true, motivo: 'Esse e-mail já é de uma conta de salão (dona, equipe ou profissional). O usuário da Plataforma precisa de um e-mail só dele.' }
  if (/^cliente@/.test(em)) {
    if (!confirma) return { ok: false, confirmar: true, nome: 'Paula Reis', motivo: 'Esse e-mail já tem uma conta de cliente na MIMO, em nome de Paula Reis. Dá para usar essa mesma conta na Plataforma: ela entra com a senha que já tem.' }
    EQUIPE_DEMO.push({ id: 'eq-' + (EQUIPE_DEMO.length + 1), nome: 'Paula Reis', email: em, eu: false, entrou: true, ultimo_acesso: new Date(Date.now() - 86400000).toISOString() })
    return { ok: true, criada: false, ja: false, nome: 'Paula Reis', email: em }
  }
  if (quem.length < 3) return { ok: false, precisa_nome: true, motivo: 'Diga o nome completo da pessoa.' }
  EQUIPE_DEMO.push({ id: 'eq-' + (EQUIPE_DEMO.length + 1), nome: quem, email: em, eu: false, entrou: false, ultimo_acesso: null })
  return { ok: true, criada: true, ja: false, nome: quem, email: em, enviado: true, link: 'https://mimo.com.vc/senha#demo', aviso: null }
}

const CONFIG_PUBLICA_DEMO = { guia_anuncio_avisos: (() => { try { return localStorage.getItem('mimo-demo-avisos') || null } catch { return null } })(), instagram: 'mimo.com.vc', agendar_sem_cadastro: 'ligado', entrar_por_codigo: 'ligado' }   // 3.99.1: o @ e o convite do Instagram do guia (Plataforma › Guia › Instagram)
let demoAvisaProfissional = true   // 3.98.3: "depois que a casa confirmar" (só enquanto a página vive)
function DEMO_SEM_SALAO() {
  try {
    if (/[?&]semsalao=1/.test(window.location.search)) sessionStorage.setItem('mimo-demo-sem-salao', '1')
    return sessionStorage.getItem('mimo-demo-sem-salao') === '1'
  } catch { return false }
}
// 5.90: retornos de exemplo (nomes fictícios)
const RET_CFG = { ligado: true, dias_antes: 0, limite: 20, hora: '10:00', segunda: false }
const ret = (id, nome, servico, profissional, dias, prazo, extra = {}) => ({ id, nome, servico, profissional, dias, ultima: mais(-dias), faltam: Math.max(0, prazo - dias), atraso: Math.max(0, dias - prazo), ...extra })
const RETORNOS = {
  para_chamar: [
    ret('rt1', 'Marina Lopes', 'Esmaltação em gel', 'Ana Oliveira', 21, 21, { auto: 'hoje às 10:00' }),
    ret('rt2', 'Bianca Rocha', 'Manutenção de cílios', 'Camila Reis', 13, 15, { auto: 'em 2 dias' }),
    ret('rt3', 'Helena Duarte', 'Design de sobrancelhas', 'Roberta Lima', 18, 21, { auto: 'em 3 dias' }),
    ret('rt4', 'Sabrina Melo', 'Corte feminino', 'Camila Reis', 54, 45, {}),
    ret('rt5', 'Tatiane Prado', 'Manicure + Pedicure', 'Ana Oliveira', 27, 15, {}),
  ],
  chamadas: [
    ret('rt6', 'Paula Nogueira', 'Esmaltação em gel', 'Ana Oliveira', 25, 21, { chamada_em: mais(-3), como: 'auto' }),
    ret('rt7', 'Lívia Barros', 'Escova', 'Camila Reis', 16, 10, { chamada_em: mais(-5), como: 'manual' }),
  ],
  voltaram: [
    ret('rt8', 'Renata Vidal', 'Manutenção de cílios', 'Camila Reis', 17, 15, { marcou_para: mais(2), valor: 120 }),
    ret('rt9', 'Aline Castro', 'Esmaltação em gel', 'Ana Oliveira', 22, 21, { marcou_para: mais(1), valor: 75 }),
    ret('rt10', 'Débora Paes', 'Corte feminino', 'Camila Reis', 47, 45, { marcou_para: mais(4), valor: 80 }),
  ],
}

// 5.82: novidades de exemplo (textos de coisas que existem de verdade no painel)
let NOVIDADES_VISTAS = false
const NOVIDADES = [
  { id: 'nv3', titulo: 'Agora dá para fechar um horário direto na agenda', texto: 'Vai ao médico, tem um curso ou quer folgar uma tarde? Toque no horário e escolha "Fechar este horário".\n\n- A cliente deixa de ver aquele horário\n- Dá para repetir toda semana\n- Para reabrir, é só tocar no cadeado', icone: 'agenda', publico: 'donas', botao_rotulo: 'Ver na agenda', botao_destino: '/admin/agenda', publicada_em: mais(-1), retirada_em: null },
  { id: 'nv2', titulo: 'A assistente ficou mais atenta no WhatsApp', texto: 'Ela agora enxerga os horários que você marca para a cliente e responde quando a cliente confirma ou avisa que não vai poder ir.\n\n- Junta mensagens seguidas numa resposta só\n- Chama você quando não acha um serviço', icone: 'whatsapp', publico: 'donas', botao_rotulo: 'Abrir o WhatsApp', botao_destino: '/admin/whatsapp', publicada_em: mais(-4), retirada_em: null },
  { id: 'nv1', titulo: 'Seu salão ganhou página no guia', texto: 'Quem procura salão na sua cidade pode encontrar você e marcar direto.', icone: 'link', publico: 'donas', botao_rotulo: '', botao_destino: '', publicada_em: mais(-20), retirada_em: null },
]

// 5.101.0: enquetes de exemplo (Plataforma > Enquetes)
const ENQUETES = (() => { const ha = (d) => new Date(Date.now() - d * 86400e3).toISOString()
  const r = (opcao, salao, pessoa, comentario = null, d = 1) => ({ opcao, salao, pessoa, comentario, respondida_em: ha(d) })
  return [
    { id: 'eq1', pergunta: 'Você usaria comanda digital para fechar a conta da cliente?', texto: 'A ideia: no fim do atendimento você fecha a conta pelo app.\n\n- Soma os serviços e os produtos\n- Registra como a cliente pagou', opcoes: ['Usaria com certeza', 'Talvez', 'Não preciso'], comentario: true, publico: 'donas', publicada_em: ha(3), encerrada_em: null, alcance: 42, viram: 31, por_opcao: [0, 0, 0],
      respostas: [r(0, 'Espaço Bela', 'Renata Alves', 'Hoje faço no caderno, ia ajudar muito.'), r(0, 'Studio Lumi', 'Paula Reis'), r(1, 'Ateliê Flor', 'Dani Moraes', 'Depende de ser simples de usar.', 2), r(0, 'Casa das Unhas', 'Bia Torres', null, 2), r(2, 'Salão Aurora', 'Lu Campos', null, 2), r(0, 'Studio Íris', 'Fê Lopes', null, 3), r(1, 'Belle Hair', 'Gabi Nunes', null, 3)],
      faltam: [{ pessoa: 'Mel Tedesco', salao: 'Studio Mel', viu: true, vezes: 2 }, { pessoa: 'Carol Pires', salao: 'Espaço Zen', viu: true, vezes: 1 }, { pessoa: 'Tati Souza', salao: 'Studio Rosé', viu: false, vezes: 0 }, { pessoa: 'Nanda Lima', salao: 'Esmalteria Lis', viu: false, vezes: 0 }] },
    { id: 'eq0', pergunta: 'Qual destas você quer primeiro?', texto: '', opcoes: ['Controle de estoque', 'Comissão da equipe', 'Cartão fidelidade'], comentario: false, publico: 'salao', publicada_em: ha(20), encerrada_em: ha(6), alcance: 58, viram: 44, por_opcao: [0, 0, 0],
      respostas: [r(1, 'Espaço Bela', 'Renata Alves', null, 8), r(1, 'Studio Lumi', 'Paula Reis', null, 9), r(2, 'Ateliê Flor', 'Dani Moraes', null, 9), r(0, 'Casa das Unhas', 'Bia Torres', null, 10), r(1, 'Belle Hair', 'Gabi Nunes', null, 12)], faltam: [] },
  ] })()

const RPC = {
  // o guia de salões: guia_pagina, guia_cidade, guia_cidades, guia_publicadas, guia_registrar_interesse,
  // guia_importar, guia_aprovar e guia_aprovar_pagina (em src/lib/demoGuia.js)
  ...GUIA_RPC,
  // a fila de abordagem dos donos (158): guia_fila_abordagem, guia_abordagem_* (em src/lib/demoAbordagem.js)
  ...ABORDAGEM_RPC,
  // a reivindicação (159): troca o guia_registrar_interesse do GUIA_RPC (precisa vir depois dele)
  ...REIVINDICAR_RPC,
  ...BUSCAS_RPC, // as buscas do Google (guia_buscas, 160)
  ...publicarRpc(() => CONTEUDO), // "Publicar agora" (189): site_pendencias, site_pedir_publicacao, site_publicacao_status
  ...AO_VIVO_RPC, // o site ao vivo (192): site_ao_vivo, site_presenca
  ...GUIA_WHATS_RPC, // o WhatsApp do guia (195): guia_contato_config, guia_whats_painel, guia_whats_salvar, guia_whats_conversa, guia_whats_lead_atendido
  ...DISPARO_RPC, // 4.4: o disparo do WhatsApp do guia (254): a lista, salvar, disparar, pausar, acompanhar
  ...GUIA_ONBOARDING_RPC, // o agente de onboarding (203): guia_onboarding_publico, _painel, _config_salvar, _lead, _lead_atendido, _por_token, _concluir
  ...COMERCIAL_RPC, // a assistente comercial (218): comercial_publico, _painel, _conversa, _config_salvar, _situacao, _pausar, _intervir, _reativar
  ...RESPOSTAS_RPC, // limites, saldo extra e números que a assistente não responde (248): assistente_limites, assistente_sem_resposta*, salao_ignora_equipe
  documentos_vigentes: () => ({}),
  meus_aceites: () => ({}),
  aceitar_documentos: () => ({ ok: true }),
  aceites_por_versao: () => [{ tipo: 'cliente', versao: '2026-09-24', pessoas: 128, ultimo: new Date().toISOString() }, { tipo: 'privacidade', versao: '2026-09-24', pessoas: 140, ultimo: new Date().toISOString() }],
  // a equipe configurada pelo salão (119)
  dona_atender: ({ atende }) => { DEMO_DONA_ATENDE = atende; TABELAS.salons[0].dona_atende = atende; return { ok: true, professional_id: atende ? 'pr-dona' : null, atende } },
  equipe_da_casa: () => [...(DEMO_DONA_ATENDE ? [{ id: 'pr-dona', user_id: 'a1', name: 'Mel Tedesco', slug: 'mel', phone: '(13) 99120-3410', photo_url: null, active: true, salon_id: SALAO, situacao: 'ativa', vinculo: null, categorias: [], dona: true, servicos: [] }] : []), ...(DEMO_SEM_EQUIPE ? [] : profissionais)].map((p, i) => ({ ...p, dona: Boolean(p.dona), servicos: vinculos.filter((v) => v.professional_id === p.id).map((v) => ({ service_id: v.service_id, preco_cents: p.id === 'pr5' && v.service_id === 'sv7' ? 7000 : null, duracao_minutos: null })).concat(p.id === 'pr5' ? [{ service_id: 'sv6', preco_cents: null, duracao_minutos: 50 }, { service_id: 'sv7', preco_cents: 7000, duracao_minutos: null }] : []), horarios: HORAS, token: p.token ?? null, acesso_enviado_em: i === 4 ? null : undefined, parceria: i === 0 ? 'vigente' : null, tem_historico: i < 4, created_at: '2025-0' + (i + 1) + '-01' })),
  equipe_salvar_profissional: ({ dados }) => ({ ok: true, id: dados?.id ?? 'pr9', situacao: 'configurada', slug: 'nova', sem_app: Boolean(dados?.sem_app), token: dados?.sem_app ? null : 'demo0123456789ab' }),
  equipe_acesso_enviado: () => ({ ok: true }),
  equipe_situacao: ({ acao }) => ({ ok: true, acao }),
  acesso_por_token: () => ({ salao: { id: SALAO, nome: 'Studio Mel', logo_url: null, cidade: 'Santos' }, profissional: { id: 'pr5', nome: 'Carla Mendes', email: 'carla@exemplo.com', telefone: '(13) 99171-3123', especialidade: 'Cabeleireira', vinculo: 'parceira', telefone_final: '4321', servicos: 2, dias: [1, 2, 3, 4, 5, 6] }, situacao: 'configurada', tem_conta: false, usado: false }),
  ativar_acesso: () => ({ ok: true, salao: 'Studio Mel', professional_id: 'pr5', situacao: 'ativa' }),
  equipe_informar_dados: () => ({ ok: true, ja: false, salao: 'Studio Mel' }),
  primeiros_passos: () => ({ tipo: 'salao', codigo: 'MEL2K5', nome: 'Studio Mel', dados: true, horarios: true, servicos: DEMO_VAZIO ? 0 : servicos.length, equipe: DEMO_VAZIO || DEMO_SEM_EQUIPE ? (DEMO_DONA_ATENDE ? 1 : 0) : profissionais.length, equipe_pendente: 1, equipe_rascunho: 0, agendamentos: DEMO_CONFIGURADO ? 6 : 0, avisos: false, feitos: DEMO_CONFIGURADO ? { configuracao: '2025-01-12' } : {}, onboarding_concluido_em: '2025-01-10' }),
  primeiro_passo_feito: () => ({}),
  acesso_do_salao: () => acessoDemo(),
  acesso_enviar: ({ email_ }) => ({ ok: true, email: email_ || 'carla@exemplo.com', link: 'http://localhost/ativar/demo', token: 'demo', whats: 'Oi! Te mandei o acesso por e-mail.' }),
  mensalidade_do_salao: () => mensalidadeDemo(),
  assinatura_cancelar: () => acessoDemo(),
  salao_ativar: () => acessoDemo(),
  // a ativação inicial do GPT (133): 7 dias grátis ou 20% na primeira mensalidade
  ativacao_inicial_estado: () => ({ salao: SALAO, ativado: DEMO_ATIVADO, pendente_desde: DEMO_ATIVADO ? null : mais(0), escolha: null, oferta_usada: false, desconto_pct: 20, valor_cents: valorDemo(), oferta_cents: Math.floor(valorDemo() * 0.8), mensalidade: mensalidadeDemo(), planos: planosDemo(true), cobranca: null }),
  planos_do_salao: ({ inicial }) => ({ agendas: agendasDemo(), plano: 'pro', mes_cents: valorDemo(), planos: planosDemo(Boolean(inicial)) }),
  cobranca_aberta: () => null,
  ativacao_inicial_preparar: () => RPC.ativacao_inicial_estado(),
  // 4.10 (265): as agendas do plano
  ativacao_equipe: ({ agendas_ }) => { TABELAS.salons[0].equipe_prevista = Math.max(3, Number(agendas_) || 3); return RPC.ativacao_inicial_estado() },
  agendas_do_salao: ({ a_mais = 1 }) => {
    const ativas = TABELAS.professionals.filter((p) => p.salon_id === SALAO && p.active !== false).length
    const liberadas = Math.max(3, Number(TABELAS.salons[0].equipe_prevista) || 0)
    const base = Math.max(liberadas, ativas); const depois = base + Math.max(1, Number(a_mais) || 1)
    const preco = (n) => (n > 10 ? 14990 + Math.max(0, n - 11) * 790 : 4990 + Math.max(0, n - 3) * 990)
    const paga = DEMO_ACESSO === 'ativa'; const meses = paga && (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-anual') === '1') ? 9 : 1
    return { ativas, liberadas, a_mais: depois - base, total_depois: depois, paga, meses, mensalidade_antes_cents: preco(base), mensalidade_depois_cents: preco(depois),
      por_mes_cents: preco(depois) - preco(base), agora_cents: paga ? (preco(depois) - preco(base)) * meses : 0 }
  },
  agendas_liberar: ({ a_mais }) => { const e = RPC.agendas_do_salao({ a_mais }); TABELAS.salons[0].equipe_prevista = e.total_depois; return RPC.agendas_do_salao({ a_mais: 1 }) },
  ativacao_inicial_teste: () => { try { localStorage.removeItem('mimo-demo-ativar') } catch { /* nada */ } const q = new Date().toISOString(); TABELAS.salons[0].ativado_em = q; TABELAS.salon_members[0].salons.ativado_em = q; return DEMO_VAZIO ? { ...acessoDemo(), fase: 'teste', ate: null, tolerancia_ate: null, dias: 7, aguardando_configuracao: true, ativacao_pendente: false } : { ...acessoDemo(), fase: 'teste', ativacao_pendente: false } },
  cobranca_inicial_cancelar: () => null,
  promocoes_para_mim: () => promocoes.filter((p) => p.ativa && p.aprovacao !== 'pendente' && (!p.fim || p.fim >= mais(0))).map((p) => ({ ...p, desconto_pct: p.desconto_pct ?? null, preco_de: servicos.find((s) => s.id === p.service_id)?.price ?? null, preco_por: p.desconto_pct ? Math.round(servicos.find((s) => s.id === p.service_id)?.price * (100 - p.desconto_pct)) / 100 : null, salao: p.salon_id ? 'Studio Mel' : null, profissional: p.professional_id ? profissionais.find((x) => x.id === p.professional_id)?.name : null, professional_id: p.professional_id ?? (p.service_id ? 'pr1' : null), servico: servicos.find((s) => s.id === p.service_id)?.name ?? null })),
  promocao_vista: () => null,
  capas_do_salao: () => [{ categoria_id: 'ct2', imagens: [PROMO_IMG('#FF2D7A', '#AA4CFF', ''), PROMO_IMG('#AA4CFF', '#FF7BAA', '')] }],
  escolher_preferida: () => null,
  destaques_para_mim: () => servicos.filter((s) => s.destaque && s.active).map((s) => ({ ...s, salon_id: SALAO, salao: 'Studio Mel', quem: vinculos.filter((v) => v.service_id === s.id).map((v) => ({ id: v.professional_id, name: profissionais.find((p) => p.id === v.professional_id)?.name ?? '' })) })),
  pagamento_do_salao: () => ({ modo: 'opcional', sinal_pct: 50, politica: 'moderada', estorno_horas: 12, credito_dias: 30, carencia_min: 60, ...(demoSinal().no_ar ? { modelo: 'mimo', salao_nome: 'Studio Mel', modo: demoSinal().sinal.pagamento_modo, sinal_modo: demoSinal().sinal.sinal_modo, sinal_pct: demoSinal().sinal.sinal_pct, sinal_fixo_cents: demoSinal().sinal.sinal_fixo_cents, politica: demoSinal().sinal.politica } : {}) }),
  meu_credito: () => null,
  regras_do_agendamento: () => ({ politica: 'moderada', horas: 12, credito_dias: 30, limite: mais(8) + 'T22:30:00', dentro_do_prazo: true, pago_cents: 3000, taxa_cents: 199, volta_cents: 2801, credito_ate: null, credito_ate_se_cancelar: mais(39), salao: 'Studio Mel', salon_id: SALAO }),
  financeiro_do_salao: () => ({ mes: mais(0).slice(0, 7), recebido_cents: 184000, recebido_anterior_cents: 152000, taxas_cents: 5771, mimo_cents: 0, liquido_cents: 178229, pagamentos: 29, clientes: 21, devolvido_cents: 9801, a_devolver_cents: 0, devolucoes_paradas: 0, retido_cents: 3500, creditos_cents: 7000, creditos: 2, a_receber_cents: 96000, aguardando: 1, saldo_cents: 141230, saldo_em: new Date().toISOString(),
    por_profissional: [{ id: 'pr1', nome: 'Ana Oliveira', quantos: 14, recebido_cents: 92000, liquido_cents: 89214 }, { id: 'pr2', nome: 'Camila Rocha', quantos: 9, recebido_cents: 58000, liquido_cents: 56209 }, { id: 'pr3', nome: 'Fernanda Lima', quantos: 6, recebido_cents: 34000, liquido_cents: 32806 }],
    por_dia: Array.from({ length: 12 }, (_, i) => ({ dia: mais(-(11 - i)), recebido_cents: [9000, 14000, 0, 21000, 12000, 18000, 7000, 24000, 16000, 20000, 11000, 32000][i] })),
    movimentos: [
      { id: 'm1', status: 'pago', valor_cents: 3000, total_cents: 6000, sinal_pct: 50, liquido_cents: 2801, mimo_cents: 0, quando: mais(-1), cliente: 'Juliana Silva', servico: 'Escova', dia: mais(9), hora: '10:30:00', profissional: 'Ana Oliveira' },
      { id: 'm2', status: 'estornado', valor_cents: 4500, total_cents: 4500, sinal_pct: 100, liquido_cents: 4301, estorno_cents: 4301, quando: mais(-2), cliente: 'Carla Mendes', servico: 'Manicure', dia: mais(3), hora: '14:00:00', profissional: 'Camila Rocha' },
      { id: 'm3', status: 'credito', valor_cents: 3500, total_cents: 7000, sinal_pct: 50, liquido_cents: 3301, credito_ate: mais(28), quando: mais(-3), cliente: 'Mariana Souza', servico: 'Spa dos pés', dia: mais(-1), hora: '16:00:00', profissional: 'Fernanda Lima' },
      { id: 'm4', status: 'retido', valor_cents: 3500, total_cents: 7000, sinal_pct: 50, liquido_cents: 3301, quando: mais(-6), cliente: 'Beatriz Souza', servico: 'Corte', dia: mais(-5), hora: '11:00:00', profissional: 'Ana Oliveira' },
    ] }),
  pagamento_dos_saloes: ({ ids }) => (ids ?? []).map((id) => ({ salon_id: id, modo: 'opcional', sinal_pct: 50 })),
  pagina_do_salao: () => ({
    salao: { id: SALAO, nome: 'Studio Mel', so_salao_marca: demoSoSalao(), politica_agendamento: demoPolitica(), aceita: !['leitura', 'bloqueado'].includes(DEMO_ACESSO), pagamento: { modo: 'opcional', sinal_pct: 50, politica: 'moderada', estorno_horas: 12 }, tipo: 'salao', descricao: 'Um cantinho no Gonzaga para você se cuidar com calma: café, música baixa e uma equipe que capricha em cada detalhe.', fotos: DEMO_SEM_CAPA ? [] : [PROMO_IMG('#FF7BAA', '#AA4CFF', ''), PROMO_IMG('#FFC2D8', '#FF2D7A', '')], logo_url: null, endereco: 'Rua das Flores, 120', bairro: 'Gonzaga', cidade: 'Santos', cep: '11060300', lat: -23.9668, lng: -46.3325, telefone: sessao ? '(13) 3333-0000' : null, whatsapp: sessao ? '(13) 99120-3410' : null, tem_contato: true, instagram: 'studiomel', codigo: 'MEL2K5', subdominio: DEMO_ENDERECO ?? 'studio-mel' },
    avaliacoes: avaliacoes.map((a, i) => ({ ...a, profissional: profissionais[i % profissionais.length]?.name ?? 'Ana Oliveira', servico: servicos[i % servicos.length]?.name ?? null })).concat([{ nota: 5, comentario: null, quem: 'Paula', quando: mais(-30), profissional: profissionais[0]?.name ?? 'Ana Oliveira', servico: null }]),
    horarios: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, open: weekday > 0, start_time: '09:00:00', end_time: weekday === 6 ? '14:00:00' : '18:00:00' })),
    nota: { media: 4.8, quantas: 212 },
    equipe: profissionais.filter((p) => p.active).map((p, i) => ({ id: p.id, nome: p.name, foto: p.photo_url, bio: p.bio, slug: p.slug, especialidade: p.especialidade ?? null, nota: i === 3 ? null : [4.9, 4.8, 5.0][i % 3], avaliacoes: i === 3 ? 0 : [128, 64, 20][i % 3], faz: vinculos.filter((v) => v.professional_id === p.id).map((v) => servicos.find((s) => s.id === v.service_id)?.name).filter(Boolean) })),
    servicos: servicos.filter((s) => s.active).map((s) => ({ ...s, quem: vinculos.filter((v) => v.service_id === s.id).map((v) => ({ id: v.professional_id, nome: profissionais.find((p) => p.id === v.professional_id)?.name ?? '', foto: profissionais.find((p) => p.id === v.professional_id)?.photo_url ?? null })) })),
    capas: { ct2: [PROMO_IMG('#FF2D7A', '#AA4CFF', ''), PROMO_IMG('#AA4CFF', '#FF7BAA', '')] },
    preferida: 'pr1',
    promocoes: promocoes.filter((p) => p.salon_id && p.ativa && (!p.fim || p.fim >= mais(0))),
  }),
  descontos_para_mim: ({ servicos: ids }) => promocoes.filter((p) => p.desconto_pct && p.service_id && (ids ?? []).includes(p.service_id)).map((p) => { const s = servicos.find((x) => x.id === p.service_id); const cents = Math.round((s?.price ?? 0) * 100); return { service_id: p.service_id, promocao_id: p.id, titulo: p.titulo, desconto_pct: p.desconto_pct, preco_cents: cents, preco_com_desconto_cents: Math.round(cents * (100 - p.desconto_pct) / 100) } }),
  promocao_clicada: () => null,
  sugestoes_de_visita: ({ com_espera }) => [
    { service_id: 'sv3', service_name: servicos[2]?.name ?? 'Manicure', price: servicos[2]?.price ?? 60, duration_minutes: servicos[2]?.duration_minutes ?? 45, professional_id: 'pr2', professional_name: profissionais[1]?.name ?? 'Camila', photo_url: null, hora_sugerida: '11:30:00', modo: 'logo_depois' },
    ...(com_espera ? [{ service_id: 'sv4', service_name: servicos[3]?.name ?? 'Sobrancelha', price: servicos[3]?.price ?? 50, duration_minutes: servicos[3]?.duration_minutes ?? 30, professional_id: 'pr2', professional_name: profissionais[1]?.name ?? 'Camila', photo_url: null, hora_sugerida: '14:00:00', modo: 'com_espera' }] : []),
  ],
  marcar_visita: () => ({ ok: true, appointment_id: 'ap2', visita_id: 'v1', partes: ['ap2', 'ap2b'], confirmada: false }),
  partes_da_visita: () => [
    { appointment_id: 'ap2b', servico: servicos[7]?.name ?? 'Design de sobrancelhas', service_id: 'sv8', profissional: profissionais[0]?.name ?? 'Ana', professional_id: 'pr1', photo_url: null, inicio: '11:15:00', fim: '11:45:00', status: 'confirmado', price_cents: 4500 },
    { appointment_id: 'ap2c', servico: servicos[2]?.name ?? 'Pedicure', service_id: 'sv3', profissional: profissionais[2]?.name ?? 'Fernanda', professional_id: 'pr3', photo_url: null, inicio: '11:45:00', fim: '12:30:00', status: 'cancelado', price_cents: 4000 },
  ],
  saldo_creditos: () => 3000,
  horarios_livres: () => ['09:00', '09:30', '10:00', '10:30', '11:00', '14:00', '14:30', '15:00', '16:00', '17:00'].map((hora) => ({ hora })),
  dias_com_vaga: () => [mais(1), mais(2), mais(3)].map((dia) => ({ dia, vagas: 6 })),
  avaliacao_da_profissional: () => [{ media: 4.9, quantas: 128 }],
  avaliacoes_da_profissional: () => avaliacoes,
  posicao_na_fila: () => [{ posicao: 3, na_frente: 2, previsao: 'entre 15:00 e 18:00, até ' + mais(7).slice(8, 10) + '/' + mais(7).slice(5, 7) }],
  meu_resumo_indicacoes: () => [{ codigo: 'JULIANA10', premio_indicou_cents: 2000, premio_indicada_cents: 1000, indicadas: 3, creditado_cents: 3000 }],
  meu_resumo_afiliada: () => [],
  minhas_profissionais_indicadas: () => [],
  meus_pedidos: () => agendamentos.filter((a) => a.status === 'pendente' && a.professional_id === 'pr1').map((a) => ({ appointment_id: a.id, cliente: a.profiles?.full_name, servico: a.services?.name, quando: 'Qui, 16/05 às ' + a.start_time.slice(0, 5), faltam_min: 87, remarcacao: false, antes: null, atendimentos: 6, faltas: 1, cancelamentos: 2, remarcacoes: 1, ficha: { comigo: { concluidos: 6, faltas: 1, cancelamentos: 2, cancelamentos_tardios: 1, remarcacoes: 1 }, outras: { horarios: 8, faltas_pct: 25, cancelamentos_pct: 38, remarcacoes_pct: 13 } }, por_historico: true }))
    .concat([{ appointment_id: 'ap9', cliente: 'Juliana Prado', servico: 'Esmaltação em gel', quando: 'Sáb, 25/05 às 15:00', faltam_min: 41, remarcacao: true, antes: 'Qui, 23/05 às 10:30' }]),
  pedir_remarcacao: () => ({ ok: true, appointment_id: 'ap9', pendente: true, minutos: 120 }),
  vitrine_da_profissional: ({ link }) => {
    const p = profissionais.find((x) => x.slug === link)
    if (!p) return null
    return {
      profissional: { id: p.id, name: p.name, slug: p.slug, bio: p.bio, photo_url: p.photo_url, especialidade: p.especialidade ?? null, instagram: p.instagram ?? null, whatsapp: p.whatsapp_publico ?? null, aceite_manual: p.aceite_manual },
      salao: { id: SALAO, name: 'Studio Mel', codigo: 'MEL2K5', tipo: 'salao', city: 'Santos', address: 'Rua das Flores, 120 · Gonzaga', lat: -23.9668, lng: -46.3325, app_url: 'https://mimo.app' },
      nota: { media: 4.9, quantas: 128 },
      avaliacoes: avaliacoes.concat(avaliacoes),
      galeria: [FOTO(3), FOTO(11), FOTO(25), FOTO(38), FOTO(52)],
      horarios: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, open: weekday !== 0, inicio: '09:00', fim: weekday === 6 ? '14:00' : '18:00' })),
      atendimentos: 412,
      proxima_vaga: { dia: mais(1), hora: '14:00' },
    }
  },
  quantas_para_enviar: () => 0,
  config_agenda_profissional: () => [{ no_show_tolerance_minutes: 15 }],
  resumo_do_mes: () => [{ atendimentos: 128, faturamento_cents: 984000, faturamento_mes_anterior_cents: 871000, clientes: 64, ticket_medio_cents: 7687, ocupacao_bps: 8200, minutos_ocupados: 7680, minutos_disponiveis: 9360, faltas: 3, taxa_falta_bps: 230, clientes_novas: 12, descontos_cents: 9000 }],
  faturamento_por_servico: () => [{ servico: 'Manicure + Pedicure', faturamento_cents: 425000, quantos: 50 }, { servico: 'Esmaltação em gel', faturamento_cents: 300000, quantos: 40 }, { servico: 'Spa dos pés', faturamento_cents: 259000, quantos: 38 }],
  melhores_clientes: () => [{ cliente: 'Carla Mendes', quantos: 9, total_cents: 61000 }, { cliente: 'Mariana Souza', quantos: 7, total_cents: 48000 }],
  clientes_para_retorno: () => [{ client_id: 'c2', nome: 'Juliana Silva', dias_sem_vir: 52, ultimo_servico: 'Manicure', ja_chamada: false }, { client_id: 'c3', nome: 'Carla Mendes', dias_sem_vir: 61, ultimo_servico: 'Escova', ja_chamada: false }, { client_id: 'c4', nome: 'Mariana Souza', dias_sem_vir: 48, ultimo_servico: 'Spa dos pés', ja_chamada: true }],
  config_retorno: () => [{ winback_after_days: 45, winback_cooldown_days: 45, followup_active: true, reminder_hours_before: 24 }],
  resumo_do_salao: () => profissionais.map((p, i) => ({ professional_id: p.id, nome: p.name, atendimentos: [48, 36, 28, 16][i], faturamento_cents: [384000, 288000, 196000, 116000][i], faltas: [1, 2, 0, 0][i], ocupacao_bps: [8200, 7100, 6400, 4300][i] })),
  // 5.88: a cliente acha o salão pelo nome ("mel" acha; o resto não)
  // 5.87: ?semsalao=1 mostra o app de quem ainda não está em nenhum salão (vale enquanto a aba estiver aberta)
  minhas_agendas: () => DEMO_SEM_SALAO() ? [] : [{ salao: { id: SALAO, nome: 'Studio Mel', tipo: 'salao', cidade: 'Santos', codigo: 'MEL2K5' }, entrou_em: mais(-40), como: 'qr', trazida_por: { id: 'pr1', nome: 'Ana Oliveira', ativa: true }, profissionais: profissionais.map((p) => ({ id: p.id, nome: p.name, foto: p.photo_url, especialidade: p.especialidade ?? null, slug: p.slug })) }],
  resolver_codigo: ({ chave }) => String(chave).toUpperCase() === 'MEL2K5'
    ? { tipo: 'salao', codigo: 'MEL2K5', nome: 'Studio Mel', foto: null, profissional_id: null, salao: { id: SALAO, nome: 'Studio Mel', cidade: 'Santos', tipo: 'salao' } }
    : { tipo: 'profissional', codigo: 'ANA7K2', nome: 'Ana Oliveira', foto: FOTO(47), especialidade: 'Nail designer · gel e decoradas', profissional_id: 'pr1', salao: { id: SALAO, nome: 'Studio Mel', cidade: 'Santos', tipo: 'salao' } },
  vincular: () => { try { sessionStorage.removeItem('mimo-demo-sem-salao') } catch { /* sem sessão */ } return ({ ok: true, novo: true, salao: { id: SALAO, nome: 'Studio Mel' }, trazida_por: 'Ana Oliveira', tipo: 'profissional' }) },
  // o endereço próprio (2.80)
  subdominio_disponivel: ({ nome }) => {
    const n = String(nome ?? '').toLowerCase()
    if (n.length < 3) return { ok: false, nome: n, motivo: 'Use pelo menos 3 letras ou números.' }
    if (['www', 'pro', 'api', 'mimo'].includes(n)) return { ok: false, nome: n, motivo: 'Esse nome é reservado.' }
    if (n === 'espaco-bella') return { ok: false, nome: n, motivo: 'Já tem salão com esse endereço.' }
    return { ok: true, nome: n }
  },
  subdominio_definir: ({ nome }) => { try { localStorage.setItem('mimo-demo-endereco', String(nome).toLowerCase()) } catch { /* nada */ } return { ok: true, subdominio: String(nome).toLowerCase(), mudou: true, antigo: DEMO_ENDERECO } },
  pagina_da_profissional: ({ link }) => RPC.resolver_endereco({ nome: DEMO_ENDERECO ?? 'studio-mel', prof: link }),
  equipe_permissao: ({ chave, valor }) => ({ [chave]: valor }),
  resolver_endereco: ({ nome, prof }) => {
    if (String(nome).toLowerCase() !== (DEMO_ENDERECO ?? 'studio-mel')) return String(nome).toLowerCase() === 'mel-antigo' ? { redirecionar: DEMO_ENDERECO ?? 'studio-mel' } : null
    const salao = { id: SALAO, nome: 'Studio Mel', cidade: 'Santos', tipo: 'salao', logo: null, subdominio: DEMO_ENDERECO ?? 'studio-mel' }
    if (!prof) return { tipo: 'salao', codigo: 'MEL2K5', subdominio: salao.subdominio, nome: 'Studio Mel', foto: null, especialidade: null, profissional_id: null, descricao: 'Um cantinho no Gonzaga para você se cuidar com calma.', cidade: 'Santos', endereco: 'Rua das Flores, 120 · Gonzaga', salao }
    const p = profissionais.find((x) => x.slug === String(prof).toLowerCase() && x.active)
    if (!p) { const ex = profissionais.find((x) => x.slug === String(prof).toLowerCase()); return ex ? { tipo: 'salao', codigo: 'MEL2K5', subdominio: salao.subdominio, nome: 'Studio Mel', profissional_id: null, cidade: 'Santos', salao, saiu: ex.name.split(' ')[0] } : null }
    return { tipo: 'profissional', codigo: p.codigo, slug: p.slug, subdominio: salao.subdominio, nome: p.name, foto: p.photo_url, especialidade: p.especialidade ?? null, profissional_id: p.id, salao }
  },
  clientes_do_salao: () => clientes.filter((c) => c.role === 'cliente').map((c, i) => ({ client_id: c.id, nome: c.full_name, telefone: c.phone, entrou_em: mais(-(10 + i * 7)), como: ['qr', 'link', 'agendamento', 'encaixe'][i % 4], trazida_por: ['Ana Oliveira', 'Camila Rocha', null, 'Ana Oliveira'][i % 4], trazida_por_ativa: true, servico_de_entrada: ['Esmaltação em gel', 'Escova', 'Manicure', 'Spa dos pés'][i % 4], com_quem: ['Ana Oliveira', 'Camila Rocha', 'Ana Oliveira', 'Fernanda Lima'][i % 4], atendimentos: [9, 4, 2, 6][i % 4], ultima_visita: mais(-(2 + i * 3)), faltas: [0, 2, 0, 1][i % 4], cancelamentos: [1, 3, 0, 0][i % 4], cancelamentos_tardios: [0, 2, 0, 0][i % 4], remarcacoes: [2, 1, 0, 0][i % 4] })),
  // 3.60: completa a conta que nasceu pelo Google; depois, a demo segue como cliente de sempre
  completar_perfil: ({ nome_, fone_, nascimento_ }) => {
    if (String(fone_ ?? '').replace(/\D/g, '').endsWith('0115')) return { ok: false, em_uso: true, motivo: 'Esse WhatsApp já está em uso e não dá pra cadastrar de novo. Se a conta é sua, entre por ela.' }
    const c = clientes.find((x) => x.id === 'g1')
    c.phone = fone_; if (nome_) c.full_name = nome_; if (nascimento_) c.nascimento = nascimento_
    c.aceitou_termos_em = new Date().toISOString(); c.termos_versao = '2026-09-24'
    try { localStorage.setItem('mimo-demo-papel', 'cliente') } catch { /* nada */ }
    return { ok: true, phone: fone_, encaixes: 1, agendas: 1 }
  },
  equipe_conferir_contato: ({ fone }) => { const n = String(fone).replace(/\D/g, ''); return { caso: n.endsWith('0115') ? 'fone_de_outra' : n.endsWith('0116') ? 'outro_salao' : n.endsWith('0117') ? 'tem_conta' : 'livre' } },
  telefone_disponivel: ({ fone }) => (String(fone).replace(/\D/g, '').endsWith('0115') ? { disponivel: false, em_uso: true, motivo: 'Esse WhatsApp já está em uso e não dá pra cadastrar de novo. Se o número é seu, fale com o suporte.' } : { disponivel: true }),
  pedir_troca_whatsapp: ({ novo }) => ({ via: 'whatsapp', para: novo, expira_em: mais(0) }),
  confirmar_troca_whatsapp: () => ({ ok: true }),
  meu_perfil_resumo: () => ({ desde: '2025-01-10T12:00:00Z', atendimentos: 14, proximos: 2, agendas: 1, favoritas: 2, saldo_cents: 3000 }),
  contar_publico: ({ publico }) => ({ minhas_clientes: { pessoas: 38, celulares: 11 }, clientes: { pessoas: 124, celulares: 37 }, equipe: { pessoas: 4, celulares: 3 }, todos: { pessoas: 612, celulares: 158 }, so_clientes: { pessoas: 540, celulares: 131 }, profissionais: { pessoas: 61, celulares: 24 }, donas: { pessoas: 11, celulares: 3 }, salao: { pessoas: 128, celulares: 40 } }[publico] ?? { pessoas: 0, celulares: 0 }),
  enviar_recado: () => ({ id: 'r-novo', destinatarios: 38, celulares: 11 }),
  // 5.90: Retornos
  // 5.90: retorno ao concluir: o dia do prazo e os horários livres da profissional; com outro dia, os daquele dia
  retorno_sugerir: ({ appointment, comanda, dia }) => ({ origem: appointment ?? comanda ?? 'x', prazo: 21, dia: dia || mais(21), horas: dia ? ['09:30', '11:00', '15:00'] : ['14:00', '15:30', '16:30'], preferida: dia ? '09:30' : '14:00' }),
  retorno_marcar: () => ({ ok: true }),
  retornos_do_salao: () => ({ ...RETORNOS, config: { ...RET_CFG, canal_ok: true, assistente: true, servicos_com_prazo: 4 }, resumo: { semana: 3, atrasadas: 2, chamadas: RETORNOS.chamadas.length, voltaram: RETORNOS.voltaram.length, valor: 275 } }),
  retornos_config_salvar: ({ cfg }) => { Object.assign(RET_CFG, cfg); return { ok: true } },
  retorno_chamar: ({ retorno }) => { const i = RETORNOS.para_chamar.findIndex((x) => x.id === retorno); if (i >= 0) { const [x] = RETORNOS.para_chamar.splice(i, 1); RETORNOS.chamadas.unshift({ ...x, chamada_em: mais(0), como: 'manual' }) } return { ok: true, enviado: true } },
  // 5.82: as novidades da MIMO para os salões (janela no painel) e a tela de escrever, na Plataforma
  // 5.101.0 (413): enquetes. No painel do salão a janela só aparece no demo com localStorage mimo-demo-enquete = "1"
  // (para não entrar por cima de tudo); na Plataforma há duas de exemplo, com resultado.
  enquete_para_mim: () => { let liga = false; try { liga = localStorage.getItem('mimo-demo-enquete') === '1' } catch { /* sem armazenamento */ }
    const e = ENQUETES.find((x) => !x.encerrada_em && !x.respondi); return liga && e ? { id: e.id, pergunta: e.pergunta, texto: e.texto, opcoes: e.opcoes, comentario: e.comentario } : null },
  enquete_vista: () => ({ ok: true }),
  enquete_responder: async ({ id_, opcao_, comentario_ } = {}) => { const e = ENQUETES.find((x) => x.id === id_); if (!e) throw new Error('Enquete não encontrada.')
    await new Promise((r) => setTimeout(r, 500))
    if (String(comentario_ ?? '').includes('erro')) throw new Error('Não deu para gravar a resposta agora.')   // para ver o erro na janela
    e.respondi = true; e.por_opcao[opcao_] += 1; e.respostas.unshift({ opcao: opcao_, comentario: e.comentario ? comentario_ : null, respondida_em: new Date().toISOString(), pessoa: 'Mel Tedesco', salao: 'Studio Mel' }); return { ok: true } },
  plataforma_enquetes: () => ENQUETES.map((e) => ({ id: e.id, pergunta: e.pergunta, texto: e.texto, opcoes: e.opcoes, comentario: e.comentario, publico: e.publico, publicada_em: e.publicada_em, encerrada_em: e.encerrada_em,
    alcance: e.alcance, viram: e.viram, respostas: e.respostas.length, comentarios: e.respostas.filter((r) => r.comentario).length, por_opcao: e.opcoes.map((_, i) => e.respostas.filter((r) => r.opcao === i).length) })),
  plataforma_enquete: ({ id_ } = {}) => { const e = ENQUETES.find((x) => x.id === id_); return { id: id_, respostas: e?.respostas ?? [], faltam: e?.faltam ?? [] } },
  plataforma_enquete_publicar: ({ e } = {}) => { if (String(e?.pergunta ?? '').trim().length < 8) throw new Error('A pergunta precisa ter de 8 a 120 letras.')
    ENQUETES.unshift({ ...e, id: 'eq' + (ENQUETES.length + 1), publicada_em: new Date().toISOString(), encerrada_em: null, alcance: 42, viram: 0, respostas: [], por_opcao: (e.opcoes ?? []).map(() => 0), faltam: [] }); return { id: ENQUETES[0].id, alcance: 42 } },
  plataforma_enquete_encerrar: ({ id_ } = {}) => { const e = ENQUETES.find((x) => x.id === id_); if (e) e.encerrada_em = new Date().toISOString(); return { ok: Boolean(e) } },
  novidades_para_mim: () => (NOVIDADES_VISTAS ? [] : NOVIDADES.filter((x) => !x.retirada_em).slice(0, 2)),
  novidades_publicadas: () => NOVIDADES.filter((x) => !x.retirada_em),
  novidade_vista: () => { NOVIDADES_VISTAS = true; return { ok: true } },
  plataforma_novidades: () => NOVIDADES.map((x, i) => ({ ...x, alcance: 42, vistas: [9, 31, 40][i] ?? 0 })),
  plataforma_novidade_publicar: ({ n }) => { NOVIDADES.unshift({ ...n, id: 'nv' + (NOVIDADES.length + 1), publicada_em: new Date().toISOString(), retirada_em: null }); return { id: NOVIDADES[0].id, alcance: 42 } },
  plataforma_novidade_retirar: ({ id_ }) => { const x = NOVIDADES.find((v) => v.id === id_); if (x) x.retirada_em = new Date().toISOString(); return { ok: true } },
  meus_recados: ({ salao }) => salao
    ? [{ id: 'r1', publico: 'clientes', titulo: 'Sexta com horários extras', corpo: 'Abrimos até as 21h. Corre que a agenda está no app!', url: '/cliente/home', destinatarios: 118, celulares: 34, criado_em: mais(-3), autor_nome: 'Mel Tedesco' }, { id: 'r2', publico: 'equipe', titulo: 'Reunião quinta 9h', corpo: 'Café por conta da casa ☕', url: null, destinatarios: 4, celulares: 3, criado_em: mais(-9), autor_nome: 'Mel Tedesco' }]
    : [{ id: 'r3', publico: 'minhas_clientes', titulo: 'Voltei de férias 💅', corpo: 'Agenda aberta a partir de segunda. Quem marcar essa semana ganha nail art simples.', url: '/cliente/home', destinatarios: 35, celulares: 9, criado_em: mais(-12), autor_nome: 'Ana Oliveira' }],
  minhas_trazidas: () => [{ client_id: 'c1', nome: 'Juliana Prado', entrou_em: mais(-40), como: 'qr', ultima_visita: mais(-2) }, { client_id: 'c3', nome: 'Carla Mendes', entrou_em: mais(-20), como: 'link', ultima_visita: mais(-5) }],
  meus_saloes: () => [],
  minha_parceria: () => null,
  pdv_dia: ({ dia } = {}) => {
    const hoje = dia || mais(0)
    if (dia && dia !== mais(0)) return { dia, agenda: dia < mais(0) ? [{ id: 'apv-' + dia, start_time: '10:00:00', end_time: '11:00:00', status: 'concluido', client_id: 'c1', cliente: 'Juliana Silva', professional_id: 'pr1', profissional: 'Ana Oliveira', servico: 'Escova', price_cents: 6000, pago_cents: 0, itens: [], comanda_id: 'cmv', atendimentos: 4, faltas: 0 }, ...(dia === mais(-1) ? [{ id: 'aps2', start_time: '14:00:00', end_time: '15:00:00', status: 'concluido', client_id: null, cliente: 'Renata Dias', telefone: '13999990000', professional_id: 'pr3', profissional: 'Bia Santos', servico: 'Corte feminino', price_cents: 6500, pago_cents: 0, itens: [], comanda_id: null, atendimentos: 1, faltas: 0 }] : [])] : [{ id: 'apf-' + dia, start_time: '14:00:00', end_time: '15:00:00', status: 'confirmado', client_id: 'c2', cliente: 'Carla Mendes', professional_id: 'pr2', profissional: 'Camila Rocha', servico: 'Corte feminino', price_cents: 8000, pago_cents: 0, itens: [], comanda_id: null, atendimentos: 2, faltas: 0 }], comandas: [], caixa: { total_cents: 0, por_forma: [], por_profissional: [] } }
    const linhas = [['ap1', 'c1', 'pr1', 'sv2', '09:00:00', '10:30:00', 'concluido', 8500, 0], ['apx1', 'c2', 'pr2', 'sv7', '10:30:00', '11:15:00', 'confirmado', 6000, 3000], ['apx2', 'c3', 'pr1', 'sv1', '11:00:00', '11:45:00', 'confirmado', 0, 0], ['apx3', 'c4', 'pr3', 'sv4', '14:00:00', '15:00:00', 'pendente', 6500, 0], ['apx4', 'c5', 'pr2', 'sv3', '15:30:00', '16:30:00', 'confirmado', 12000, 0], ['apx5', 'c2', 'pr4', 'sv1', '11:15:00', '12:00:00', 'confirmado', 3500, 0]]
    return {
      dia: hoje,
      agenda: linhas.map(([id, cid, pid, sid, ini, fim, status, preco, pago], i) => { const s = servicos.find((x) => x.id === sid); const p = profissionais.find((x) => x.id === pid); const cl = clientes.find((x) => x.id === cid); const pref = ['pr1', 'pr1', null, 'pr3', 'pr2', 'pr1'][i]; return { id, start_time: ini, end_time: fim, status, client_id: cid, cliente: cl?.full_name ?? 'Cliente', telefone: cl?.phone ?? null, professional_id: pid, profissional: p?.name, servico: s?.name, price_cents: preco, pago_cents: pago, itens: s ? [{ service_id: s.id, nome: s.name, preco_cents: preco, duracao: s.duration_minutes, qtd: 1 }] : [], comanda_id: id === 'ap1' ? 'cm1' : null, avaliacao: id === 'ap1' ? { nota: 5, comentario: 'Amei, saiu perfeita! A Ana é um amor.', em: hoje + 'T11:10:00' } : null, atendimentos: [9, 3, 0, 6, 1, 3][i], ultima_visita: [mais(-12), mais(-20), null, mais(-40), mais(-90), mais(-20)][i], faltas: [0, 0, 0, 1, 0, 0][i], preferida_id: pref, preferida: pref ? profissionais.find((x) => x.id === pref)?.name : null } }).sort((x, y) => x.start_time.localeCompare(y.start_time)),
      comandas: [{ id: 'cm1', fechada_em: hoje + 'T10:32:00', cliente: 'Juliana Silva', profissional: 'Ana Oliveira', professional_id: 'pr1', total_cents: 8500, desconto_cents: 0, sinal_app_cents: 0, status: 'fechada', itens: [{ nome: 'Escova' }], appointment_id: 'ap1', pagamentos: [{ forma: 'pix', valor_cents: 8500 }] }],
      caixa: { total_cents: 8500, balcao_cents: 8500, app_cents: 0, por_forma: [{ forma: 'pix', valor_cents: 8500 }], por_profissional: [{ professional_id: 'pr1', nome: 'Ana Oliveira', valor_cents: 8500, comandas: 1 }] },
    }
  },
  // 4.56: a ocupação olhando para a frente
  ocupacao_do_salao: () => { const eq = profissionais.filter((p) => p.active !== false).slice(0, 5).map((p, i) => ({ professional_id: p.id, nome: p.name, mes_abertos: 216 * 60, mes_marcados: [92, 61, 44, 18, 6][i] * 60, mes_horarios: [74, 48, 37, 15, 5][i], semana_abertos: 54 * 60, semana_marcados: [26, 14, 9, 3, 0][i] * 60, semana_horarios: [21, 12, 8, 3, 0][i] })); const soma = (k) => eq.reduce((t, x) => t + x[k], 0); return { mes: { abertos: soma('mes_abertos'), marcados: soma('mes_marcados'), horarios: soma('mes_horarios') }, semana: { abertos: soma('semana_abertos'), marcados: soma('semana_marcados'), horarios: soma('semana_horarios') }, equipe: eq } },
  // 4.54: excluir o perfil de uma profissional
  equipe_excluir_previa: () => ({ nome: 'Camila Rocha', tem_conta: true, avaliacoes: 12, atendimentos: 148, futuros: DEMO_FUTUROS.n, preferida_de: 4 }),
  equipe_cancelar_futuros: () => { const n = DEMO_FUTUROS.n; DEMO_FUTUROS.n = 0; return { ok: true, cancelados: n } },
  equipe_excluir: () => ({ ok: true, apagada: false, guardou_historico: true }),
  // 4.51: acessos ao painel (administração e recepção)
  acessos_do_salao: () => ({ limite: 3, lista: ACESSOS_DEMO.map((x) => ({ ...x })) }),
  acesso_painel_criar: ({ papel_, nome_, email_, telefone_ }) => { const a = { id: 'acp' + (ACESSOS_DEMO.length + 2), papel: papel_, nome: nome_, email: email_, telefone: telefone_, ativo: false, token: 'a'.repeat(32), criado_em: new Date().toISOString() }; ACESSOS_DEMO.push(a); return { ok: true, ...a } },
  acesso_painel_tirar: ({ id_ }) => { const i = ACESSOS_DEMO.findIndex((x) => x.id === id_); if (i >= 0) ACESSOS_DEMO.splice(i, 1); return { ok: true } },
  acesso_painel_ver: () => ({ salao: { nome: 'Studio Mel', logo_url: null, cidade: 'Santos' }, papel: 'recepcao', nome: 'Rita Souza', email: 'rita@exemplo.com', usado: false }),
  acesso_painel_ativar: () => ({ ok: true, salao: 'Studio Mel', papel: 'recepcao' }),
  // 4.43: valor a combinar
  informar_valor: ({ valor_cents, cortesia_ }) => (cortesia_ ? { ok: true, cortesia: true } : { ok: true, price_cents: valor_cents }),
  atendimentos_sem_valor: () => [
    { id: 'sv-1', date: mais(-1), start_time: '15:00:00', cliente: 'Carla Mendes', servico: 'Mechas', profissional: 'Ana Oliveira', pago_cents: 0 },
    { id: 'sv-2', date: mais(-3), start_time: '10:30:00', cliente: 'Beatriz Costa', servico: 'Penteado', profissional: 'Bia Santos', pago_cents: 0 },
  ],
  pdv_fechar: ({ comanda }) => ({ ok: true, comanda_id: 'cm-novo', appointment_ids: comanda?.appointment_ids ?? [], cupom: Boolean(comanda?.client_id) && comanda?.enviar_cupom !== false, total_cents: (comanda?.itens ?? []).reduce((s, i) => s + i.preco_cents * (i.qtd ?? 1), 0) - (comanda?.desconto_cents ?? 0) }),
  pdv_estornar: () => ({ ok: true }),
  onboarding_salvar: ({ passo }) => ({ ok: true, passo: passo ?? 1 }),
  abrir_negocio: ({ tipo }) => ({ ok: true, salao_id: SALAO, tipo }),
  preferir_marketing: ({ ok }) => ({ ok: true, marketing_ok: Boolean(ok) }),
  // concluir o onboarding e ativar mudam o salão do demo na hora, como no banco
  onboarding_concluir: () => { try { localStorage.removeItem('mimo-demo-onboarding') } catch { /* nada */ } const q = new Date().toISOString(); TABELAS.salons[0].onboarding_concluido_em = q; TABELAS.salon_members[0].salons.onboarding_concluido_em = q; return { ok: true } },
  onboarding_horarios: ({ horarios }) => ({ ok: true, dias: (horarios ?? []).length }),
  trocar_tipo_negocio: ({ novo }) => ({ ok: true, tipo: novo }),
  virar_salao: () => { TABELAS.salons[0].tipo = 'salao'; TABELAS.salons[0].dona_atende = true; return { ok: true, tipo: 'salao' } },
  equipe_por_codigo: () => ({ id: SALAO, nome: 'Studio Mel', cidade: 'Santos', logo_url: null, tipo: 'salao', quantas: 4 }),
  entrar_na_equipe: () => ({ ok: true, salao: 'Studio Mel' }),
  avaliacoes_do_periodo: ({ de, ate }) => {
    const ps = profissionais.filter((p) => p.active).slice(0, 3)
    const lista = [
      ['r1', mais(-1), 'Juliana Silva', ps[0], 'Escova', 5, 'Amei, saiu perfeita! A Ana é um amor.'], ['r2', mais(-2), 'Carla Mendes', ps[1], 'Corte feminino', 4, null], ['r3', mais(-4), 'Mariana Souza', ps[0], 'Manicure', 5, 'Unhas impecáveis, como sempre.'],
      ['r4', mais(-6), 'Beatriz Costa', ps[2], 'Spa dos pés', 3, 'Demorou pra começar, mas o serviço foi bom.'], ['r5', mais(-9), 'Juliana Prado', ps[0], 'Coloração', 5, null], ['r6', mais(-12), 'Carla Mendes', ps[1], 'Escova', 2, 'Saí com o cabelo ainda úmido.'],
      ['r7', mais(-15), 'Ana Beatriz', ps[2], 'Massagem relaxante', 5, 'Melhor massagem da cidade.'], ['r8', mais(-20), 'Juliana Silva', ps[0], 'Escova', 4, null],
    ].filter(([, d]) => d >= de && d <= ate).map(([id, dia, cliente, p, servico, nota, comentario]) => ({ id, em: dia + 'T15:20:00', dia, appointment_id: 'ap-' + id, cliente, professional_id: p?.id, profissional: p?.name, servico, nota, comentario }))
    const grupo = (chave, rotulo) => { const m = new Map(); for (const x of lista) { const k = x[chave]; if (!m.has(k)) m.set(k, []); m.get(k).push(x) } return [...m.entries()].map(([k, xs]) => ({ [chave]: k, [rotulo]: xs[0][rotulo], quantas: xs.length, media: Math.round((xs.reduce((t, x) => t + x.nota, 0) / xs.length) * 100) / 100, cinco: xs.filter((x) => x.nota === 5).length, baixas: xs.filter((x) => x.nota <= 3).length, atendimentos: xs.length * 3 })).sort((a, b) => b.media - a.media || b.quantas - a.quantas) }
    const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 }; lista.forEach((x) => { dist[x.nota] += 1 })
    return { de, ate, total: { quantas: lista.length, media: lista.length ? Math.round((lista.reduce((t, x) => t + x.nota, 0) / lista.length) * 100) / 100 : null, com_comentario: lista.filter((x) => x.comentario).length, atendimentos: lista.length * 3, distribuicao: dist },
      por_profissional: grupo('professional_id', 'profissional').map((g) => ({ ...g, nome: g.profissional })), por_servico: grupo('servico', 'servico'), lista }
  },
  salao_cota_padrao: ({ pct, base }) => ({ cota_pct: pct, base: base ?? 'liquido' }),
  projecao_semanal: ({ inicio, prof }) => {
    const seg = inicio ?? mais(0)
    const dias = [...Array(7)].map((_, i) => { const d = new Date(seg + 'T12:00:00'); d.setDate(d.getDate() + i); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
    const hoje = mais(0)
    const fator = prof ? 0.3 : 1
    const linhas = dias.map((dia, i) => { const n = Math.round([6, 5, 7, 4, 8, 9, 0][i] * fator); const preco = n * 7500; const passado = dia < hoje; const ehHoje = dia === hoje; const conc = passado ? n : ehHoje ? Math.floor(n / 2) : 0; const pend = passado ? 0 : Math.floor(n / 4); const conf = n - conc - pend; return { dia, horarios: n, confirmados: conf, pendentes: pend, concluidos: conc, faltas: passado && n > 5 ? 1 : 0, previsto_cents: preco, confirmado_cents: conf * 7500, pendente_cents: pend * 7500, realizado_cents: conc * 7500, sinal_cents: (conf + pend) * 2500, perdido_cents: passado && n > 5 ? 6000 : 0, minutos_marcados: n * 55, minutos_abertos: i === 6 ? 0 : 4 * 540 * fator } })
    const soma = (k) => linhas.reduce((t, x) => t + x[k], 0)
    const ps = profissionais.filter((p) => p.active).slice(0, 4)
    return { inicio: seg, fim: dias[6], hoje, dias: linhas,
      padrao: { cota_pct: 50, base: 'liquido' },
      total: { horarios: soma('horarios'), confirmados: soma('confirmados'), pendentes: soma('pendentes'), concluidos: soma('concluidos'), faltas: soma('faltas'), previsto_cents: soma('previsto_cents'), confirmado_cents: soma('confirmado_cents'), pendente_cents: soma('pendente_cents'), realizado_cents: soma('realizado_cents'), sinal_cents: soma('sinal_cents'), perdido_cents: soma('perdido_cents'), equipe_cents: Math.round(soma('previsto_cents') * 0.5), casa_cents: Math.round(soma('previsto_cents') * 0.5), ticket_medio_cents: soma('horarios') ? Math.round(soma('previsto_cents') / soma('horarios')) : 0, minutos_marcados: soma('minutos_marcados'), minutos_abertos: soma('minutos_abertos') },
      por_profissional: (prof ? ps.filter((p) => p.id === prof) : ps).map((p, i) => ({ professional_id: p.id, nome: p.name, horarios: [12, 10, 9, 8][i], pendentes: [2, 1, 1, 0][i], previsto_cents: [90000, 75000, 67500, 60000][i], realizado_cents: [37500, 30000, 22500, 15000][i], sinal_cents: [15000, 12500, 10000, 7500][i], cota_pct: [40, 50, 50, 50][i], contrato: i === 0, equipe_cents: [36000, 37500, 33750, 30000][i], casa_cents: [54000, 37500, 33750, 30000][i], minutos_marcados: [660, 550, 495, 440][i], minutos_abertos: [3240, 3240, 2700, 2160][i] })),
      semanas: [-4, -3, -2, -1, 0].map((k) => { const d = new Date(seg + 'T12:00:00'); d.setDate(d.getDate() + k * 7); const ini = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const base = [241000, 258500, 231000, 268500, soma('previsto_cents')][k + 4]; return { inicio: ini, previsto_cents: k === 0 ? base : base + 12000, realizado_cents: k === 0 ? soma('realizado_cents') : base, horarios: k === 0 ? soma('horarios') : 30 + k } }),
      semana_passada: { realizado_cents: 268500, horarios: 36 } }
  },
  casa_decide: ({ aceitou }) => ({ ok: true, status: aceitou ? 'confirmado' : 'cancelado' }),
  salao_avisa_profissional: ({ avisa }) => { if (typeof avisa === 'boolean') demoAvisaProfissional = avisa; return demoAvisaProfissional },
  salao_aceite: ({ modo, minutos, no_silencio }) => ({ modo, minutos: minutos ?? 60, no_silencio: no_silencio ?? 'confirma', profissionais_ajustadas: modo === 'profissional' ? 0 : 4 }),
  pdv_repasse: ({ de, ate }) => {
    const ps = profissionais.filter((p) => p.active).slice(0, 3)
    const itens = [
      ['i1', mais(0), 'Juliana Silva', ps[0], 'Coloração', 22000, 1000, 40, 'liquido'], ['i2', mais(0), 'Juliana Silva', ps[0], 'Escova Simples', 7000, 0, 40, 'liquido'], ['i3', mais(0), 'Juliana Silva', ps[1], 'Pedicure', 4000, 0, null, null],
      ['i4', mais(-1), 'Carla Mendes', ps[1], 'Manicure', 3500, 0, null, null], ['i5', mais(-1), 'Carla Mendes', ps[0], 'Corte feminino', 9000, 500, 40, 'liquido'], ['i6', mais(-2), 'Mariana Souza', ps[2], 'Spa dos pés', 6500, 0, 50, 'bruto'],
      ['i7', mais(-3), 'Beatriz Costa', ps[2], 'Massagem relaxante', 13000, 0, 50, 'bruto'], ['i8', mais(-4), 'Juliana Prado', ps[0], 'Botox', 10000, 0, 40, 'liquido'],
    ].filter(([, d]) => d >= de && d <= ate).map(([id, dia, cliente, p, nome, valor, desc, cota, base]) => ({ id, dia, fechada_em: dia + 'T15:20:00', comanda_id: 'cm-' + id, cliente, professional_id: p?.id, profissional: p?.name, nome, qtd: 1, valor_cents: valor, desconto_cents: desc, liquido_cents: valor - desc, cota_pct: cota, repasse_cents: cota == null ? null : Math.round((base === 'liquido' ? valor - desc : valor) * cota / 100) }))
    const por = ps.map((p) => { const meus = itens.filter((i) => i.professional_id === p.id).map((i) => (i.cota_pct == null ? { ...i, cota_pct: 50, repasse_cents: Math.round(i.liquido_cents / 2) } : i)); const cota = meus.find((i) => i.cota_pct !== 50); const liq = meus.reduce((t, i) => t + i.liquido_cents, 0); const rep = meus.reduce((t, i) => t + (i.repasse_cents ?? 0), 0); return { professional_id: p.id, nome: p.name, comandas: new Set(meus.map((i) => i.comanda_id)).size, itens: meus.length, bruto_cents: meus.reduce((t, i) => t + i.valor_cents, 0), desconto_cents: meus.reduce((t, i) => t + i.desconto_cents, 0), liquido_cents: liq, contrato: cota ? { origem: 'contrato', parceria_id: 'pc-' + p.id, cota_pct: cota.cota_pct, base_calculo: 'liquido', periodicidade: 'semanal' } : { origem: 'casa', parceria_id: null, cota_pct: 50, base_calculo: 'liquido', periodicidade: null }, repasse_cents: rep, casa_cents: liq - rep } }).filter((x) => x.itens > 0).sort((a, b) => b.liquido_cents - a.liquido_cents)
    return { de, ate, padrao: { cota_pct: 50, base: 'liquido' }, total: { bruto_cents: itens.reduce((t, i) => t + i.valor_cents, 0), desconto_cents: itens.reduce((t, i) => t + i.desconto_cents, 0), liquido_cents: itens.reduce((t, i) => t + i.liquido_cents, 0), repasse_cents: itens.reduce((t, i) => t + (i.repasse_cents ?? 0), 0), comandas: new Set(itens.map((i) => i.comanda_id)).size, itens: itens.length }, por_profissional: por, itens }
  },
  comprovante_da_comanda: () => ({ id: 'cmv', fechada_em: mais(-12) + 'T09:48:00', status: 'fechada', itens: [{ nome: 'Manicure', preco_cents: 3500, qtd: 1 }, { nome: 'Esmaltação em gel', preco_cents: 7500, qtd: 1 }], subtotal_cents: 11000, desconto_cents: 1000, total_cents: 10000, sinal_app_cents: 3500, pagamentos: [{ forma: 'app', valor_cents: 3500, troco_cents: 0, detalhe: 'sinal pago pelo app' }, { forma: 'dinheiro', valor_cents: 4000, recebido_cents: 5000, troco_cents: 1000 }, { forma: 'credito', valor_cents: 2500, parcelas: 1, detalhe: 'Stone' }], atendida_por: 'Ana Oliveira', appointment_id: 'ap3', dia: mais(-12), hora: '09:00:00', salao: { id: SALAO, nome: 'Studio Mel', tipo: 'salao', endereco: 'Rua das Flores, 120 · Gonzaga', cidade: 'Santos', cnpj: '12.345.678/0001-95', logo_url: null }, cliente: 'Juliana Silva' }),
  mover_horario: () => ({ ok: true, appointment_id: 'ap-movido' }),
  adicionar_servico_ao_horario: () => ({ ok: true, esticou: true }),
  pdv_dias: ({ de, ate }) => { const out = []; for (let d = de; d <= ate; d = (() => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + 1); return x.toISOString().slice(0, 10) })()) { const n = (new Date(d + 'T12:00:00').getDay() + 3) % 5; out.push({ dia: d, quantos: n, concluidos: d < mais(0) ? n : 0, valor_cents: n * 6500 }) } return out },
  pdv_historico: () => [
    { id: 'h1', dia: mais(-12), hora: '09:00:00', status: 'concluido', servico: 'Manicure', profissional: 'Ana Oliveira', price_cents: 3500, pago_cents: 0, itens: [{ nome: 'Manicure', preco_cents: 3500 }], comanda: { total_cents: 3500, pagamentos: [{ forma: 'pix', valor_cents: 3500 }] }, avaliacao: 5, comentario: 'Unhas impecáveis, como sempre.' },
    { id: 'h2', dia: mais(-30), hora: '16:00:00', status: 'concluido', servico: 'Spa dos pés', profissional: 'Fernanda Lima', price_cents: 6500, pago_cents: 3250, itens: [], comanda: { total_cents: 6500, pagamentos: [{ forma: 'app', valor_cents: 3250 }, { forma: 'dinheiro', valor_cents: 3250 }] }, avaliacao: null },
    { id: 'h3', dia: mais(-58), hora: '11:00:00', status: 'faltou', servico: 'Escova', profissional: 'Camila Rocha', price_cents: 6000, pago_cents: 0, itens: [], comanda: null, avaliacao: null },
    { id: 'h4', dia: mais(-95), hora: '10:00:00', status: 'concluido', servico: 'Esmaltação em gel', profissional: 'Ana Oliveira', price_cents: 7500, pago_cents: 0, itens: [{ nome: 'Esmaltação em gel', preco_cents: 7500 }, { nome: 'Pedicure', preco_cents: 4000 }], comanda: { total_cents: 11500, pagamentos: [{ forma: 'credito', valor_cents: 11500 }] }, avaliacao: 4 },
  ],
  parcerias_da_equipe: () => profissionais.filter((p) => p.active).map((p, i) => ({ professional_id: p.id, nome: p.name, parceria_id: null, status: i === 0 ? 'vigente' : 'sem_contrato', homologacao: i === 0 ? 'homologado' : null })),
  novo_codigo: () => 'NOV4B7',
  novo_codigo_do_salao: () => 'SAL9Q2',
  plataforma_kpis: () => ({
    saloes: { valor: 2, anterior: 1, serie: [1, 1, 1, 1, 2, 2, 2, 2] }, autonomas: { valor: 2, anterior: 2, serie: [1, 1, 2, 2, 2, 2, 2, 2] },
    profissionais: { valor: 6, anterior: 5, serie: [4, 4, 5, 5, 5, 6, 6, 6] }, clientes: { valor: 8, anterior: 6, serie: [3, 4, 4, 5, 6, 6, 7, 8] },
    vinculos: { valor: 8, anterior: 7, serie: [2, 3, 4, 5, 6, 7, 7, 8] }, contas_7d: { valor: 10, anterior: 8, serie: [2, 3, 2, 5, 4, 6, 8, 10] },
    atendimentos_mes: { valor: 10, anterior: 9, serie: [6, 7, 9, 8, 10, 9, 11, 10] }, marcados: { valor: 18, anterior: 17, serie: [12, 14, 13, 16, 15, 17, 17, 18] },
    sem_vinculo: { valor: 1, anterior: null, serie: null }, whats_hoje: { enviadas: 0, na_fila: 0, falharam: 0 }, whats_falhas_24h: 0, emails: { enviados: 0, na_fila: 1, falharam: 0 } }),
  plataforma_atividade: () => [
    { tipo: 'salao', titulo: 'Novo salão cadastrado', detalhe: 'Espaço Mel foi adicionado à plataforma', quando: new Date(Date.now() - 2 * 3600e3).toISOString() },
    { tipo: 'profissional', titulo: 'Profissional criada', detalhe: 'Carla Nunes foi cadastrada', quando: new Date(Date.now() - 4 * 3600e3).toISOString() },
    { tipo: 'cliente', titulo: 'Nova conta', detalhe: 'Renata Alves · cliente', quando: new Date(Date.now() - 5 * 3600e3).toISOString() },
    { tipo: 'atendimento', titulo: 'Atendimento concluído', detalhe: 'Escova · Camila Duarte com Ana Oliveira', quando: new Date(Date.now() - 26 * 3600e3).toISOString() },
    { tipo: 'vinculo', titulo: 'Cliente entrou na agenda', detalhe: 'Mariana Silva → Espaço Mel · por qr', quando: new Date(Date.now() - 27 * 3600e3).toISOString() },
  ],
  plataforma_vinculos: () => [
    { id: 'v1', pessoa: 'Mariana Silva', contato: '(11) 9 8765-4321', origem: 'Código da Ana Oliveira', origem_tipo: 'profissional', destino: 'Espaço Mel', destino_tipo: 'salao', canal: 'qr', ativo: true, criado_em: new Date(Date.now() - 3600e3).toISOString() },
    { id: 'v2', pessoa: 'Juliana Souza', contato: 'juliana@email.com', origem: 'Código do salão', origem_tipo: 'salao', destino: 'Espaço Mel', destino_tipo: 'salao', canal: 'link', ativo: true, criado_em: new Date(Date.now() - 4 * 3600e3).toISOString() },
    { id: 'v3', pessoa: 'Carla Mendes', contato: 'carla@email.com', origem: 'Código da Ana Oliveira', origem_tipo: 'profissional', destino: 'Agenda Mel', destino_tipo: 'salao', canal: 'cadastro', ativo: true, criado_em: new Date(Date.now() - 30 * 3600e3).toISOString() },
    { id: 'v4', pessoa: 'Bia Costa', contato: '(11) 9 9988-7766', origem: 'Encaixe pelo telefone', origem_tipo: 'salao', destino: 'Espaço Mel', destino_tipo: 'salao', canal: 'encaixe', ativo: false, criado_em: new Date(Date.now() - 40 * 3600e3).toISOString(), saiu_em: new Date().toISOString() },
    { id: 'v5', pessoa: 'Rafaela Ferreira', contato: 'rafa@email.com', origem: 'Código da Beatriz Lima', origem_tipo: 'profissional', destino: 'Espaço Mel', destino_tipo: 'salao', canal: 'link', ativo: true, criado_em: '2024-05-12T12:00:00Z' },
  ],
  plataforma_funil: () => ({ contas: 42, com_vinculo: 29, sem_vinculo: 8, sairam: 5, canais: [{ canal: 'qr', quantos: 17 }, { canal: 'link', quantos: 12 }, { canal: 'cadastro', quantos: 8 }, { canal: 'agendamento', quantos: 5 }], destinos: [{ nome: 'Espaço Mel', tipo: 'salao', quantos: 26 }, { nome: 'Agenda Mel', tipo: 'salao', quantos: 2 }, { nome: 'Ana Oliveira', tipo: 'autonoma', quantos: 4 }] }),
  plataforma_logs: () => [
    { tipo: 'email', titulo: 'Convite enviado', detalhe: 'E-mail para juliana.silva@email.com', ok: true, quando: new Date(Date.now() - 12 * 60e3).toISOString() },
    { tipo: 'whatsapp', titulo: 'Lembrete disparado', detalhe: 'WhatsApp para +55 11 91234-5678', ok: true, quando: new Date(Date.now() - 28 * 60e3).toISOString() },
    { tipo: 'relogio', titulo: 'Relógio: mimo-fila', detalhe: '', ok: true, quando: new Date(Date.now() - 60e3).toISOString() },
    { tipo: 'whatsapp', titulo: 'WhatsApp falhou', detalhe: 'número não existe · 5511987654321', ok: false, quando: new Date(Date.now() - 2 * 3600e3).toISOString() },
  ],
  plataforma_series: () => Array.from({ length: 12 }, (_, i) => ({ fim: mais(-(7 * (11 - i))), atendimentos: [60, 72, 68, 80, 77, 90, 85, 96, 92, 101, 99, 108][i], faturamento_cents: [60, 72, 68, 80, 77, 90, 85, 96, 92, 101, 99, 108][i] * 7800, contas: [3, 5, 4, 6, 8, 7, 9, 10, 8, 12, 11, 13][i], vinculos: [2, 4, 4, 5, 7, 7, 8, 9, 9, 11, 10, 12][i], whats: [40, 48, 50, 61, 58, 70, 66, 75, 72, 80, 79, 88][i], faltas: [3, 2, 4, 2, 3, 1, 2, 3, 1, 2, 2, 1][i] })),
  plataforma_criar_salao: () => ({ ok: true, id: 's5', slug: 'novo-salao', codigo: 'NOV7Q2' }),
  // 4.61: o cadastro completo pela Plataforma (no demo o código do e-mail é 123456)
  // 4.73: o que a cliente já tem no dia. No demo é vazio; ?cruza=1 simula um corte das 14h às 15h, e &juntos=sim liga a chave do salão
  meus_horarios_no_dia: () => (typeof location !== 'undefined' && /cruza=1/.test(location.search)
    ? { permite: /juntos=sim/.test(location.search), horarios: [{ inicio: '14:00', fim: '15:00', servico: 'Corte feminino', profissional: 'Ana Oliveira', regiao: 'cabelo' }] }
    : { permite: false, horarios: [] }),
  encaixe_cruza: () => (typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-cruza') === '1' ? { inicio: '14:00', fim: '15:00', servico: 'Corte feminino', profissional: 'Ana Oliveira' } : null),
  // 4.79: os números que mandam o código de entrada
  codigo_canais_listar: () => ({ ligado: true, casa: 'mimo-casa', codigos_24h: 37, canais: [
    { id: 'cc1', instancia: 'mimo-codigo-1', numero: '5513999990001', rotulo: 'Chip 1', ativo: true, enviados: 212, falhas_seguidas: 0 },
    { id: 'cc2', instancia: 'mimo-codigo-2', numero: '5513999990002', rotulo: 'Chip 2', ativo: true, enviados: 198, falhas_seguidas: 4, ultimo_erro: 'instância desconectada' },
  ] }),
  // 5.12.3: a dona do salão, para o modo master (migração 310)
  salao_dona: () => ({ id: 'a1', nome: 'Mel Tedesco', foto: null }),
  // 5.5: limpar avisos (migração 307)
  limpar_avisos: () => 3,
  apagar_aviso: () => true,
  avisos_faxina: () => 0,
  // 5.0: a cliente do salão no encaixe (migração 302)
  salao_clientes_buscar: ({ busca }) => [
    { ficha_id: 'f1', client_id: null, nome: 'Carla Souza', telefone: '13999990003', tem_conta: false, sem_whatsapp: false },
    { ficha_id: null, client_id: 'c1', nome: 'Juliana Prado', telefone: '(13) 99812-0021', tem_conta: true, sem_whatsapp: false },
    { ficha_id: 'f2', client_id: null, nome: 'Dona Lourdes Alves', telefone: null, tem_conta: false, sem_whatsapp: true },
  ].filter((c) => !busca || c.nome.toLowerCase().includes(String(busca).toLowerCase()) || String(c.telefone ?? '').includes(String(busca).replace(/\D/g, '') || '#')),
  salao_cliente_cadastrar: ({ nome_, sobrenome_, telefone_, sem_whatsapp_ }) => ({ ok: true, ja_existia: false, ficha_id: 'f9', client_id: null, nome: `${nome_} ${sobrenome_}`, telefone: sem_whatsapp_ ? null : String(telefone_ ?? '').replace(/\D/g, ''), sem_whatsapp: Boolean(sem_whatsapp_), usa_mimo: !sem_whatsapp_ && String(telefone_ ?? '').replace(/\D/g, '').endsWith('0002') }),
  encaixar_cliente: ({ ficha }) => ({ ok: true, appointment_id: 'ap-novo', aviso: ficha === 'f2' ? 'sem_numero' : 'mimo' }),
  salao_clientes_sem_conta: () => [
    { ficha_id: 'f1', nome: 'Carla Souza', telefone: '13999990003', sem_whatsapp: false, cadastrada_em: new Date().toISOString(), atendimentos: 0, marcados: 1, ultima_visita: null, proximo: new Date(Date.now() + 2 * 86400e3).toISOString().slice(0, 10) },
    { ficha_id: 'f2', nome: 'Dona Lourdes Alves', telefone: null, sem_whatsapp: true, cadastrada_em: new Date(Date.now() - 9 * 86400e3).toISOString(), atendimentos: 2, marcados: 2, ultima_visita: new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10), proximo: null },
  ],
  salao_cliente_ficha: ({ ficha }) => (ficha === 'f2'
    ? { ficha_id: 'f2', nome: 'Dona Lourdes', sobrenome: 'Alves', telefone: null, tem_conta: false, bairro: 'Centro', cidade: 'Santos', uf: 'SP', observacoes: 'Prefere horário de manhã.' }
    : { ficha_id: ficha ?? null, nome: 'Carla', sobrenome: 'Souza', telefone: '13999990003', tem_conta: !ficha }),
  salao_cliente_salvar: () => ({ ok: true, ficha_id: 'f1' }),
  // 5.127.0: apagar a ficha de quem não tem conta. No demo, a Carla (f1) tem horário marcado e a Lourdes (f2) não
  salao_cliente_apagar: ({ ficha } = {}) => (ficha === 'f1' ? { ok: false, motivo: 'Ela tem 1 horário marcado para a frente. Cancele na agenda antes de apagar a ficha.' } : { ok: true, nome: 'Dona Lourdes Alves', atendimentos_guardados: 2 }),
  // 4.83: os números de teste (podem ter mais de uma conta)
  telefones_de_teste_listar: () => [{ chave: '1399990001', telefone: '13999990001', rotulo: 'Celular da equipe', contas: 3 }, { chave: '1399990002', telefone: '13999990002', rotulo: null, contas: 1 }],
  telefone_de_teste_salvar: () => ({ ok: true }),
  telefone_de_teste_apagar: () => ({ ok: false, motivo: 'Esse número tem 3 contas. Apague as contas de teste em Pessoas até sobrar uma, e aí tire o número da lista.' }),
  codigo_canal_salvar: () => ({ ok: true }),
  codigo_canal_apagar: () => ({ ok: true }),
  // 4.69: as leituras do QR do salão
  visita_qr_registrar: () => ({ ok: true, contou: true }),
  qr_do_salao: () => ({ novas_mes: 7, novas_total: 19, leituras_hoje: 3, leituras_mes: 42, de_clientes_mes: 31, sem_identificacao_mes: 11, origens: {}, ultima_leitura: {} }),
  plataforma_montar: () => ({ ok: true, montando: true }),
  plataforma_montagem_abrir: () => ({ ok: true, nos_meus_saloes: true, papel: 'admin' }),
  plataforma_codigo_enviar: () => ({ ok: true }),
  plataforma_codigo_conferir: ({ codigo_ }) => (String(codigo_) === '123456' ? { ok: true } : { ok: false, motivo: 'O código não confere. Peça para ela ler de novo.' }),
  plataforma_confiabilidade: () => ({ dias: 30, concluidos: 318, concluidos_sozinhos: 120, faltas: 14, cancelamentos: 22, cancelamentos_tardios: 9, cancelamentos_da_casa: 5, remarcacoes: 31, sem_resposta: 3, contestacoes: 1, profissionais_atencao: [{ id: 'pr3', nome: 'Fernanda Lima', faltas: 6, taxa: 18, sem_resposta: 2 }], faltosas: [{ id: 'c2', nome: 'Carla Menezes', faltas: 3, salao: 'Studio Mel' }, { id: 'c4', nome: 'Beatriz Souza', faltas: 2, salao: 'Espaço Bela' }, { id: 'c5', nome: 'Renata Lima', faltas: 1, salao: 'Studio Mel' }] }),
  plataforma_resumo: () => ({ saloes: 3, autonomas: 5, profissionais: 14, clientes: 212, vinculos: 240, clientes_sem_vinculo: 4, atendimentos_mes: 318, agendados_futuro: 97, novas_contas_7d: 11, whats_hoje: { na_fila: 2, enviadas: 41, falharam: 1 }, emails: { na_fila: 0, enviados: 58, falharam: 2 } }),
  plataforma_modelos: () => [
    { chave: 'lembrete_agendamento', grupo: 'cliente', titulo: 'Lembrete de véspera', descricao: 'Sai um dia antes do horário.', variaveis: ['nome','servico','profissional','quando','link'], padrao: '📅 *Amanhã tem horário marcado*\n\nOi, {nome}! Só passando pra lembrar:\n\n✨ {servico}\n👩 com *{profissional}*\n🗓️ {quando}\n\nResponda *1* pra confirmar, ou *2* se precisar remarcar.\n\n🔗 Sua agenda: {link}', texto: null, ordem: 10, envia: true, natureza: 'utilidade', sufixo: 'Responda 1 para confirmar ou 2 se precisar remarcar.' },
    { chave: 'agendamento_confirmado', grupo: 'cliente', titulo: 'Horário confirmado', descricao: 'Quando o horário é aceito.', variaveis: ['nome','servico','profissional','quando','link'], padrao: '✅ *Horário confirmado*\n\nOi, {nome}! Está tudo certo:\n\n✨ {servico}\n👩 com *{profissional}*\n🗓️ {quando}', texto: '✅ Fechado, {nome}! {servico} com {profissional}, {quando}. Te espero 💛', ordem: 20, envia: true, natureza: 'utilidade', sufixo: null },
    { chave: 'pedido_de_aceite', grupo: 'profissional', titulo: 'Pedido de horário', descricao: 'A profissional responde 1 ou 2.', variaveis: ['nome_agenda','servico','quando_longo','telefone_cliente','prazo'], padrao: '🔔 *Pedido de horário*\n\n👤 {nome_agenda}\n✨ {servico}\n🕒 {quando_longo}\n\nResponda *1* para aceitar ou *2* para recusar.', texto: null, ordem: 200, envia: true, natureza: 'utilidade', sufixo: null },
    { chave: 'resposta.confirmado', grupo: 'resposta', titulo: 'Cliente confirmou', descricao: 'Depois do "1".', variaveis: ['quando','profissional'], padrao: '✅ *Confirmado!* Te espero dia {quando}. 💛', texto: null, ordem: 300, envia: null, natureza: null, sufixo: null },
    { chave: 'ia.orientacao', grupo: 'ia', titulo: 'Orientação do agente', descricao: 'Quem ele é, como fala, o que nunca faz.', variaveis: [], padrao: 'Você é a assistente do MIMO, o app de agenda de um salão de beleza, falando com uma cliente pelo WhatsApp.\n\nComo você fala: curto, caloroso e direto...', texto: null, ordem: 600, envia: null, natureza: null, sufixo: null },
    { chave: 'push.agendamento_confirmado', grupo: 'push', titulo: 'Horário confirmado', descricao: 'Quando o horário da cliente é aceito ou marcado direto.', variaveis: ['titulo','texto','nome','servico','profissional','quando'], padrao: '{titulo}\n{texto}', texto: 'Tudo certo, {nome}! ✅\n{servico} com {profissional}, {quando}.', ordem: 700, envia: true, natureza: null, sufixo: null, exemplo: { titulo: 'Horário confirmado', texto: 'Manicure com Ana Oliveira dia 12/09 às 14:00.' } },
    { chave: 'push.lembrete_agendamento', grupo: 'push', titulo: 'Lembrete de véspera', descricao: 'Um dia antes do horário.', variaveis: ['titulo','texto','nome','servico','profissional','quando'], padrao: '{titulo}\n{texto}', texto: null, ordem: 705, envia: true, natureza: null, sufixo: null, exemplo: { titulo: 'Amanhã tem horário marcado', texto: 'Manicure com Ana Oliveira dia 12/09 às 14:00.' } },
    { chave: 'push.vaga_disponivel', grupo: 'push', titulo: 'Vaga da lista de espera', descricao: 'Abriu vaga para quem estava na fila.', variaveis: ['titulo','texto','nome','servico','profissional','quando'], padrao: '{titulo}\n{texto}', texto: null, ordem: 735, envia: false, natureza: null, sufixo: null, exemplo: { titulo: 'Abriu uma vaga! 🎉', texto: 'Studio Mel tem Manicure livre dia 12/09 às 14:00. A vaga fica guardada para você por 30 minutos.' } },
    { chave: 'push.pedido_de_aceite', grupo: 'push', titulo: 'Pedido de horário', descricao: 'A cliente pediu e a profissional precisa responder.', variaveis: ['titulo','texto','nome','servico','quando'], padrao: '{titulo}\n{texto}', texto: null, ordem: 805, envia: true, natureza: null, sufixo: null, exemplo: { titulo: 'Pedido de horário', texto: 'Juliana quer Manicure sábado, 12/09 às 14:00' } },
    { chave: 'push.afiliado_novo', grupo: 'push', titulo: 'Trouxe uma profissional', descricao: 'Quem indicou uma profissional que entrou no app.', variaveis: ['titulo','texto','nome'], padrao: '{titulo}\n{texto}', texto: null, ordem: 900, envia: true, natureza: null, sufixo: null, exemplo: { titulo: 'Você trouxe uma profissional! 💼', texto: 'A partir de agora você recebe uma parte da taxa do app sempre que ela atender pelo aplicativo.' } },
    { chave: 'bot.nao_entendi', grupo: 'bot', titulo: 'Não entendi', descricao: 'Cliente escreveu algo solto. Vazio = quieto.', variaveis: ['nome','link_app'], padrao: '', texto: null, ordem: 510, envia: null, natureza: null, sufixo: null },
  ],
  plataforma_previa: ({ texto_, chave_ }) => String(texto_ ?? '').replace(/\{titulo\}/g, chave_ ? (RPC.plataforma_modelos().find((m) => m.chave === chave_)?.exemplo?.titulo ?? 'Título do aviso') : 'Título do aviso').replace(/\{texto\}/g, chave_ ? (RPC.plataforma_modelos().find((m) => m.chave === chave_)?.exemplo?.texto ?? '') : 'Texto do aviso').replace(/\{nome\}/g, 'Juliana').replace(/\{servico\}/g, 'Manicure').replace(/\{profissional\}/g, 'Ana Oliveira').replace(/\{quando_longo\}/g, 'sábado, 12/09 às 14:00').replace(/\{quando\}/g, '12/09 às 14:00').replace(/\{link_app\}/g, 'https://mimo.com.vc/').replace(/\{link\}/g, 'https://mimo.com.vc/p/ana-oliveira').replace(/\{nome_agenda\}/g, 'Juliana Silva').replace(/\{telefone_cliente\}/g, '(13) 99999-0000').replace(/\{prazo\}/g, '120'),
  plataforma_salvar_modelo: () => ({ ok: true }),
  plataforma_testar_modelo: ({ para_ }) => ({ ok: true, para: para_?.length ? para_ : ['5513999990000', '5511977770000'], quantos: para_?.length || 2 }),
  marcar_servicos: () => ({ ok: true, appointment_id: 'ap1', servicos: 2 }),
  pendencias_de_baixa: () => [
    { appointment_id: 'ap5', professional_id: 'pr1', profissional: 'Ana Oliveira', client_id: 'c2', cliente: 'Carla Mendes', servico: 'Manicure', dia: mais(0), inicio: '09:00:00', fim: '09:45:00', situacao: 'esperando', perguntado_em: new Date(Date.now() - 20 * 60e3).toISOString(), conclui_em: new Date(Date.now() + 160 * 60e3).toISOString(), troca: null, ficha: { comigo: { concluidos: 4, faltas: 2, cancelamentos: 3, cancelamentos_tardios: 2, remarcacoes: 1 }, outras: { horarios: 5, faltas_pct: 20, cancelamentos_pct: 40, remarcacoes_pct: 0 } }, pode_corrigir: false },
    { appointment_id: 'ap6', professional_id: 'pr1', profissional: 'Ana Oliveira', client_id: 'c3', cliente: 'Mariana Souza', servico: 'Spa dos pés', dia: mais(0), inicio: '10:30:00', fim: '11:30:00', situacao: 'esperando', perguntado_em: new Date(Date.now() - 5 * 60e3).toISOString(), conclui_em: new Date(Date.now() + 175 * 60e3).toISOString(), troca: { id: 'apx', quando: 'sábado 19/09 às 10:30', expira_em: null }, ficha: { comigo: { concluidos: 2, faltas: 0, cancelamentos: 0, cancelamentos_tardios: 0, remarcacoes: 1 }, outras: null }, pode_corrigir: false },
    { appointment_id: 'ap3', professional_id: 'pr1', profissional: 'Ana Oliveira', client_id: 'c1', cliente: 'Juliana Silva', servico: 'Escova', dia: mais(-1), inicio: '16:00:00', fim: '16:45:00', situacao: 'concluido_sozinho', perguntado_em: null, conclui_em: null, troca: null, ficha: null, pode_corrigir: true },
  ],
  dar_baixa: () => ({ ok: true, status: 'concluido' }),
  remarcar_por_fora: () => ({ ok: true, appointment_id: 'apn' }),
  minhas_ciencias: () => (typeof location !== 'undefined' && location.search.includes('ciencia=1')) ? [{ id: 'ci1', motivo: 'falta', criada_em: mais(0), servico: 'Manicure', profissional: 'Ana Oliveira', quando: 'sexta 11/09 às 14:00', appointment_id: 'ap3' }] : [],
  aceitar_ciencia: () => null,
  contestar_falta: () => null,
  plataforma_regra_push: () => null,
  registrar_celular: () => ({ ok: true, novo: true, trocou_de_conta: false }),
  esquecer_celular: () => null,
  plataforma_celulares_push: ({ email_ }) => ({ ok: true, celulares: email_ ? 1 : 2, nome: email_ ? 'Mel Tedesco' : 'Bruno Tedesco' }),
  plataforma_testar_push: ({ email_ }) => ({ ok: true, celulares: email_ ? 1 : 2, nome: email_ ? 'Mel Tedesco' : 'Bruno Tedesco' }),
  plataforma_telefones_teste: () => [{ telefone: '5513999990000', apelido: 'Bruno', criado_em: mais(-3) }, { telefone: '5511977770000', apelido: null, criado_em: mais(-1) }],
  plataforma_salvar_telefones_teste: ({ fones_ }) => (fones_ ?? []).map((f) => { const [a, b] = f.includes(':') ? f.split(':') : [null, f]; return { telefone: '55' + b.replace(/\D/g, '').slice(-11), apelido: a?.trim() || null, criado_em: mais(0) } }),
  plataforma_palavras: () => [{ intencao: 'confirma', palavras: ['1','sim','confirmo','ok','pode ser'] }, { intencao: 'cancela', palavras: ['2','nao','remarcar','cancelar'] }, { intencao: 'sair', palavras: ['sair','parar','stop'] }],
  plataforma_ia: () => [{ salon_id: SALAO, salao: 'Studio Mel', canal: 'evolution', ativo: true, usa_bot: true, usa_ia: true, teto_ia_diario: 200, teto_ia_por_numero: 20, gastas_hoje: 12, orientacao_ia: 'Atendemos de terça a sábado.', numero_proprio: true, chamadas_30d: 131, conversas_30d: 48, tokens_30d: 612400, custo_30d: 0.41 }, { salon_id: 's2', salao: 'Espaço Bela', canal: 'evolution', ativo: true, usa_bot: false, usa_ia: true, teto_ia_diario: 200, teto_ia_por_numero: 20, gastas_hoje: 0, numero_proprio: false, chamadas_30d: 22, conversas_30d: 9, tokens_30d: 98300, custo_30d: 0.07 }],
  // 3.95: a assistente do WhatsApp do salão (src/lib/demoAssistente.js)
  assistente_do_salao: () => assistenteDoSalaoDemo(),
  assistente_salvar: (a) => assistenteSalvarDemo(a),
  assistente_numeros: () => assistenteNumerosDemo(),
  // as regras da cliente (3.98): o primeiro horário de cliente nova e os limites, guardados no navegador
  regras_da_cliente: () => { let r = { cliente_nova: 'igual', limite_futuros: 2, limite_faltas: 2 }; try { r = JSON.parse(localStorage.getItem('mimo-demo-regras') ?? 'null') ?? r } catch { /* padrão */ } return { ...r, so_salao_marca: demoSoSalao() } },
  // 5.125.0: só o salão marca. localStorage mimo-demo-so-salao=1 liga no demo
  salao_quem_marca: ({ so_salao } = {}) => { try { localStorage.setItem('mimo-demo-so-salao', so_salao ? '1' : '0') } catch { /* sem storage */ } return { so_salao_marca: so_salao === true } },
  // 5.126.0: a política de agendamento. localStorage mimo-demo-politica guarda o texto do demo
  politica_do_salao: () => demoPolitica(),
  salao_politica_agendamento: ({ texto } = {}) => { const t = String(texto ?? '').trim(); try { localStorage.setItem('mimo-demo-politica', t) } catch { /* sem storage */ } return t || null },
  quem_marca: () => ({ so_salao_marca: demoSoSalao() && PAPEL === 'cliente', salao_id: SALAO, nome: 'Studio Mel', whatsapp: demoSoSalao() ? '(13) 99999-0000' : null }),
  salao_regras_cliente: ({ cliente_nova_, limite_futuros_, limite_faltas_ }) => {
    let r = { cliente_nova: 'igual', limite_futuros: 2, limite_faltas: 2 }
    try { r = JSON.parse(localStorage.getItem('mimo-demo-regras') ?? 'null') ?? r } catch { /* padrão */ }
    r = { cliente_nova: cliente_nova_ ?? r.cliente_nova, limite_futuros: limite_futuros_ ?? r.limite_futuros, limite_faltas: limite_faltas_ ?? r.limite_faltas }
    try { localStorage.setItem('mimo-demo-regras', JSON.stringify(r)) } catch { /* sem storage */ }
    return r
  },
  plataforma_cadastros: ({ dias_ = 30 } = {}) => {
    const d = (h) => new Date(Date.now() - h * 3600e3).toISOString()
    const todos = [
      { id: 's6', nome: 'Espaço Renata', tipo: 'salao', slug: 'espaco-renata', cidade: 'Praia Grande', ativo: true, criado_em: d(5),
        dona: 'Renata Alves', dona_email: 'renata@exemplo.com', dona_telefone: '(13) 99700-1188', plano: 'teste', teste_ate: new Date(Date.now() + 10 * 864e5).toISOString(),
        servicos: [{ nome: 'Corte feminino', preco: 80, minutos: 60 }, { nome: 'Escova', preco: 50, minutos: 40 }, { nome: 'Coloração', preco: 180, minutos: 120 }],
        servicos_n: 3, profissionais: 2, horarios: 6, clientes: 4, atendimentos: 1, cadastro: { documento_tipo: 'cnpj', cnpj: '12345678000199', razao_social: 'Renata Beleza ME', responsavel: 'Renata Alves', cpf: '98765432100', rg: '12.345.678-9', nascimento: '1989-07-14', endereco: 'Av. Brasil, 320, Centro, Praia Grande/SP, 11700000' } },
      { id: 's7', nome: 'Nail da Vi', tipo: 'autonoma', slug: 'nail-da-vi', cidade: 'São Vicente', ativo: true, criado_em: d(26),
        dona: 'Vivian Costa', dona_email: 'vi@exemplo.com', dona_telefone: '(13) 99812-4455', plano: 'teste', teste_ate: new Date(Date.now() + 5 * 864e5).toISOString(),
        servicos: [{ nome: 'Manicure', preco: 35, minutos: 45 }, { nome: 'Pedicure', preco: 40, minutos: 50 }],
        servicos_n: 2, profissionais: 1, horarios: 5, clientes: 2, atendimentos: 0, cadastro: { documento_tipo: 'cpf', responsavel: 'Vivian Costa', cpf: '11122233344', nascimento: '1995-02-03', endereco: 'Rua das Flores, 45, Vila Nova, São Vicente/SP, 11320000', endereco_fiscal: { address: 'Rua das Flores', numero: '45', bairro: 'Vila Nova', city: 'São Vicente', uf: 'SP', cep: '11320000' } } },
      { id: 's8', nome: 'Studio Lú', tipo: 'salao', slug: 'studio-lu', cidade: 'Santos', ativo: true, criado_em: d(50),
        dona: 'Luana Dias', dona_email: 'lu@exemplo.com', dona_telefone: '(13) 99655-7788', plano: 'ativa', teste_ate: null,
        servicos: [{ nome: 'Design de sobrancelha', preco: 45, minutos: 30 }], servicos_n: 1, profissionais: 1, horarios: 6, clientes: 11, atendimentos: 8, cadastro: { documento_tipo: 'cnpj', cnpj: '55444333000122', razao_social: 'Studio Lú Ltda', responsavel: 'Luana Dias', cpf: '22233344455', rg: '22.333.444-5', nascimento: '1990-11-30', endereco: 'Rua XV, 1000, Gonzaga, Santos/SP, 11055000' } },
      { id: 's9', nome: 'Bela Fácil', tipo: 'salao', slug: 'bela-facil', cidade: 'Mongaguá', ativo: true, criado_em: d(80),
        dona: 'Patrícia Nunes', dona_email: 'pat@exemplo.com', dona_telefone: null, plano: null, teste_ate: null,
        servicos: [], servicos_n: 0, profissionais: 0, horarios: 0, clientes: 0, atendimentos: 0, cadastro: {} },
    ]
    const corte = Date.now() - Math.max(1, Math.min(dias_ ?? 30, 365)) * 864e5
    return todos.filter((s2) => new Date(s2.criado_em).getTime() >= corte)
  },
  // 5.97.0: o Sinal por Pix recebido pela MIMO (em teste). O estado do demo mora em demoSinal(), mais abaixo.
  sinal_liberado: () => demoSinal().liberado,
  sinal_painel: () => painelDoSinal(),
  // 5.114 (422): pedir o sinal de um horário já marcado
  pedir_sinal: ({ appt } = {}) => { const h = agendamentos.find((x) => x.id === appt) ?? {}; h.sinal_pedido_em = new Date().toISOString(); return { ok: true, valor_cents: Math.round((h.price_cents ?? 0) * 0.3), pedido_em: h.sinal_pedido_em } },
  // 5.108 (419): a mensalidade paga com o saldo do Pix pelo app
  assinatura_pelo_saldo: () => { const x = demoSinal(); if (!x.liberado) return { disponivel: false }
    const base = new Date(Date.now() + 9 * 86400e3); const ate = (m) => { const d = new Date(base); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10) }
    return { disponivel: true, saldo_cents: x.saldo_cents, mes_cents: valorDemo(), em_dia_ate: (x.pagoAte ?? base.toISOString().slice(0, 10)), no_teste: false,
      planos: planosDemo(false).map((p) => ({ ...p, cobre: x.saldo_cents >= p.total_cents, falta_cents: Math.max(0, p.total_cents - x.saldo_cents), ate: ate(p.meses + (x.mesesPagos ?? 0)) })) } },
  assinatura_pagar_com_saldo: ({ meses_ } = {}) => { const x = demoSinal(); const o = RPC.assinatura_pelo_saldo(); const p = o.planos.find((y) => y.meses === (meses_ ?? 1))
    if (!p?.cobre) throw new Error('O saldo não cobre este plano.')
    x.saldo_cents -= p.total_cents; x.usos = [{ id: 'us' + Date.now(), tipo: 'mensalidade', valor_cents: p.total_cents, quando: new Date().toISOString(), meses: p.meses, ate: p.ate }, ...(x.usos ?? [])]
    x.pagoAte = p.ate; x.mesesPagos = (x.mesesPagos ?? 0) + p.meses
    return { ok: true, total_cents: p.total_cents, meses: p.meses, ate: p.ate, saldo_cents: x.saldo_cents } },
  sinal_termo_aceitar: () => { demoSinal().termo_aceito_em = new Date().toISOString(); return painelDoSinal() },
  sinal_ativar: ({ ligar } = {}) => { const x = demoSinal(); x.ativo = ligar === true; x.no_ar = x.ativo && Boolean(x.termo_aceito_em) && Boolean(x.chave?.confere); return painelDoSinal() },
  sinal_saque_pedir: () => { const x = demoSinal(); x.saques.unshift({ id: 'sq' + Date.now(), salon_id: SALAO, salao: 'Studio Mel', valor_cents: x.saldo_cents, tarifa_cents: 200, liquido_cents: x.saldo_cents - 200, status: 'solicitado', chave_tipo: x.chave.tipo, chave: x.chave.chave, titular_nome: x.chave.titular_nome, chave_banco: x.chave.banco ?? null, solicitado_em: new Date().toISOString(), resolvido_em: null, nota: null, erro: null, transfer_id: null }); x.saldo_cents = 0; return painelDoSinal() },
  plataforma_sinal: () => sinalDaPlataforma(),
  sinal_apresentacao_vi: () => false,
  sinal_apresentacao_marcar: () => ({ ok: true, contou: true }),
  plataforma_sinal_config_salvar: ({ cfg } = {}) => { Object.assign(demoSinal().config, cfg ?? {}); return sinalDaPlataforma() },
  plataforma_sinal_liberar: ({ salao, ligar } = {}) => { const x = demoSinal(); if (salao === SALAO) x.liberado = ligar === true; else x.outros[salao] = ligar === true; return sinalDaPlataforma() },
  plataforma_sinal_chave_confirmar: ({ confere } = {}) => { const x = demoSinal(); if (x.proposta) { if (confere) sinalEfetivar(x, 'plataforma'); else { sinalEvento(x, 'analise_recusada', x.proposta, 'a Plataforma não confirmou o titular'); x.proposta = null } } return sinalDaPlataforma() },
  plataforma_sinal_chave_zerar: ({ motivo_ } = {}) => { const x = demoSinal(); const m = String(motivo_ ?? '').trim()
    if (m.length < 5) throw new Error('Diga o motivo (ele aparece para o salão).')
    if (x.saques.some((q) => q.status === 'solicitado' || q.status === 'aguardando_aprovacao')) throw new Error('Há um saque em aberto deste salão. Resolva o saque (pague ou recuse) antes de zerar a chave.')
    sinalEvento(x, 'zerada', x.chave ?? x.proposta, m); x.zerada = { em: new Date().toISOString(), motivo: m }
    x.chave = null; x.proposta = null; x.troca = null; x.troca_liberada = false; x.ativo = false; x.no_ar = false
    return sinalDaPlataforma() },
  plataforma_sinal_troca_resolver: ({ liberar, nota_ } = {}) => { const x = demoSinal(); if (x.troca) { x.troca = { ...x.troca, status: liberar ? 'liberado' : 'recusado', nota: nota_ ?? null, resolvido_em: new Date().toISOString() }; x.troca_liberada = liberar === true; sinalEvento(x, liberar ? 'troca_liberada' : 'troca_recusada', null, nota_) } return sinalDaPlataforma() },
  // 5.98.0 (403): as regras do sinal por função, e a chave Pix com registro formal
  sinal_regras_salvar: ({ regras } = {}) => { const x = demoSinal(); const n = regras ?? {}
    if (n.sinal_pct != null && !(n.sinal_pct >= 1 && n.sinal_pct <= 100)) throw new Error('A porcentagem do sinal vai de 1 a 100.')
    if (n.sinal_fixo_cents != null && !(n.sinal_fixo_cents >= 100)) throw new Error('O valor fixo do sinal vai de R$ 1,00 a R$ 10.000,00.')
    if (n.pagamento_modo) x.sinal.pagamento_modo = n.pagamento_modo; if (n.sinal_modo) x.sinal.sinal_modo = n.sinal_modo; if (n.sinal_pct) x.sinal.sinal_pct = n.sinal_pct
    if (n.sinal_fixo_cents) x.sinal.sinal_fixo_cents = n.sinal_fixo_cents; if (n.politica_cancelamento) x.sinal.politica = n.politica_cancelamento
    return painelDoSinal() },
  sinal_chave_registrar: async ({ declaro } = {}) => { const x = demoSinal(); if (!declaro) throw new Error('Marque a declaração de que a chave é sua.'); if (!x.proposta) throw new Error('Confira a chave primeiro.')
    await new Promise((r) => setTimeout(r, 1400))
    if (x.proposta.situacao === 'conferida') sinalEfetivar(x, 'banco'); else { x.proposta.declarada_em = new Date().toISOString(); sinalEvento(x, 'em_analise', x.proposta, 'o banco não informou o titular; enviada para a Plataforma') }
    return painelDoSinal() },
  sinal_chave_desistir: () => { demoSinal().proposta = null; return painelDoSinal() },
  sinal_chave_troca_pedir: ({ motivo_ } = {}) => { const x = demoSinal(); if (String(motivo_ ?? '').trim().length < 10) throw new Error('Conte o motivo da troca (pelo menos uma frase).')
    x.troca = { id: 'tr' + Date.now(), status: 'pedido', motivo: String(motivo_).trim(), nota: null, pedido_em: new Date().toISOString(), resolvido_em: null }; sinalEvento(x, 'troca_pedida', x.chave, x.troca.motivo); return painelDoSinal() },
  sinal_saque_resolver: ({ saque, novo_status, nota_ } = {}) => { const x = demoSinal(); const q = x.saques.find((s) => s.id === saque); if (q) { if (novo_status === 'recusado') x.saldo_cents += q.valor_cents; q.status = novo_status; q.nota = nota_ ?? q.nota; q.resolvido_em = new Date().toISOString() } return { ok: true, status: novo_status } },
  // 5.95.0: os códigos de entrada que saíram pelo WhatsApp (de que número, para quem, por quê)
  plataforma_codigos_enviados: ({ busca } = {}) => {
    const ha = (m) => new Date(Date.now() - m * 60e3).toISOString()
    const b = String(busca ?? '').replace(/\D/g, '')
    return [
      { id: 'c1', em: ha(3), telefone: '5513999990012', modo: 'direto', motivo: 'cadastro', saiu: true, erro: null, usado_em: null, codigo: '482913', valendo: true, instancia: 'mimo-codigo', de_nome: 'Chip dos códigos', de_numero: '5513999990001', para_nome: null, para_papel: null },
      { id: 'c2', em: ha(41), telefone: '5513999990002', modo: 'pedido', motivo: 'entrar', saiu: true, erro: null, usado_em: ha(40), codigo: '730155', valendo: false, instancia: 'mimo-casa', de_nome: 'Número da casa', de_numero: null, para_nome: 'Carla Mendes', para_papel: 'cliente' },
      { id: 'c3', em: ha(95), telefone: '5511987900115', modo: 'direto', motivo: 'entrar', saiu: true, erro: null, usado_em: null, codigo: '218640', valendo: false, instancia: 'mimo-codigo', de_nome: 'Chip dos códigos', de_numero: '5513999990001', para_nome: 'Juliana Silva', para_papel: 'cliente' },
      { id: 'c4', em: ha(180), telefone: '5513999990044', modo: 'direto', motivo: 'cadastro', saiu: false, erro: 'o número não tem WhatsApp', usado_em: null, codigo: '905517', valendo: false, instancia: 'mimo-codigo', de_nome: 'Chip dos códigos', de_numero: '5513999990001', para_nome: null, para_papel: null },
      { id: 'c5', em: ha(60 * 30), telefone: '5513999990003', modo: 'direto', motivo: 'entrar', saiu: true, erro: null, usado_em: null, origem: 'historico', codigo: '664201', valendo: false, instancia: 'mimo-casa', de_nome: 'Número da casa', de_numero: null, para_nome: 'Mariana Souza', para_papel: 'cliente' },
      ...(globalThis.__demoTrouxeCodigos ? [
        { id: 'c6', em: ha(60 * 24 * 12), telefone: '5513999990021', modo: 'pedido', motivo: 'cadastro', saiu: true, erro: null, usado_em: null, origem: 'historico', codigo: '150933', valendo: false, instancia: 'mimo-codigo', de_nome: 'Chip dos códigos', de_numero: '5513999990001', para_nome: 'Patrícia Nunes', para_papel: 'cliente' },
        { id: 'c7', em: ha(60 * 24 * 47), telefone: '5513999990004', modo: 'direto', motivo: 'entrar', saiu: true, erro: null, usado_em: null, origem: 'historico', codigo: '078412', valendo: false, instancia: 'mimo-codigo', de_nome: 'Chip dos códigos', de_numero: '5513999990001', para_nome: 'Beatriz Costa', para_papel: 'cliente' },
      ] : []),
    ].filter((c) => !b || c.telefone.includes(b))
  },
  // 5.94.0: o histórico do que saiu de cobrança (à mão e automático), com o código do Pix
  plataforma_cobranca_historico: ({ salao } = {}) => {
    const pix = '00020126580014br.gov.bcb.pix0136demo-mimo-assinatura5204000053039865406049.905802BR5904MIMO6006Santos62070503***6304ABCD'
    const ha = (h) => new Date(Date.now() - h * 3600e3).toISOString()
    return [
      { id: 'h1', origem: 'manual', em: ha(2), salon_id: 's6', salao: 'Agenda Mel', dona: 'Paula Ramos', telefone_final: '0115', tipo: 'com_pix', status: 'enviado', erro: null, remetente: 'comercial', enviado_por: 'Equipe MIMO', codigo: pix, valor_cents: 4990, pix_status: 'aguardando', pix_vencimento: mais(1), pix_pago_em: null, texto: 'Oi, Paula! Aqui é da MIMO. 💗\n\nO teste grátis de Agenda Mel acabou. A agenda está em modo leitura.\n\nPara facilitar, a próxima mensagem é o Pix copia e cola.' },
      { id: 'h2', origem: 'automatico', em: ha(26), salon_id: 's6', salao: 'Agenda Mel', dona: 'Paula Ramos', telefone_final: '0115', tipo: 'cobranca_pix', status: 'enviado', erro: null, remetente: 'comercial', enviado_por: null, codigo: pix, valor_cents: 4990, pix_status: 'aguardando', pix_vencimento: mais(1), pix_pago_em: null, texto: '*Sua mensalidade está pronta para pagar*\n\nAgenda Mel: R$ 49,90 por Pix até amanhã.' },
      { id: 'h3', origem: 'manual', em: ha(30), salon_id: 's2', salao: 'Espaço Bela', dona: 'Renata Alves', telefone_final: null, tipo: 'sem_pix', status: 'sem_telefone', erro: null, remetente: null, enviado_por: 'Equipe MIMO', codigo: null, valor_cents: null, pix_status: null, pix_vencimento: null, pix_pago_em: null, texto: 'Oi, Renata! Aqui é da MIMO. 💗\n\nA mensalidade de Espaço Bela venceu.' },
      { id: 'h4', origem: 'automatico', em: ha(52), salon_id: 's6', salao: 'Agenda Mel', dona: 'Paula Ramos', telefone_final: '0115', tipo: 'teste_acabando', status: 'falhou', erro: 'o número não tem WhatsApp', remetente: 'casa', enviado_por: null, codigo: null, valor_cents: null, pix_status: null, pix_vencimento: null, pix_pago_em: null, texto: '*Seu teste grátis acaba em 2 dias*\n\nAgenda Mel: faltam 2 dias.' },
      { id: 'h5', origem: 'manual', em: ha(24 * 40), salon_id: SALAO, salao: 'Studio Mel', dona: 'Mel Tedesco', telefone_final: '0001', tipo: 'com_pix', status: 'enviado', erro: null, remetente: 'casa', enviado_por: 'Equipe MIMO', codigo: pix, valor_cents: 5980, pix_status: 'pago', pix_vencimento: mais(-38), pix_pago_em: mais(-39) + 'T15:00:00-03:00', texto: null },
    ].filter((h) => !salao || h.salon_id === salao)
  },
  // 5.93.0: a chave dos avisos automáticos de mensalidade pelo WhatsApp
  plataforma_cobranca_config: () => ({ whatsapp_auto: globalThis.__demoAvisosZap === true, atualizado_em: null, na_fila: globalThis.__demoAvisosZap ? 1 : 0, esperando_numero: 0, enviados_7d: globalThis.__demoAvisosZap ? 4 : 0, falhas_7d: 0, ultimo_envio: globalThis.__demoAvisosZap ? new Date(Date.now() - 3 * 3600e3).toISOString() : null }),
  plataforma_cobranca_config_salvar: ({ ligar } = {}) => { globalThis.__demoAvisosZap = ligar === true; return { whatsapp_auto: ligar === true, atualizado_em: new Date().toISOString(), na_fila: ligar ? 1 : 0, esperando_numero: 0, enviados_7d: ligar ? 4 : 0, falhas_7d: 0, ultimo_envio: ligar ? new Date(Date.now() - 3 * 3600e3).toISOString() : null } },
  // 5.123.0: o WhatsApp dos salões que desconectou. localStorage mimo-demo-quedas: "vazio" (ninguém fora) ou "massa" (segurado)
  plataforma_whats_quedas: () => demoQuedas(),
  plataforma_whats_quedas_salvar: ({ ligar } = {}) => { globalThis.__demoQuedasLigado = ligar === true; return demoQuedas() },
  plataforma_whats_queda_avisar: ({ salao } = {}) => { (globalThis.__demoQuedasAvisados ??= new Set()).add(salao); return { ok: true, whatsapp: 'na_fila', sai_em: null, quadro: demoQuedas() } },
  // 5.92.0: a situação do plano de cada salão do demo e a cobrança dos vencidos
  plataforma_saloes_cobranca: () => ({
    [SALAO]: { fase: 'em_dia', teste: false, ate: mais(18) + 'T12:00:00-03:00', mensalidade_cents: 5980, tem_telefone: true, telefone_final: '0001', pix: null, ultimo_pagamento: mais(-12) + 'T12:00:00-03:00', avisos: 0, ultimo_aviso: null },
    s6: { fase: 'vencido', teste: true, ate: mais(-3) + 'T12:00:00-03:00', mensalidade_cents: 4990, tem_telefone: true, telefone_final: '0115', pix: { total_cents: 4990, vencimento: mais(1), pronto: true }, ultimo_pagamento: null, avisos: globalThis.__demoCobrou?.s6 ? 2 : 1, ultimo_aviso: globalThis.__demoCobrou?.s6 ?? { em: new Date(Date.now() - 26 * 3600e3).toISOString(), com_pix: true, whatsapp: 'enviado' } },
    s2: { fase: 'pausado', teste: false, ate: mais(-12) + 'T12:00:00-03:00', mensalidade_cents: 4990, tem_telefone: false, telefone_final: null, pix: null, ultimo_pagamento: mais(-42) + 'T12:00:00-03:00', avisos: globalThis.__demoCobrou?.s2 ? 1 : 0, ultimo_aviso: globalThis.__demoCobrou?.s2 ?? null },
    s3: { fase: 'gratis', teste: false, ate: null, mensalidade_cents: null, tem_telefone: true, telefone_final: '0003', pix: null, ultimo_pagamento: null, avisos: 0, ultimo_aviso: null },
    s4: { fase: 'gratis', teste: false, ate: null, mensalidade_cents: null, tem_telefone: true, telefone_final: '0004', pix: null, ultimo_pagamento: null, avisos: 0, ultimo_aviso: null },
  }),
  plataforma_cobranca_texto: ({ salao, com_pix } = {}) => {
    const s = { s6: ['Agenda Mel', 'Paula', 'O teste grátis de Agenda Mel acabou no dia ' + mais(-3).slice(8, 10) + '/' + mais(-3).slice(5, 7) + '. A agenda está em modo leitura: os horários já marcados continuam valendo, mas as clientes não conseguem marcar novos.'], s2: ['Espaço Bela', 'Renata', 'A mensalidade de Espaço Bela venceu no dia ' + mais(-12).slice(8, 10) + '/' + mais(-12).slice(5, 7) + '. O painel está pausado. Nada foi apagado: a agenda, as clientes e o histórico continuam guardados.'] }[salao]
    if (!s) return { pode: false, fase: 'em_dia', motivo: 'A mensalidade está em dia.' }
    return { pode: true, fase: salao === 's2' ? 'pausado' : 'vencido', salao: s[0], dona: s[1], tem_telefone: salao !== 's2', telefone_final: salao === 's2' ? null : '0115', mensalidade_cents: 4990,
      texto: `Oi, ${s[1]}! Aqui é da MIMO. 💗\n\n${s[2]}\n\n` + (com_pix ? 'Para voltar ao normal, a mensalidade é de R$ 49,90. Para facilitar, a próxima mensagem é o Pix copia e cola: é só copiar e colar no app do banco. Assim que o pagamento cair, a agenda volta sozinha.' : 'Para voltar ao normal, é só pagar a mensalidade de R$ 49,90 pelo painel, em Plano e mensalidade:\nhttps://pro.mimo.com.vc/admin/assinatura') + '\n\nQualquer dúvida, é só responder por aqui.' }
  },
  plataforma_saloes: () => [
    { id: SALAO, nome: 'Studio Mel', tipo: 'salao', slug: 'studio-mel', codigo: 'MEL2K5', cidade: 'Santos', ativo: true, dona: 'Mel Tedesco', dona_email: 'mel@exemplo.com', profissionais: 4, clientes: 128, servicos: 8, tem_horario: true, atendimentos: 1240, atendimentos_mes: 96, ultimo_atendimento: mais(0), desde: '2024-11-01' },
    { id: 's6', nome: 'Agenda Mel', tipo: 'salao', slug: 'agenda-mel', codigo: 'HXUHH8', cidade: 'Itanhaém', ativo: true, dona: 'Projeto Tedesco Softwares', dona_email: 'ts@exemplo.com', profissionais: 0, clientes: 0, servicos: 0, tem_horario: true, atendimentos: 0, atendimentos_mes: 0, ultimo_atendimento: null, desde: '2025-08-30' },
    { id: 's2', nome: 'Espaço Bela', tipo: 'salao', slug: 'espaco-bela', codigo: 'BEL4TX', cidade: 'Praia Grande', ativo: true, dona: 'Renata Alves', dona_email: 'renata@exemplo.com', profissionais: 3, clientes: 54, servicos: 6, tem_horario: true, atendimentos: 310, atendimentos_mes: 40, ultimo_atendimento: mais(-1), desde: '2025-03-12' },
    { id: 's3', nome: 'Léa Solo', tipo: 'autonoma', slug: 'lea-solo', codigo: 'LEA9QW', cidade: 'Santos', ativo: true, dona: 'Léa Solo', dona_email: 'lea@exemplo.com', profissionais: 1, clientes: 19, servicos: 4, tem_horario: true, atendimentos: 0, atendimentos_mes: 12, ultimo_atendimento: mais(-2), desde: '2025-06-02' },
    { id: 's4', nome: 'Nail da Vi', tipo: 'autonoma', slug: 'nail-da-vi', codigo: 'VIV7MN', cidade: 'São Vicente', ativo: false, dona: 'Vivian Costa', dona_email: 'vi@exemplo.com', profissionais: 1, clientes: 6, servicos: 3, tem_horario: true, atendimentos: 15, atendimentos_mes: 0, ultimo_atendimento: mais(-60), desde: '2025-05-20' },
  ],
  plataforma_salao: () => ({ salao: { id: SALAO, name: 'Studio Mel', tipo: 'salao', codigo: 'MEL2K5', city: 'Santos', uf: 'SP', bairro: 'Gonzaga', address: 'Av. Ana Costa, 400', cep: '11060-002', active: true, nome_fantasia: 'Studio Mel Beleza', razao_social: 'Studio Mel Beleza LTDA', cnpj: '12345678000195', documento_tipo: 'cnpj', responsavel_nome: 'Mel Tedesco', responsavel_cpf: '52998224725', responsavel_nascimento: '1990-04-12', email: 'contato@studiomel.com', phone: '(13) 3222-1000', whatsapp: '(13) 99120-3410', instagram: 'studiomel', endereco_igual: true, subdominio: 'studio-mel', codigo_equipe: 'EQP4K2', plano: 'pro', equipe_prevista: 4, dona_atende: true, aceite_modo: 'casa', pagamento_modo: 'opcional', sinal_pct: 30, created_at: '2024-11-01T13:00:00Z', onboarding_concluido_em: '2024-11-02T13:00:00Z', ativado_em: '2024-11-02T13:00:00Z', aberto_no_guia: true, so_salao_marca: demoSoSalao(), politica_agendamento: demoPolitica(), ramo: 'cabelo' }, dona: { nome: 'Mel Tedesco', email: 'mel@exemplo.com', telefone: '(13) 99120-3410' }, equipe: profissionais.map((p, i) => ({ id: p.id, nome: p.name, slug: p.slug, codigo: p.codigo ?? ['', '', 'FER5TQ', 'ROB8NW', 'CAR2LM'][i], ativa: true, tem_conta: i < 3, telefone: p.phone ?? ['(13) 99120-1001', '(13) 99120-1002', '(13) 99120-1003', '(13) 99120-1004', null][i], trouxe: [23, 9, 4, 0, 0][i], atendimentos: [412, 180, 96, 0, 0][i],
      // 5.119 (426): os cinco pés em que uma profissional pode estar
      situacao: ['ativa', 'ativa', 'ativa', 'configurada', 'rascunho'][i], sem_app: i === 3 && typeof localStorage !== 'undefined' && localStorage.getItem('mimo-demo-sem-app') === '1', dona: false, email: [`ana@exemplo.com`, 'camila@exemplo.com', 'fernanda@exemplo.com', 'roberta@exemplo.com', null][i], especialidade: p.especialidade ?? ['Nail designer', 'Cabeleireira', 'Esteticista', 'Maquiadora', 'Cabeleireira'][i], vinculo: i < 4 ? 'funcionaria' : null,
      criada_em: mais(-[60, 58, 30, 12, 2][i]) + 'T10:15:00-03:00', configurada_em: i < 4 ? mais(-[60, 58, 30, 11, 0][i]) + 'T11:40:00-03:00' : null, ativada_em: i < 3 ? mais(-[59, 50, 6][i]) + 'T19:05:00-03:00' : null, excluida_em: null,
      convite: [{ criado_em: mais(-60) + 'T11:41:00-03:00', enviado_em: mais(-60) + 'T11:42:00-03:00', usado_em: mais(-59) + 'T19:05:00-03:00' }, { criado_em: mais(-58) + 'T09:00:00-03:00', enviado_em: mais(-58) + 'T09:01:00-03:00', usado_em: mais(-50) + 'T19:05:00-03:00' }, { criado_em: mais(-30) + 'T09:00:00-03:00', enviado_em: mais(-30) + 'T09:02:00-03:00', usado_em: mais(-6) + 'T19:05:00-03:00' }, { criado_em: mais(-11) + 'T11:41:00-03:00', enviado_em: mais(-11) + 'T11:43:00-03:00', usado_em: null }, null][i],
      ultimo_acesso: i < 3 ? new Date(Date.now() - [2, 30, 190][i] * 3600e3).toISOString() : null, avisos_ligados: i < 2,
      servicos: [6, 5, 4, 3, 0][i], servicos_nomes: [['Alongamento em gel', 'Esmaltação em gel', 'Manicure', 'Pedicure', 'Spa dos pés', 'Unhas decoradas'], ['Coloração', 'Corte feminino', 'Escova', 'Hidratação', 'Mechas'], ['Drenagem linfática', 'Limpeza de pele', 'Massagem relaxante', 'Peeling'], ['Design de sobrancelhas', 'Henna', 'Maquiagem social'], []][i],
      dias: [[1, 2, 3, 4, 5, 6], [2, 3, 4, 5, 6], [], [2, 4, 6], []][i], usa_horario_salao: i === 2, tem_foto: i < 4, tem_bio: i < 3,
      aceite_manual: i === 1, minutos_para_aceitar: 60, ao_expirar: 'confirma', permissoes: [{ confirmar: true, bloquear: true, clientes: 'proprias', servicos: false, ver_repasse: true }, { confirmar: true, bloquear: true, clientes: 'salao', servicos: true, ver_repasse: true }, { confirmar: false, bloquear: true, clientes: 'proprias', servicos: false, ver_repasse: false }, { confirmar: true, bloquear: true, clientes: 'proprias', servicos: false, ver_repasse: true }, {}][i] })),
    preferencias: { servicos: 14, servicos_sem_profissional: 1, dias: [1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, inicio: '09:00', fim: w === 6 ? '14:00' : '19:00' })), assistente: { nome: 'Mel', quando: 'sempre', pode_marcar: true, pode_remarcar: true, pode_cancelar: false } }, clientes: clientes.filter((c) => c.role === 'cliente').map((c, i) => ({ nome: c.full_name, telefone: c.phone, entrou_em: mais(-(5 + i * 9)), como: ['qr', 'cadastro', 'agendamento', 'encaixe'][i % 4], trazida_por: ['Ana Oliveira', 'Camila Rocha', null, 'Ana Oliveira'][i % 4] })), ultimos: agendamentos.slice(0, 8).map((a) => ({ data: a.date, hora: a.start_time.slice(0, 5), status: a.status, servico: a.services?.name, profissional: a.professionals?.name, cliente: a.profiles?.full_name })) }),
  // 5.91.0: a coluna App de Pessoas no demo (quem instalou o app da cliente e quem instalou o MIMO Pro)
  plataforma_pessoas_detalhes: ({ contas_ } = {}) => Object.fromEntries(clientes.map((c, i) => [c.id, { id: c.id, nome: c.full_name, telefone: c.phone, papel: c.role, destinos: [], sistemas: c.role === 'cliente' ? null : [['android'], []][i % 2], sistemas_cliente: c.role === 'cliente' ? [['android'], ['ios'], [], ['android', 'ios']][i % 4] : null }]).filter(([id]) => (contas_ ?? []).includes(id))),
  // 5.128.0: Clientes na Plataforma (a lista de todas e a ficha completa), com gente fictícia
  plataforma_clientes: ({ busca, tipo_ = 'todas', salao_, pagina = 1, por_pagina = 25, filtro_ = null, app_ = null } = {}) => {
    const b = (busca || '').trim().toLowerCase(), dig = (busca || '').replace(/\D/g, '')
    const achadas = demoClientesPlat().filter((c) => (!b || c.nome.toLowerCase().includes(b) || (c.email || '').includes(b) || (dig.length >= 3 && (c.telefone || '').replace(/\D/g, '').includes(dig))) && (!salao_ || c.salao_ids.includes(salao_)))
    achadas.forEach((c) => { const n = c.tipo === 'conta' ? DEMO_NOTAS[c.id] ?? [] : []; c.f = { nota_baixa: n.some((x) => x <= 2), com_falta: c.faltas > 0, com_horario: Boolean(c.proximo), sumida: Boolean(c.ultimo) && !c.proximo && c.ultimo < mais(-60), logada: c.tipo === 'conta' && c.logada, deslogada: c.tipo === 'conta' && !c.logada && Boolean(c.ultimo_login), nunca_entrou: c.tipo === 'conta' && !c.logada && !c.ultimo_login } })
    const por_filtro = Object.fromEntries(['nota_baixa', 'com_falta', 'com_horario', 'sumida', 'logada', 'deslogada', 'nunca_entrou'].map((k) => [k, achadas.filter((c) => c.f[k]).length]))
    const antesDoApp = achadas.filter((c) => !filtro_ || c.f[filtro_]), temApp = (c) => c.app_loja.length + c.app_web.length > 0
    const filtradas = antesDoApp.filter((c) => !app_ || (app_ === 'com' ? temApp(c) : c.tipo === 'conta' && !temApp(c)))
    const vis = filtradas.filter((c) => (tipo_ === 'todas' || c.tipo === tipo_) && !(c.id === 'f3' && demoMexidas.juntadas.f3))
    vis.forEach((c) => { const n = c.tipo === 'conta' ? DEMO_NOTAS[c.id] ?? [] : []; c.avaliacoes = n.length; c.nota_media = n.length ? Math.round((n.reduce((t, x) => t + x, 0) / n.length) * 10) / 10 : null })
    return { total: vis.length, contas: filtradas.filter((c) => c.tipo === 'conta').length, fichas: filtradas.filter((c) => c.tipo === 'ficha').length, com_app: antesDoApp.filter(temApp).length, conta_sem_app: antesDoApp.filter((c) => c.tipo === 'conta' && !temApp(c)).length, por_filtro, pagina, por_pagina, linhas: vis.slice((pagina - 1) * por_pagina, pagina * por_pagina) }
  },
  plataforma_cliente: ({ tipo_, id_ } = {}) => demoFichaPlat(tipo_, id_),
  plataforma_cliente_corrigir: ({ id_, nome_, telefone_ } = {}) => {
    if (!String(nome_ || '').trim()) return { ok: false, motivo: 'O nome não pode ficar vazio.' }
    if (telefone_ && String(telefone_).replace(/\D/g, '').length < 10) return { ok: false, motivo: 'Telefone inválido. Use DDD e número, como (11) 98888-1234.' }
    const antes = demoFichaPlat(id_.startsWith('f') ? 'ficha' : 'conta', id_)?.cadastro
    demoMexidas.nomes[id_] = String(nome_).trim(); demoMexidas.fones[id_] = telefone_ || null; demoAnota('corrigiu', id_, { antes: { nome: antes?.nome, telefone: antes?.telefone } })
    return { ok: true }
  },
  plataforma_cliente_avisos: ({ id_, lembretes, emails, ofertas, whatsapp } = {}) => {
    const m = Object.fromEntries(Object.entries({ lembretes, emails, ofertas, whatsapp }).filter(([, v]) => v != null))
    demoMexidas.avisos[id_] = { ...demoMexidas.avisos[id_], ...m }; demoAnota('avisos', id_, m); return { ok: true, mudou: m }
  },
  plataforma_cliente_juntar: ({ ficha_, conta_ } = {}) => { demoMexidas.juntadas[ficha_] = conta_; demoAnota('juntou', conta_, { ficha_nome: 'Tatiane Rocha', salao: 'Espaço Bela' }); return { ok: true, conta: conta_, salao: 'Espaço Bela' } },
  plataforma_cliente_separar: ({ ficha_ } = {}) => { const conta = demoMexidas.juntadas[ficha_]; delete demoMexidas.juntadas[ficha_]; demoAnota('separou', conta, { ficha_nome: 'Tatiane Rocha', salao: 'Espaço Bela' }); return { ok: true } },
  plataforma_mensagem_reenviar: ({ mensagem_, id_ } = {}) => { demoMexidas.reenviadas[id_ + mensagem_] = true; demoAnota('reenviou', id_); return { ok: true } },
  plataforma_clientes_exportou: () => null,
  // 5.133.0: publicidade no guia
  guia_anuncios_da_pagina: ({ categoria_, posicao_ = 'lista' } = {}) => demoAnuncios.filter((a) => demoSituacaoAnuncio(a) === 'no_ar' && a.posicoes.includes(posicao_) && (!a.categorias || a.categorias.includes(categoria_))).map(({ id, anunciante, titulo, texto, imagem, link, botao }) => ({ id, anunciante, titulo, texto, imagem, link, botao })),
  guia_anuncio_contar: () => null,
  ...demoBotRpc(demoAnuncios),   // 5.135.0: o bot do WhatsApp dos anúncios
  // 5.136.0: a trava de acesso do salão (vale enquanto a página está aberta)
  plataforma_travas: ({ salao_ } = {}) => ({ travados: Object.entries(TRAVAS_DEMO.agora).map(([salon_id, t]) => ({ salon_id, ...t })), historico: salao_ ? TRAVAS_DEMO.historico.filter((h) => h.salon_id === salao_) : null }),
  plataforma_salao_travar: ({ salao_, recado_ } = {}) => { const recado = String(recado_ ?? '').trim() || null; TRAVAS_DEMO.agora[salao_] = { desde: new Date().toISOString(), recado, por: 'Equipe MIMO' }; TRAVAS_DEMO.historico.unshift({ salon_id: salao_, acao: 'travou', recado, em: new Date().toISOString(), por: 'Equipe MIMO' }); return { ok: true } },
  plataforma_salao_destravar: ({ salao_ } = {}) => { if (!TRAVAS_DEMO.agora[salao_]) return { ok: false, motivo: 'Este salão não está bloqueado.' }; delete TRAVAS_DEMO.agora[salao_]; TRAVAS_DEMO.historico.unshift({ salon_id: salao_, acao: 'destravou', recado: null, em: new Date().toISOString(), por: 'Equipe MIMO' }); return { ok: true } },
  plataforma_guia_anuncios: () => demoAnuncios.map((a) => ({ ...a, situacao: demoSituacaoAnuncio(a) })).sort((x, y) => ['no_ar', 'agendado', 'pausado', 'encerrado'].indexOf(x.situacao) - ['no_ar', 'agendado', 'pausado', 'encerrado'].indexOf(y.situacao)),
  plataforma_guia_anuncio_salvar: ({ id_, dados } = {}) => {
    if (!String(dados?.anunciante || '').trim()) return { ok: false, motivo: 'Diga quem é o anunciante: o nome aparece ao lado de "Publicidade".' }
    if (!String(dados?.titulo || '').trim()) return { ok: false, motivo: 'O anúncio precisa de um título.' }
    if (dados?.bot_ligado) {
      if (!demoBot.config.numero) return { ok: false, motivo: 'Cadastre primeiro o número do bot, em Bot do WhatsApp.' }
      if (String(dados.bot_frase || '').trim().length < 8) return { ok: false, motivo: 'Escreva a mensagem que já vai pronta no WhatsApp (pelo menos duas ou três palavras): é por ela que o bot sabe de qual anúncio a pessoa veio.' }
      if (String(dados.bot_contexto || '').trim().length < 20) return { ok: false, motivo: 'Escreva o que o bot precisa saber da oferta: sem isso ele não tem o que responder.' }
      dados = { ...dados, link: `https://wa.me/${demoBot.config.numero}?text=${encodeURIComponent(dados.bot_frase.trim())}` }
    }
    if (!/^https:\/\/\S+\.\S+$/.test(dados?.link || '')) return { ok: false, motivo: 'O link precisa começar com https:// e ser um endereço completo.' }
    const limpo = { ...dados, texto: dados.texto || null, imagem: dados.imagem || null, cidades: dados.cidades?.length ? dados.cidades : null, categorias: dados.categorias?.length ? dados.categorias : null, inicio: dados.inicio || mais(0), fim: dados.fim || null }
    const i = demoAnuncios.findIndex((a) => a.id === id_)
    if (i >= 0) demoAnuncios[i] = { ...demoAnuncios[i], ...limpo }
    else demoAnuncios.unshift({ id: 'an' + (demoAnuncios.length + 1), ...limpo, ativo: true, criado_em: mais(0), vistas: 0, cliques: 0, vistas_7: 0, cliques_7: 0 })
    return { ok: true, id: id_ ?? demoAnuncios[0].id }
  },
  plataforma_guia_anuncio_ligar: ({ id_, ligado } = {}) => { const a = demoAnuncios.find((x) => x.id === id_); if (a) a.ativo = Boolean(ligado); return { ok: Boolean(a) } },
  plataforma_guia_anuncio_apagar: ({ id_ } = {}) => { const i = demoAnuncios.findIndex((x) => x.id === id_); if (i >= 0) demoAnuncios.splice(i, 1); return { ok: i >= 0 } },
  // 5.132.0: quem está logada no demo
  plataforma_acessos: ({ contas_ } = {}) => Object.fromEntries((contas_ ?? []).map((id, i) => [id, { logada: i % 3 !== 2, aparelhos: i % 3 === 0 ? 2 : i % 3 === 1 ? 1 : 0, vista_em: i % 3 === 2 ? null : new Date(Date.now() - [0.2, 26][i % 3] * 3600e3).toISOString(), ultimo_login: i % 5 === 4 ? null : new Date(Date.now() - (2 + i * 4) * 86400e3).toISOString() }])),
  plataforma_saloes_acesso: () => ({
    [SALAO]: { dona: { logada: true, vista_em: new Date(Date.now() - 40 * 60e3).toISOString(), ultimo_login: new Date(Date.now() - 3 * 86400e3).toISOString() }, com_login: 4, logadas: 3, vista_em: new Date(Date.now() - 40 * 60e3).toISOString() },
    s6: { dona: { logada: false, vista_em: null, ultimo_login: null }, com_login: 1, logadas: 0, vista_em: null },
    s2: { dona: { logada: true, vista_em: new Date(Date.now() - 2 * 86400e3).toISOString(), ultimo_login: new Date(Date.now() - 12 * 86400e3).toISOString() }, com_login: 3, logadas: 1, vista_em: new Date(Date.now() - 2 * 86400e3).toISOString() },
    s3: { dona: { logada: true, vista_em: new Date(Date.now() - 5 * 3600e3).toISOString(), ultimo_login: new Date(Date.now() - 86400e3).toISOString() }, com_login: 1, logadas: 1, vista_em: new Date(Date.now() - 5 * 3600e3).toISOString() },
    s4: { dona: { logada: false, vista_em: null, ultimo_login: new Date(Date.now() - 50 * 86400e3).toISOString() }, com_login: 1, logadas: 0, vista_em: null },
  }),
  plataforma_pessoas: () => clientes.map((c, i) => ({ id: c.id, nome: c.full_name, email: (c.full_name || 'x').split(' ')[0].toLowerCase() + '@exemplo.com', telefone: c.phone, papel: c.role, desde: mais(-(30 + i * 11)), saloes: c.role === 'admin' ? 'Studio Mel' : null, negocio: c.role === 'admin' ? 'salao' : null, vinculos: c.role === 'cliente' ? 1 : 0, atendimentos: [9, 4, 2, 6, 0, 0][i % 6], ultimo_acesso: mais(-i), faltas: [0, 2, 0, 1, 0, 0][i % 6], cancelamentos: [1, 3, 0, 0, 0, 0][i % 6], remarcacoes: [2, 1, 0, 0, 0, 0][i % 6] })),
  plataforma_filas: () => [
    { canal: 'whatsapp', id: 'f1', quando: new Date(Date.now() - 5 * 60e3).toISOString(), salao: 'Studio Mel', para: '5513998710003', tipo: 'pedido_de_aceite', status: 'enviado', erro: null, resumo: '🔔 Pedido de horário · Juliana Prado · Escova · qui 12/09 às 10:30' },
    { canal: 'email', id: 'f2', quando: new Date(Date.now() - 12 * 60e3).toISOString(), salao: null, para: 'nova@exemplo.com', tipo: 'boas_vindas', status: 'enviado', erro: null, resumo: 'Você entrou na agenda de Ana Oliveira 💛' },
    { canal: 'whatsapp', id: 'f3', quando: new Date(Date.now() - 40 * 60e3).toISOString(), salao: 'Espaço Bela', para: '5513997001188', tipo: 'lembrete_agendamento', status: 'falhou', erro: 'número não existe no WhatsApp', resumo: '📅 Amanhã tem horário marcado · Manicure com Renata' },
    { canal: 'email', id: 'f4', quando: new Date(Date.now() - 3 * 3600e3).toISOString(), salao: null, para: 'pro@exemplo.com', tipo: 'boas_vindas', status: 'na_fila', erro: 'RESEND_API_KEY não configurada', resumo: 'Sua agenda no MIMO está pronta 💛' },
  ],
  // 3.89: a profissional escolhe o próprio link
  profissional_link_livre: ({ nome }) => {
    const n = String(nome ?? '').toLowerCase()
    if (n.length < 2) return { ok: false, nome: n, motivo: 'Use pelo menos 2 letras ou números.' }
    if (['profissionais', 'login', 'admin', 'pro', 'p', 'v'].includes(n)) return { ok: false, nome: n, motivo: 'Esse nome é reservado.' }
    if (n === 'camila') return { ok: false, nome: n, motivo: 'Esse já é de outra profissional na MIMO. Tente com o sobrenome ou com o nome do salão.' }
    return { ok: true, nome: n }
  },
  profissional_definir_link: ({ nome }) => ({ ok: true, slug: String(nome ?? '').toLowerCase() }),
  // 3.85: as mensalidades e a baixa à mão
  plataforma_cobrancas: ({ salao }) => [
    { id: 'cm1', salon_id: 's6', salao: 'Agenda Mel', tipo: 'inicial', metodo: 'pix', status: 'aguardando', total_cents: 3992, criado_em: mais(0) + 'T14:20:00', pago_em: null },
    { id: 'cm2', salon_id: SALAO, salao: 'Studio Mel', tipo: 'renovacao', metodo: 'pix', status: 'pago', total_cents: 6970, criado_em: mais(-30) + 'T10:00:00', pago_em: mais(-30) + 'T10:04:00' },
    { id: 'cm3', salon_id: SALAO, salao: 'Studio Mel', tipo: 'inicial', metodo: 'pix', status: 'pago', total_cents: 5576, criado_em: mais(-60) + 'T09:00:00', pago_em: mais(-60) + 'T09:02:00', baixa_manual_em: mais(-60) + 'T09:02:00', baixa_manual_quem: 'Bruno Tedesco' },
  ].filter((c) => !salao || c.salon_id === salao || salao === 'x'),
  plataforma_dar_baixa: () => ({ ok: true, manual: true }),
  // 3.84: a prévia e o apagar (no demo nada sai de verdade)
  plataforma_apagar_previa: ({ tipo_, ids }) => (ids ?? []).map((id, i) => tipo_ === 'salao'
    ? { id, nome: ['Salão de Teste', 'Agenda Mel', 'Léa Solo'][i % 3], tipo: i % 3 === 2 ? 'autonoma' : 'salao', cidade: 'Santos', profissionais: [2, 0, 1][i % 3], servicos: [5, 0, 3][i % 3], clientes: [3, 0, 1][i % 3], agendamentos: [7, 0, 2][i % 3], agendamentos_futuros: [1, 0, 0][i % 3], pagamentos: 0, pagamentos_pagos: 0, mensalidades_pagas: 0, dona: { id: 'd' + i, nome: 'Dona Teste ' + (i + 1), email: `dona${i + 1}@teste.com`, papel: 'admin', outros_saloes: 0 } }
    : { id, nome: (clientes.find((c) => c.id === id) || {}).full_name || 'Pessoa de teste', email: 'teste@exemplo.com', papel: (clientes.find((c) => c.id === id) || {}).role || 'cliente', agendamentos: 2, agendamentos_futuros: 0, vinculos: 1, pagamentos_pagos: 0, impede: { admin: 'É dona de Studio Mel. Apague o salão com a conta da dona, em Salões.', plataforma: 'É a sua conta.' }[(clientes.find((c) => c.id === id) || {}).role] ?? null }),
  plataforma_apagar: ({ ids }) => ({ ok: true, apagados: (ids ?? []).length, contas: 0, pulados: [] }),
  promover_plataforma: ({ email_ }) => 'ok: ' + email_ + ' agora é plataforma',
  // 5.67.0: a equipe da Plataforma
  plataforma_equipe: () => EQUIPE_DEMO.map((p) => ({ ...p })),
  plataforma_equipe_tirar: ({ pessoa }) => { const i = EQUIPE_DEMO.findIndex((p) => p.id === pessoa); if (i < 0 || EQUIPE_DEMO[i].eu) return { ok: false, motivo: 'Você não tira o seu próprio acesso. Peça para outra pessoa da equipe.' }; EQUIPE_DEMO.splice(i, 1); return { ok: true } },
  definir_config_publica: ({ chave_, valor_ }) => { CONFIG_PUBLICA_DEMO[chave_] = valor_; return null },   // 3.99.1
  guia_instagram_numeros: ({ dias_ }) => { const f = Number(dias_ ?? 30) / 30; const k = (v) => Math.round(v * f); return { dias: dias_, convites: k(412), seguir: k(164), seguir_pessoas: k(149), seguir_do_convite: k(96), direto: k(287), contatos: k(640), por_area: { insta_modal: k(96), whats_sim: k(27), insta_cartao: k(14), insta_lista: k(9), insta_pedido: k(8), whats_nao: k(6), insta_rodape: k(4) } } },   // 3.99.2 (4.2.1: whats_sim e whats_nao)
  config_publica: () => ({ ...CONFIG_PUBLICA_DEMO, vapid_public: 'BDEMO', app_url: 'https://mimo.com.vc', ia_agente: 'ligado', ia_modelo: 'openai/gpt-oss-120b', ia_provedor: 'claude', ia_modelo_claude: 'claude-haiku-5-5' }),
  plataforma_whats_resumo: () => ({ conversas_30d: 212, chegaram_30d: 1184, sairam_30d: 1967, falharam_30d: localStorage.getItem('mimo-demo-whats') === 'caido' ? 14 : 2, na_fila: 0 }),
  plataforma_whats_conversas: (p) => {
    const h = (min) => new Date(Date.now() - min * 60000).toISOString()
    const caido = localStorage.getItem('mimo-demo-whats') === 'caido'
    const todas = [
      { telefone: '5513991203410', nome: 'Juliana Prado', ultima: h(4), ultimo_texto: 'Perfeito, te espero amanhã às 14h!', ultimo_lado: 'saiu', chegaram: 6, sairam: 7, falharam: 0 },
      { telefone: '5513988112233', nome: 'Carla Menezes', ultima: h(38), ultimo_texto: 'Lembrete: você tem horário amanhã, 10h, com a Ana.', ultimo_lado: 'saiu', chegaram: 2, sairam: 5, falharam: caido ? 2 : 0 },
      { telefone: '5513997654321', nome: null, ultima: h(95), ultimo_texto: 'vcs fazem progressiva?', ultimo_lado: 'chegou', chegaram: 3, sairam: 3, falharam: 0 },
      { telefone: '5513996001122', nome: 'Patrícia Lima', ultima: h(60 * 26), ultimo_texto: 'Seu horário de sexta foi confirmado.', ultimo_lado: 'saiu', chegaram: 1, sairam: 3, falharam: 1 },
      { telefone: '5511987650000', nome: 'Renata Souza', ultima: h(60 * 50), ultimo_texto: 'obrigada!', ultimo_lado: 'chegou', chegaram: 4, sairam: 4, falharam: 0 },
    ]
    const b = String(p?.busca ?? '').toLowerCase(), bd = b.replace(/\D/g, '')
    return todas.filter((c) => (!p?.so_falhas || c.falharam > 0) && (!b || (c.nome || '').toLowerCase().includes(b) || (bd && c.telefone.includes(bd))))
  },
  plataforma_whats_mensagens: (p) => {
    const h = (min) => new Date(Date.now() - min * 60000).toISOString()
    if (p?.antes) return []
    if (p?.tel === '5513988112233') return [
      { id: 's9', quando: h(38), lado: 'saiu', texto: 'Lembrete: você tem horário amanhã, 10h, com a Ana. Responda 1 para confirmar ou 2 para desmarcar.', tipo: 'lembrete', status: 'falhou', erro: 'Connection Closed' },
      { id: 's8', quando: h(60 * 27), lado: 'saiu', texto: 'Seu horário foi confirmado: quinta, 10h, Escova com a Ana.', tipo: 'confirmacao', status: 'lido' },
    ]
    return [
      { id: 's6', quando: h(4), lado: 'saiu', texto: 'Perfeito, te espero amanhã às 14h!', tipo: 'agente', status: 'entregue' },
      { id: 'e5', quando: h(5), lado: 'chegou', texto: 'pode ser 14h', via: 'bot', entendeu: 'bot:marcou · agendar' },
      { id: 's4', quando: h(6), lado: 'saiu', texto: 'Amanhã a Ana tem 14h ou 16h30 para escova. Qual prefere?', tipo: 'agente', status: 'lido' },
      { id: 'e3', quando: h(7), lado: 'chegou', texto: 'Oi! Tem horário amanhã pra escova?', via: 'ia', entendeu: 'bot:perguntou · agendar' },
      { id: 's2', quando: h(60 * 24 * 6), lado: 'saiu', texto: 'Lembrete: você tem horário hoje, 15h, com a Camila.', tipo: 'lembrete', status: 'lido' },
      { id: 's1', quando: h(60 * 24 * 7), lado: 'saiu', texto: 'Seu horário foi confirmado: sexta, 15h, Manicure com a Camila.', tipo: 'confirmacao', status: 'lido' },
    ]
  },
  relogio_status: () => ({ ligado: true, jobs: [{ nome: 'mimo-fila', agenda: '* * * * *', ativo: true, ultima: new Date().toISOString(), status: 'succeeded' }, { nome: 'mimo-rotinas', agenda: '*/5 * * * *', ativo: true, ultima: new Date().toISOString(), status: 'succeeded' }] }),
  diagnostico_whatsapp: () => [{ item: 'Canal', situacao: 'ok', detalhe: 'Evolution, instância 11' }, { item: 'Número', situacao: 'ok', detalhe: '+55 13 99171-9086' }, { item: 'IA', situacao: 'ok', detalhe: 'ligada · 12 chamadas hoje' }],
  // a aba Mensagens da área WhatsApp (3.96.2): algumas que saíram e chegaram hoje, com as colunas de verdade
  fila_do_salao: () => {
    const h = (min) => new Date(Date.now() - min * 60000).toISOString()
    return [
      { id: 'f1', quando: h(12), para: 'Juliana Costa', telefone: '5511987900115', tipo: 'agente', status: 'lido', corpo: 'Oi, Juliana! Amanhã tenho 10h e 14h30 com a Camila para escova. Qual fica melhor?' },
      { id: 'f2', quando: h(45), para: 'Patrícia Lima', telefone: '5511991234567', tipo: 'lembrete_agendamento', status: 'entregue', corpo: 'Oi, Patrícia! Lembrete do seu horário amanhã às 9h: Manicure com a Ana. Responda 1 para confirmar ou 2 para cancelar.' },
      { id: 'f3', quando: h(90), para: 'Renata Alves', telefone: '5511990001122', tipo: 'agendamento_confirmado', status: 'enviado', corpo: 'Prontinho, Renata! Seu horário está confirmado: quinta às 15h, Design de sobrancelhas.' },
      { id: 'f4', quando: h(200), para: 'sem nome', telefone: '5511977776666', tipo: 'lembrete_agendamento', status: 'falhou', corpo: 'Oi! Lembrete do seu horário amanhã às 11h.' },
    ]
  },
  leituras_recentes: () => {
    const h = (min) => new Date(Date.now() - min * 60000).toISOString()
    return [
      { quando: h(13), telefone: '5511987900115', texto: 'Oi! Tem horário amanhã pra escova?', entendeu: 'bot:perguntou', via: 'ia', intencao: 'agendar' },
      { quando: h(40), telefone: '5511991234567', texto: '1', entendeu: 'confirmado', via: 'regra', intencao: null },
      { quando: h(130), telefone: '5511955554444', texto: 'Vocês aceitam Pix?', entendeu: 'agente', via: 'ia', intencao: 'duvida' },
    ]
  },
  fila_para_enviar: () => [],
  marcar_avisos_lidos: () => null,
  avancar_ofertas_expiradas: () => 0,
  enviar_lembretes: () => 0,
  // a Mel (2.87): estatísticas zeradas (uma frase com uso, para a lista ter número) e importação com a mesma validação do banco, resumida
  mel_marcar: () => ({ ok: true }),
  equipe_definir_categorias: ({ categorias }) => ({ ok: true, categorias }),
  cobertura_por_categoria: () => [{ categoria_id: 'ct1', nome: 'Cabelo', ordem: 10, servicos: 2, sem_profissional: 0, profissionais: ['Camila Rocha', 'Carla Mendes'] }, { categoria_id: 'ct2', nome: 'Unhas', ordem: 20, servicos: 5, sem_profissional: 0, profissionais: ['Ana Oliveira'] }, { categoria_id: 'ct4', nome: 'Sobrancelhas', ordem: 40, servicos: 1, sem_profissional: 1, profissionais: [] }],
  catalogo_uso: () => [{ item_id: 'ci-sobrancelhas-design-design-de-sobrancelhas', categoria_id: 'ct4', n: 1 }, { item_id: null, categoria_id: 'ct1', n: 2 }, { item_id: null, categoria_id: 'ct2', n: 5 }],
  // a fala direta do cadastro (2.91): a frase do momento, com os dados no lugar
  mel_fala_direta: ({ momento, dados }) => {
    const f = CONTEUDO.mel_frases.find((x) => x.chave === momento && x.ativa)
    if (!f) return null
    const texto = f.texto.replace(/\{([^{}]*)\}/g, (_t, k) => (k === 'nome' ? 'Mel' : dados?.[k] != null ? String(dados[k]) : '')).replace(/\s{2,}/g, ' ').trim()
    return { exibicao: 'demo', chave: momento, categoria: 'configuracao', nivel: 'dispensavel', texto, tom: f.tom, avatar_key: `ensolarado_${f.tom}`, acao: null }
  },
  mel_pedir_confirmacao: () => ({ enviadas: 2 }),
  mel_ofertar_vaga: () => ({ ok: true, oferta: 'of-demo' }),
  mel_contexto: () => ({}),
  mel_frases_estatisticas: () => CONTEUDO.mel_frases.map((f, i) => ({ frase_id: f.id, exibicoes: i === 0 ? 14 : 0, cliques: i === 0 ? 3 : 0, dispensas: i === 0 ? 1 : 0, concluidas: 0 })),
  mel_frases_importar: ({ itens, aplicar }) => {
    const problemas = []; let validas = 0
    ;(itens ?? []).forEach((it, i) => {
      const m = CONTEUDO.mel_momentos.find((x) => x.chave === it?.chave)
      let erro = null
      if (!it || typeof it !== 'object') erro = 'não é um objeto'
      else if (!m) erro = `moment "${it.chave}" não existe`
      else if (!['mel_bubble', 'weather_card'].includes(it.superficie)) erro = `superfície "${it.superficie}" inválida`
      else if (!m.superficies.includes(it.superficie)) erro = `o moment ${it.chave} não usa a superfície ${it.superficie}`
      else if (!String(it.texto ?? '').trim()) erro = 'texto vazio'
      else { const ph = [...String(it.texto).matchAll(/\{([^{}]*)\}/g)].map((x) => x[1]).find((x) => !m.placeholders.includes(x)); if (ph != null) erro = `placeholder {${ph}} não permitido em ${it.chave}` }
      if (!erro && it.id && !CONTEUDO.mel_frases.some((f) => f.id === it.id)) erro = `id ${it.id} não existe`
      if (!erro && !it.id && CONTEUDO.mel_frases.some((f) => f.chave === it.chave && f.superficie === it.superficie && f.texto.trim().toLowerCase() === String(it.texto).trim().toLowerCase())) erro = 'já existe'
      if (erro) problemas.push({ indice: i + 1, erro, texto: String(it?.texto ?? '').slice(0, 80) }); else validas++
    })
    return { total: (itens ?? []).length, validas, invalidas: problemas.length, problemas, aplicado: !!aplicar, ...(aplicar ? { inseridas: validas, atualizadas: 0 } : {}) }
  },
  resumo_da_ia: () => [{ hoje: 12, teto: 200 }],
}

function consulta(linhas, tabela = '') {
  let dados = [...linhas]
  // no guia a escrita fica guardada na memória (a Plataforma edita, descarta e vê a mudança);
  // nas outras tabelas o demo continua "dando certo" sem guardar nada
  const guarda = tabela.startsWith('guia_')
  let mudanca = null
  let apagar = false
  let inserir = null // upsert no guia (3.33): { linhas, chave } entra ou troca pela chave
  const filtros = []
  const ordens = [] // 3.38: várias colunas, como no banco
  let limite = null
  let faixa = null // range(de, ate) (3.38)
  let unico = false
  // '{}' num campo de lista é "lista vazia" (fotos=eq.{} no PostgREST)
  const igual = (a, v) => (v === '{}' && Array.isArray(a) ? a.length === 0 : a === v)
  // or('a.eq.true,b.ilike.*x*') (3.38): as condições simples do PostgREST
  const condicao = (expr) => {
    const m = /^([a-z_]+)\.(eq|neq|is|gt|gte|lt|lte|ilike)\.(.*)$/.exec(expr.trim())
    if (!m) return () => true
    const [, c, op, bruto] = m
    const v = bruto === 'true' ? true : bruto === 'false' ? false : bruto === 'null' ? null : isNaN(Number(bruto)) || bruto === '' ? bruto : Number(bruto)
    const t = String(bruto).replace(/\*/g, '').toLowerCase()
    return (r) => (op === 'eq' ? igual(r[c], v) : op === 'neq' ? !igual(r[c], v) : op === 'is' ? (v === null ? r[c] == null : r[c] === v) : op === 'gt' ? r[c] > v : op === 'gte' ? r[c] >= v : op === 'lt' ? r[c] < v : op === 'lte' ? r[c] <= v : String(r[c] ?? '').toLowerCase().includes(t))
  }
  const q = {
    select: (_c, o) => { if (o?.head) q._head = true; if (o?.count) q._count = true; return q },
    eq: (c, v) => { filtros.push((r) => igual(r[c], v)); return q },
    neq: (c, v) => { filtros.push((r) => !igual(r[c], v)); return q },
    gte: (c, v) => { filtros.push((r) => r[c] >= v); return q },
    lte: (c, v) => { filtros.push((r) => r[c] <= v); return q },
    gt: (c, v) => { filtros.push((r) => r[c] > v); return q },
    lt: (c, v) => { filtros.push((r) => r[c] < v); return q },
    in: (c, v) => { filtros.push((r) => v.includes(r[c])); return q },
    is: (c, v) => { filtros.push((r) => (v === null ? r[c] == null : r[c] === v)); return q },
    not: (c, op, v) => { if (op === 'is' && v === null) filtros.push((r) => r[c] != null); return q },
    or: (expr) => { const cs = String(expr ?? '').split(',').map(condicao); if (cs.length) filtros.push((r) => cs.some((f) => f(r))); return q },
    ilike: (c, v) => { const t = String(v).replace(/[%*]/g, '').toLowerCase(); filtros.push((r) => String(r[c] ?? '').toLowerCase().includes(t)); return q },
    order: (c, o) => { ordens.push([c, o?.ascending === false ? -1 : 1]); return q },
    limit: (n) => { limite = n; return q },
    range: (de, ate) => { faixa = [de, ate]; return q },
    maybeSingle: () => { unico = true; return q },
    single: () => { unico = true; return q },
    insert: () => q,
    update: (v) => { if (guarda) mudanca = v; return q },
    upsert: (v, o) => { if (guarda) inserir = { linhas: [].concat(v ?? []), chave: o?.onConflict || 'id' }; return q },
    delete: () => { if (guarda) apagar = true; return q },
    then: (ok) => {
      if (guarda && inserir) {
        const quando = new Date().toISOString()
        for (const nova of inserir.linhas) {
          const x = linhas.find((r) => r[inserir.chave] === nova[inserir.chave])
          if (x) Object.assign(x, nova, { atualizado_em: quando }); else linhas.push({ ...nova, atualizado_em: quando })
        }
        return ok({ data: inserir.linhas, error: null, count: inserir.linhas.length })
      }
      if (guarda && (mudanca || apagar)) {
        const alvo = linhas.filter((x) => filtros.every((f) => f(x)))
        if (apagar) for (const x of alvo) linhas.splice(linhas.indexOf(x), 1)
        else for (const x of alvo) Object.assign(x, mudanca, { atualizado_em: new Date().toISOString() })
        return ok({ data: unico ? (alvo[0] ?? null) : alvo, error: null, count: alvo.length })
      }
      let r = dados.filter((x) => filtros.every((f) => f(x)))
      // as ordens na sequência pedida; nulo por último, como nullsFirst: false
      // texto na ordem do idioma (como a collation do Postgres), número e data pelo valor
      const cmp = (a, b) => (a == null && b == null ? 0 : a == null ? 1 : b == null ? -1 : typeof a === 'string' && typeof b === 'string' ? a.localeCompare(b, 'pt-BR') : a > b ? 1 : a < b ? -1 : 0)
      if (ordens.length) r.sort((a, b) => { for (const [c, dir] of ordens) { const d = cmp(a[c], b[c]); if (d) return (a[c] == null || b[c] == null) ? d : d * dir } return 0 })
      const total = r.length
      if (faixa) r = r.slice(faixa[0], faixa[1] + 1)
      if (limite) r = r.slice(0, limite)
      const count = q._count ? total : r.length
      if (q._head) return ok({ data: null, error: null, count })
      return ok({ data: unico ? (r[0] ?? null) : r, error: null, count })
    },
  }
  return q
}

// o site público no demo: categorias, artigos e páginas vindos do código
const CONTEUDO = {
  blog_categories: CATS_BLOG.map((c, i) => ({ id: 'bc' + i, name: c.nome, slug: c.slug, description: c.descricao, ordem: (i + 1) * 10 })),
  blog_posts: ARTIGOS.map((a, i) => ({ id: 'bp' + i, title: a.titulo, slug: a.slug, excerpt: a.resumo, content: a.conteudo, cover_image_url: `/imagens/${a.foto}-1400.webp`, cover_alt: a.alt, category_id: 'bc' + CATS_BLOG.findIndex((c) => c.slug === a.categoria), blog_categories: { slug: a.categoria, name: CATS_BLOG.find((c) => c.slug === a.categoria)?.nome }, author_name: a.autor, seo_title: a.seo_title, meta_description: a.meta_description, og_image_url: `https://mimo.com.vc/imagens/${a.foto}-1400.webp`, robots_index: true, status: 'published', published_at: a.publicado_em + 'T12:00:00-03:00', updated_at: a.publicado_em + 'T12:00:00-03:00', reading_time_minutes: minutosDeLeitura(a.conteudo), produto_url: a.produto, produto_rotulo: a.produto_rotulo, relacionados: a.relacionados, caixa: a.caixa, faq: a.faq })).concat([{
    // um artigo de cidade (3.14): fala de Itanhaém, que está no guia; ganha a caixa "Salões em Itanhaém" e entra em "Leia também"
    id: 'bp-cidade', title: 'Onde fazer as unhas em Itanhaém: como escolher a manicure', slug: 'onde-fazer-as-unhas-em-itanhaem',
    excerpt: 'Gel, fibra ou esmaltação? O que olhar antes de marcar, e os bairros de Itanhaém com mais opções.',
    content: '## O que olhar antes de marcar\n\nMaterial esterilizado à vista, horário que caiba na sua rotina e um portfólio que combine com o que você quer.\n\n## Onde procurar\n\nO Centro concentra as esmalterias; Gaivota e Belas Artes têm estúdios menores, com hora marcada.',
    cover_image_url: '/imagens/salao-1400.webp', cover_alt: 'Manicure fazendo unhas em gel', category_id: 'bc0', blog_categories: { slug: CATS_BLOG[0].slug, name: CATS_BLOG[0].nome },
    author_name: 'Equipe MIMO', seo_title: 'Onde fazer as unhas em Itanhaém | MIMO', meta_description: 'Como escolher a manicure em Itanhaém: gel, fibra ou esmaltação, o que olhar antes de marcar e os bairros com mais opções.',
    og_image_url: 'https://mimo.com.vc/imagens/salao-1400.webp', robots_index: true, status: 'published', published_at: '2026-10-10T12:00:00-03:00', updated_at: '2026-10-10T12:00:00-03:00',
    reading_time_minutes: 3, produto_url: '/agenda-online-para-salao-de-beleza', produto_rotulo: null, relacionados: [], caixa: null, faq: [],
  }]),
  seo_pages: [...PAGINAS_INSTITUCIONAIS.map((p, i) => ({ id: 'sp' + i, route: p.rota, page_type: p.tipo === 'home' ? 'HOME' : p.tipo === 'blog' ? 'BLOG_INDEX' : 'INSTITUTIONAL', title: p.titulo, slug: p.rota === '/' ? 'home' : p.rota.slice(1), seo_title: p.seo_title, meta_description: p.meta_description, og_title: p.seo_title, og_description: p.meta_description, og_image_url: 'https://mimo.com.vc/og-mimo.png', robots_index: true, robots_follow: true, status: 'published', conteudo: null, updated_at: '2026-09-20T12:00:00-03:00' })), ...PAGINAS_SEO.map((p, i) => ({ id: 'sq' + i, route: p.rota, page_type: 'SEO_LANDING', title: p.h1.join(' '), slug: p.rota.slice(1), seo_title: p.seo_title, meta_description: p.meta_description, og_title: p.seo_title, og_description: p.meta_description, og_image_url: `https://mimo.com.vc/imagens/${p.foto}-1400.webp`, robots_index: true, robots_follow: true, status: 'published', conteudo: null, updated_at: '2026-09-22T12:00:00-03:00' }))],
  documentos_legais: [{ id: 'dl1', tipo: 'cliente', versao: '2026-09-24', titulo: 'Termos de Uso para Clientes', resumo: 'Primeira versão publicada pela plataforma.', status: 'publicado', publicado_em: '2026-09-24T12:00:00-03:00', atualizado_em: '2026-09-24T12:00:00-03:00', conteudo: '## 1. Sobre a MIMO\n\nTexto de demonstração.' }, { id: 'dl2', tipo: 'privacidade', versao: '2026-09-24', titulo: 'Política de Privacidade', resumo: 'Primeira versão publicada pela plataforma.', status: 'publicado', publicado_em: '2026-09-24T12:00:00-03:00', atualizado_em: '2026-09-24T12:00:00-03:00', conteudo: '## 1. Sobre esta Política\n\nTexto de demonstração.' }, { id: 'dl3', tipo: 'salao', versao: '2026-09-30', titulo: 'Termos de Uso para Salões e Estabelecimentos', resumo: 'Item sobre pagamentos pelo app.', status: 'rascunho', publicado_em: null, atualizado_em: '2026-09-25T12:00:00-03:00', conteudo: '## 1. Sobre estes Termos\n\nRascunho de demonstração.' }],
  landing_leads: [{ id: 'll1', salon_name: 'Espaço Bela Vista', professionals_count: '4-6', whatsapp: '13998710010', utm_source: 'instagram', utm_medium: 'bio', created_at: new Date(Date.now() - 3600e3).toISOString(), atendido_em: null }, { id: 'll2', salon_name: 'Nail Studio da Lu', professionals_count: '1', whatsapp: '13998710011', origem: '/agenda-para-manicure', created_at: new Date(Date.now() - 26 * 3600e3).toISOString(), atendido_em: new Date().toISOString() }],
  // a personalidade da Mel (2.87): catálogo e algumas frases para a tela da plataforma
  mel_momentos: [
    ['pedido_esperando_aceite', 'operacional', 'Pedido esperando aceite', 'Há pedido de horário aguardando a casa aceitar.', ['mel_bubble'], ['n', 'cliente', 'hora'], { n: '2', cliente: 'Bia', hora: '16h' }],
    ['proxima_cliente_em_breve', 'agenda', 'Próxima cliente em breve', 'Próximo atendimento confirmado começa em 10 a 45 minutos.', ['mel_bubble'], ['cliente', 'hora', 'servico', 'minutos', 'profissional'], { cliente: 'Carla', hora: '14h30', servico: 'escova', minutos: '20', profissional: 'Ana' }],
    ['dia_cheio', 'agenda', 'Dia cheio', 'Ocupação de hoje acima de 85%.', ['mel_bubble', 'weather_card'], ['n', 'temperatura'], { n: '8', temperatura: '31' }],
    ['dia_vazio', 'agenda', 'Dia vazio', 'Dia de expediente sem nenhum atendimento, antes das 14h.', ['mel_bubble'], ['dia_semana'], { dia_semana: 'terça' }],
    ['vaga_hoje', 'oportunidade', 'Vaga hoje', 'Buraco de pelo menos uma hora entre atendimentos de hoje.', ['mel_bubble'], ['hora', 'hora_fim', 'minutos', 'profissional', 'n_espera'], { hora: '15h30', hora_fim: '16h30', minutos: '60', profissional: 'Ana', n_espera: '2' }],
    ['dia_fechado', 'marco', 'Dia fechado', 'Todos os atendimentos de hoje concluídos.', ['mel_bubble', 'weather_card'], ['n', 'faltas', 'faturamento'], { n: '7', faltas: '0', faturamento: 'R$ 640' }],
    ['chuva_antes_dos_horarios', 'clima', 'Chuva antes dos horários', 'Chuva prevista nas próximas horas e há atendimentos depois dela.', ['mel_bubble', 'weather_card'], ['hora_chuva', 'chuva_pct', 'n_depois', 'sem_confirmar'], { hora_chuva: '18h', chuva_pct: '80', n_depois: '2', sem_confirmar: '1' }],
    ['calor_extremo', 'clima', 'Calor extremo', 'Temperatura de 33° ou mais entre 10h e 18h.', ['mel_bubble', 'weather_card'], ['temperatura', 'sensacao', 'n'], { temperatura: '35', sensacao: '38', n: '4' }],
    ['frio_forte', 'clima', 'Frio forte', 'Temperatura de 13° ou menos durante o expediente.', ['mel_bubble', 'weather_card'], ['temperatura', 'minima'], { temperatura: '12', minima: '9' }],
    ['contexto_comum', 'clima', 'Contexto comum', 'O dia a dia, quando nada mais se destacou. Use os filtros de clima e período.', ['mel_bubble', 'weather_card'], ['temperatura', 'cidade', 'dia_semana', 'periodo'], { temperatura: '26', cidade: 'Santos', dia_semana: 'quarta', periodo: 'tarde' }],
    ['vespera_feriado', 'calendario', 'Véspera de feriado', 'Amanhã é feriado.', ['mel_bubble', 'weather_card'], ['feriado', 'n'], { feriado: 'Tiradentes', n: '3' }],
    ['primeiro_contato', 'geral', 'Primeiro contato', 'Uma única vez por pessoa.', ['mel_bubble'], ['nome'], { nome: 'Carla' }],
    ['cardapio_inicio', 'configuracao', 'Cardápio: abriu o cadastro', 'A pessoa abriu "Adicionar serviço".', ['mel_bubble'], ['nome', 'n'], { nome: 'Carla', n: '0' }],
    ['cardapio_categoria', 'configuracao', 'Cardápio: escolheu a categoria', 'A pessoa escolheu uma categoria.', ['mel_bubble'], ['nome', 'categoria', 'n'], { nome: 'Carla', categoria: 'Cabelo', n: '10' }],
    ['cardapio_familia', 'configuracao', 'Cardápio: escolheu a família', 'A pessoa escolheu uma família.', ['mel_bubble'], ['nome', 'categoria', 'familia', 'n'], { nome: 'Carla', categoria: 'Cabelo', familia: 'Alisamento e alinhamento', n: '7' }],
    ['cardapio_sugestoes', 'configuracao', 'Cardápio: olhando as sugestões', 'A pessoa abriu mais sugestões.', ['mel_bubble'], ['nome', 'n'], { nome: 'Carla', n: '8' }],
    ['cardapio_nao_achou', 'configuracao', 'Cardápio: busca sem resultado', 'A busca não achou nada.', ['mel_bubble'], ['nome', 'servico'], { nome: 'Carla', servico: 'banho de lua' }],
    ['cardapio_forma', 'configuracao', 'Cardápio: chegou no formulário', 'Serviço escolhido; agora o formulário.', ['mel_bubble'], ['nome', 'categoria', 'familia', 'servico'], { nome: 'Carla', categoria: 'Cabelo', familia: 'Alisamento e alinhamento', servico: 'Progressiva' }],
    ['cardapio_salvo', 'configuracao', 'Cardápio: serviço salvo', 'Acabou de salvar um serviço do catálogo.', ['mel_bubble'], ['nome', 'servico', 'n'], { nome: 'Carla', servico: 'Progressiva', n: '1' }],
  ].map(([chave, categoria, rotulo, descricao, superficies, placeholders, exemplo], i) => ({ chave, categoria, rotulo, descricao, superficies, placeholders, exemplo, ordem: (i + 1) * 10 })),
  mel_frases: [
    ['proxima_cliente_em_breve', 'mel_bubble', '{cliente} chega às {hora}. Dá tempo de um café.', null, 'feliz', 1, true],
    ['proxima_cliente_em_breve', 'mel_bubble', '{minutos} min pra {cliente}. Já deixo o ar ligado?', null, 'atenta', 1, true],
    ['dia_cheio', 'mel_bubble', 'Agenda cheia hoje. Eu fico de olho nos horários.', null, 'comemorando', 2, true],
    ['dia_cheio', 'weather_card', 'Dia cheio e {temperatura} graus: hidrata que a agenda não dá trégua.', null, 'atenta', 1, true],
    ['dia_vazio', 'mel_bubble', 'Hoje tá quieto. Dá pra divulgar o link, se quiser.', null, 'neutra', 1, true],
    ['vaga_hoje', 'mel_bubble', 'Liberou {hora}. Quer colocar essa vaga pra jogo?', null, 'feliz', 1, true],
    ['calor_extremo', 'mel_bubble', '{temperatura} graus e secador ligado. Você é forte.', ['cabelo', 'beleza'], 'cansada', 1, true],
    ['calor_extremo', 'mel_bubble', '{temperatura} graus e esmalte secando antes da hora.', ['unhas'], 'atenta', 1, true],
    ['calor_extremo', 'mel_bubble', 'Hoje até o café está pedindo gelo.', null, 'feliz', 2, true],
    ['calor_extremo', 'weather_card', 'Sensação de {sensacao} graus. Água pra cliente, água pra você, ar no máximo.', null, 'neutra', 1, true],
    ['frio_forte', 'weather_card', '{temperatura} graus. Cliente chega de gorro e sai de escova feita.', ['cabelo'], 'feliz', 1, true],
    ['contexto_comum', 'mel_bubble', 'Céu fechado, agenda aberta.', null, 'neutra', 1, true],
    ['contexto_comum', 'weather_card', 'Céu cinza, mas a sua cliente vai sair daqui colorida.', null, 'feliz', 1, true],
    ['contexto_comum', 'mel_bubble', 'Boa noite! Amanhã já tá se organizando.', null, 'cansada', 1, false],
    ['dia_fechado', 'mel_bubble', '{n} atendidas hoje. Dia encerrado.', null, 'comemorando', 1, true],
    ['primeiro_contato', 'mel_bubble', 'Oi, {nome}! Eu sou a Mel. Vou comentar o dia por aqui.', null, 'feliz', 1, true],
    ['cardapio_inicio', 'mel_bubble', 'Vamos montar seu cardápio? Eu te ajudo por aqui.', null, 'feliz', 1, true],
    ['cardapio_categoria', 'mel_bubble', '{categoria} tem bastante coisa. Vamos por partes.', null, 'atenta', 1, true],
    ['cardapio_familia', 'mel_bubble', 'Separei os serviços de {familia} pra ficar mais fácil.', null, 'feliz', 1, true],
    ['cardapio_sugestoes', 'mel_bubble', 'Essas são as que mais aparecem por aí. Escolhe o que é seu.', null, 'neutra', 1, true],
    ['cardapio_nao_achou', 'mel_bubble', 'Não achou? Cria do seu jeito. Eu não vou te prender.', null, 'feliz', 1, true],
    ['cardapio_forma', 'mel_bubble', 'Agora só falta deixar {servico} com a cara do seu salão.', null, 'feliz', 1, true],
    ['cardapio_salvo', 'mel_bubble', '{servico} no lugar. A casa tá ganhando forma.', null, 'comemorando', 1, true],
  ].map(([chave, superficie, texto, ramos, tom, peso, ativa], i) => ({ id: 'mf' + (i + 1), chave, superficie, texto, ramos, tipos: null, contextos_clima: chave === 'contexto_comum' ? (i === 13 || i === 14 ? ['nublado'] : null) : null, periodos: i === 15 ? ['noite'] : null, tom, peso, ativa, created_at: '2026-10-01T12:00:00-03:00', updated_at: '2026-10-01T12:00:00-03:00' })),
  redirects: [{ id: 'rd1', from_path: '/cadastro-antigo', to_path: '/comecar', http_status: 301, active: true, created_at: '2026-09-01T12:00:00-03:00' }],
}

const sessao = PAPEL === 'sair' ? null : { user: { id: UID, email: PAPEL + '@mimo.demo', ...(PAPEL === 'google' ? { app_metadata: { provider: 'google', providers: ['google'] }, user_metadata: { full_name: 'Larissa Google', avatar_url: FOTO(5) } } : PAPEL === 'google-dona' ? { app_metadata: { provider: 'google', providers: ['google'] } } : {}) }, access_token: 'demo' }

export const demo = {
  auth: {
    getSession: async () => ({ data: { session: sessao } }),
    // 5.116: avisa como a biblioteca de verdade avisa: a sessão inicial, um "entrou" logo em seguida e outro
    // cada vez que a aba volta ao foco, sempre com um objeto novo. É o que fazia as telas carregarem duas vezes.
    onAuthStateChange: (fn) => {
      const copia = () => (sessao ? JSON.parse(JSON.stringify(sessao)) : null)
      const t1 = setTimeout(() => fn('INITIAL_SESSION', copia()), 0)
      const t2 = setTimeout(() => { if (sessao) fn('SIGNED_IN', copia()) }, 900)
      const voltou = () => { if (document.visibilityState === 'visible' && sessao) fn('SIGNED_IN', copia()) }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', voltou)
      return { data: { subscription: { unsubscribe() { clearTimeout(t1); clearTimeout(t2); if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', voltou) } } } }
    },
    signInWithPassword: async () => ({ data: { session: sessao }, error: null }),
    // 3.60: "ir ao Google" na demo é virar a Larissa (conta nova, sem WhatsApp) e voltar para onde o botão mandou
    signInWithOAuth: async ({ options } = {}) => { try { localStorage.setItem('mimo-demo-papel', 'google') } catch { /* nada */ } ; window.location.href = options?.redirectTo || '/'; return { data: { provider: 'google', url: options?.redirectTo || '/' }, error: null } },
    verifyOtp: async () => ({ data: { session: sessao }, error: null }),
    resend: async () => ({ error: null }),
    signUp: async () => ({ error: null }),
    signOut: async () => { try { localStorage.removeItem('mimo-demo-papel') } catch {} ; window.location.href = '/login'; return {} },
    resetPasswordForEmail: async () => ({ error: null }),
    updateUser: async () => ({ data: { user: { id: UID } }, error: null }),
  },
  // window.__chamadas (só nos testes): a lista do que cada tela pediu, para achar tela que busca a mesma coisa duas vezes
  from: (t) => { if (typeof window !== 'undefined' && window.__chamadas) window.__chamadas.push('t:' + t); return consulta(TABELAS[t] ?? CONTEUDO[t] ?? [], t) },
  rpc: async (nome, args) => {
    if (typeof window !== 'undefined' && window.__chamadas) window.__chamadas.push('f:' + nome)
    // 3.39: um atraso de rede de mentira, só quando um teste pede (window.__demoAtrasoMs): sem ele tudo responde na hora e
    // as corridas que só acontecem com a rede de verdade (a troca de cidade depois de importar) não aparecem no demo
    const atraso = Number(globalThis.__demoAtrasoMs) || 0
    if (atraso > 0) await new Promise((r) => setTimeout(r, atraso))
    // 4.2.1: um teste pode ver o que a tela pediu ao banco (window.__demoRpcs = [] e depois ler a lista)
    if (Array.isArray(globalThis.__demoRpcs)) globalThis.__demoRpcs.push([nome, args])
    const f = RPC[nome] ?? (nome === 'seo_sitemap' ? () => [...CONTEUDO.seo_pages.map((p) => ({ caminho: p.route, atualizado_em: p.updated_at })), ...CONTEUDO.blog_posts.map((a) => ({ caminho: '/blog/' + a.slug, atualizado_em: a.updated_at }))] : undefined)
    // função que não está na lista é escrita (aceitar, encaixar, chamar…):
    // no demo ela "dá certo" e não guarda nada
    // uma função do demo que lança erro responde como o Supabase de verdade (error.message), não derruba a tela
    try { return { data: f ? await f(args) : null, error: null } } catch (e) { return { data: null, error: { message: String(e?.message ?? e) } } }
  },
  storage: { from: () => ({ upload: async () => ({ error: null }), getPublicUrl: (p) => ({ data: { publicUrl: p } }), createSignedUrl: async (p) => ({ data: { signedUrl: p } }), remove: async () => ({}) }) },
  channel: () => ({ on() { return this }, subscribe() { return this } }),
  removeChannel: () => {},
}
