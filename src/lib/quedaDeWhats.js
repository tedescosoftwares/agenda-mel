// 5.123.0 (migração 430): o aviso ao salão quando o WhatsApp dele desconecta da MIMO.
// Aprovado em 5.123.0: o quadro aparece na Plataforma. No banco os avisos nascem desligados; quem liga é a chave do quadro.
export const QUEDA_WHATS_LIGADO = true

// O texto que a dona recebe, para a prévia da Plataforma. O texto de verdade é montado no banco (whats_queda_avisar);
// os dois andam juntos.
export function mensagemDeQueda({ salao = 'Studio Bela', desde = 'as 14:32', assistente = true, vez = 1 } = {}) {
  const titulo = vez >= 2 ? 'O WhatsApp do salão continua desconectado da MIMO' : 'O WhatsApp do salão desconectou da MIMO'
  return {
    titulo,
    linhas: [
      `Oi! Aqui é da MIMO. O WhatsApp de ${salao} está desconectado da MIMO desde ${desde}. Enquanto isso, os lembretes e as confirmações das suas clientes não saem pelo seu número (a MIMO tenta enviar pelo número dela, para ninguém ficar sem aviso)${assistente ? ', e a assistente não responde quem chamar no seu WhatsApp.' : '.'}`,
      'Reconectar leva 1 minuto:\nhttps://pro.mimo.com.vc/admin/whatsapp',
      'Qualquer dúvida, é só responder por aqui.',
    ],
  }
}

// 5.124.0 (431): quando oferecer o aviso à mão. O banco diz se pode (pode_avisar: sem aviso nas últimas 12 horas e
// nada na fila); aqui só não oferece para a queda recente, que o aviso automático já vai cobrir em instantes.
export const ofereceAvisar = (q, avisar) => avisar && q.pode_avisar === true && (!q.fora_desde || q.avisos > 0)

// a situação de cada salão fora do ar, para a etiqueta da lista: [texto, tom]
export function situacaoDaQueda(q, avisar) {
  if (q.avisos > 0) {
    if (q.whatsapp === 'enviado') return [q.avisos >= 2 ? 'Avisada 2 vezes' : 'Avisada no WhatsApp', 'menta']
    if (q.whatsapp === 'na_fila' || q.whatsapp === 'enviando') return ['Aviso na fila', 'ambar']
    if (!q.tem_telefone) return ['Só no app: sem telefone', 'ambar']
    if (q.aceita === false) return ['Só no app: lembretes desligados', 'ambar']
    if (q.whatsapp === 'falhou') return ['O WhatsApp não saiu', 'carmim']
    return ['Avisada no app', 'ambar']
  }
  // a queda que o vigia não viu acontecer não tem aviso automático: a Plataforma avisa à mão (migração 431)
  if (!q.fora_desde) return ['Já estava fora', 'cinza']
  return avisar ? ['Aviso em instantes', 'cinza'] : ['Sem aviso', 'cinza']
}
