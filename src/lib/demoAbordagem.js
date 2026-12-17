// A abordagem dos donos no modo demonstração (3.12): a mesma fila que
// guia_fila_abordagem() monta no banco (migração 158), com a mesma conta de
// prioridade e os mesmos motivos em palavras. Os números de cada salão vêm
// de demoDesempenho (src/lib/demoMetricas.js), então batem com a aba
// Desempenho. O que a pessoa faz na tela (status, nota, lembrete, WhatsApp)
// fica guardado aqui em memória enquanto a página estiver aberta.
import { GUIA_LUGARES, GUIA_INTERESSES } from './demoGuia.js'
import { demoDesempenho } from './demoMetricas.js'
import { GUIA_WHATS_LEADS } from './demoGuiaWhats.js'
import { semAcento } from './guia.js'

const CANAIS = ['whatsapp', 'ligacao', 'instagram', 'presencial', 'email']
const STATUS = ['a_abordar', 'abordado', 'respondeu', 'negociando', 'cliente', 'sem_interesse', 'nao_abordar']
const CONTATO = {
  whatsapp: ['tocou no WhatsApp', 'tocaram no WhatsApp'], ligar: ['tocou para ligar', 'tocaram para ligar'], mapa: ['pediu a rota', 'pediram a rota'],
  instagram: ['abriu o Instagram', 'abriram o Instagram'], site: ['abriu o site', 'abriram o site'], agendar_mimo: ['tocou em Agendar', 'tocaram em Agendar'],
  email: ['tocou no e-mail', 'tocaram no e-mail'],
}
const EU = 'Bruno Tedesco'

// as datas como o banco: o dia de São Paulo
const diaSP = (d) => new Date(new Date(d).getTime() - 3 * 3600e3).toISOString().slice(0, 10)
const hojeSP = () => diaSP(Date.now())
const somaDias = (dia, n) => new Date(new Date(`${dia}T12:00:00Z`).getTime() + n * 86400e3).toISOString().slice(0, 10)
const entre = (a, b) => Math.round((new Date(`${a}T12:00:00Z`) - new Date(`${b}T12:00:00Z`)) / 86400e3)
const haDias = (n, horas = 0) => new Date(Date.now() - n * 86400e3 - horas * 3600e3).toISOString()
const ddmm = (dia) => { const [, m, d] = dia.split('-'); return `${d}/${m}` }
// 3.59: "hoje", "ontem", "há N dias" (como guia_ha_quanto)
const haQuanto = (iso, hoje) => { if (!iso) return null; const k = entre(hoje, diaSP(iso)); return k <= 0 ? 'hoje' : k === 1 ? 'ontem' : `há ${k} dias` }
// 3.59: o que passou pela Mel, por salão (os mesmos cortes da 206: o período para os pedidos; 90 dias para o QUERO)
function melDe(lugarId, desdeMs, hoje) {
  const todos = GUIA_WHATS_LEADS.filter((l) => l.lugar_id === lugarId)
  const no = todos.filter((l) => new Date(l.criado_em).getTime() >= desdeMs)
  const quer = todos.filter((l) => l.status === 'salao_quer_conhecer' && Date.now() - new Date(l.criado_em).getTime() < 90 * 86400e3)
  const m = {
    pedidos: no.length, abriram: no.filter((l) => l.clicou_em).length,
    vai: no.filter((l) => l.voto === 'sim' || l.status === 'salao_vai_atender').length, nao: no.filter((l) => l.voto === 'nao' || l.status === 'salao_nao_atende').length,
    respondeu: no.filter((l) => l.salao_respondeu_em).length, ultimo: no.map((l) => l.criado_em).sort().at(-1) ?? null,
    quer: quer.length, quer_em: quer.map((l) => l.salao_respondeu_em ?? l.criado_em).sort().at(-1) ?? null,
    dona_em: null, sair: false, da_pagina: Math.min(no.length, 1),
    // 3.77: ficaram sem resposta (foi há mais de 2 h e nada; ou nem chegou)
    sem: no.filter((l) => (l.status === 'enviado' && !l.clicou_em && !l.voto && !l.salao_respondeu_em && l.enviado_em && Date.now() - new Date(l.enviado_em).getTime() > 2 * 3600e3) || ['sem_contato', 'falhou'].includes(l.status)).length,
  }
  m.haQuer = haQuanto(m.quer_em, hoje)
  return m
}

const etapaDe = (s) => ({ a_abordar: 0, abordado: 1, respondeu: 2, sem_interesse: 2, negociando: 3, cliente: 4 })[s] ?? null
const temZap = (l) => !!String(l.whatsapp ?? '').trim() || (() => { const d = String(l.telefone ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, ''); return d.length === 11 && d[2] === '9' })()

