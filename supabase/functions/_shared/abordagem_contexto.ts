// 5.60.9: o que a IA sabe do salão quando redige a mensagem de abordagem ("Escrever com IA").
// Antes ia só o nome, a cidade, as visitas e os toques: a IA não sabia que o salão já tinha respondido à Mel, que uma
// cliente pediu horário ou que a dona pediu contato, e as regras a proibiam de citar relacionamento que não estivesse no
// contexto. O pedido do operador ("ela respondeu que quer conhecer, retome") ficava sem efeito e o texto saía sempre
// como primeiro contato.

type Item = Record<string, unknown>
const n = (x: unknown) => Number(x) || 0
const SITUACAO: Record<string, string> = {
  a_abordar: 'ainda não abordado pela MIMO', abordado: 'já abordado pela MIMO, sem resposta registrada', respondeu: 'respondeu à MIMO',
  negociando: 'em negociação com a MIMO', sem_interesse: 'disse que não tem interesse',
}

// só fatos registrados; o que é zero ou vazio não entra (para a IA não citar o que não aconteceu)
export function historicoDoSalao(it: Item | null | undefined): Record<string, unknown> {
  if (!it) return {}
  const mel = (it.mel ?? {}) as Item, dono = (it.dono ?? null) as Item | null
  const h: Record<string, unknown> = {}
  const situacao = SITUACAO[String(it.status ?? '')]
  if (situacao) h.situacao = situacao
  if (n(it.tentativas) > 0) { h.contatos_que_a_mimo_ja_fez = n(it.tentativas); if (it.ultimo_contato_em) h.ultimo_contato_da_mimo_em = it.ultimo_contato_em }
  if (n(mel.quer) > 0) { h.salao_respondeu_que_QUER_conhecer_a_mimo = true; if (mel.quer_em) h.respondeu_que_quer_em = mel.quer_em }
  if (n(mel.pedidos) > 0) {
    h.clientes_que_pediram_horario_neste_salao_pelo_whatsapp_da_mimo = n(mel.pedidos)
    if (n(mel.vai) > 0) h.pedidos_que_o_salao_disse_que_vai_atender = n(mel.vai)
    if (n(mel.nao) > 0) h.pedidos_que_o_salao_disse_que_nao_vai_atender = n(mel.nao)
    if (n(mel.sem) > 0) h.pedidos_que_ficaram_sem_resposta_do_salao = n(mel.sem)
  }
  if (mel.dona_em) h.a_dona_testou_o_proprio_salao_no_guia_em = mel.dona_em
  if (dono) {
    h.alguem_do_salao_pediu_contato_pelo_guia = true
    const recado = String(dono.mensagem ?? '').trim()
    if (recado) h.recado_de_quem_pediu_contato = recado.slice(0, 300)
  }
  return h
}

// como a IA deve pesar o objetivo, a instrução do operador, o histórico e o texto que já está na caixa
export const REGRAS_DA_INSTRUCAO =
  ' PRIORIDADE DA INSTRUÇÃO: o campo "instrucao" é o pedido de quem vai enviar e manda no assunto e no ângulo da mensagem. Quando a instrução pedir algo diferente do "objetivo", siga a instrução; o objetivo vale como pano de fundo. Fatos sobre o relacionamento que o operador afirma na instrução (por exemplo, que o salão respondeu, que houve ligação, o que foi combinado) são verdadeiros e podem ser usados.' +
  ' HISTÓRICO: "contexto.historico" traz fatos registrados do relacionamento com este salão. Pode citá-los com naturalidade; citar o que está ali não é fingir contato. Se o histórico mostra que o salão já respondeu ou já foi abordado, não escreva como se fosse o primeiro contato. Não cite o que não está no histórico nem na instrução.' +
  ' TEXTO NA CAIXA: "rascunho_atual" é apenas o texto que está na caixa agora. Reescreva-o somente quando o objetivo for de reescrita (encurtar, formal, conversacional) ou a instrução pedir para mexer nele. Nos demais casos escreva uma mensagem nova e não herde o assunto nem os números dele.'
