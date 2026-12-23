// 5.128.0 (migração 436): a cliente na Plataforma, do jeito que o salão já aparece. Uma lista de todas as clientes
// (as que têm conta no app e as que o salão cadastrou só com nome e telefone) e a ficha completa de cada uma.
// Aprovado em 5.128.0: o menu "Clientes" aparece na Plataforma e o nome da cliente em Pessoas abre a ficha completa.
export const CLIENTES_NA_PLATAFORMA = true

export const linkDaCliente = (tipo, id) => `/plataforma/clientes/${tipo === 'ficha' ? 'ficha' : 'conta'}/${id}`

// o tipo da mensagem como a equipe fala, não como o banco guarda
const TIPOS = {
  agendamento_confirmado: 'Confirmação do horário', lembrete_agendamento: 'Lembrete de véspera', agendamento_cancelado: 'Cancelamento',
  convite_retorno: 'Convite de retorno', pos_atendimento: 'Depois do atendimento', pedido_aceito: 'Pedido aceito', pedido_recusado: 'Pedido recusado',
  remarcacao_aceita: 'Remarcação aceita', remarcacao_recusada: 'Remarcação recusada', profissional_cancelou: 'O salão cancelou',
  vaga_disponivel: 'Vaga na fila de espera', agenda_adiantada: 'Horário adiantado', sinal_pedido: 'Pedido de sinal', sinal_com_o_salao: 'Sinal com o salão',
  codigo_whatsapp: 'Código de entrada', recado: 'Recado do salão', resposta_do_bot: 'Resposta da assistente', indicacao_creditada: 'Indicação creditada',
  pedido_pelo_whatsapp: 'Pedido pelo WhatsApp', atendimento_humano: 'Atendimento da equipe',
}
export const tipoDaMensagem = (k) => TIPOS[k] ?? String(k || 'mensagem').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase())

const SITUACOES = { pendente: 'Aguardando o salão', confirmado: 'Confirmado', concluido: 'Concluído', cancelado: 'Cancelado', faltou: 'Faltou', aguardando_pagamento: 'Aguardando pagamento' }
export const situacaoDoHorario = (s) => SITUACOES[s] ?? s
const TOM_HORARIO = { pendente: 'ambar', confirmado: 'menta', concluido: 'menta', cancelado: 'cinza', faltou: 'carmim', aguardando_pagamento: 'ambar' }
export const tomDoHorario = (s) => TOM_HORARIO[s] ?? 'cinza'

const ENVIOS = { na_fila: ['Na fila', 'ambar'], enviando: ['Enviando', 'ambar'], enviado: ['Enviada', 'menta'], entregue: ['Entregue', 'menta'], lido: ['Lida', 'menta'], falhou: ['Não saiu', 'carmim'], cancelado: ['Cancelada', 'cinza'] }
export const envioDaMensagem = (s) => ENVIOS[s] ?? [s, 'cinza']

