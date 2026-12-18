// Pagamento pelo app: rótulos, políticas e textos. O que é regra fica no
// banco e nas funções; aqui é só o que a web e o app mostram.

export const MODOS = {
  nao: { rotulo: 'Não recebo pelo app', curto: null, explica: 'A cliente marca e paga com você, no atendimento.' },
  opcional: { rotulo: 'A cliente escolhe', curto: 'Paga pelo app', explica: 'Ela pode pagar pelo app na hora de marcar ou depois, mas não é obrigada. O que ela paga entra confirmado.' },
  obrigatorio: { rotulo: 'Só com pagamento', curto: 'Só com pagamento', explica: 'O horário só fica reservado depois que o PIX cai, e já entra confirmado. É o que mais reduz falta.' },
}

export const SINAIS = [30, 50, 100]

// a política de cancelamento (094): três jeitos, nada em aberto
export const POLITICAS = {
  flexivel: { rotulo: 'Flexível', horas: 6, explica: 'Até 6 h antes, devolve o sinal (menos a taxa do PIX) ou remarca levando o sinal. Depois disso, o sinal vira crédito por 30 dias.' },
  moderada: { rotulo: 'Moderada', horas: 12, explica: 'Até 12 h antes, devolve o sinal (menos a taxa do PIX) ou remarca levando o sinal. Depois disso, o sinal vira crédito por 30 dias.' },
  rigorosa: { rotulo: 'Rigorosa', horas: 24, explica: 'Até 24 h antes, devolve o sinal (menos a taxa do PIX) ou remarca levando o sinal. Depois disso, o sinal vira crédito por 30 dias.' },
}
export const CREDITO_DIAS = 30
// a versão das condições que a cliente aceita antes de pagar (096): mude
// quando o texto mudar, para saber o que cada uma leu
export const TERMOS_VERSAO = '2026-09-17'
export const TAXA_PIX_TEXTO = 'até R$ 1,99'
// 5.97.0 (migração 402): o sinal recebido pela MIMO e repassado ao salão. A versão do termo que o salão aceita ao
// ativar e das condições que a cliente aceita antes de pagar; mude quando o texto mudar.
// 5.105: o nome do recurso. Era "Sinal por Pix"; como também cobra o serviço inteiro, virou "Pix pelo app".
export const NOME_PIX = 'Pix pelo app'
export const SINAL_TERMO_VERSAO = 'sinal-2026-12e'
// a política, contada no modelo em que é o salão quem devolve. 'sem_devolucao' (5.98.0, migração 403) só existe aqui.
export const POLITICAS_DO_SALAO = {
  flexivel: { rotulo: 'Flexível', horas: 6, explica: 'Você devolve o valor pago a quem cancelar até 6 h antes.' },
  moderada: { rotulo: 'Moderada', horas: 12, explica: 'Você devolve o valor pago a quem cancelar até 12 h antes.' },
  rigorosa: { rotulo: 'Rigorosa', horas: 24, explica: 'Você devolve o valor pago a quem cancelar até 24 h antes.' },
  sem_devolucao: { rotulo: 'Sem devolução', horas: null, explica: 'Quem cancelar ou faltar não recebe o valor de volta. Se o cancelamento for seu, você devolve.' },
}
// a política do salão, contada para a cliente antes de ela pagar
export function textoPoliticaDoSalao(p, nome = 'o salão') {
  const pol = POLITICAS_DO_SALAO[p] ?? POLITICAS_DO_SALAO.moderada
  return pol.horas == null
    ? `${nome} não devolve o valor pago se você cancelar ou faltar.`
    : `${nome} devolve o valor pago a quem cancela até ${pol.horas} h antes.`
}
// quanto é o sinal de um serviço (a mesma conta do banco, pagamento_preparar): valor fixo ou porcentagem,
// nunca menos de R$ 1,00 nem mais que o serviço
export function valorDoSinal(regras, totalCents) {
  const total = Math.max(0, Math.round(Number(totalCents) || 0))
  if (total <= 0) return 0
  if (regras?.sinal_modo === 'fixo' && Number(regras?.sinal_fixo_cents) > 0) return Math.min(total, Math.max(100, Math.round(Number(regras.sinal_fixo_cents))))
  return Math.min(total, Math.max(100, Math.round(total * Number(regras?.sinal_pct ?? 100) / 100)))
}
// 5.99.0 (405): de um sinal de X, quanto fica com o salão? A taxa da MIMO é a conta de sinal_taxa_de (banco); a tarifa
// do Pix é o valor definido na Plataforma, que é o que o salão paga em cada sinal (412: sinal_pix_de).
export function simularSinal(valorCents, taxa, pixTarifaCents) {
  const valor = Math.max(0, Math.round(Number(valorCents) || 0))
  const bruta = taxa?.modo === 'fixo' ? Number(taxa?.fixo_cents ?? 0) : Math.round(valor * Number(taxa?.pct ?? 0) / 100)
  const mimo = Math.max(0, Math.min(valor, bruta))
  const pix = Math.max(0, Math.min(valor, Math.round(Number(pixTarifaCents) || 0)))   // nunca mais que o próprio sinal
  return { valor, pix, mimo, fica: valor - pix - mimo }
}
export function textoSinalDe(regras) {
  if (regras?.sinal_modo === 'fixo' && Number(regras?.sinal_fixo_cents) > 0) return `um sinal de ${formatCents(regras.sinal_fixo_cents)}`
  return textoSinal(Number(regras?.sinal_pct ?? 100))
}

// a mesma regra, contada para a cliente
export function textoPolitica(p) {
  const pol = POLITICAS[p] ?? POLITICAS.moderada
  return `Cancelamento ${pol.rotulo.toLowerCase()}: devolve até ${pol.horas} h antes (menos a taxa do PIX). Depois, o sinal vira crédito por ${CREDITO_DIAS} dias para remarcar.`
}

export function textoSinal(pct) {
  return pct >= 100 ? 'o valor inteiro' : `um sinal de ${pct}%`
}

// como funciona, prazos e taxas: o que a profissional lê antes de ativar.
// Os números vêm da negociação com o Asaas; ajuste aqui quando fechar.
export const COMO_FUNCIONA = {
  taxaPix: 'R$ 1,99 por PIX recebido (nos 3 primeiros meses, R$ 0,99)',
  prazo: 'o dinheiro fica disponível assim que o PIX cai, e o saque para a sua conta bancária é gratuito até 30 vezes por mês',
  provedor: 'Asaas Gestão Financeira Instituição de Pagamento S.A.',
}

export function formatCents(c) {
  return (Number(c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}
