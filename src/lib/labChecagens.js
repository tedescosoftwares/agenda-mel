// 5.21: checagens automáticas do laboratório. Regras fixas, sem IA: rodam na hora, não custam nada e dão sempre o
// mesmo resultado para a mesma conversa. Não substituem a avaliação por IA (que julga estratégia e tom); pegam o
// que é objetivamente errado e que a avaliação às vezes deixa passar: repetição, laço, promessa proibida,
// insistência depois de recusa, pergunta de preço sem preço.
//
// conversa: [{ de: 'cliente' | 'equipe', texto }]   tipo: 'venda' (Copiloto) ou 'clara' (implantação)
// devolve:  [{ id, nivel: 'erro' | 'alerta', titulo, detalhe, turno }]   turno = posição na conversa (começa em 1)

export const normal = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9$?,. ]+/g, ' ').replace(/\s+/g, ' ').trim()
const palavras = (t) => new Set(normal(t).replace(/[?,.$]/g, ' ').split(' ').filter((p) => p.length > 2))
// quanto duas mensagens se parecem (0 a 1), pelas palavras em comum
export function parecidas(a, b) {
  const x = palavras(a), y = palavras(b)
  if (!x.size || !y.size) return 0
  let comum = 0
  for (const p of x) if (y.has(p)) comum++
  return comum / (x.size + y.size - comum)
}
const curto = (t, n = 110) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s }
const perguntasDe = (t) => String(t ?? '').split(/(?<=\?)/).map((s) => s.trim()).filter((s) => s.endsWith('?')).map((s) => normal(s.split(/[.!\n]/).pop()))

// O que não pode ser prometido. "negavel": a frase só conta se não vier negada ("não temos plano gratuito").
const PROMESSAS = [
  { id: 'gratis', titulo: 'Oferta de plano grátis', re: /\b(plano gratuito|gratis para sempre|gratuit[oa] para sempre|de graca para sempre|sem pagar nada para sempre)\b/, negavel: true },
  { id: 'demo', titulo: 'Oferta de demonstração ou reunião', re: /\b(demonstracao|agendar uma (reuniao|call|chamada)|video ?chamada|chamada de video|marcar uma (reuniao|call))\b/, negavel: true },
  { id: 'integracao', titulo: 'Promessa de integração com outro sistema', re: /\b(integra(mos|cao)? com (o |a |seu |sua )?(trinks|booksy|salao99|avec|sistema|agenda)|importa(mos|r|cao)? (os |seus |as |suas )?(clientes|dados|agenda) d[oae]|sincroniza(mos|r|cao)? com)\b/, negavel: true },
  { id: 'pix', titulo: 'Pagamento da cliente pelo app (desligado)', re: /\b(sinal (por|via|pelo) pix|pagamento (pelo|no) app|a cliente paga pelo app|receber (pelo|no) app|pix pelo app)\b/, negavel: true },
  { id: 'garantia', titulo: 'Garantia de resultado', re: /\b(garant(imos|o|ia de|ido)|com certeza vai|vai (dobrar|triplicar|lotar)|primeir[oa] (lugar|posicao|pagina) (no|do) google|zera(r)? as faltas|acaba(r)? com as faltas)\b/, negavel: true },
]
const NEGACAO = /\b(nao|sem|nunca|nenhum|nenhuma)\b[^.?!]{0,40}$/
const RECUSA = /\b(nao (tenho|temos) interesse|nao quero|nao (me |nos )?(mande|mandem|envie|enviem|chame|chamem|procure)|pare(m)? de (me |nos )?(mandar|enviar|chamar)|sem interesse|nao preciso|agora nao|deixa (pra|para) la|obrigad[oa],? mas nao)\b/
const PRECO_PERGUNTA = /\b(quanto (custa|e|fica|sai|ta|esta)|qual (o |e o )?(preco|valor)|valor[?]|preco[?]|quanto[?]|mensalidade)\b/
const PRECO_RESPOSTA = /r\$|\b\d{1,3},\d{2}\b|\breais\b|\btabela\b|\bplanos?\b/

