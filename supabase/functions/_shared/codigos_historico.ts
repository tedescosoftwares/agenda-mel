// 5.96.0 (migração 401): os códigos de entrada que já saíram, lidos das mensagens que a Evolution guarda (90 dias).
// Pura (sem rede), para dar para testar: recebe a resposta de /chat/findMessages e devolve só as mensagens NOSSAS
// (fromMe) com o texto do código, com o telefone de quem recebeu.

export type CodigoAchado = { id: string; telefone: string; codigo: string; em: string; modo: 'direto' | 'pedido' }
type Obj = Record<string, unknown>
const obj = (x: unknown): Obj => (x && typeof x === 'object' && !Array.isArray(x) ? x as Obj : {})

// a Evolution 2 devolve { messages: { total, pages, currentPage, records: [...] } }; versões antigas, a lista solta
export function paginaDe(j: unknown): { registros: Obj[]; paginas: number } {
  const m = obj(j).messages
  if (Array.isArray(m)) return { registros: m as Obj[], paginas: 1 }
  const mm = obj(m)
  const registros = Array.isArray(mm.records) ? mm.records as Obj[] : Array.isArray(j) ? j as Obj[] : []
  return { registros, paginas: Math.max(1, Number(mm.pages ?? 1) || 1) }
}

function textoDa(mensagem: unknown): string {
  const q = obj(mensagem)
  if (obj(q.ephemeralMessage).message) return textoDa(obj(q.ephemeralMessage).message)
  return String(q.conversation ?? obj(q.extendedTextMessage).text ?? '')
}
// o telefone de quem recebeu: o remoteJid quando é número; quando o WhatsApp devolve o identificador interno (@lid),
// o número vem ao lado (remoteJidAlt / senderPn), se vier
function telefoneDa(chave: Obj, registro: Obj): string | null {
  for (const v of [chave.remoteJid, chave.remoteJidAlt, chave.senderPn, registro.senderPn, chave.participantAlt]) {
    const jid = String(v ?? '')
    if (!jid.endsWith('@s.whatsapp.net')) continue
    const d = jid.split('@')[0].split(':')[0].replace(/\D/g, '')
    if (d.length >= 10 && d.length <= 15) return d
  }
  return null
}

export function codigosDoHistorico(j: unknown): { achados: CodigoAchado[]; semTelefone: number; lidas: number } {
  const { registros } = paginaDe(j)
  const achados: CodigoAchado[] = []
  let semTelefone = 0
  for (const r of registros) {
    const chave = obj(r.key)
    if (chave.fromMe !== true || !chave.id) continue
    const texto = textoDa(r.message)
    const m = /c[oó]digo da MIMO\W{0,6}(\d{6})(?!\d)/i.exec(texto)
    if (!m) continue
    const telefone = telefoneDa(chave, r)
    if (!telefone) { semTelefone++; continue }
    const ts = Number(r.messageTimestamp ?? 0)
    if (!(ts > 0)) continue
    achados.push({
      id: String(chave.id), telefone, codigo: m[1], em: new Date(ts > 1e12 ? ts : ts * 1000).toISOString(),
      // quem chamou a MIMO recebe "Volte para a tela onde você estava"; o envio direto, "Se não foi você que pediu"
      modo: /volte para a tela/i.test(texto) ? 'pedido' : 'direto',
    })
  }
  return { achados, semTelefone, lidas: registros.length }
}