export const dia = (d) => d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR') : ''
export const diaCurto = (d) => d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }).replace(/\./g, '') : ''
export const reais = (c) => (Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const reaisRedondo = (c) => Math.round(Number(c || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })

// ---- 5.130.0 (migrações 438 a 440): ficha completa, filtros e ações de suporte ----

export const FILTROS_DA_LISTA = [
  ['nota_baixa', 'Deu nota baixa'], ['com_falta', 'Tem falta'], ['sumida', 'Não volta há 60 dias'], ['com_horario', 'Tem horário marcado'],
]

const PIX = {
  aguardando: ['Aguardando o Pix', 'ambar'], pago: ['Pago', 'menta'], expirado: ['Expirou sem pagar', 'cinza'], cancelado: ['Cancelado', 'cinza'],
  estorno_pendente: ['Estorno em andamento', 'ambar'], estornado: ['Estornado', 'roxo'], retido: ['Sinal retido', 'carmim'], falhou: ['Falhou', 'carmim'], credito: ['Virou crédito', 'azul'],
}
export const situacaoDoPix = (s) => PIX[s] ?? [s, 'cinza']

const RETORNOS = { auto: 'Convite de retorno automático', segunda: 'Segundo convite de retorno', manual: 'O salão chamou para voltar', marcou: 'Marcou o retorno' }
export const tipoDoRetorno = (t) => RETORNOS[t] ?? 'Retorno'
const FILAS = { aguardando: ['Esperando vaga', 'ambar'], convertida: ['Conseguiu a vaga', 'menta'], cancelada: ['Saiu da fila', 'cinza'], expirada: ['Expirou', 'cinza'] }
export const situacaoDaFila = (s) => FILAS[s] ?? [s, 'cinza']

const ACOES = { abriu: 'abriu a ficha', corrigiu: 'corrigiu os dados', juntou: 'juntou uma ficha à conta', separou: 'separou uma ficha da conta', avisos: 'mexeu nos avisos', reenviou: 'reenviou uma mensagem', exportou: 'exportou a lista' }
export const acaoDaEquipe = (a) => ACOES[a] ?? a

export const hora = (iso) => iso ? new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : ''
const primeiro = (nome) => String(nome || '').trim().split(/\s+/)[0] || 'Ela'

// A linha do tempo: junta tudo o que a ficha já traz (horários, mensagens, avaliações, pagamentos, retornos,
// fila, o que a equipe fez) numa lista só, do mais recente para o mais antigo. Não vai ao banco.
export function linhaDoTempo(d) {
  const ev = []
  const por = (quando, tipo, titulo, texto = '', extra = {}) => { if (quando) ev.push({ quando: new Date(quando).toISOString(), tipo, titulo, texto, ...extra }) }
  const c = d.cadastro ?? {}
  por(c.desde, 'cadastro', c.tipo === 'conta' ? 'Criou a conta no app' : `Foi cadastrada por ${c.salao || 'um salão'}`)
  for (const s of d.saloes ?? []) { por(s.vinculo_em, 'cadastro', `Entrou na agenda de ${s.nome}`); por(s.saiu_em, 'cadastro', `Saiu da agenda de ${s.nome}`) }
  for (const a of d.agendamentos ?? []) {
    const o_que = `${a.servico || 'Atendimento'}${a.profissional ? ` com ${a.profissional}` : ''}`, onde = a.salao ? ` · ${a.salao}` : ''
    por(a.marcado_em, 'marcou', `Horário marcado para ${dia(a.data)} às ${a.hora}`, o_que + onde)
    const na_hora = `${a.data}T${a.hora}:00`
    if (a.status === 'concluido') por(na_hora, 'veio', 'Foi atendida', o_que + onde)
    else if (a.status === 'faltou') por(na_hora, 'faltou', 'Faltou', o_que + onde)
    else if (a.status === 'cancelado') por(na_hora, 'cancelou', `Horário cancelado${a.cancelado_por === 'cliente' ? ' por ela' : a.cancelado_por ? ' pelo salão' : ''}`, o_que + onde + (a.motivo ? ` · ${a.motivo}` : ''))
  }
  for (const m of d.mensagens ?? []) por(m.quando, m.status === 'falhou' ? 'falhou' : 'recebeu', m.status === 'falhou' ? `Não recebeu: ${tipoDaMensagem(m.tipo)}` : `Recebeu: ${tipoDaMensagem(m.tipo)}`, (m.salao || 'MIMO') + (m.status === 'falhou' && m.erro ? ` · ${m.erro}` : ''))
  for (const m of d.recebidas ?? []) por(m.quando, 'escreveu', 'Escreveu no WhatsApp', `“${String(m.texto || '').slice(0, 140)}${String(m.texto || '').length > 140 ? '…' : ''}”`)
  for (const a of d.avaliacoes ?? []) por(a.quando, a.nota <= 2 ? 'avaliou-mal' : 'avaliou', `Avaliou com ${a.nota} ${a.nota === 1 ? 'estrela' : 'estrelas'}`, a.comentario ? `“${a.comentario}”` : (a.salao || ''))
  for (const p of d.pagamentos ?? []) {
    por(p.criado_em, 'pix', `Pix do sinal gerado: ${reais(p.valor_cents)}`, p.salao || '')
    por(p.pago_em, 'pagou', `Pagou o sinal de ${reais(p.valor_cents)}`, p.salao || '')
    por(p.estornado_em, 'estorno', `Sinal estornado: ${reais(p.estorno_cents)}`, p.motivo_estorno || p.salao || '')
  }
  for (const r of d.retornos ?? []) por(r.quando, 'retorno', tipoDoRetorno(r.tipo), [r.servico, r.salao].filter(Boolean).join(' · '))
  for (const f of d.fila ?? []) por(f.criada_em, 'fila', 'Entrou na fila de espera', [f.servico, f.profissional, f.salao].filter(Boolean).join(' · '))
  for (const a of d.acessos ?? []) if (a.acao !== 'abriu') por(a.em, 'equipe', `${primeiro(a.por)}, da equipe MIMO, ${acaoDaEquipe(a.acao)}`)
  ev.sort((x, y) => (x.quando < y.quando ? 1 : -1))
  const agora = new Date().toISOString()
  return ev.filter((e) => e.quando <= agora)
}

// a planilha da lista: ponto e vírgula e BOM, para abrir direto no Excel em português
export function csvDasClientes(linhas) {
  const cel = (v) => { const s = v == null ? '' : String(v); return /[";\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  const cab = ['Nome', 'Tipo', 'App', 'Acesso', 'Telefone', 'E-mail', 'Salões', 'Atendimentos', 'Faltas', 'Avaliações', 'Nota média', 'Último atendimento', 'Próximo horário', 'Cadastro']
  const corpo = linhas.map((c) => [c.nome, c.tipo === 'conta' ? 'Com conta' : 'Sem conta', c.tipo === 'conta' ? (appDaCliente(c.app_loja, c.app_web)?.longo ?? '') : '', c.tipo === 'conta' ? (() => { const a = acessoDaConta(c); return a ? `${a.rotulo}${a.detalhe ? ` (${a.detalhe})` : ''}` : '' })() : '', c.telefone, c.email, c.saloes, c.atendimentos, c.faltas, c.avaliacoes ?? 0,
    c.nota_media == null ? '' : String(c.nota_media).replace('.', ','), dia(c.ultimo), dia(c.proximo), dia(c.desde)].map(cel).join(';'))
  return '\ufeff' + [cab.join(';'), ...corpo].join('\r\n')
}
export const nota1 = (n) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

// 5.131.0 (migração 442): quem tem o app. Duas evidências: o app da loja (o aparelho registrou o token de avisos) e o
// app instalado pelo navegador (instalou ou abriu pelo ícone). As duas dizem que o app esteve lá, não que continua.
const APARELHO = { android: 'Android', ios: 'iPhone', computador: 'computador', web: 'navegador' }
export const nomeDoAparelho = (s) => APARELHO[s] ?? s
// loja e web: listas de sistemas; undefined = o banco ainda não manda (sem a 442)
export function appDaCliente(loja, web) {
  if (!Array.isArray(loja) && !Array.isArray(web)) return null
  const l = loja ?? [], w = web ?? []
  if (!l.length && !w.length) return { tem: false, curto: 'sem app', longo: 'App não identificado' }
  const partes = [l.length ? `app da loja (${l.map(nomeDoAparelho).join(' e ')})` : null, w.length ? `instalado pelo navegador (${w.map(nomeDoAparelho).join(' e ')})` : null].filter(Boolean)
  return { tem: true, curto: l.length ? 'app da loja' : 'app instalado', longo: partes.join(' e ').replace(/^./, (c) => c.toUpperCase()) }
}

// 5.132.0 (migração 443): quem está logada. "Logada" = tem sessão aberta em algum aparelho (não tocou em Sair).
// "Vista" = a última vez em que o app renovou o acesso, o que ele faz enquanto está aberto.
export const FILTROS_DE_ACESSO = [['logada', 'Logadas'], ['deslogada', 'Deslogadas'], ['nunca_entrou', 'Nunca entraram']]
export function haQuantoTempo(iso) {
  if (!iso) return ''
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 3600) return s < 120 ? 'agora há pouco' : `há ${Math.round(s / 60)} min`
  if (s < 86400) { const h = Math.round(s / 3600); return h === 1 ? 'há 1 hora' : `há ${h} horas` }
  const d = Math.round(s / 86400)
  return d === 1 ? 'ontem' : d < 30 ? `há ${d} dias` : `em ${dia(iso)}`
}
// a: { logada, aparelhos, vista_em, ultimo_login }; devolve null quando o banco ainda não manda (sem a 443)
export function acessoDaConta(a) {
  if (!a || a.logada === undefined || a.logada === null) return null
  if (a.logada) return { estado: 'logada', rotulo: 'logada', tom: 'menta', detalhe: `${a.aparelhos > 1 ? `em ${a.aparelhos} aparelhos, ` : ''}vista ${haQuantoTempo(a.vista_em)}` }
  if (a.ultimo_login) return { estado: 'deslogada', rotulo: 'deslogada', tom: 'cinza', detalhe: `último login ${haQuantoTempo(a.ultimo_login)}` }
  return { estado: 'nunca', rotulo: 'nunca entrou', tom: 'ambar', detalhe: '' }
}
