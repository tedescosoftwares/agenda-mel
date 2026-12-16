// assistente (3.95, migração 235): o que a tela "Assistente do WhatsApp" do salão pede.
//
//   estado       o número do salão está conectado? Se a Evolution diz que sim e o banco ainda não sabia, anota (o canal
//                do salão passa a ser a instância dele). Com a conexão em andamento, devolve também o código de
//                pareamento e o QR que estão valendo agora (eles mudam a cada 45 segundos).
//   conectar     cria a instância do salão (se não existe), aponta o webhook e devolve o código de pareamento e o QR
//                (novo: true recomeça do zero, para o "Gerar outro código")
//   desconectar  desliga o número do salão (logout e apaga a instância); o salão volta para o número da casa
//   testar       conversa com a assistente como se fosse uma cliente, com a personalidade da tela (mesmo a não salva).
//                Lê serviços, equipe e horários de verdade; não marca nada nem chama ninguém. Tem teto: 40 por hora.
//
// 4.12, só para a Plataforma (eh_plataforma): o WhatsApp de cada salão visto de fora, ao vivo.
//   instancias   todos os salões com canal: a situação de cada um (número próprio no ar, caído, número da casa…)
//   instancia    um salão de perto: a instância na Evolution (estado, número, quando caiu), o webhook, o que o banco
//                anotou e a última mensagem que chegou e que saiu. Só lê: não anota nada no canal do salão.
//   reapontar    aponta de novo o webhook da instância do salão para o whatsapp-webhook
//
// Quem chama é quem administra o salão (is_admin_do_salao, com o token dela); o resto roda com a chave de serviço.
// A Evolution é a mesma de sempre (EVOLUTION_URL, EVOLUTION_API_KEY); o webhook é o whatsapp-webhook
// (EVOLUTION_WEBHOOK_TOKEN), que reconhece a instância do salão pelo canal dele.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { conversar, registroDaConversa } from '../_shared/agente.ts'
import { numeroBonito, fichaDaInstancia, situacaoDoCanal, webhookDa, txt, type Obj } from '../_shared/instancia.ts'
import { codigosDoHistorico, paginaDe } from '../_shared/codigos_historico.ts'
export { numeroBonito }

const URL_SUPABASE = Deno.env.get('SUPABASE_URL') ?? ''
const CHAVE_ANON = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
const CHAVE_SERVICO = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
const v = (n: string) => String(Deno.env.get(n) ?? '').trim()

function json(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
    },
  })
}

type Resposta = { ok: boolean; status: number; json: Record<string, unknown> | unknown[] | null; erro?: string }
async function evolution(caminho: string, metodo = 'GET', corpo?: unknown): Promise<Resposta> {
  const base = v('EVOLUTION_URL'), chave = v('EVOLUTION_API_KEY')
  if (!base || !chave) return { ok: false, status: 0, json: null, erro: 'o WhatsApp da MIMO não está configurado (EVOLUTION_URL e EVOLUTION_API_KEY nos segredos)' }
  try {
    const r = await fetch(`${base.replace(/\/$/, '')}${caminho}`, {
      method: metodo, headers: { apikey: chave, 'Content-Type': 'application/json' },
      body: corpo === undefined ? undefined : JSON.stringify(corpo), signal: AbortSignal.timeout(25_000),
    })
    const texto = await r.text()
    let j: Record<string, unknown> | unknown[] | null = null
    try { j = JSON.parse(texto) } catch { j = null }
    const erro = !r.ok ? String((j as Record<string, unknown> | null)?.message ?? (((j as Record<string, unknown> | null)?.response as Record<string, unknown> | undefined)?.message) ?? texto).slice(0, 200) : undefined
    return { ok: r.ok, status: r.status, json: j, erro }
  } catch (e) {
    return { ok: false, status: 0, json: null, erro: `o servidor do WhatsApp não respondeu: ${String((e as Error)?.message ?? e).slice(0, 120)}` }
  }
}
const estadoDa = (j: unknown) => String(((j as Record<string, unknown> | null)?.instance as Record<string, unknown> | undefined)?.state ?? '')
export const instanciaDo = (salao: string) => `salao-${salao.replace(/-/g, '').toLowerCase()}`