// ---- o começo: algumas conversas já andando, para a tela ter o que mostrar ----------------------
const ABORDAGENS = new Map()
const ACOES = []
let proximoId = 1
function semear() {
  const hoje = hojeSP()
  const conversa = (lugar_id, campos, acoes) => {
    ABORDAGENS.set(lugar_id, { lugar_id, status: 'a_abordar', proximo_contato: null, nota: null, ultimo_contato_em: null, atualizado_por_nome: EU, ...campos })
    for (const a of acoes) ACOES.push({ id: proximoId++, lugar_id, de_status: null, para_status: null, texto: null, proximo_contato: null, dados: {}, por_nome: EU, ...a })
  }
  // Studio Lírio: mandou os números, ficou de ver com a sócia; o lembrete venceu ontem
  conversa('gl1', { status: 'abordado', proximo_contato: somaDias(hoje, -1), nota: 'Mandei os números da página. Ficou de ver com a sócia e responder.', ultimo_contato_em: haDias(5), atualizado_em: haDias(5) }, [
    { tipo: 'whatsapp', de_status: 'a_abordar', para_status: 'abordado', texto: 'Oi! Tudo bem? Aqui é da MIMO, um guia de salões de Itanhaém...', proximo_contato: somaDias(hoje, -1), dados: { dias: 30, para: 'salao' }, em: haDias(5) },
    { tipo: 'nota', de_status: 'abordado', texto: 'Mandei os números da página. Ficou de ver com a sócia e responder.', em: haDias(5, -1) },
  ])
  // Olhar Lash: respondeu animada; volta a falar daqui a dois dias
  conversa('gl4', { status: 'respondeu', proximo_contato: somaDias(hoje, 2), nota: 'Respondeu animada. Pediu para mostrar como fica a agenda num sábado cheio.', ultimo_contato_em: haDias(3), atualizado_em: haDias(1) }, [
    { tipo: 'whatsapp', de_status: 'a_abordar', para_status: 'abordado', texto: 'Oi! Tudo bem? Aqui é da MIMO...', em: haDias(3) },
    { tipo: 'status', de_status: 'abordado', para_status: 'respondeu', em: haDias(1, 2) },
    { tipo: 'lembrete', de_status: 'respondeu', proximo_contato: somaDias(hoje, 2), em: haDias(1, 1) },
    { tipo: 'nota', de_status: 'respondeu', texto: 'Respondeu animada. Pediu para mostrar como fica a agenda num sábado cheio.', em: haDias(1) },
  ])
  // Studio Mel: a abordagem que deu certo (hoje agenda pela MIMO)
  conversa('gl5', { status: 'cliente', nota: 'Fechou o plano do salão depois do teste.', ultimo_contato_em: haDias(38), atualizado_em: haDias(30) }, [
    { tipo: 'whatsapp', de_status: 'a_abordar', para_status: 'abordado', texto: 'Oi! Tudo bem? Aqui é da MIMO...', em: haDias(45) },
    { tipo: 'status', de_status: 'abordado', para_status: 'respondeu', em: haDias(44) },
    { tipo: 'presencial', de_status: 'respondeu', para_status: 'negociando', texto: 'Mostrei a agenda no salão.', em: haDias(38) },
    { tipo: 'status', de_status: 'negociando', para_status: 'cliente', em: haDias(30) },
  ])
  // Salão Bem-Me-Quer (ainda fora do ar, sem WhatsApp): ligou, a dona chega à tarde; lembrete para hoje
  conversa('gl8', { status: 'abordado', proximo_contato: hoje, nota: 'Atendeu a recepcionista. A dona chega depois das 14h.', ultimo_contato_em: haDias(9), atualizado_em: haDias(9) }, [
    { tipo: 'ligacao', de_status: 'a_abordar', para_status: 'abordado', proximo_contato: hoje, em: haDias(9) },
    { tipo: 'nota', de_status: 'abordado', texto: 'Atendeu a recepcionista. A dona chega depois das 14h.', em: haDias(9, -1) },
  ])
  // Make by Duda (fora do ar): negociando, sem lembrete marcado
  conversa('gl10', { status: 'negociando', nota: 'Quer testar com as noivas de dezembro. Mandar o link do teste.', ultimo_contato_em: haDias(4), atualizado_em: haDias(2) }, [
    { tipo: 'instagram', de_status: 'a_abordar', para_status: 'abordado', texto: 'Oi, Duda! Aqui é da MIMO...', em: haDias(6) },
    { tipo: 'whatsapp', de_status: 'abordado', para_status: 'negociando', texto: 'Te mando como fica a agenda para as noivas.', em: haDias(4) },
    { tipo: 'nota', de_status: 'negociando', texto: 'Quer testar com as noivas de dezembro. Mandar o link do teste.', em: haDias(2) },
  ])
  // Unhas da Praia: não quer
  conversa('gl7', { status: 'sem_interesse', nota: 'Disse que só atende por indicação e não quer agenda online.', ultimo_contato_em: haDias(12), atualizado_em: haDias(11) }, [
    { tipo: 'whatsapp', de_status: 'a_abordar', para_status: 'abordado', texto: 'Oi! Tudo bem? Aqui é da MIMO...', em: haDias(12) },
    { tipo: 'status', de_status: 'abordado', para_status: 'sem_interesse', em: haDias(11) },
  ])
  // Estética Vênus: fechou; não abordar
  conversa('gl11', { status: 'nao_abordar', nota: 'Fechou, segundo o Instagram.', atualizado_em: haDias(6) }, [
    { tipo: 'status', de_status: 'a_abordar', para_status: 'nao_abordar', em: haDias(6) },
  ])
}
semear()

