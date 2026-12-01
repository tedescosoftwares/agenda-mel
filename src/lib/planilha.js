// 4.89: baixar uma lista como planilha (CSV com ponto e vírgula e marca de acentos, que o Excel em português abre certo).
// `colunas`: [[título, (linha) => valor], ...]. Valores que começam com = + - @ ganham um apóstrofo na frente, para o
// Excel não tratar um texto digitado por alguém de fora como fórmula.
const celula = (v) => {
  let t = v == null ? '' : String(v)
  if (/^[=+\-@\t\r]/.test(t) && !/^[+-]?\d[\d\s().-]*$/.test(t)) t = "'" + t
  return `"${t.replace(/"/g, '""')}"`
}
export function baixarPlanilha(nome, colunas, linhas) {
  const corpo = [colunas.map(([t]) => celula(t)).join(';'), ...linhas.map((l) => colunas.map(([, f]) => celula(f(l))).join(';'))].join('\r\n')
  const url = URL.createObjectURL(new Blob(['﻿' + corpo], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url; a.download = `${nome}.csv`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return linhas.length
}
export const hojeNoNome = () => new Date().toISOString().slice(0, 10)
export const dataHora = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '')