// 3.96.2: o código de pareamento e o QR de uma resposta da Evolution: o /instance/connect devolve solto
// ({ pairingCode, base64 }); o /instance/create devolve dentro de qrcode
export function codigoDa(j: unknown): { pairingCode: string | null; qr: string | null } {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>
  const q = (o.qrcode && typeof o.qrcode === 'object' ? o.qrcode : o) as Record<string, unknown>
  const pairingCode = typeof q.pairingCode === 'string' && q.pairingCode ? q.pairingCode : null
  const b = typeof q.base64 === 'string' && q.base64 ? q.base64 : null
  return { pairingCode, qr: b ? (b.startsWith('data:') ? b : `data:image/png;base64,${b}`) : null }
}
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))
// 5.73.0 (384): além das mensagens, a Evolution avisa o código de pareamento novo e a mudança de estado da conexão
const EVENTOS_DO_SALAO = ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'QRCODE_UPDATED', 'CONNECTION_UPDATE']
// 5.72.2: o delete da Evolution devolve na hora e apaga em segundo plano; espera a instância sumir de verdade
async function esperarSumir(inst: string, ms = 8000): Promise<boolean> {
  const ate = Date.now() + ms
  await espera(800)
  while (Date.now() < ate) {
    const r = await evolution(`/instance/fetchInstances?instanceName=${encodeURIComponent(inst)}`)
    if (r.status === 404 || (r.ok && Array.isArray(r.json) && r.json.length === 0)) return true
    await espera(700)
  }
  return false
}

// só dígitos, com o 55 na frente quando vier com DDD e sem país
export function numeroLimpo(n: unknown): string | null {
  let d = String(n ?? '').replace(/\D/g, '')
  if (d.length === 10 || d.length === 11) d = '55' + d
  return d.length >= 12 && d.length <= 15 ? d : null
}

// o número que conectou, pelo ownerJid da instância
async function numeroDaInstancia(inst: string): Promise<string | null> {
  const r = await evolution(`/instance/fetchInstances?instanceName=${encodeURIComponent(inst)}`)
  const lista = Array.isArray(r.json) ? r.json : r.json ? [r.json] : []
  const i = (lista[0] ?? {}) as Record<string, unknown>
  const dentro = (i.instance ?? {}) as Record<string, unknown>
  const jid = String(i.ownerJid ?? dentro.owner ?? i.number ?? '')
  const d = jid.split('@')[0].replace(/\D/g, '')
  return d.length >= 10 ? numeroBonito(d) : null
}