// ---- a fila (o mesmo formato e a mesma conta de guia_fila_abordagem) ------------------------------
// 3.42 (190): cidade_, visao_, busca_, limite e depois como o banco; total, mais e o resumo (abas e funil) da cidade inteira
function fila({ dias = 30, lugar_ = null, cidade_ = null, visao_ = null, busca_ = null, limite = 500, depois = 0 } = {}) {
  const n = Math.max(1, Math.min(Number(dias) || 30, 400))
  const hoje = hojeSP()
  const de = somaDias(hoje, -(n - 1))
  const des = demoDesempenho({ dias: n }, GUIA_LUGARES, GUIA_INTERESSES)
  const numeros = new Map()
  for (const p of des.paginas) if (p.lugar_id && !numeros.has(p.lugar_id)) numeros.set(p.lugar_id, p)
  const itens = []
  for (const l of GUIA_LUGARES) {
    if (l.status === 'removido' || (lugar_ && l.id !== lugar_) || (cidade_ && l.cidade_slug !== cidade_)) continue
    const ab = ABORDAGENS.get(l.id)
    const abertos = GUIA_INTERESSES.filter((i) => i.lugar_id === l.id && !i.atendido_em)
    const conta = (t) => abertos.filter((i) => i.tipo === t).length
    const pend = { quero_marcar: conta('quero_marcar'), sou_dono: conta('sou_dono'), remover: conta('remover'), corrigir: conta('corrigir') }
    if (l.status !== 'publicado' && !ab && pend.quero_marcar + pend.sou_dono === 0) continue
    const dono = abertos.filter((i) => i.tipo === 'sou_dono' && (i.contato || i.email)).sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)))[0]
    const p = numeros.get(l.id) ?? {}
    const visitas = p.visitas ?? 0
    const contatos = p.contatos ?? 0
    const eventos = p.eventos ?? {}
    const status = l.salon_id ? 'cliente' : ab?.status ?? 'a_abordar'
    const acoes = ACOES.filter((a) => a.lugar_id === l.id).sort((a, b) => String(b.em).localeCompare(String(a.em)) || b.id - a.id)
    const tentativas = acoes.filter((a) => CANAIS.includes(a.tipo)).length
    const etapaHist = acoes.reduce((m, a) => Math.max(m, etapaDe(a.para_status) ?? -1), -1)
    const desde = ab?.ultimo_contato_em ? entre(hoje, diaSP(ab.ultimo_contato_em)) : null
    const prox = ab?.proximo_contato ?? null
    const plural = (k, um, varios) => (k === 1 ? um : varios)

    // os motivos e o peso de cada um (o mesmo da 158)
    const m = []
    if (pend.sou_dono) m.push(['dono', 120 + 20 * Math.min(pend.sou_dono - 1, 2), pend.sou_dono === 1 ? 'o dono pediu contato' : `${pend.sou_dono} pedidos de dono abertos`])
    if (pend.quero_marcar) m.push(['pedido', 40 * Math.min(pend.quero_marcar, 5), `${pend.quero_marcar} ${plural(pend.quero_marcar, 'pessoa pediu', 'pessoas pediram')} para marcar`])
    if (prox && prox <= hoje) { const atraso = entre(hoje, prox); m.push(['lembrete', 80 + Math.min(20, 2 * atraso), atraso === 0 ? 'lembrete para hoje' : atraso === 1 ? 'lembrete vencido ontem' : `lembrete vencido há ${atraso} dias`]) }
    if (status === 'negociando') m.push(['status', 50, 'em negociação'])
    if (status === 'respondeu') m.push(['status', 40, 'respondeu: falta o próximo passo'])
    if (visitas > 0) m.push(['visita', Math.min(40, Math.floor((visitas + 1) / 2)), `${visitas} ${plural(visitas, 'visita', 'visitas')} em ${n} ${plural(n, 'dia', 'dias')}`])
    if (prox && prox > hoje) m.push(['espera', -60, prox === somaDias(hoje, 1) ? 'lembrete para amanhã' : `lembrete para ${ddmm(prox)}`])
    if (!prox && status === 'abordado' && desde != null && desde >= 0 && desde <= 2) m.push(['espera', -40, `${desde === 0 ? 'abordado hoje' : desde === 1 ? 'abordado ontem' : `abordado há ${desde} dias`}, esperando resposta`])
    if (!temZap(l)) m.push(['sem_zap', -10, 'sem WhatsApp divulgado'])
    // 3.59: os sinais da Mel (os mesmos pesos da 206)
    const mel = melDe(l.id, new Date(`${de}T00:00:00-03:00`).getTime(), hoje)
    if (mel.quer > 0 && !['negociando', 'cliente'].includes(status)) m.push(['mel_quer', 150, `respondeu QUERO pela Mel${mel.haQuer ? ` · ${mel.haQuer}` : ''}`])
    if (mel.dona_em) m.push(['mel_dona', 100, `a dona testou o guia pela Mel · ${haQuanto(mel.dona_em, hoje)}`])
    if (mel.pedidos > 0) m.push(['mel', 60 * Math.min(mel.pedidos, 3), `${mel.pedidos} ${mel.pedidos === 1 ? 'cliente pediu' : 'clientes pediram'} horário pela Mel`])
    if (mel.vai > 0) m.push(['mel_vai', 30 * Math.min(mel.vai, 2), `disse que vai atender${mel.vai > 1 ? ` ${mel.vai} pedidos` : ''}`])
    if (mel.nao > 0 && mel.vai === 0) m.push(['mel_nao', -15, `disse que não vai atender${mel.nao > 1 ? ` (${mel.nao}×)` : ''}`])
    if (mel.sair) m.push(['mel_sair', -20, 'pediu SAIR dos pedidos da Mel'])
    if (mel.sem > 0 && mel.vai === 0) m.push(['mel_sem', 40 * Math.min(mel.sem, 3), `${mel.sem} ${mel.sem === 1 ? 'cliente ficou' : 'clientes ficaram'} sem resposta`])
    if (l.status !== 'publicado') m.push(['info', 0, 'página fora do ar'])
    Object.entries(eventos).filter(([t, k]) => CONTATO[t] && k > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 2)
      .forEach(([t, k]) => m.push(['contato', Math.min(90, 3 * k), k === 1 ? `1 pessoa ${CONTATO[t][0]}` : `${k} ${CONTATO[t][1]}`]))
    const prioridade = m.filter(([t]) => t !== 'contato' && t !== 'info').reduce((s, [, peso]) => s + peso, 0) + Math.min(90, 3 * contatos)
    const motivos = m.map(([tipo, peso, texto]) => ({ tipo, peso, texto })).sort((a, b) => b.peso - a.peso || a.texto.localeCompare(b.texto))
    if (!motivos.some((x) => x.peso > 0)) motivos.push({ tipo: 'info', peso: 0, texto: `sem pedidos nem contatos em ${n} ${plural(n, 'dia', 'dias')}` })
    const fora = status === 'cliente' ? 'cliente' : pend.remover ? 'remover' : ['sem_interesse', 'nao_abordar'].includes(status) ? status : null
    const etapaSalva = etapaDe(ab?.status) ?? -1
    const etapa = Math.max(0, etapaSalva, etapaHist, tentativas ? 1 : 0, l.salon_id && (tentativas || etapaHist > 0 || etapaSalva > 0) ? 4 : 0)
    const ultima = acoes[0]

    itens.push({
      lugar_id: l.id, nome: l.nome, slug: l.slug, cidade: l.cidade, cidade_slug: l.cidade_slug, bairro: l.bairro, categoria: l.categoria,
      status_pagina: l.status, pagina: `/saloes/${l.cidade_slug}/${l.slug}`, whatsapp: l.whatsapp, telefone: l.telefone, instagram: l.instagram, site: l.site,
      tem_zap: temZap(l), na_mimo: !!l.salon_id, nota_google: l.nota, avaliacoes: l.avaliacoes,
      status, status_salvo: ab?.status ?? null, tem_registro: !!ab, proximo_contato: prox, nota: ab?.nota ?? null, ultimo_contato_em: ab?.ultimo_contato_em ?? null,
      atualizado_em: ab?.atualizado_em ?? null, atualizado_por_nome: ab ? ab.atualizado_por_nome : null, tentativas,
      ultima_acao: ultima ? { id: ultima.id, tipo: ultima.tipo, em: ultima.em, texto: ultima.texto ? ultima.texto.slice(0, 160) : null, para_status: ultima.para_status, proximo_contato: ultima.proximo_contato } : null,
      visitas, visitantes: p.visitantes ?? 0, contatos, eventos, interesses: p.interesses ?? {},
      pendentes: pend, dono: dono ? { nome: dono.nome, contato: dono.contato ?? null, email: dono.email ?? null, ligacao: dono.ligacao ?? null, mensagem: dono.mensagem, em: dono.criado_em } : null,
      fila: fora ? 'fora' : 'principal', fora_motivo: fora, prioridade, motivos, etapa, ja_cliente: !!l.salon_id && etapa < 4,
      // 3.59
      visitas_7: n >= 7 ? Math.round((visitas * 7) / n) : visitas, visitas_7_antes: Math.round(((n >= 7 ? (visitas * 7) / n : visitas) * 3) / 4),
      mel: { pedidos: mel.pedidos, abriram: mel.abriram, vai: mel.vai, nao: mel.nao, respondeu: mel.respondeu, quer: mel.quer, quer_em: mel.quer_em, ultimo: mel.ultimo, dona_em: mel.dona_em, sair: mel.sair, da_pagina: mel.da_pagina, sem: mel.sem },
    })
  }
  itens.sort((a, b) => (a.fila === 'fora') - (b.fila === 'fora') || b.prioridade - a.prioridade || (b.nota_google ?? -1) - (a.nota_google ?? -1) || (b.avaliacoes ?? -1) - (a.avaliacoes ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR'))
  // os números das abas e do funil, da cidade inteira (antes do filtro e da busca)
  const contagem = { todos: itens.length, fila: 0, lembretes: 0, pedidos: 0, mel: 0, querem: 0, sem_resposta: 0 }
  const funil = { para_abordar: 0, abordados: 0, responderam: 0, clientes: 0, ja_eram: 0 }
  const resumoMel = { pedidos: 0, abriram: 0, vai: 0, nao: 0, querem: 0, donas: 0, visitas: 0, contatos: 0 }
  const passa = (it, v) => (v === 'todos' ? true : v === 'fila' ? it.fila === 'principal'
    : v === 'lembretes' ? it.fila === 'principal' && !!it.proximo_contato && it.proximo_contato <= hoje
      : v === 'pedidos' ? it.fila === 'principal' && it.pendentes.sou_dono + it.pendentes.quero_marcar > 0
        : v === 'mel' ? it.fila === 'principal' && it.mel.pedidos > 0
          : v === 'querem' ? it.fila === 'principal' && it.mel.quer > 0
            : v === 'sem_resposta' ? it.fila === 'principal' && it.mel.sem > 0 : it.status === v)
  for (const it of itens) {
    contagem[it.status] = (contagem[it.status] ?? 0) + 1
    for (const v of ['fila', 'lembretes', 'pedidos', 'mel', 'querem', 'sem_resposta']) if (passa(it, v)) contagem[v]++
    resumoMel.pedidos += it.mel.pedidos; resumoMel.abriram += it.mel.abriram; resumoMel.vai += it.mel.vai; resumoMel.nao += it.mel.nao; resumoMel.sem = (resumoMel.sem ?? 0) + it.mel.sem
    if (it.mel.quer > 0) resumoMel.querem++; if (it.mel.dona_em) resumoMel.donas++; resumoMel.visitas += it.visitas; resumoMel.contatos += it.contatos
    if (it.ja_cliente) funil.ja_eram++
    else if (!(it.status === 'nao_abordar' && !it.etapa)) {
      funil.para_abordar++
      if (it.etapa >= 1) funil.abordados++
      if (it.etapa >= 2) funil.responderam++
      if (it.etapa >= 4) funil.clientes++
    }
  }
  const vis = String(visao_ ?? '').trim() || 'todos'
  const termo = semAcento(String(busca_ ?? '')).toLowerCase().trim()
  const filtrados = itens.filter((it) => passa(it, vis) && (!termo || semAcento(`${it.nome} ${it.bairro ?? ''} ${it.cidade ?? ''} ${it.categoria ?? ''} ${it.nota ?? ''}`).toLowerCase().includes(termo)))
  if (vis === 'lembretes') filtrados.sort((a, b) => String(a.proximo_contato).localeCompare(String(b.proximo_contato)))
  const pula = Math.max(0, Number(depois) || 0)
  const lim = Math.max(1, Math.min(Number(limite) || 500, 2000))
  const pagina = filtrados.slice(pula, pula + lim)
  return {
    dias: n, de, ate: hoje, hoje, cidade: cidade_ || null, visao: vis, busca: termo || null,
    total: filtrados.length, depois: pula, limite: lim, mais: pula + pagina.length < filtrados.length,
    resumo: { contagem, funil, mel: resumoMel }, itens: pagina,
  }
}

const erro = (msg) => { throw new Error(msg) }

// ---- registrar uma ação (as mesmas regras de guia_abordagem_registrar) ---------------------------
function registrar({ lugar_, acao_, status_ = null, texto_ = null, proximo_contato_ = null, dados_ = null, dias_ = 30 } = {}) {
  const hoje = hojeSP()
  if (!CANAIS.includes(acao_) && !['status', 'nota', 'lembrete'].includes(acao_)) erro(`ação desconhecida: ${acao_}`)
  if (status_ && !STATUS.includes(status_)) erro(`status desconhecido: ${status_}`)
  if (proximo_contato_ && (proximo_contato_ < hoje || proximo_contato_ > somaDias(hoje, 400))) erro('o lembrete precisa ser de hoje até um ano para a frente')
  const l = GUIA_LUGARES.find((x) => x.id === lugar_ && x.status !== 'removido')
  if (!l) erro('salão não encontrado')
  const criado = !ABORDAGENS.has(lugar_)
  const a = ABORDAGENS.get(lugar_) ?? { lugar_id: lugar_, status: 'a_abordar', proximo_contato: null, nota: null, ultimo_contato_em: null }
  const texto = String(texto_ ?? '').trim().slice(0, 2000) || null
  const antes = { novo: criado, status: a.status, proximo_contato: a.proximo_contato, nota: a.nota, ultimo_contato_em: a.ultimo_contato_em }
  const novo = { ...a }
  if (CANAIS.includes(acao_)) {
    novo.status = status_ ?? (a.status === 'a_abordar' ? 'abordado' : a.status)
    novo.proximo_contato = proximo_contato_ ?? (a.proximo_contato && a.proximo_contato > hoje ? a.proximo_contato : null)
    novo.ultimo_contato_em = new Date().toISOString()
  } else if (acao_ === 'status') {
    if (!status_) erro('diga o status novo')
    novo.status = status_
    novo.proximo_contato = ['cliente', 'sem_interesse', 'nao_abordar'].includes(status_) ? null : proximo_contato_ ?? a.proximo_contato
  } else if (acao_ === 'nota') {
    novo.nota = texto
  } else {
    novo.proximo_contato = proximo_contato_ || null
  }
  if (!CANAIS.includes(acao_) && novo.status === a.status && novo.proximo_contato === a.proximo_contato && novo.nota === a.nota) {
    return { ok: true, acao_id: null, item: fila({ dias: dias_, lugar_ }).itens[0] ?? null }
  }
  ABORDAGENS.set(lugar_, { ...novo, atualizado_por_nome: EU, atualizado_em: new Date().toISOString() })
  const dados = dados_ && typeof dados_ === 'object' ? { ...dados_ } : {}
  delete dados.antes
  const id = proximoId++
  ACOES.push({
    id, lugar_id: lugar_, tipo: acao_, de_status: a.status, para_status: novo.status !== a.status ? novo.status : null,
    texto: acao_ === 'nota' ? novo.nota : CANAIS.includes(acao_) ? texto : null, proximo_contato: novo.proximo_contato,
    dados: { ...dados, antes }, por_nome: EU, em: new Date().toISOString(),
  })
  return { ok: true, acao_id: id, item: fila({ dias: dias_, lugar_ }).itens[0] ?? null }
}

function desfazer({ acao_, dias_ = 30 } = {}) {
  const x = ACOES.find((a) => a.id === acao_)
  if (!x) erro('essa ação não existe mais')
  const depois = ACOES.some((a) => a.lugar_id === x.lugar_id && (a.em > x.em || (a.em === x.em && a.id > x.id)))
  if (depois) erro('só dá para desfazer a última ação deste salão')
  const antes = x.dados?.antes
  if (!antes) erro('essa ação não guarda o estado de antes')
  if (antes.novo && !ACOES.some((a) => a.lugar_id === x.lugar_id && a.id !== x.id)) ABORDAGENS.delete(x.lugar_id)
  else ABORDAGENS.set(x.lugar_id, { ...ABORDAGENS.get(x.lugar_id), status: antes.status ?? 'a_abordar', proximo_contato: antes.proximo_contato, nota: antes.nota, ultimo_contato_em: antes.ultimo_contato_em, atualizado_por_nome: EU, atualizado_em: new Date().toISOString() })
  ACOES.splice(ACOES.indexOf(x), 1)
  return { ok: true, lugar_id: x.lugar_id, item: fila({ dias: dias_, lugar_: x.lugar_id }).itens[0] ?? null }
}

function historico({ lugar_ } = {}) {
  return ACOES.filter((a) => a.lugar_id === lugar_)
    .sort((a, b) => String(b.em).localeCompare(String(a.em)) || b.id - a.id)
    .slice(0, 200)
    .map(({ dados, ...a }) => { const d = { ...dados }; delete d.antes; return { ...a, dados: d } })
}

// erro de regra (status desconhecido, desfazer fora de ordem) sobe como exceção: a
// chamada no demo.js rejeita e a tela mostra a mensagem, como faria com o erro do banco
// a lista para abordar (migração 366): os salões com lembrete marcado, de todas as cidades, com o motivo de quem pôs
function listaParaAbordar() {
  return [...ABORDAGENS.values()]
    .filter((a) => a.proximo_contato && !['cliente', 'sem_interesse', 'nao_abordar'].includes(a.status))
    .map((a) => {
      const l = GUIA_LUGARES.find((x) => x.id === a.lugar_id && x.status !== 'removido' && !x.salon_id)
      if (!l) return null
      const u = ACOES.filter((h) => h.lugar_id === a.lugar_id && h.tipo === 'lembrete' && h.proximo_contato).sort((x, y) => String(y.em).localeCompare(String(x.em)) || y.id - x.id)[0]
      return {
        lugar_id: a.lugar_id, nome: l.nome, cidade: l.cidade, cidade_slug: l.cidade_slug, slug: l.slug, bairro: l.bairro, categoria: l.categoria, status_pagina: l.status,
        telefone: l.whatsapp || l.telefone || null, status: a.status, proximo_contato: a.proximo_contato, nota: a.nota, ultimo_contato_em: a.ultimo_contato_em,
        motivo: u?.dados?.motivo ?? null, origem: u?.dados?.origem ?? null, marcado_em: u?.em ?? null,
      }
    })
    .filter(Boolean)
    .sort((x, y) => String(x.proximo_contato).localeCompare(String(y.proximo_contato)) || String(y.marcado_em ?? '').localeCompare(String(x.marcado_em ?? '')))
}

// 5.59: duas conversas do Copiloto para a caixa de entrada do Comercial não abrir vazia na demonstração
const min = (n) => new Date(Date.now() - n * 60000).toISOString()
const CONVERSAS_DEMO = [
  { id: 'demo-conversa-1', lugar: 'Studio Lírio', telefone: '5513990001101', instancia: 'mimo-disparo', rotulo: 'Chip 1', mensagens: [
    { id: 1, direcao: 'equipe', texto: 'Oi! Aqui é o Bruno, da MIMO. A página do Studio Lírio no nosso guia teve 84 visitas este mês. Posso te mostrar como receber os agendamentos direto por ela?', em: min(190), status: 'lido' },
    { id: 2, direcao: 'cliente', texto: 'Oi Bruno! Pode sim. Hoje eu marco tudo pelo WhatsApp e me perco.', em: min(40) },
    { id: 3, direcao: 'equipe', texto: 'Entendo. Na MIMO a cliente escolhe o horário sozinha e você recebe o lembrete pronto. Quantas pessoas atendem aí?', em: min(35), status: 'entregue' },
    { id: 4, direcao: 'cliente', texto: 'Somos 3. E quanto fica por mês com 3 cadeiras?', em: min(12) },
  ] },
  { id: 'demo-conversa-2', lugar: 'Olhar Lash Studio', telefone: '5513990001104', instancia: 'mimo-disparo', rotulo: 'Chip 1', perfil: {
    temperatura: 'morna', score: 58, status: 'respondeu', etapa: 'descoberta', intencao: 'entender do que se trata', tipo_sinal: 'pergunta_aberta', tom_observado: 'curioso', acao_comercial: 'mostrar_valor',
    responsavel: 'Paula (dona)', forma_atendimento: 'Sozinha, com hora marcada', sistema_atual: 'Agenda de papel e WhatsApp', necessidades: 'Parar de perder horário de sábado', objecoes: 'Nenhuma ainda', desconhecido: 'Quantos atendimentos por semana',
    compatibilidade: 'alta', necessidade_nivel: 'media', intencao_compra: 'baixa', viabilidade: 'boa', requisito_indispensavel: null, objetivo_comercial: 'Marcar uma demonstração de 10 minutos', lacuna_critica: 'Ainda não viu a agenda funcionando', risco_operacional: 'Baixo',
    resumo: 'Ela respondeu à abordagem perguntando do que se trata. A equipe explicou a página no guia e ofereceu mostrar a agenda num sábado cheio.', evidencias: 'Respondeu em menos de um dia; fez pergunta aberta.', argumentos_ja_usados: 'Página no ar e de graça; agenda de sábado', sinais_ids: [5],
    estrategia: 'Não empurrar plano agora: mostrar um print da agenda de um sábado e perguntar como ela organiza os encaixes.', proximo_passo: 'Mandar o exemplo da agenda de sábado e perguntar se ela prefere ver por vídeo ou por ligação.', ultimo_id: 6,
  }, mensagens: [
    { id: 5, direcao: 'cliente', texto: 'Vi a mensagem de vocês. Do que se trata?', em: min(60 * 26) },
    { id: 6, fora: true, direcao: 'equipe', texto: 'Oi! É sobre a página do Olhar Lash Studio no guia da MIMO. Ela está no ar, de graça. Quer que eu mostre como fica a agenda num sábado cheio?', em: min(60 * 25), status: 'entregue' },
  ] },
  { id: 'demo-conversa-3', lugar: 'Ateliê Cabelo & Arte', telefone: '5513990001103', instancia: 'mimo-disparo', rotulo: 'Chip 1', implantacao: ['ativa', 'email', 'coletando'], mensagens: [
    { id: 7, direcao: 'cliente', texto: 'Quero testar os 7 dias! Como eu faço?', em: min(75) },
    { id: 8, direcao: 'equipe', texto: 'Que bom, Daniela! Vou te passar para a nossa assistente de implantação: ela monta a conta com você aqui mesmo, em poucos minutos.', em: min(70), status: 'lido' },
    { id: 9, direcao: 'equipe', texto: 'Oi, Daniela! Sou a assistente de implantação da MIMO. Somos 3 profissionais no Ateliê, certo? Qual e-mail você quer usar na conta?', em: min(68), status: 'lido' },
  ] },
]
const lugarDemo = (nome) => GUIA_LUGARES.find((l) => l.nome === nome)
const QUEM_DEMO = { 'demo-conversa-1': 'Bruno Tedesco', 'demo-conversa-2': 'Marina Lopes' }   // 5.68.0: quem enviou pela MIMO
const enviouDemo = (c) => { const m = c.mensagens.filter((x) => x.direcao === 'equipe').at(-1); return QUEM_DEMO[c.id] && m ? { enviou_por: QUEM_DEMO[c.id], enviou_em: m.em, enviou_id: QUEM_DEMO[c.id] === 'Bruno Tedesco' ? 'pl1' : 'eq-2' } : {} }
const caixaDemo = () => CONVERSAS_DEMO.map((c) => { const u = c.mensagens.at(-1); return { ...enviouDemo(c), ultima_por: u.direcao === 'equipe' && !u.fora ? QUEM_DEMO[c.id] ?? null : null, id: c.id, lugar_id: lugarDemo(c.lugar)?.id ?? null, instancia: c.instancia, telefone: c.telefone, para: c.telefone, nome: c.lugar, avulsa: false, rotulo: c.rotulo, ultima: u.texto, direcao: u.direcao, ultimo_em: u.em, ultimo_id: u.id, cidade: lugarDemo(c.lugar)?.cidade ?? null, bairro: lugarDemo(c.lugar)?.bairro ?? null, implantacao_estado: c.implantacao?.[0] ?? 'comercial', implantacao_passo: c.implantacao?.[1] ?? null, implantacao_cadastro: c.implantacao?.[2] ?? null, ...(c.marca ?? {}), salao_status: c.salao_status ?? null } })
  .sort((a, b) => String(b.ultimo_em).localeCompare(String(a.ultimo_em)))
// 5.62.0: com o pedido de demonstração (sessionStorage), a última mensagem nossa aparece recusada pelo WhatsApp
const recusaDemo = () => { try { return sessionStorage.getItem('demo-chip-recusando') === '1' } catch { return false } }
const mensagensDemo = (c) => { if (!recusaDemo()) return c.mensagens; const i = c.mensagens.map((m) => m.direcao).lastIndexOf('equipe'); return c.mensagens.map((m, k) => (k === i ? { ...m, status: 'recusada' } : m)) }
// 5.70.0: trocar o número da conversa na demonstração (o Chip 3 é o conectado livre; o Chip 2 está desconectado)
const ROTULO_DEMO = { 'mimo-disparo': 'Chip 1', 'mimo-disparo-2': 'Chip 2', 'mimo-disparo-3': 'Chip 3' }
export function demoTrocarNumero({ conversa, instancia, modo }) {
  const c = CONVERSAS_DEMO.find((x) => x.id === conversa)
  if (!c) return { ok: false, motivo: 'indisponivel', texto: 'Esta conversa não está mais disponível.' }
  if (instancia === 'mimo-disparo-2') return { ok: false, motivo: 'desconectado', texto: 'O Chip 2 não está conectado. Conecte-o em Comercial › Números ou escolha outro.' }
  if (c.implantacao) return { ok: false, motivo: 'implantacao', texto: 'Esta conversa está em implantação, e a assistente conduz pelo número em que começou. A troca de número não vale para ela.' }
  const respondeu = c.mensagens.some((m) => m.direcao === 'cliente')
  const r = { ok: true, de: c.rotulo, para: ROTULO_DEMO[instancia] ?? instancia, respondeu }
  if (modo === 'conferir') return { ...r, conferido: true }
  c.trocas = [...(c.trocas ?? []), { em: new Date().toISOString(), de: c.rotulo, para: r.para, por_nome: 'Bruno Tedesco' }]
  c.instancia = instancia; c.rotulo = r.para
  return r
}
// 5.103: com localStorage 'mimo-demo-impl-link' = '1', a conversa em implantação aparece pausada depois do link (para ver o botão do link novo)
const implDemo = (c) => { let depois = false; try { depois = !!c.implantacao && localStorage.getItem('mimo-demo-impl-link') === '1' } catch { /* sem armazenamento */ } const i = depois ? ['pausada', 'link', 'enviado'] : c.implantacao; return { implantacao_estado: i?.[0] ?? 'comercial', implantacao_passo: i?.[1] ?? null, implantacao_cadastro: i?.[2] ?? null, implantacao_erro: depois ? 'A cliente disse que o link de criar a senha não abre, mesmo depois de um link novo. Fale com ela e, se precisar, mande outro pelo botão abaixo.' : null } }
const conversaDemo = ({ id_ } = {}) => { const c = CONVERSAS_DEMO.find((x) => x.id === id_); return c ? { rotulo: c.rotulo, trocas: c.trocas ?? [], id: c.id, lugar_id: lugarDemo(c.lugar)?.id ?? null, instancia: c.instancia, telefone: c.telefone, para: c.telefone, ...implDemo(c), pode_reiniciar: false, testes_anteriores: [], mensagens: mensagensDemo(c).map((m) => (m.direcao === 'equipe' && QUEM_DEMO[c.id] && !m.fora ? { ...m, por_nome: QUEM_DEMO[c.id] } : m)), digitando: c.id === 'demo-conversa-2' && !recusaDemo(), perfil_comercial: c.perfil ?? null, perfil_ultimo_id: c.perfil?.ultimo_id ?? null } : null }

// 5.75.0 (387): encerrar, adiar, excluir e reabrir na demonstração
function marcarDemo({ ids_, acao_, motivo_, ate_ } = {}) {
  const agora = new Date().toISOString(), feitas = [], por = { marcada_por: 'Bruno Tedesco' }
  let puladas = 0
  for (const c of CONVERSAS_DEMO.filter((x) => (ids_ ?? []).includes(x.id))) {
    if (acao_ !== 'reabrir' && c.implantacao && ['ativa', 'iniciando'].includes(c.implantacao[0])) { puladas++; continue }
    c.marca = acao_ === 'encerrar' ? { encerrada_em: agora, encerrada_motivo: motivo_, ...por } : acao_ === 'adiar' ? { adiada_ate: ate_, adiada_em: agora, ...por } : acao_ === 'excluir' ? { excluida_em: agora, ...por } : null
    if (acao_ === 'encerrar' && ['sem_interesse', 'nao_abordar'].includes(motivo_)) c.salao_status = motivo_
    feitas.push(c.id)
  }
  return { ok: true, feitas: feitas.length, puladas, ids: feitas }
}

export const ABORDAGEM_RPC = {
  abordagem_caixa: () => caixaDemo(),
  abordagem_conversas_marcar: (a) => marcarDemo(a ?? {}),
  abordagem_conversa: (a) => conversaDemo(a ?? {}),
  // 5.104 (415): o rascunho da assistente num salão que já existe
  plataforma_implantacao_rascunho: () => ({ tem: true, estado: 'coletando', salao_id: null,
    rascunho: { servicos: 87, servicos_completos: 84, equipe: ['Daniela Prado'], pausas: 0, dona_atende: true, horarios: [0, 1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, open: w !== 0, start_time: '09:00', end_time: w === 6 ? '20:00' : '21:00' })) },
    saloes: [{ id: 'demo-salao-ja-existe', nome: 'Ateliê Cabelo & Arte', cidade: 'Itanhaém', dona: 'Daniela Prado', criado_em: new Date(Date.now() - 86400e3).toISOString(), combina: ['WhatsApp', 'CNPJ'], servicos: 0, profissionais: 1, dias_abertos: 5, ja_aplicado: false }] }),
  plataforma_implantacao_aplicar: () => ({ ok: true, salao: 'Ateliê Cabelo & Arte', servicos_criados: 84, servicos_ja_existiam: 0, servicos_incompletos: 3, horarios_trocados: true, agenda_da_dona: true, servicos_na_agenda_dela: 84 }),
  guia_lista_para_abordar: () => listaParaAbordar(),
  guia_fila_abordagem: (a) => fila(a ?? {}),
  guia_abordagem_registrar: (a) => registrar(a ?? {}),
  guia_abordagem_desfazer: (a) => desfazer(a ?? {}),
  guia_abordagem_historico: (a) => historico(a ?? {}),
}
