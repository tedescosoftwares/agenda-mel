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
