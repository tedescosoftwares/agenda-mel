// 5.63.0 (374): o prazo da restrição do WhatsApp num número de vendas ("restrito até"), para a tela.
// quanto falta, em palavras curtas: "2 h 13 min", "4 d 3 h", "menos de 1 min"
export function faltam(ate, agora = Date.now()) {
  const m = Math.max(0, Math.round((new Date(ate).getTime() - agora) / 60000))
  if (m < 1) return 'menos de 1 min'
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60
  return [d ? `${d} d` : '', h ? `${h} h` : '', !d && mi ? `${mi} min` : ''].filter(Boolean).join(' ')
}
// "10/12 às 05:40" (só a hora quando é hoje)
export function ateQuando(ate, agora = Date.now()) {
  const d = new Date(ate)
  const hora = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date(agora).toDateString() ? hora : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora}`
}
// do que a pessoa copiou do aviso do WhatsApp (dias, horas, minutos que faltam) para a data em que libera; null se não deu
export function prazoDaRestricao({ dias, horas, min }, agora = Date.now()) {
  const n = (v) => { const x = Number(String(v ?? '').trim() || 0); return Number.isFinite(x) && x >= 0 ? x : NaN }
  const total = n(dias) * 1440 + n(horas) * 60 + n(min)
  if (!Number.isFinite(total) || total < 1 || total > 30 * 1440) return null
  return new Date(agora + total * 60000).toISOString()
}
