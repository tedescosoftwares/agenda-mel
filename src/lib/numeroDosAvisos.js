// 5.122: por qual número da MIMO o aviso de mensalidade sai agora, para a pílula do quadro "Avisos no WhatsApp".
// A mesma ordem do envio (_shared/remetente_mimo.ts): comercial, casa e, sem os dois, qualquer outro número conectado.
//   comercial  { estado, numero } | null   (undefined = consultando)
//   casa       { estado } | null           (undefined = consultando)
//   vivas      [{ nome, estado }] | null   (undefined = consultando; null = a consulta falhou)
// Devolve { texto, tom, semNenhum }.
export function numeroDosAvisos({ comercial, casa, vivas }) {
  if (comercial === undefined || casa === undefined || vivas === undefined) return { texto: 'Conferindo os números da MIMO…', tom: 'cinza', semNenhum: false }
  if (comercial?.estado === 'open' && !!comercial?.numero) return { texto: 'Número comercial conectado: sai por ele', tom: 'menta', semNenhum: false }
  if (casa?.estado === 'open') return { texto: 'Número comercial desconectado: sai pelo número da casa', tom: 'ambar', semNenhum: false }
  if (vivas === null) return { texto: 'Comercial e casa desconectados; não deu para conferir os outros números', tom: 'ambar', semNenhum: false }
  const reserva = (vivas ?? []).filter((i) => i?.estado === 'open' && i?.nome)
  if (reserva.length) return { texto: `Sai por outro número da MIMO conectado: ${reserva[0].nome}`, tom: 'ambar', semNenhum: false }
  return { texto: 'Nenhum número da MIMO conectado', tom: 'carmim', semNenhum: true }
}
