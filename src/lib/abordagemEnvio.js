// 5.20: envio da Abordagem com a trava do "envio não confirmado". O servidor recusa um segundo texto para o mesmo
// contato enquanto o anterior não teve confirmação (pode ter chegado); quem conferiu no WhatsApp confirma e segue.
export async function enviarAbordagem(disparo, corpo) {
  try { return await disparo('abordagem_enviar', corpo) }
  catch (e) {
    if (!/envio não confirmado para este contato/i.test(e?.message ?? '')) throw e
    if (!window.confirm('O envio anterior para este contato não foi confirmado e pode ter chegado.\n\nVocê conferiu no WhatsApp que a mensagem NÃO chegou? Se confirmar, este texto será enviado agora.')) throw e
    return disparo('abordagem_enviar', { ...corpo, conferido: true })
  }
}