async function daPlataforma(acao: string, corpo: Obj): Promise<Response> {
  const servico = createClient(URL_SUPABASE, CHAVE_SERVICO, { auth: { persistSession: false } })
  const casa = v('EVOLUTION_INSTANCIA') || null
  const segredos = { evolution: !!(v('EVOLUTION_URL') && v('EVOLUTION_API_KEY')), webhook: !!v('EVOLUTION_WEBHOOK_TOKEN') }

  // 4.82: todas as instâncias da Evolution que são da MIMO (as dos salões, salao-<id>, ficam de fora): é dessa lista
  // que a Plataforma escolhe os números que mandam o código de entrada
  if (acao === 'instancias_da_mimo') {
    const r = await evolution('/instance/fetchInstances')
    if (!r.ok) return json({ ok: false, erro: r.erro ?? 'a Evolution não respondeu', instancias: [] })
    const instancias = (Array.isArray(r.json) ? r.json : []).map((b) => fichaDaInstancia(b)).filter((f) => f.nome && !/^salao-[0-9a-f]{32}$/i.test(String(f.nome)))
      .map((f) => ({ nome: f.nome, estado: f.estado ?? null, numero: f.numero ?? null, casa: f.nome === casa }))
    return json({ ok: true, instancias })
  }

  if (acao === 'instancias') {
    const [{ data: canais, error }, r] = await Promise.all([
      servico.from('whatsapp_channels').select('salon_id, canal, identificador, numero_exibicao, ativo, numero_proprio, conectado_em'),
      evolution('/instance/fetchInstances'),
    ])
    if (error) return json({ erro: error.message }, 500)
    const fichas = new Map<string, ReturnType<typeof fichaDaInstancia>>()
    for (const b of (Array.isArray(r.json) ? r.json : [])) { const f = fichaDaInstancia(b); if (f.nome) fichas.set(f.nome, f) }
    const daCasa = casa ? fichas.get(casa)?.estado ?? null : null
    const saloes = (canais ?? []).map((c) => {
      const f = fichas.get(instanciaDo(String(c.salon_id)))
      const casaDele = !c.numero_proprio && c.identificador ? fichas.get(String(c.identificador))?.estado ?? daCasa : daCasa
      return {
        salon_id: c.salon_id, situacao: situacaoDoCanal(c as Obj, f?.estado ?? null, casaDele, r.ok),
        numero: (c.numero_proprio ? f?.numero : null) ?? c.numero_exibicao ?? null, conectado_em: c.conectado_em, caiu_em: f?.caiu_em ?? null,
      }
    })
    return json({ ok: true, evolution: r.ok, erro: r.ok ? null : r.erro, casa: casa ? { instancia: casa, estado: daCasa } : null, saloes, segredos })
  }

  // 5.96.0 (migração 401): os códigos de entrada que já saíram, lidos das mensagens que a Evolution guarda (90 dias)
  // e trazidos para a lista da Plataforma. Uma instância por vez, algumas páginas por chamada (a tela chama de novo
  // com "pagina" até acabar), para não estourar o tempo da função.
  if (acao === 'codigos_recuperar') {
    const inst = String(corpo.instancia ?? '')
    if (!inst || /^salao-[0-9a-f]{32}$/i.test(inst)) return json({ erro: 'escolha um número da MIMO' }, 400)
    let pagina = Math.max(1, Number(corpo.pagina ?? 1) || 1), paginas = pagina
    let lidas = 0, achados = 0, importados = 0, semTelefone = 0
    for (let volta = 0; volta < 6 && pagina <= paginas; volta++, pagina++) {
      const r = await evolution(`/chat/findMessages/${encodeURIComponent(inst)}`, 'POST', { where: { key: { fromMe: true } }, page: pagina, offset: 200 })
      if (!r.ok) return json({ erro: r.erro ?? `a Evolution respondeu ${r.status}`, instancia: inst, pagina }, 502)
      paginas = Math.min(400, paginaDe(r.json).paginas)
      const h = codigosDoHistorico(r.json)
      lidas += h.lidas; achados += h.achados.length; semTelefone += h.semTelefone
      if (h.achados.length) {
        const { data, error } = await servico.rpc('acesso_codigos_importar', { linhas: h.achados.map((a) => ({ ...a, instancia: inst })) })
        if (error) return json({ erro: /acesso_codigos_importar|schema cache/.test(error.message) ? 'Falta aplicar a migração 401 no banco (opção B).' : error.message }, 500)
        importados += Number(data ?? 0)
      }
      if (!h.lidas) { pagina = paginas + 1; break }
    }
    return json({ ok: true, instancia: inst, proxima: pagina <= paginas ? pagina : null, paginas, lidas, achados, importados, sem_telefone: semTelefone })
  }

  const salao = String(corpo.salao ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(salao)) return json({ erro: 'qual salão?' }, 400)
  const inst = instanciaDo(salao)

  if (acao === 'reapontar') {
    const token = v('EVOLUTION_WEBHOOK_TOKEN')
    if (!token || !URL_SUPABASE) return json({ erro: 'falta o EVOLUTION_WEBHOOK_TOKEN nos segredos' }, 500)
    const w = await evolution(`/webhook/set/${encodeURIComponent(inst)}`, 'POST', { webhook: { enabled: true, url: `${URL_SUPABASE}/functions/v1/whatsapp-webhook?token=${token}`, byEvents: false, base64: false, events: EVENTOS_DO_SALAO } })
    if (!w.ok) return json({ erro: w.status === 404 ? 'este salão não tem instância na Evolution' : `não deu para apontar o webhook: ${w.erro}` }, 502)
    return json({ ok: true })
  }

  // instancia: um salão de perto
  const [{ data: canal }, lista, wh, { data: recebida }, { data: enviada }, { data: falha }] = await Promise.all([
    servico.from('whatsapp_channels').select('canal, identificador, numero_exibicao, ativo, numero_proprio, conectado_em, usa_bot, usa_ia').eq('salon_id', salao).maybeSingle(),
    evolution(`/instance/fetchInstances?instanceName=${encodeURIComponent(inst)}`),
    evolution(`/webhook/find/${encodeURIComponent(inst)}`),
    servico.from('whatsapp_inbox').select('recebido_em').eq('salon_id', salao).order('recebido_em', { ascending: false }).limit(1).maybeSingle(),
    servico.from('message_outbox').select('enviado_em').eq('salon_id', salao).not('enviado_em', 'is', null).order('enviado_em', { ascending: false }).limit(1).maybeSingle(),
    servico.from('message_outbox').select('criado_em, erro, kind').eq('salon_id', salao).eq('status', 'falhou').order('criado_em', { ascending: false }).limit(1).maybeSingle(),
  ])
  const brutos = Array.isArray(lista.json) ? lista.json : lista.json && lista.ok ? [lista.json] : []
  const achou = brutos.map(fichaDaInstancia).find((f) => f.nome === inst) ?? null
  // a Evolution responde 404 (ou lista vazia) quando a instância não existe; qualquer outro erro é ela fora do ar
  const evolutionOk = lista.ok || lista.status === 404
  const usaCasa = !!canal && !canal.numero_proprio && canal.canal === 'evolution'
  const nomeCasa = usaCasa ? (txt(canal?.identificador) ?? casa) : null
  let estadoCasa: string | null = null
  if (nomeCasa) {
    const rc = await evolution(`/instance/connectionState/${encodeURIComponent(nomeCasa)}`)
    estadoCasa = rc.status === 404 ? 'nao_existe' : rc.ok ? (estadoDa(rc.json) || 'desconhecido') : null
  }
  return json({
    ok: true, evolution: evolutionOk, erro: evolutionOk ? null : lista.erro, segredos,
    situacao: situacaoDoCanal(canal as Obj | null, achou?.estado ?? null, estadoCasa, evolutionOk),
    instancia: { ...(achou ?? {}), nome: inst, existe: !!achou },
    webhook: achou ? webhookDa(wh.ok ? wh.json : null, URL_SUPABASE) : null,
    canal: canal ?? null,
    casa: nomeCasa ? { instancia: nomeCasa, estado: estadoCasa } : null,
    ultima_recebida: recebida?.recebido_em ?? null, ultima_enviada: enviada?.enviado_em ?? null,
    ultima_falha: falha ? { quando: falha.criado_em, erro: falha.erro, tipo: falha.kind } : null,
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return json({ ok: true })
  if (req.method !== 'POST') return json({ erro: 'use POST' }, 405)
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth) return json({ erro: 'não autorizado' }, 401)
  let corpo: Record<string, unknown> = {}
  try { corpo = await req.json() } catch { /* vazio */ }
  const acao = String(corpo.acao ?? '')
  const salao = String(corpo.salao ?? '')

  if (acao === 'instancias' || acao === 'instancia' || acao === 'reapontar' || acao === 'instancias_da_mimo' || acao === 'codigos_recuperar') {
    const eu = createClient(URL_SUPABASE, CHAVE_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: plat, error: erroPlat } = await eu.rpc('eh_plataforma')
    if (erroPlat || plat !== true) return json({ erro: 'só a Plataforma vê isto' }, 403)
    try { return await daPlataforma(acao, corpo) } catch (e) { return json({ erro: String((e as Error)?.message ?? e).slice(0, 300) }, 500) }
  }
  if (!/^[0-9a-f-]{36}$/i.test(salao)) return json({ erro: 'qual salão?' }, 400)

  const quem = createClient(URL_SUPABASE, CHAVE_ANON, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
  const { data: admin, error: erroPapel } = await quem.rpc('is_admin_do_salao', { salao })
  if (erroPapel || admin !== true) return json({ erro: 'só quem administra o salão mexe na assistente' }, 403)
  const servico = createClient(URL_SUPABASE, CHAVE_SERVICO, { auth: { persistSession: false } })
  const inst = instanciaDo(salao)
  const segredos = { evolution: !!(v('EVOLUTION_URL') && v('EVOLUTION_API_KEY')), webhook: !!v('EVOLUTION_WEBHOOK_TOKEN'), ia: !!(v('ANTHROPIC_API_KEY') || v('GROQ_API_KEY')) }

  try {
    if (acao === 'estado') {
      const r = await evolution(`/instance/connectionState/${encodeURIComponent(inst)}`)
      const estado = r.status === 404 ? 'nao_existe' : r.ok ? (estadoDa(r.json) || 'desconhecido') : 'erro'
      // 5.73.0 (384): o que a Evolution avisou ao webhook: o código que está valendo e por que a conexão fechou
      const { data: par } = await servico.from('whats_pareamento').select('codigo, qr, codigo_em, estado, motivo, estado_em, abriu_em').eq('instancia', inst).maybeSingle()
      const p = (par ?? {}) as { codigo?: string | null; qr?: string | null; codigo_em?: string | null; estado?: string | null; motivo?: string | null; estado_em?: string | null; abriu_em?: string | null }
      let numero: string | null = null
      // anotar: false = a tela de conectar ainda está confirmando que a conexão ficou de pé (ver ConectarWhatsapp)
      if (estado === 'open' && corpo.anotar !== false) {
        numero = await numeroDaInstancia(inst)
        const { error } = await servico.rpc('assistente_numero_conectado', { salao, instancia_: inst, numero_: numero })
        if (error) return json({ erro: `conectou, mas o banco não anotou: ${error.message} (a migração 235 rodou?)` }, 500)
      }
      // 5.72.0: o código e o QR mudam a cada 45 segundos. 5.73.0: vêm do que o webhook anotou (com menos de 70 s);
      // a tela não pede mais o código à Evolution, porque esse pedido, no instante errado, abria uma segunda conexão.
      const fresco = !!p.codigo_em && Date.now() - new Date(p.codigo_em).getTime() < 70_000
      const pairingCode = estado === 'connecting' && fresco ? p.codigo ?? null : null
      const qr = estado === 'connecting' && fresco ? p.qr ?? null : null
      // a conexão abriu e o WhatsApp a encerrou em seguida (o aparelho fica na lista do celular, mas a sessão morreu)
      const caiuAoConectar = estado !== 'open' && estado !== 'connecting' && !!p.abriu_em && !!p.estado_em && ['401', '403'].includes(String(p.motivo ?? ''))
        && new Date(p.estado_em).getTime() - new Date(p.abriu_em).getTime() < 120_000 && Date.now() - new Date(p.estado_em).getTime() < 15 * 60_000
      return json({ estado, numero, pairingCode, qr, codigo_em: fresco ? p.codigo_em : null, motivo: estado === 'open' ? null : p.motivo ?? null, caiu_ao_conectar: caiuAoConectar, erro: r.ok || r.status === 404 ? null : r.erro, segredos })
    }

    if (acao === 'conectar') {
      const numero = numeroLimpo(corpo.numero)
      if (!numero) return json({ erro: 'confira o número: DDD e celular, só números (ex.: 13 99999-9999)' }, 400)
      let atual = await evolution(`/instance/connectionState/${encodeURIComponent(inst)}`)
      if (!atual.ok && atual.status !== 404) return json({ erro: atual.erro }, 502)
      // 3.96.2: "Gerar outro código" (novo: true) recomeça do zero: apaga a conexão que não chegou a abrir e cria outra.
      // 5.72.2: também recomeça sozinha quando sobrou uma conexão morta: a que o WhatsApp encerrou de vez (401, 402,
      // 403, 406: a Evolution apaga a sessão e não reconecta) ou o registro que ficou sem conexão na memória. Nesses
      // casos o "Gerar código" tentava reaproveitar o que sobrou e podia mostrar o código da sessão anterior, ou nenhum.
      if (atual.status !== 404) {
        const est = estadoDa(atual.json)
        let recomecar = corpo.novo === true && est !== 'open'
        if (!recomecar && est !== 'open' && est !== 'connecting') {
          const f = await evolution(`/instance/fetchInstances?instanceName=${encodeURIComponent(inst)}`)
          const ficha = fichaDaInstancia((Array.isArray(f.json) ? f.json : f.json ? [f.json] : [])[0])
          if (est !== 'close') {
            // 5.73.1: sem estado na memória, mas o registro diz conectada ou conectando: é a Evolution acabando de
            // reiniciar e ainda carregando as conexões. Apagar agora derrubaria uma conexão boa: melhor esperar.
            if (['open', 'connecting'].includes(String(ficha.estado ?? ''))) return json({ erro: 'O servidor do WhatsApp está reiniciando. Espere um minuto e tente de novo.' }, 503)
            recomecar = true
          } else recomecar = ['401', '402', '403', '406'].includes(String(ficha.motivo_queda ?? ''))
        }
        if (recomecar) {
          await evolution(`/instance/logout/${encodeURIComponent(inst)}`, 'DELETE')
          await evolution(`/instance/delete/${encodeURIComponent(inst)}`, 'DELETE')
          await esperarSumir(inst)   // a Evolution apaga em segundo plano: criar antes disso dava "nome já em uso"
          atual = { ok: false, status: 404, json: null }
        }
      }
      // 3.96.2: na primeira vez, a criação já devolve o código. Pedir outro logo em seguida (o connect) às vezes
      // invalidava o primeiro ou chegava antes de a conexão subir: o código da tela não funcionava no celular
      let codigo: { pairingCode: string | null; qr: string | null } = { pairingCode: null, qr: null }
      const criou = atual.status === 404
      // conexão nova: o que estava anotado da anterior (código, queda) não vale mais
      if (criou) await servico.from('whats_pareamento').delete().eq('instancia', inst).then(() => {}, () => {})
      if (criou) {
        const criar = () => evolution('/instance/create', 'POST', { instanceName: inst, integration: 'WHATSAPP-BAILEYS', qrcode: true, number: numero })
        let c = await criar()
        // 5.72.2: "nome já em uso" logo depois de apagar é a Evolution ainda limpando: espera e tenta de novo
        for (let i = 0; i < 2 && !c.ok && /already|in use|exists|já existe/i.test(c.erro ?? ''); i++) { await espera(2000); c = await criar() }
        if (!c.ok && !/already|in use|exists|já existe/i.test(c.erro ?? '')) return json({ erro: `não deu para preparar o número: ${c.erro}` }, 502)
        if (c.ok) codigo = codigoDa(c.json)
      }
      const token = v('EVOLUTION_WEBHOOK_TOKEN')
      if (!token || !URL_SUPABASE) return json({ erro: 'falta o EVOLUTION_WEBHOOK_TOKEN nos segredos da MIMO: avise o suporte' }, 500)
      const w = await evolution(`/webhook/set/${encodeURIComponent(inst)}`, 'POST', { webhook: { enabled: true, url: `${URL_SUPABASE}/functions/v1/whatsapp-webhook?token=${token}`, byEvents: false, base64: false, events: EVENTOS_DO_SALAO } })
      if (!w.ok) return json({ erro: `não deu para ligar as mensagens deste número: ${w.erro}` }, 502)
      if (estadoDa(atual.json) === 'open') {
        const n = await numeroDaInstancia(inst)
        await servico.rpc('assistente_numero_conectado', { salao, instancia_: inst, numero_: n ?? numeroBonito(numero) })
        return json({ estado: 'open', numero: n ?? numeroBonito(numero) })
      }
      if (!codigo.pairingCode) {
        if (criou) await espera(1500)   // a conexão recém-criada ainda está subindo
        const c = await evolution(`/instance/connect/${encodeURIComponent(inst)}?number=${encodeURIComponent(numero)}`)
        if (!c.ok) return json({ erro: `não deu para gerar o código: ${c.erro}` }, 502)
        // 5.72.2: a Evolution responde 200 com { error: true } quando a conexão não existe mais na memória dela
        const falha = c.json && !Array.isArray(c.json) && (c.json as Record<string, unknown>).error === true
        if (falha) return json({ erro: 'não deu para gerar o código agora. Toque em Gerar outro código; se repetir, avise o suporte.' }, 502)
        codigo = codigoDa(c.json)
      }
      return json({ estado: 'connecting', numero: numeroBonito(numero), pairingCode: codigo.pairingCode, qr: codigo.qr })
    }

    if (acao === 'desconectar') {
      const r = await evolution(`/instance/logout/${encodeURIComponent(inst)}`, 'DELETE')
      if (!r.ok && r.status !== 404 && r.status !== 400) return json({ erro: r.erro }, 502)
      await evolution(`/instance/delete/${encodeURIComponent(inst)}`, 'DELETE')
      await servico.from('whats_pareamento').delete().eq('instancia', inst).then(() => {}, () => {})
      const { error } = await servico.rpc('assistente_numero_desligado', { salao })
      if (error) return json({ erro: error.message }, 500)
      return json({ ok: true })
    }

    if (acao === 'testar') {
      const lista = (Array.isArray(corpo.mensagens) ? corpo.mensagens : []).slice(-30) as Array<{ quem?: string; texto?: string }>
      const msgs = lista.map((m) => ({ quem: m.quem === 'cliente' ? 'cliente' as const : 'mimo' as const, texto: String(m.texto ?? '').slice(0, 500).trim() })).filter((m) => m.texto)
      const ultima = msgs[msgs.length - 1]
      if (!ultima || ultima.quem !== 'cliente') return json({ erro: 'escreva a mensagem da cliente' }, 400)
      const r0 = (corpo.rascunho ?? {}) as Record<string, unknown>
      const rascunho = { assistente: r0.assistente ?? {}, ...(typeof r0.recado === 'string' ? { recado: r0.recado.slice(0, 1200) } : {}), cliente_nome: String(r0.cliente_nome ?? '').slice(0, 60) }
      const ag = await conversar(servico, salao, 'ensaio', ultima.texto, { rascunho, historico: msgs.slice(0, -1) })
      if (ag.provedor || ag.erro) await servico.rpc('registrar_chamada_ia', registroDaConversa(salao, 'ensaio', ag, true)).then(() => {}, () => {})
      if (ag.motivo === 'teto_do_teste') return json({ erro: 'Muitos testes em uma hora. Espere um pouco e teste de novo.' }, 429)
      if (!ag.resposta) return json({ erro: ag.erro ? 'A assistente não conseguiu responder agora. Tente de novo em instantes.' : 'Sem resposta.', detalhe: ag.erro ?? ag.motivo ?? null }, 502)
      return json({ ok: true, resposta: ag.resposta, ferramentas: ag.ferramentas, acoes: ag.acoes, provedor: ag.provedor, modelo: ag.modelo, ms: ag.ms })
    }

    return json({ erro: 'ação desconhecida' }, 400)
  } catch (e) {
    return json({ erro: String((e as Error)?.message ?? e).slice(0, 300) }, 500)
  }
})