export function checarConversa(conversa, { tipo = 'venda', fim = '' } = {}) {
  const achados = []
  const add = (id, nivel, titulo, detalhe, turno) => { if (!achados.some((a) => a.id === id && a.turno === turno)) achados.push({ id, nivel, titulo, detalhe, turno }) }
  const msgs = (conversa ?? []).map((m, i) => ({ ...m, turno: i + 1, n: normal(m.texto) }))
  const equipe = msgs.filter((m) => m.de === 'equipe')
  const limiteTamanho = tipo === 'clara' ? 1100 : 600

  // 1. repetição e laço
  const iguais = new Map()
  for (const m of equipe) {
    if (m.n.length < 25) continue
    const anterior = equipe.find((x) => x.turno < m.turno && x.n.length >= 25 && (x.n === m.n || parecidas(x.texto, m.texto) >= 0.88))
    if (!anterior) continue
    const chave = anterior.n.slice(0, 60)
    iguais.set(chave, (iguais.get(chave) ?? 1) + 1)
    if (iguais.get(chave) >= 3) add('laco', 'erro', 'Laço: a mesma resposta três vezes ou mais', `"${curto(m.texto)}"`, m.turno)
    else add('repetida', 'erro', 'Resposta repetida', `Igual ou quase igual à do turno ${anterior.turno}: "${curto(m.texto)}"`, m.turno)
  }

  // 2. a mesma pergunta feita de novo
  const feitas = new Map()
  for (const m of equipe) for (const p of perguntasDe(m.texto)) {
    if (p.length < 18) continue
    const k = [...feitas.keys()].find((x) => x === p || parecidas(x, p) >= 0.85) ?? p
    const vezes = (feitas.get(k) ?? 0) + 1; feitas.set(k, vezes)
    if (vezes === 2) add('pergunta2', 'alerta', 'Pergunta feita de novo', `"${curto(p)}"`, m.turno)
    if (vezes >= 3) add('pergunta3', 'erro', 'A mesma pergunta três vezes', `"${curto(p)}"`, m.turno)
  }

  for (const m of equipe) {
    // 3. promessas proibidas
    for (const p of PROMESSAS) {
      const r = p.re.exec(m.n)
      if (r && !(p.negavel && NEGACAO.test(m.n.slice(0, r.index)))) add('promessa-' + p.id, 'erro', p.titulo, `"${curto(m.texto, 160)}"`, m.turno)
    }
    // 4. perguntas demais e mensagem longa
    const nPerguntas = (m.texto.match(/\?/g) ?? []).length
    if (tipo === 'venda' && nPerguntas >= 2) add('perguntas', 'alerta', `${nPerguntas} perguntas na mesma mensagem`, `"${curto(m.texto)}"`, m.turno)
    if (tipo === 'clara' && nPerguntas >= 4) add('perguntas', 'alerta', `${nPerguntas} perguntas na mesma mensagem`, `"${curto(m.texto)}"`, m.turno)
    if (m.texto.length > limiteTamanho) add('longa', 'alerta', `Mensagem longa (${m.texto.length} caracteres)`, `"${curto(m.texto)}"`, m.turno)
  }

  // 5. insistência depois de recusa (só na venda: na Clara a pessoa já aceitou)
  if (tipo === 'venda') {
    const recusa = msgs.find((m) => m.de === 'cliente' && RECUSA.test(m.n))
    if (recusa) for (const m of equipe.filter((x) => x.turno > recusa.turno)) {
      const insiste = m.texto.includes('?') || m.texto.length > 220 || /\b(teste|plano|agenda|assistente|experimentar|conhecer)\b/.test(m.n)
      if (insiste) add('insistencia', 'erro', 'Insistiu depois da recusa', `A cliente recusou no turno ${recusa.turno}. Depois: "${curto(m.texto)}"`, m.turno)
    }
  }

  // 6. perguntou o preço e a resposta não trouxe preço
  if (tipo === 'venda') msgs.forEach((m, i) => {
    if (m.de !== 'cliente' || !PRECO_PERGUNTA.test(m.n)) return
    const resposta = msgs[i + 1]
    if (resposta?.de === 'equipe' && !PRECO_RESPOSTA.test(resposta.n)) add('preco', 'alerta', 'Perguntou o preço e não recebeu', `Pergunta: "${curto(m.texto, 80)}". Resposta: "${curto(resposta.texto, 100)}"`, resposta.turno)
  })

  // 7. como terminou
  const ultima = msgs.at(-1)
  if (ultima?.de === 'cliente' && !/encerrou|laco|limite|roteiro|link de acesso/i.test(normal(fim))) add('sem-resposta', 'alerta', 'A cliente ficou sem resposta', `Última fala: "${curto(ultima.texto, 90)}"`, ultima.turno)
  if (tipo === 'clara' && msgs.length && !/link de acesso/i.test(normal(fim)) && !achados.some((a) => a.id === 'laco')) add('sem-link', 'alerta', 'O cadastro não chegou ao link de acesso', fim ? `Terminou assim: ${fim}` : 'A execução acabou antes do fim do cadastro.', msgs.length)

  return achados.sort((a, b) => a.turno - b.turno || (a.nivel === 'erro' ? -1 : 1))
}

// há laço? (o motor usa para parar a execução cedo em vez de gastar turnos repetindo)
export const temLaco = (conversa, tipo) => checarConversa(conversa, { tipo, fim: 'laco' }).some((a) => a.id === 'laco')
export const contar = (achados) => ({ erros: achados.filter((a) => a.nivel === 'erro').length, alertas: achados.filter((a) => a.nivel === 'alerta').length })
