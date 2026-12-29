// Recebe do WhatsApp: a resposta da cliente e o status de entrega.
//
// Atende os dois formatos, porque o corpo do evento é diferente em
// cada um:
//
//   • Cloud API (Meta) — faz um GET de verificação uma vez, depois POSTs
//     assinados com X-Hub-Signature-256
//   • Evolution API — POST simples; protegemos com um segredo na URL
//     (?token=...) porque ela não assina nada
//
// A decisão sobre o que fazer com a resposta NÃO mora aqui: mora no
// banco, em receber_resposta_whatsapp(). Aqui é só tradução de formato.

import { enviarDoGuia, fixarRotaDoGuia, numerosDoGuia } from '../_shared/guia_numeros.ts'
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import { enviarPor } from '../_shared/canais.ts'
import { hashDoToken } from '../_shared/acesso.ts'
import { classificar } from '../_shared/ia.ts'
import { conversar, registroDaConversa, temAssuntoDoSalao } from '../_shared/agente.ts'
import { atenderGuia, iaDe, avisoDemora, cutucadaSalao, resgatarCliente, textoOcioso, VOTO_ILEGIVEL, type Deps as DepsGuia, type Pedido } from '../_shared/guia_whats.ts'
import { atenderOnboarding, iaOnbDe, consultarCnpjDe, consultarCepDe, consultarRuaDe, type Deps as DepsOnb } from '../_shared/guia_onboarding.ts'
import { atenderComercial, iaComercialDe, textoCadencia, type Deps as DepsCom } from '../_shared/comercial.ts'
import { atenderAnuncio, iaAnunciosDe, type Deps as DepsAnu } from '../_shared/anuncios_bot.ts'
import { seguirImplantacao } from '../_shared/implantacao_abordagem.ts'
import { lerMidiaImplantacao } from '../_shared/implantacao_midia.ts'
import { vigiarNumeros, vigiarSaloes, estadosNaEvolution } from '../_shared/numeros_vigia.ts'
import { buscarNaEvolution, parearPeloEco, parearPelaEvolution, recuperarRespostas } from '../_shared/identificador_interno.ts'

const db = createClient(
  Deno.env.get('SUPABASE_URL') ?? '',
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
  { auth: { persistSession: false } },
)

type Recebida = { telefone: string; texto: string; id: string | null;
                  enquete?: string | null; instancia?: string | null; nome?: string | null; citado?: string | null;
                  // 5.60.3: o identificador interno (@lid) de quem escreveu, e se a mensagem veio só com ele (sem o número)
                  lid?: string | null; semNumero?: boolean }
type Status = { id: string; status: string; detalhe: string | null }
// 3.74: o que saiu do NOSSO número (fromMe): no comercial, diz se alguém da equipe escreveu pelo celular do chip
// 3.95: no número próprio do salão também (o id separa o eco do que a gente mandou da equipe pelo celular)
type Propria = { telefone: string; texto: string; instancia: string | null; id?: string | null;
                 // 5.60.7: a conversa veio só pelo identificador interno do contato (sem o número)
                 lid?: string | null; semNumero?: boolean }

// 5.71.0 (383): abre a conversa que falta para uma mensagem que passou por um número de vendas (melhor-esforço)
// deno-lint-ignore no-explicit-any
async function sincronizarDeFora(db: any, instancia: string, telefone: string, m: { id: string; minha: boolean; texto: string }, nome: string | null): Promise<boolean> {
  try {
    const r = await db.rpc('abordagem_sincronizar_contato', { instancia_: instancia, telefone_: telefone, nome_: nome, so_de_fora_: true,
      itens_: [{ id: m.id, minha: m.minha, texto: m.texto, em: Math.floor(Date.now() / 1000) }] })
    const d = r.data as { ok?: boolean; ignorada?: boolean; inseridas?: number; criada?: boolean } | null
    if (r.error || !d?.ok || d.ignorada) return false
    if (d.criada) console.log('copiloto: conversa aberta pelo que veio de fora', JSON.stringify({ instancia, final: String(telefone).slice(-4), da_equipe: m.minha }))
    return Number(d.inseridas ?? 0) > 0
  } catch { return false }
}

function json(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

// 3.98.4 (migração 246): uma conversa por vez por número. Quem escreve em rajada ("Não entendi" / "Remarcou meu
// atendimento") mandava duas respostas que se contradiziam, cada uma sem ver o que a outra fez. Agora: espera um
// instante; se chegou mensagem mais nova desse número, é ela quem responde as duas ('pulou'); se outra resposta está
// saindo, espera ela terminar. Banco sem a 246: segue como antes.
// 5.81 (389): a espera era de 2,5 s e "Oi" + "tudo bem?" ainda viravam duas respostas. Passa a 7 s, e quem escreve a
// resposta confere de novo antes de enviar (chegouOutra): se chegou mensagem nova enquanto ela escrevia, desiste.
const ESPERA_DA_RAJADA = 7000
async function naVez<T>(salao: string, telefone: string, msgId: string | null, fazer: () => Promise<T>, rajada = true): Promise<T | 'pulou'> {
  if (rajada) await espera(ESPERA_DA_RAJADA)
  const ate = Date.now() + 45_000
  let pegou = false
  for (;;) {
    const { data, error } = await db.rpc('assistente_pegar_vez', { salao, tel: telefone, msg: msgId })
    if (error) break
    if (data === 'nova') return 'pulou'
    if (data === 'sua') { pegou = true; break }
    if (Date.now() > ate) break
    await espera(1500)
  }
  try {
    return await fazer()
  } finally {
    if (pegou) await db.rpc('assistente_soltar_vez', { salao, tel: telefone, msg: msgId }).then(() => {}, () => {})
  }
}

// chegou mensagem mais nova deste número depois da que está sendo respondida? (banco sem a 389: não)
async function chegouOutra(salao: string, telefone: string, msgId: string | null): Promise<boolean> {
  if (!msgId) return false
  const { data, error } = await db.rpc('assistente_chegou_outra', { salao, tel: telefone, msg: msgId })
  return !error && data === true
}

// Responde a cliente. Por qual canal é O NÚMERO QUE RECEBEU a mensagem (m.instancia); antes isto vinha do histórico de
// envios, e quem escrevia pela primeira vez não recebia resposta nenhuma. Sem canal automático, a resposta espera na
// fila para alguém mandar na mão. Falha de envio vira linha na fila: resposta atrasada é ruim; resposta que nunca
// existiu é pior. 3.95: o que saiu fica anotado (whatsapp_saiu), para o eco no número próprio não parecer a equipe, e a
// espera pela equipe daquela cliente (se houver) cai.
async function responderCliente(o: { salao: string | null; telefone: string; instancia: string | null; corpo: string; doAgente: boolean }): Promise<boolean> {
  const { data: canal } = await db.rpc('canal_para_responder', { tel: o.telefone, instancia: o.instancia, salao: o.salao })
  const c = Array.isArray(canal) ? canal[0] : canal
  if (!c?.canal || c.canal === 'manual') {
    await db.rpc('resposta_nao_saiu', {
      tel: o.telefone, corpo: o.corpo, salao: o.salao,
      motivo: c?.canal === 'manual' ? 'canal manual' : 'nenhum canal para este número',
    })
    return false
  }
  try {
    const env = await enviarPor(c.canal, { telefone: o.telefone, corpo: o.corpo, identificador: c.identificador ?? null })
    if (env.ok) {
      try { await db.rpc('whatsapp_saiu', { id_provedor_: env.providerId ?? null, tel: o.telefone, texto_: o.corpo, salao: o.salao }) } catch { /* banco sem a 235 */ }
      if (o.doAgente && o.salao) {
        await db.rpc('bot_registrar_resposta', { salao: o.salao, tel: o.telefone, corpo: o.corpo, id_provedor: env.providerId ?? null, canal_: c.canal }).then(() => {}, () => {})
      }
      return true
    }
    console.error('resposta não saiu; vai para a fila:', env.erro)
    await db.rpc('resposta_nao_saiu', { tel: o.telefone, corpo: o.corpo, salao: o.salao, motivo: env.erro ?? 'envio falhou' })
  } catch (e) {
    console.error('resposta não saiu; vai para a fila', e)
    await db.rpc('resposta_nao_saiu', { tel: o.telefone, corpo: o.corpo, salao: o.salao, motivo: String(e).slice(0, 200) })
  }
  return false
}

// A Meta assina cada POST. Sem conferir, qualquer um posta na sua URL
// fingindo ser o WhatsApp.
async function assinaturaConfere(cru: string, cabecalho: string | null) {
  const segredo = Deno.env.get('WHATSAPP_APP_SECRET')
  if (!segredo) return true // Cloud API não configurada: não é esse o caminho
  if (!cabecalho?.startsWith('sha256=')) return false

  const chave = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(segredo),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const assinado = await crypto.subtle.sign('HMAC', chave, new TextEncoder().encode(cru))
  const esperado = Array.from(new Uint8Array(assinado))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')

  const recebido = cabecalho.slice(7)
  if (recebido.length !== esperado.length) return false

  // comparação de tempo constante
  let diferenca = 0
  for (let i = 0; i < esperado.length; i++) {
    diferenca |= esperado.charCodeAt(i) ^ recebido.charCodeAt(i)
  }
  return diferenca === 0
}

function lerCloud(corpo: any): { mensagens: Recebida[]; status: Status[] } {
  const mensagens: Recebida[] = []
  const status: Status[] = []

  for (const entrada of corpo?.entry ?? []) {
    for (const mudanca of entrada?.changes ?? []) {
      const v = mudanca?.value ?? {}

      for (const m of v.messages ?? []) {
        let texto = ''
        if (m.type === 'text') {
          texto = m.text?.body ?? ''
        } else if (m.type === 'interactive') {
          // o toque no botão devolve o id que mandamos ("1"/"2")
          texto =
            m.interactive?.button_reply?.id ??
            m.interactive?.list_reply?.id ??
            ''
        } else if (m.type === 'button') {
          texto = m.button?.payload ?? m.button?.text ?? ''
        }
        if (!texto) continue
        // mesma razão do lado da Evolution: o "from" da Cloud vem com o
        // país mas sem o sinal, e é o sinal que impede um número de 11
        // dígitos de ser confundido com celular brasileiro sem DDI
        mensagens.push({ telefone: '+' + m.from, texto, id: m.id ?? null })
      }

      for (const s of v.statuses ?? []) {
        const mapa: Record<string, string> = {
          sent: 'enviado',
          delivered: 'entregue',
          read: 'lido',
          failed: 'falhou',
        }
        const nosso = mapa[s.status]
        if (!nosso) continue
        status.push({
          id: s.id,
          status: nosso,
          detalhe: s.errors?.[0]?.title ?? null,
        })
      }
    }
  }

  return { mensagens, status }
}

// Tocar no botão não gera texto: gera uma resposta estruturada, e o
// Baileys entrega em três formatos diferentes conforme a versão do
// WhatsApp de quem tocou. Todos carregam o id que definimos ("1"/"2"),
// que é exatamente o que a cliente teria digitado.
// 3.49.7: quando o salão responde CITANDO a nossa mensagem, o texto citado vem no contextInfo. A gente passa esse
// texto adiante (ele tem o link mimo.com.vc/r/<token>) para amarrar a resposta ao pedido certo.
function citadoDaMensagem(m: any): string {
  const q = m?.extendedTextMessage?.contextInfo?.quotedMessage
    ?? m?.imageMessage?.contextInfo?.quotedMessage
    ?? m?.contextInfo?.quotedMessage
  if (!q) return ''
  return String(q.conversation ?? q.extendedTextMessage?.text ?? q.imageMessage?.caption ?? '').slice(0, 1500)
}

function textoDaMensagem(m: any): string {
  if (!m) return ''

  const direto = m.conversation ?? m.extendedTextMessage?.text
  if (direto) return String(direto)

  // botão clássico
  const classico = m.buttonsResponseMessage?.selectedButtonId
  if (classico) return String(classico)

  // botão de template
  const template = m.templateButtonReplyMessage?.selectedId
  if (template) return String(template)

  // lista
  const lista = m.listResponseMessage?.singleSelectReply?.selectedRowId
  if (lista) return String(lista)

  // botão novo (nativeFlow): o id vem dentro de um JSON em string
  const params =
    m.interactiveResponseMessage?.nativeFlowResponseMessage?.paramsJson ??
    m.viewOnceMessage?.message?.interactiveResponseMessage
      ?.nativeFlowResponseMessage?.paramsJson
  if (params) {
    try {
      const p = JSON.parse(params)
      const id = p?.id ?? p?.selectedId ?? p?.selectedRowId
      if (id) return String(id)
    } catch {
      // json torto: ignora e trata como sem texto
    }
  }

  return ''
}

// O voto na enquete chega como pollUpdateMessage. A Evolution já
// descriptografou e pôs os NOMES das opções escolhidas em
// vote.selectedOptions, e a lista completa em pollUpdates (na ordem em
// que a enquete foi criada). Traduzimos para "1"/"2" pela POSIÇÃO da
// opção, para o resto do sistema não depender do texto do botão.
function votoDaEnquete(d: any): string {
  const escolhidas: string[] = d?.message?.pollUpdateMessage?.vote?.selectedOptions ?? []
  if (!escolhidas.length) return ''

  const opcoes: Array<{ name?: string }> = d?.pollUpdates ?? []
  if (opcoes.length) {
    const idx = opcoes.findIndex((o) => o?.name && escolhidas.includes(o.name))
    if (idx >= 0) return String(idx + 1)
  }
  // sem a lista ordenada, manda o texto da opção — o banco entende
  // "confirmar" e "preciso remarcar" também
  return String(escolhidas[0])
}

// 5.60.3: o WhatsApp passou a endereçar parte dos contatos por um identificador interno (…@lid) em vez do número. A
// Evolution manda o número ao lado (remoteJidAlt, senderPn). Antes, o identificador era lido como se fosse o telefone:
// a resposta do salão não achava a conversa e sumia. Agora o número de verdade é usado sempre que vem junto.
// deno-lint-ignore no-explicit-any
function jidDoContato(k: any, d?: any): { jid: string; lid: string | null } {
  const jid = String(k?.remoteJid ?? '')
  if (!jid.endsWith('@lid')) return { jid, lid: null }
  const alt = [k?.remoteJidAlt, k?.senderPn, k?.participantAlt, d?.senderPn].map((x) => String(x ?? '')).find((x) => x.endsWith('@s.whatsapp.net'))
  return { jid: alt || jid, lid: jid.split('@')[0].split(':')[0] }
}
const numeroDoJid = (jid: string) => '+' + jid.split('@')[0].split(':')[0]

function lerEvolution(corpo: any): { mensagens: Recebida[]; status: Status[]; proprias: Propria[] } {
  const mensagens: Recebida[] = []
  const status: Status[] = []
  const proprias: Propria[] = []
  const evento = corpo?.event ?? ''
  const d = corpo?.data ?? {}

  if (evento === 'messages.upsert') {
    // fromMe: é a própria profissional escrevendo, não a cliente (3.74: no comercial, isso interessa — a equipe pelo celular)
    if (d?.key?.fromMe === true || d?.key?.fromMe === 'true') {
      // na mensagem nossa, senderPn é do próprio chip: só valem os dois nomes da conversa
      const jid: string = jidDoContato({ remoteJid: d?.key?.remoteJid, remoteJidAlt: d?.key?.remoteJidAlt }).jid
      const texto = d?.messageType === 'pollUpdateMessage' ? '' : textoDaMensagem(d?.message)
      if (jid && !jid.includes('@g.us') && texto) proprias.push({ telefone: numeroDoJid(jid), texto, instancia: corpo?.instance ?? null, id: d?.key?.id ?? null,
        lid: jid.endsWith('@lid') ? jid.split('@')[0].split(':')[0] : null, semNumero: jid.endsWith('@lid') })
    }
    if (d?.key?.fromMe === false || d?.key?.fromMe === 'false') {
      const { jid, lid } = jidDoContato(d?.key, d)
      // grupo não interessa
      if (jid && !jid.includes('@g.us')) {
        const ehVoto = d?.messageType === 'pollUpdateMessage'
        // 3.77: o voto que a Evolution não conseguiu decifrar (ela não tinha a enquete guardada) vira VOTO_ILEGIVEL, para a
        // Mel pedir por texto; fora do número da Mel, ele é descartado como antes
        const texto = ehVoto ? (votoDaEnquete(d) || VOTO_ILEGIVEL) : textoDaMensagem(d?.message)
        if (texto) {
          mensagens.push({
            // com o "+" na frente: o JID sempre traz o país, e sem o
            // sinal um número de 11 dígitos dos EUA seria lido como
            // celular brasileiro sem DDI
            telefone: numeroDoJid(jid),
            lid, semNumero: jid.endsWith('@lid'),
            texto,
            id: d?.key?.id ?? null,
            // qual número NOSSO recebeu: é isso que diz de que salão é a
            // conversa quando quem escreve nunca falou com a gente antes
            instancia: corpo?.instance ?? null,
            // a chave da enquete original: é ela que amarra os votos
            // seguintes ao primeiro, para "trocar o voto" não agir
            enquete: ehVoto
              ? (d?.message?.pollUpdateMessage?.pollCreationMessageKey?.id ?? null)
              : null,
            // o nome do perfil de quem escreveu (3.48: a Mel do guia confirma antes de usar)
            nome: typeof d?.pushName === 'string' ? d.pushName.slice(0, 60) : null,
            // a mensagem citada (3.49.7): amarra a resposta do salão ao pedido certo
            citado: ehVoto ? null : citadoDaMensagem(d?.message),
          })
        }
      }
    }
  }

  if (evento === 'messages.update' || evento === 'message.status') {
    const mapa: Record<string, string> = {
      SERVER_ACK: 'enviado',
      DELIVERY_ACK: 'entregue',
      READ: 'lido',
      PLAYED: 'lido',
      ERROR: 'falhou',
    }
    const nosso = mapa[d?.status ?? '']
    if (nosso && d?.keyId) {
      status.push({ id: d.keyId, status: nosso, detalhe: null })
    }
  }

  return { mensagens, status, proprias }
}

Deno.serve(async (req) => {
  const url = new URL(req.url)

  // 3.52: o relógio do ocioso da Mel. Um cron na VPS chama ?tarefa=ociosas&token=<EVOLUTION_WEBHOOK_TOKEN>: a função
  // varre as conversas paradas e manda, pela Evolution, a pergunta "posso encerrar?" (perguntar) ou o encerramento
  // (encerrar) e fecha. Não processa evento de WhatsApp nenhum; a cada mensagem da cliente a marca (cutucada_em) zera.
  if (url.searchParams.get('tarefa') === 'ociosas') {
    const esperado = Deno.env.get('EVOLUTION_WEBHOOK_TOKEN')
    if (!esperado || url.searchParams.get('token') !== esperado) return new Response('não autorizado', { status: 403 })
    try {
      // 3.77: o relógio passou (a aba WhatsApp mostra "há X min"); num banco sem a 222, nada
      try { await db.rpc('guia_whats_relogio_bateu') } catch { /* melhor-esforço */ }
      // 5.61.0 (370/371): o mesmo relógio confere se os números da MIMO (do guia e de vendas) estão conectados. Quem cai
      // gera um aviso no sino da Plataforma, dizendo por qual número o atendimento segue; a volta também avisa. Só no
      // painel: sem e-mail, sem push e sem WhatsApp. Num banco sem a 370, nada acontece.
      let numerosVigia: { conferidos: number; caiu: number; voltou: number } | null = null
      try {
        // uma leitura só da Evolution serve aos dois vigias (o dos números da MIMO e o dos salões)
        let lido: Awaited<ReturnType<typeof estadosNaEvolution>> | undefined
        const estados = async () => (lido === undefined ? (lido = await estadosNaEvolution()) : lido)
        const vg = await vigiarNumeros((f, a) => db.rpc(f, a), estados)
        if (vg) numerosVigia = { conferidos: vg.conferidos, caiu: vg.avisos.filter((a) => a.tipo === 'caiu').length, voltou: vg.avisos.filter((a) => a.tipo === 'voltou').length }
        // 5.123.0 (430): o WhatsApp de cada salão. Quem caiu há 10 a 15 minutos recebe o aviso (se a chave da Plataforma
        // estiver ligada); o envio é da fila dos avisos de mensalidade (enviar-whatsapp), por um número da MIMO.
        try {
          const vs = await vigiarSaloes((f, a) => db.rpc(f, a), estados)
          if (vs && (vs.avisados || vs.segurado)) console.log(`vigia dos salões: ${vs.conferidos} conferidos, ${vs.fora} fora, ${vs.avisados} avisados${vs.segurado ? ' (segurado: queda em massa)' : ''}`)
        } catch (e) { console.error('vigia dos salões:', String((e as Error)?.message ?? e).slice(0, 200)) }
      } catch (e) { console.error('vigia dos números:', String((e as Error)?.message ?? e).slice(0, 200)) }
      const { data, error } = await db.rpc('guia_whats_ociosas')
      if (error) return json({ erro: error.message }, 500)
      // 4.6 (migração 261): cada conversa vem com a etapa, o salão e o que já foi anotado; o lembrete diz o que falta
      const o = (data ?? {}) as { ativo?: boolean; instancia?: string; texto_perguntar?: string; texto_encerrar?: string; exigir_preferencia?: boolean; perguntar?: Array<{ id: number; telefone: string; estado?: string | null; salao?: string | null; nome?: string | null; servico?: string | null; preferencia?: string | null }>; encerrar?: Array<{ id: number; telefone: string }> }
      let perguntou = 0, encerrou = 0
      // 4.42 (migração 274): número na lista "não responder" da Plataforma não recebe lembrete nem cutucada
      const calado = async (tel?: string | null) => { if (!tel) return false; try { const { data: c } = await db.rpc('guia_whats_calado', { tel }); return c === true } catch { return false } }
      if (o.ativo) {
        const instancia = o.instancia ?? ''
        // encerra primeiro (quem já foi perguntado e segue parado), depois pergunta (quem acabou de parar)
        for (const c of o.encerrar ?? []) {
          if (await calado(c.telefone)) continue
          const env = await enviarDoGuia(db, { telefone: c.telefone, corpo: o.texto_encerrar ?? '', identificador: instancia })
          if (env.ok) { await db.rpc('guia_whats_ociosa_feita', { id_: c.id, tipo_: 'encerrar', texto_: o.texto_encerrar }); encerrou++ }
          else console.error('ocioso encerrar: não saiu', env.erro)
        }
        for (const c of o.perguntar ?? []) {
          if (await calado(c.telefone)) continue
          const texto = c.estado ? textoOcioso(o.texto_perguntar, c, !!o.exigir_preferencia) : (o.texto_perguntar ?? '')
          const env = await enviarDoGuia(db, { telefone: c.telefone, corpo: texto, identificador: instancia })
          if (env.ok) { await db.rpc('guia_whats_ociosa_feita', { id_: c.id, tipo_: 'perguntar', texto_: texto }); perguntou++ }
          else console.error('ocioso perguntar: não saiu', env.erro)
        }
      }
      // 3.57: o mesmo relógio varre os PEDIDOS parados (migração 205): enviado há X minutos sem o salão abrir o link,
      // votar ou responder → avisa a equipe (uma vez) e/ou cutuca o salão (uma vez). Num banco sem a 205, só o ocioso.
      let avisouDemora = 0, cutucou = 0, resgatou = 0, pedidosAtivo = false
      try {
        const { data: pd, error: ep } = await db.rpc('guia_whats_pendentes')
        if (ep) throw new Error(ep.message)
        const pp = (pd ?? {}) as { ativo?: boolean; instancia?: string; numero_avisos?: string | null; texto_demora?: string; texto_cutucar?: string; texto_resgate?: string | null; resgate_opcoes?: number | null; demora?: Array<Pedido & { minutos?: number }>; cutucar?: Array<Pedido & { minutos?: number }>; resgate?: Array<Pedido & { status?: string }> }
        pedidosAtivo = !!pp.ativo
        if (pp.ativo) {
          const instancia = pp.instancia ?? ''
          for (const x of pp.demora ?? []) {
            if (!pp.numero_avisos) break
            const env = await enviarDoGuia(db, { telefone: pp.numero_avisos, corpo: avisoDemora(pp.texto_demora, x), identificador: instancia })
            if (env.ok) { await db.rpc('guia_whats_pendente_feita', { id_: x.id, tipo_: 'demora' }); avisouDemora++ }
            else console.error('aviso de demora: não saiu', env.erro)
          }
          for (const x of pp.cutucar ?? []) {
            if (!x.salao_tel || await calado(x.salao_tel)) continue
            const env = await enviarDoGuia(db, { telefone: x.salao_tel, corpo: cutucadaSalao(pp.texto_cutucar, x), identificador: instancia })
            if (env.ok) { await db.rpc('guia_whats_pendente_feita', { id_: x.id, tipo_: 'cutucar' }); cutucou++ }
            else console.error('cutucar o salão: não saiu', env.erro)
          }
          // 3.77: o resgate (migração 222): a cliente cujo pedido ficou sem sinal recebe os salões sugeridos
          const depsResgate = {
            rpc: (nome: string, args: Record<string, unknown>) => db.rpc(nome, args) as unknown as Promise<{ data: unknown; error: { message?: string } | null }>,
            enviar: (inst: string, telefone: string, texto: string) => enviarDoGuia(db, { telefone, corpo: texto, identificador: inst }),
          }
          for (const x of pp.resgate ?? []) {
            try {
              const r = await resgatarCliente(depsResgate, { instancia, modelo: pp.texto_resgate, n: pp.resgate_opcoes }, x)
              if (r.ok) resgatou++
              else console.error('resgate: não saiu', r.erro)
            } catch (e) { console.error('resgate: não deu', e) }
          }
        }
      } catch (e) {
        console.error('pedidos parados: não deu para varrer (a migração 205 está aplicada?)', e)
      }
      // 3.74: a cadência da assistente comercial (migração 218): quem parou de responder recebe a cutucada da etapa;
      // depois da terceira, vira "perdido". Num banco sem a 218, nada.
      let cadencia = 0, comercialAtivo = false
      try {
        const { data: cd, error: ecd } = await db.rpc('comercial_cadencia')
        if (ecd) throw new Error(ecd.message)
        const cc = (cd ?? {}) as { ativo?: boolean; instancia?: string; textos?: string[]; enviar?: Array<{ id: number; telefone: string; etapa: number; nome?: string | null }> }
        comercialAtivo = !!cc.ativo
        if (cc.ativo) {
          for (const x of cc.enviar ?? []) {
            const texto = textoCadencia(cc.textos ?? [], x.etapa, x.nome)
            if (!texto) continue
            const env = await enviarPor('evolution', { telefone: x.telefone, corpo: texto, identificador: cc.instancia ?? '' })
            if (env.ok) { await db.rpc('comercial_cadencia_feita', { id_: x.id, etapa_: x.etapa, texto_: texto }); cadencia++ }
            else console.error('cadência comercial: não saiu', env.erro)
          }
        }
      } catch (e) {
        console.error('cadência comercial: não deu para varrer (a migração 218 está aplicada?)', e)
      }
      let lembretesImplantacao=0
      try {
        const {data: pendentes,error: ep}=await db.rpc('implantacao_v1_lembretes');if(ep)throw ep;
        for(const x of (pendentes??[]) as Array<{id:number;telefone:string;instancia:string;tentativa:string}>){
          const {data:autorizado}=await db.rpc('implantacao_v1_lembrete_autorizado',{id_:x.id,tentativa_:x.tentativa});
          if(!autorizado||await calado(x.telefone)){await db.rpc('implantacao_v1_lembrete_resultado',{id_:x.id,tentativa_:x.tentativa,ok_:false,texto_:''});continue;}
          const texto='Oi! Ficou alguma dúvida na configuração da sua agenda? Se quiser, continuamos de onde paramos. Se preferir não receber lembretes, é só dizer parar.';
          const env=await enviarPor('evolution',{telefone:x.telefone,corpo:texto,identificador:x.instancia});
          await db.rpc('implantacao_v1_lembrete_resultado',{id_:x.id,tentativa_:x.tentativa,ok_:env.ok,texto_:texto});if(env.ok)lembretesImplantacao++;
        }
      }catch(e){console.error('lembrete implantação',e)}
      // 3.95: a espera pela equipe (número próprio, "se ninguém responder em X min", migração 235): venceu sem a equipe
      // responder pelo celular, a assistente responde agora. Num banco sem a 235, nada.
      let esperas = 0
      try {
        const { data: ev, error: eev } = await db.rpc('assistente_esperas_vencidas', { quantas: 20 })
        if (eev) throw new Error(eev.message)
        for (const e of (ev ?? []) as Array<{ salon_id: string; telefone: string; instancia: string | null; texto: string }>) {
          await naVez(e.salon_id, e.telefone, null, async () => {
            const ag = await conversar(db, e.salon_id, e.telefone, e.texto, { instancia: e.instancia, semEspera: true })
            if (ag.provedor || ag.erro) await db.rpc('registrar_chamada_ia', registroDaConversa(e.salon_id, e.telefone, ag)).then(() => {}, () => {})
            if (ag.erro) console.error('assistente (espera):', ag.erro)
            if (ag.resposta && await responderCliente({ salao: e.salon_id, telefone: e.telefone, instancia: e.instancia, corpo: ag.resposta, doAgente: true })) {
              esperas++
              // 3.98: o que vai depois da resposta (o link de criar a senha de quem acabou de se cadastrar)
              for (const d of ag.depois ?? []) await responderCliente({ salao: e.salon_id, telefone: e.telefone, instancia: e.instancia, corpo: d, doAgente: true })
            }
          }, false)
        }
      } catch (e) {
        console.error('esperas da assistente: não deu para varrer (a migração 235 está aplicada?)', e)
      }
      return json({ ok: true, ativo: !!o.ativo, perguntou, encerrou, pedidos: pedidosAtivo, avisou_demora: avisouDemora, cutucou, resgatou, comercial: comercialAtivo, cadencia, esperas, lembretesImplantacao, numeros: numerosVigia })
    } catch (e) {
      return json({ erro: String((e as Error)?.message ?? e).slice(0, 300) }, 500)
    }
  }

  // 1. A Meta verifica a URL uma vez, com GET
  if (req.method === 'GET') {
    const modo = url.searchParams.get('hub.mode')
    const token = url.searchParams.get('hub.verify_token')
    const desafio = url.searchParams.get('hub.challenge')
    if (modo === 'subscribe' && token === Deno.env.get('WHATSAPP_VERIFY_TOKEN')) {
      return new Response(desafio ?? '', { status: 200 })
    }
    return new Response('não autorizado', { status: 403 })
  }

  if (req.method !== 'POST') {
    return new Response('método não suportado', { status: 405 })
  }

  const cru = await req.text()
  let corpo: any
  try {
    corpo = JSON.parse(cru)
  } catch {
    return json({ erro: 'corpo inválido' }, 400)
  }

  const daEvolution = typeof corpo?.event === 'string'

  if (daEvolution) {
    // Evolution não assina: o segredo vai na URL do webhook
    const esperado = Deno.env.get('EVOLUTION_WEBHOOK_TOKEN')
    if (!esperado || url.searchParams.get('token') !== esperado) {
      return new Response('não autorizado', { status: 403 })
    }
  } else {
    if (!(await assinaturaConfere(cru, req.headers.get('x-hub-signature-256')))) {
      return new Response('assinatura inválida', { status: 403 })
    }
  }

  // 5.73.0 (384): o código de pareamento novo e a mudança de estado da conexão do WhatsApp de um salão. A Evolution
  // avisa, o banco anota e a tela de conectar lê de lá (antes ela pedia o código à Evolution a cada 4 segundos).
  if (daEvolution && (corpo?.event === 'qrcode.updated' || corpo?.event === 'connection.update')) {
    const inst = String(corpo?.instance ?? '')
    if (/^salao-[0-9a-f]{32}$/i.test(inst)) {
      try {
        const d = corpo?.data ?? {}
        if (corpo.event === 'qrcode.updated') {
          const q = (d?.qrcode && typeof d.qrcode === 'object' ? d.qrcode : d) as Record<string, unknown>
          const codigo = typeof q.pairingCode === 'string' ? q.pairingCode : ''
          const b = typeof q.base64 === 'string' ? q.base64 : ''
          if (codigo || b) await db.rpc('whats_pareamento_codigo', { instancia_: inst, codigo_: codigo || null, qr_: b ? (b.startsWith('data:') ? b : `data:image/png;base64,${b}`) : null })
        } else {
          const estado = String(d?.state ?? '')
          if (estado) await db.rpc('whats_pareamento_estado', { instancia_: inst, estado_: estado, motivo_: d?.statusReason == null ? null : String(d.statusReason) })
        }
      } catch { /* melhor-esforço: banco sem a 384 */ }
    }
    return json({ ok: true, conexao: true })
  }

  // 5.23 (349): "digitando" no Copiloto. Só os chips de disparo assinam este evento; o banco ignora os demais.
  if (daEvolution && corpo?.event === 'presence.update') {
    try {
      const d = corpo?.data ?? {}
      const jid = String(d?.id ?? '')
      const presenca = String((Object.values(d?.presences ?? {})[0] as { lastKnownPresence?: string } | undefined)?.lastKnownPresence ?? '')
      // 5.26 (352): o contato pode vir pelo número ou pelo identificador interno (@lid); antes o @lid era descartado
      const jids = [...new Set([jid, ...Object.keys(d?.presences ?? {})].map(String).filter((j) => j.endsWith('@s.whatsapp.net') || j.endsWith('@lid')))]
      if (corpo?.instance && jids.length && presenca) {
        const r = await db.rpc('abordagem_presenca', { instancia_: corpo.instance, jids_: jids, presenca_: presenca })
        // sem a 352, vale o caminho antigo (só pelo número)
        if (r.error && jid.endsWith('@s.whatsapp.net')) await db.rpc('abordagem_digitando', { instancia_: corpo.instance, telefone_: jid.split('@')[0].split(':')[0], ativo_: presenca === 'composing' || presenca === 'recording' })
      }
    } catch { /* melhor-esforço: presença nunca derruba o webhook */ }
    return json({ ok: true, presenca: true })
  }

  // 5.26 (352): quando a mensagem traz o número e o identificador interno do contato, a conversa guarda o par
  // 5.60.5: o par também sai do que o próprio chip mandou (o eco da nossa mensagem traz a conversa pelos dois nomes) e
  // dos avisos de entregue/lida. Antes só a resposta do contato ensinava o par: numa conversa em que o salão ainda não
  // tinha respondido, o "digitando" chegava pelo identificador interno e não achava a conversa.
  // 5.60.7 (369): o evento veio só com o identificador interno. Se é coisa NOSSA (o eco do que o chip mandou, ou o
  // aviso de entregue/lida), o id da mensagem diz de qual conversa é: o par é aprendido mais abaixo, só nos chips.
  let lidSolto: { lid: string; id: string; texto: string | null; eco: boolean } | null = null
  if (daEvolution && corpo?.instance && (corpo?.event === 'messages.upsert' || corpo?.event === 'messages.update')) {
    try {
      const d = corpo?.data ?? {}
      const k = d?.key ?? {}
      const propria = k.fromMe === true || k.fromMe === 'true'
      // na mensagem nossa, senderPn/senderLid são do chip, não do contato: só valem os dois nomes da conversa
      const fontes = corpo.event === 'messages.update' ? [d.remoteJid, d.remoteJidAlt, k.remoteJid, k.remoteJidAlt]
        : propria ? [k.remoteJid, k.remoteJidAlt]
        : [k.remoteJid, k.remoteJidAlt, k.senderPn, k.senderLid, k.participantAlt, d?.senderLid]
      const todos = fontes.map((x) => String(x ?? '')).filter((x) => !x.includes('@g.us'))
      const numero = todos.find((x) => x.endsWith('@s.whatsapp.net')), lid = todos.find((x) => x.endsWith('@lid'))
      if (numero && lid) await db.rpc('abordagem_lid', { instancia_: corpo.instance, telefone_: numero.split('@')[0].split(':')[0], lid_: lid.split('@')[0].split(':')[0] })
      else if (lid) {
        const eco = corpo.event === 'messages.upsert' && propria
        const nossa = eco || (corpo.event === 'messages.update' && (d.fromMe === true || d.fromMe === 'true'))
        const id = String((eco ? k.id : d.keyId) ?? '')
        if (nossa && id) lidSolto = { lid: lid.split('@')[0].split(':')[0], id, texto: eco ? (textoDaMensagem(d?.message) || null) : null, eco }
      }
    } catch { /* melhor-esforço */ }
  }
  const lido = daEvolution ? lerEvolution(corpo) : { ...lerCloud(corpo), proprias: [] as Propria[] }
  const { mensagens, status, proprias } = lido
  // Mídias somente no chip e na etapa operacional de uma implantação autorizada.
  if(daEvolution&&corpo?.event==='messages.upsert'&&mensagens.length===0){
    const d=corpo?.data,k=d?.key,msg=d?.message??{},inst=String(corpo?.instance??''),jid=jidDoContato(k,d).jid;
    const midia=msg.imageMessage?'imagem':msg.audioMessage?'audio':null;
    if(midia&&inst&&k?.id&&(k.fromMe===false||k.fromMe==='false')&&/^[0-9]+@s\.whatsapp\.net$/.test(jid)){
      const tel='+'+jid.split('@')[0];const {data:autorizado,error}=await db.rpc('implantacao_v1_midia_permitida',{instancia_:inst,tel_:tel});
      // 5.20: a leitura da mídia (visão ou transcrição) é a parte cara e rodava antes de qualquer deduplicação.
      // A mesma mensagem reentregue pelo webhook não é lida de novo, e cada número tem um teto por hora.
      const {data:inedita}=!error&&autorizado?await db.rpc('acesso_tentativa',{chave_:'midia_id:'+String(k.id),maximo:1,minutos:1440}):{data:false};
      const {data:cabe}=inedita===true?await db.rpc('acesso_tentativa',{chave_:'midia:'+tel,maximo:20,minutos:60}):{data:null};
      if(inedita===true&&cabe===false){await enviarPor('evolution',{telefone:tel,corpo:'Recebi bastante coisa de uma vez e preciso de um tempinho para ler tudo. Pode continuar por escrito, ou mandar o restante daqui a pouco? O que você já informou continua salvo.',identificador:inst});}
      if(!error&&autorizado&&inedita===true&&cabe===true){
        try{const leitura=await lerMidiaImplantacao(inst,k,midia,msg);mensagens.push({telefone:tel,texto:leitura,id:k.id,instancia:inst,nome:d?.pushName??null})}
        catch{await enviarPor('evolution',{telefone:tel,corpo:'Não consegui ler essa mídia. Pode mandar a lista ou os dados por escrito? O que você já informou continua salvo.',identificador:inst});}
      }
    }
  }

  for (const s of status) {
    await db.rpc('atualizar_status_envio', {
      id_provedor: s.id,
      novo_status: s.status,
      detalhe: s.detalhe,
    })
  }

  // 4.4 (migração 254): o disparo. Na Mel do guia e nos chips de disparo: o que o WhatsApp avisa (entregue, lida) e
  // quem respondeu a um disparo (só marca: na Mel a conversa segue para ela, como sempre). Um chip de disparo não tem
  // atendente: o evento dele para aqui e não passa para a Mel nem para a assistente dos salões. Para os outros números,
  // o banco responde vazio na hora. Sem a 254, o erro é ignorado e tudo segue como antes.
  // 5.60.3 (368): a mensagem veio só com o identificador interno, sem o número ao lado: a conversa do Copiloto guarda o
  // par (abordagem_lid), então o número sai dela. Num banco sem a 368, o erro é ignorado e tudo segue como antes.
  if (daEvolution && corpo?.instance) {
    for (const m of [...mensagens, ...proprias]) {
      if (!m.semNumero || !m.lid) continue
      try {
        const { data: t } = await db.rpc('abordagem_tel_do_lid', { instancia_: corpo.instance, lid_: m.lid })
        if (typeof t === 'string' && t) { m.telefone = t.startsWith('+') ? t : '+' + t.replace(/\D/g, ''); m.semNumero = false }
      } catch { /* melhor-esforço */ }
    }
  }
  if (daEvolution && corpo?.instance && (status.length || mensagens.length || proprias.length)) {
    const { data: dd, error: ed } = await db.rpc('disparo_evento', {
      instancia_: corpo.instance,
      status_: status.map((s) => ({ id: s.id, status: s.status })),
      recebidas_: mensagens.map((m) => ({ telefone: m.telefone, nome: m.nome ?? null })),
    })
    if (!ed && (dd as { extra?: boolean } | null)?.extra) {
      // 5.23 (349): entregue e lido também na conversa do Copiloto (sem a 349, o erro é ignorado)
      // 5.62.0 (373): o WhatsApp recusou a mensagem (a Evolution avisa com ERROR; é o que acontece com a conta restrita nos
      // aparelhos conectados). Antes esse aviso era jogado fora e o painel seguia mostrando a mensagem como enviada.
      for (const s of status) {
        const st = s.status === 'falhou' ? 'recusada' : s.status
        if (['enviado','entregue','lido','recusada'].includes(st)) { try { await db.rpc('abordagem_status', { instancia_: corpo.instance, msg_: s.id, status_: st }) } catch { /* melhor-esforço */ } }
      }
      // 5.60.7 (369): o contato só pelo identificador interno. Primeiro o que é nosso (eco e entregue/lida): o id da
      // mensagem acha a conversa. Depois a resposta que ainda não tem par: a Evolution diz o que nós mandamos àquele
      // identificador. Par novo: as respostas que a Evolution guardou e o app tinha perdido voltam para a conversa.
      const rpc = (f: string, a: Record<string, unknown>) => db.rpc(f, a)
      try {
        if (lidSolto) {
          const par = await parearPeloEco(rpc, corpo.instance, lidSolto.lid, lidSolto.id, lidSolto.texto, lidSolto.eco)
          if (par) {
            for (const m of proprias) if (m.semNumero && m.lid === lidSolto.lid) { m.telefone = par.telefone; m.semNumero = false }
            if (par.novo) {
              const n = await recuperarRespostas(rpc, corpo.instance, par.telefone, await buscarNaEvolution(corpo.instance, lidSolto.lid, textoDaMensagem), null)
              console.log('copiloto: identificador aprendido pelo envio', JSON.stringify({ instancia: corpo.instance, final: par.telefone.slice(-4), recuperadas: n }))
            }
          }
        }
        for (const m of mensagens) {
          if (!m.semNumero || !m.lid) continue
          const lista = await buscarNaEvolution(corpo.instance, m.lid, textoDaMensagem)
          const par = await parearPelaEvolution(rpc, lista, corpo.instance, m.lid)
          if (!par) continue
          m.telefone = par.telefone; m.semNumero = false
          const n = await recuperarRespostas(rpc, corpo.instance, par.telefone, lista, m.id)
          console.log('copiloto: identificador aprendido pela resposta', JSON.stringify({ instancia: corpo.instance, final: par.telefone.slice(-4), recuperadas: n }))
        }
      } catch { /* melhor-esforço: sem o par, a mensagem segue como antes (e fica registrada abaixo) */ }
      for (const m of mensagens) {
        if(m.id) { const r=await db.rpc('abordagem_capturar',{instancia_:corpo.instance,telefone_:m.telefone,msg_:m.id,direcao_:'cliente',texto_:m.texto}); if(r.error)console.error('copiloto captura:',r.error.code);else if(r.data===true)await seguirImplantacao(db as unknown as Parameters<typeof seguirImplantacao>[0],corpo.instance,m.telefone)
          // 5.60.3: a resposta chegou ao chip e nenhuma conversa aberta bate com quem escreveu: fica registrado (só o
          // final do número), para não sumir em silêncio
          // 5.71.0 (383): quem escreveu para o número de vendas sem ter conversa na MIMO ganha uma (ligada ao salão do
          // guia quando o telefone é dele). Só pelo identificador interno, sem o número, não dá para abrir.
          else if (m.semNumero !== true && await sincronizarDeFora(db, corpo.instance, m.telefone, { id: m.id, minha: false, texto: m.texto }, m.nome ?? null)) { /* a conversa nasceu */ }
          else console.error('copiloto: resposta sem conversa no chip', JSON.stringify({ instancia: corpo.instance, final: String(m.telefone).slice(-4), so_identificador: m.semNumero === true })) }
      }
      for (const m of proprias) {
        if(m.id) { const r=await db.rpc('abordagem_capturar',{instancia_:corpo.instance,telefone_:m.telefone,msg_:m.id,direcao_:'equipe',texto_:m.texto}); if(r.error)console.error('copiloto captura:',r.error.code)
          // 5.71.0 (383): a equipe escreveu por fora da MIMO (WhatsApp Web ou celular) para quem não tem conversa aqui.
          // A espera deixa a anotação do envio chegar: o eco de um disparo da própria MIMO não abre conversa.
          else if (r.data !== true && m.semNumero !== true) { await new Promise((ok) => setTimeout(ok, 2500)); await sincronizarDeFora(db, corpo.instance, m.telefone, { id: m.id, minha: true, texto: m.texto }, null) } }
      }
      return json({ ok: true, disparo: true })
    }
  }

  const respostas: string[] = []
  const { data: config } = await db.rpc('config_publica')

  // 3.48: o número do guia (a Mel, migração 195) é outra instância da mesma Evolution. O que chega por ela não é de
  // salão nenhum da MIMO: vai para o bot do guia e volta pela mesma instância, sem passar pela cascata abaixo.
  let guia: { instancia: string; ligado: boolean } | null = null
  if (daEvolution && mensagens.length) {
    const { data: g } = await db.from('guia_whats_config').select('instancia, ligado').eq('id', 1).maybeSingle()
    guia = (g as { instancia: string; ligado: boolean } | null) ?? null
  }
  // 5.28 (353): o guia pode ter mais de um número; qualquer um deles é "o número do guia"
  const doGuia = new Set<string>(guia ? [guia.instancia, ...(await numerosDoGuia(db, guia.instancia))] : [])
  // 3.74: o WhatsApp comercial (migração 218) é outra instância; a assistente de vendas atende. Num banco sem a 218, nada.
  let comercial: { instancia: string; ligado: boolean } | null = null
  if (daEvolution && (mensagens.length || proprias.length)) {
    try {
      const { data: c } = await db.from('comercial_config').select('instancia, ligado').eq('id', 1).maybeSingle()
      comercial = (c as { instancia: string; ligado: boolean } | null) ?? null
    } catch { comercial = null }
  }
  const depsCom = (): DepsCom => ({
    rpc: (nome, args) => db.rpc(nome, args) as unknown as Promise<{ data: unknown; error: { message?: string } | null }>,
    ia: iaComercialDe(Deno.env, fetch as unknown as Parameters<typeof iaComercialDe>[1]),
    enviar: (instancia, telefone, texto) => enviarPor('evolution', { telefone, corpo: texto, identificador: instancia }),
  })
  // 5.135.0 (migração 446): o bot dos anúncios é mais uma instância, com o número só dele. Num banco sem a 446, nada.
  let botAnuncios: { instancia: string; ligado: boolean } | null = null
  if (daEvolution && (mensagens.length || proprias.length)) {
    try {
      const { data: b } = await db.from('anuncios_bot_config').select('instancia, ligado').eq('id', 1).maybeSingle()
      botAnuncios = (b as { instancia: string; ligado: boolean } | null) ?? null
    } catch { botAnuncios = null }
  }
  const depsAnu = (): DepsAnu => ({
    rpc: (nome, args) => db.rpc(nome, args) as unknown as Promise<{ data: unknown; error: { message?: string } | null }>,
    ia: iaAnunciosDe(Deno.env, fetch as unknown as Parameters<typeof iaAnunciosDe>[1]),
    enviar: (instancia, telefone, texto) => enviarPor('evolution', { telefone, corpo: texto, identificador: instancia }),
  })
  // o que saiu do número comercial: eco do que a assistente/painel mandou, ou alguém da equipe pelo celular (a assistente cala)
  for (const pr of proprias) {
    if (!pr.instancia) continue
    // o que saiu do número do bot dos anúncios: o eco dele mesmo, ou alguém da equipe pelo celular do chip (o bot cala)
    if (botAnuncios && pr.instancia === botAnuncios.instancia) {
      try {
        const { data: f } = await db.rpc('anuncios_bot_fromme', { tel_: pr.telefone, texto_: pr.texto })
        if ((f as { intervencao?: boolean } | null)?.intervencao) respostas.push(`anuncios[intervencao]`)
      } catch (e) { console.error('bot dos anúncios fromMe:', e) }
      continue
    }
    if (comercial && pr.instancia === comercial.instancia) {
      try {
        const { data: f } = await db.rpc('comercial_fromme', { tel_: pr.telefone, texto_: pr.texto })
        if ((f as { intervencao?: boolean } | null)?.intervencao) respostas.push(`comercial[intervencao]`)
      } catch (e) { console.error('comercial fromMe:', e) }
      continue
    }
    // 3.95: no número próprio do salão, a equipe respondendo pelo celular cala a assistente com essa cliente por 2 h.
    // O eco do que a gente mesma mandou pode chegar antes de a saída estar anotada: confere, espera 3 s e só então registra.
    try {
      const args = { instancia_: pr.instancia, tel: pr.telefone, texto_: pr.texto, id_provedor_: pr.id ?? null }
      const { data: f1 } = await db.rpc('assistente_fromme', { ...args, registrar: false })
      const r1 = (f1 ?? {}) as { proprio?: boolean; eco?: boolean }
      if (r1.proprio && !r1.eco) {
        await espera(3000)
        const { data: f2 } = await db.rpc('assistente_fromme', { ...args, registrar: true })
        if ((f2 as { intervencao?: boolean } | null)?.intervencao) respostas.push('assistente[a equipe respondeu]')
      }
    } catch (e) { console.error('assistente fromMe:', e) }
  }
  const depsGuia = (): DepsGuia => ({
    rpc: (nome, args) => db.rpc(nome, args) as unknown as Promise<{ data: unknown; error: { message?: string } | null }>,
    ia: iaDe(Deno.env, fetch as unknown as Parameters<typeof iaDe>[1]),
    enviar: (instancia, telefone, texto) => enviarDoGuia(db, { telefone, corpo: texto, identificador: instancia }),
    // 3.57: a enquete "vai atender?" (sendPoll): as opções viram "1"/"2" no voto, pela posição
    enviarEnquete: (instancia, telefone, pergunta, opcoes) => enviarDoGuia(db, { telefone, corpo: pergunta, estilo: 'enquete', identificador: instancia, botoes: opcoes.map((o, i) => ({ type: 'reply' as const, displayText: o, id: String(i + 1) })) }),
  })
  // 3.55: o agente de onboarding (migração 203) — mesmo número, outro agente; a consulta do CNPJ é a BrasilAPI
  const depsOnb = (): DepsOnb => ({
    rpc: (nome, args) => db.rpc(nome, args) as unknown as Promise<{ data: unknown; error: { message?: string } | null }>,
    ia: iaOnbDe(Deno.env, fetch as unknown as Parameters<typeof iaOnbDe>[1]),
    enviar: (instancia, telefone, texto) => enviarPor('evolution', { telefone, corpo: texto, identificador: instancia }),
    consultarCnpj: consultarCnpjDe(fetch as unknown as Parameters<typeof consultarCnpjDe>[0]),
    consultarCep: consultarCepDe(fetch as unknown as Parameters<typeof consultarCepDe>[0]),
    // 3.61: a rua pelo nome (ViaCEP), para quem não sabe o CEP
    consultarRua: consultarRuaDe(fetch as unknown as Parameters<typeof consultarRuaDe>[0]),
  })

  for (const m of mensagens) {
    // 4.81 (migrações 293 a 295): o código de entrada. A cliente chamou a MIMO pelo botão da tela, e a mensagem pronta
    // traz o pedido ("Quero meu código da MIMO. Pedido: K7Q2M"). Com um pedido válido para o número que escreveu, a
    // resposta é o código; sem pedido na mensagem, nada acontece aqui e ela segue para o atendimento de sempre.
    const pedidoDoCodigo = m.telefone && m.instancia && (m.texto ?? '').length < 120 && /mimo/i.test(m.texto ?? '') ? (m.texto ?? '').match(/pedido\W{0,3}([A-Za-z0-9]{5})\b/i)?.[1] ?? null : null
    if (pedidoDoCodigo) {
      try {
        const { data: canal } = await db.rpc('codigo_canal_e', { instancia_: m.instancia })
        if (canal === true) {
          const { data: vale } = await db.rpc('acesso_codigo_do_pedido', { pedido_: pedidoDoCodigo, tel: m.telefone })
          const responder = (corpo: string) => enviarPor('evolution', { telefone: m.telefone, corpo, identificador: m.instancia }).catch((e) => ({ ok: false, erro: String(e) }))
          if (vale === 'ok') {
            const { data: pode } = await db.rpc('acesso_tentativa', { chave_: `codigo:${m.telefone}`, maximo: 6, minutos: 15 })
            if (pode !== false) {
              const codigo = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
              await db.rpc('acesso_codigo_guardar', { tel: m.telefone, hash: await hashDoToken(`mimo-codigo:${codigo}`), canal_: m.instancia })
              const env = await responder(`Seu código da MIMO: *${codigo}*\n\nEle vale por 10 minutos. Volte para a tela onde você estava e digite os 6 números.`)
              // 5.95.0 (migração 400): fica anotado na Plataforma (ela chamou a MIMO e recebeu o código na resposta)
              await db.rpc('acesso_codigo_anotar', { tel: m.telefone, codigo_: codigo, canal_: m.instancia, modo_: 'pedido', saiu_: Boolean(env.ok), erro_: env.ok ? null : String((env as { erro?: unknown }).erro ?? '').slice(0, 300) }).then(() => {}, () => {})
              if (env.ok) await db.rpc('codigo_canal_respondeu', { instancia_: m.instancia }).then(() => {}, () => {})
              else await db.rpc('codigo_canal_resultado', { instancia_: m.instancia, deu_certo: false, erro_: String((env as { erro?: unknown }).erro ?? '') }).then(() => {}, () => {})
            }
          } else if (vale === 'outro_numero') {
            await responder('Esse pedido foi feito com outro número de WhatsApp. Volte para a tela, confira o número que você digitou e toque em "Abrir o WhatsApp" de novo.')
          } else {
            await responder('Esse pedido não vale mais. Volte para a tela e toque em "Abrir o WhatsApp" de novo para receber um código novo.')
          }
          continue
        }
      } catch (e) { console.error('codigo de entrada pelo pedido:', e) }
    }
    // 5.122 (migração 429): a dona respondeu a um aviso de mensalidade. O aviso pode ter saído por qualquer número da
    // MIMO (o do guia, o de vendas), e esses números têm robô. Se ESTE número mandou um aviso de mensalidade para ESTE
    // telefone nas últimas 72 horas, a conversa é sobre a mensalidade: a resposta fica guardada, a equipe é avisada no
    // sino da Plataforma, ela recebe uma resposta curta (uma vez a cada 12 horas) e nenhum robô entra. Os números dos
    // salões não passam por aqui. Num banco sem a 429 a função não existe e tudo segue como antes.
    if (m.telefone && m.instancia && !/^salao-[0-9a-f]{32}$/i.test(m.instancia)) {
      try {
        const { data: rc, error: erc } = await db.rpc('cobranca_whats_resposta', { tel: m.telefone, instancia_: m.instancia, texto_: (m.texto ?? '').slice(0, 1000), id_provedor: m.id ?? null })
        const c = erc ? null : rc as { da_cobranca?: boolean; responder?: boolean; assunto?: string } | null
        if (c?.da_cobranca) {
          if (c.responder) {
            await enviarPor('evolution', { telefone: m.telefone, identificador: m.instancia, corpo: c.assunto === 'whatsapp' ? 'Oi! Aqui é a equipe MIMO 💗 Recebemos a sua mensagem e já vamos te responder por aqui.\n\nPara reconectar o WhatsApp do salão, é só abrir: https://pro.mimo.com.vc/admin/whatsapp' : 'Oi! Aqui é a equipe MIMO 💗 Recebemos a sua mensagem sobre a mensalidade e já vamos te responder por aqui.\n\nSe quiser adiantar, o Pix e os detalhes ficam no seu painel, em Plano e mensalidade: https://pro.mimo.com.vc/admin/assinatura' })
              .catch((e) => console.error('resposta ao aviso de mensalidade: não saiu', e))
          }
          respostas.push('cobranca[resposta ao aviso de mensalidade: fica com a equipe]')
          continue
        }
      } catch (e) { console.error('resposta ao aviso de mensalidade:', e) }
    }
    if (m.texto === VOTO_ILEGIVEL && !(guia && m.instancia && doGuia.has(m.instancia))) continue
    // 5.135.0: a instância do bot dos anúncios. Nada daqui passa para a Mel, a comercial ou um salão.
    if (botAnuncios && m.instancia && m.instancia === botAnuncios.instancia) {
      try {
        const r = await atenderAnuncio(depsAnu(), { telefone: m.telefone, texto: m.texto, nomePerfil: m.nome ?? null })
        respostas.push(`anuncios[${r.acao}]`)
        if (r.erro) console.error('bot dos anúncios:', r.erro)
        for (const b of r.bolhas) {
          const env = await enviarPor('evolution', { telefone: m.telefone, corpo: b, identificador: m.instancia, atraso: 1500 })
          if (!env.ok) { console.error('bot dos anúncios: a resposta não saiu:', env.erro); break }
        }
      } catch (e) {
        console.error('bot dos anúncios: não deu para atender', e)
      }
      continue
    }
    // 3.74: a instância comercial: a assistente de vendas, em bolhas com a pausa da Plataforma; nada passa para a Mel
    if (comercial && m.instancia && m.instancia === comercial.instancia) {
      // 4.60 (migração 285): o cadastro pelo WhatsApp no número comercial. As bolhas do agente de onboarding saem por
      // este mesmo número, com as pausas dele (o "um minutinho, criando…" antes do link).
      const mandarCadastro = async (o: Awaited<ReturnType<typeof atenderOnboarding>>) => {
        const bolhasO = o.bolhas?.length ? o.bolhas : o.responder ? [o.responder] : []
        const pausaSeg = Math.max(0, Math.min(30, Number(o.pausa ?? 2) || 0))
        for (let i = 0; i < bolhasO.length; i++) {
          const espera = Math.max(0, Math.min(90, Number(o.pausas?.[i] ?? pausaSeg) || 0))
          if (espera > pausaSeg) await new Promise((r) => setTimeout(r, Math.round((espera - pausaSeg) * 1000)))
          const env = await enviarPor('evolution', { telefone: m.telefone, corpo: bolhasO[i], identificador: m.instancia as string, atraso: Math.round(pausaSeg * 1000) })
          if (!env.ok) { console.error('cadastro pelo comercial: a resposta não saiu:', env.erro); break }
        }
      }
      // cadastro já em andamento com este número: é o agente de onboarding que continua (a Lia volta quando ele termina)
      let noCadastro = false
      try {
        const o = await atenderOnboarding(depsOnb(), { telefone: m.telefone, texto: m.texto, nomePerfil: m.nome ?? null }, { comercial: true, instancia: m.instancia as string })
        if (o.acao !== 'passa' && o.acao !== 'vazio') {
          noCadastro = true
          respostas.push(`comercial[cadastro:${o.acao}]`)
          if (o.erro) console.error('cadastro pelo comercial:', o.erro)
          await mandarCadastro(o)
        }
      } catch (e) { console.error('cadastro pelo comercial: não deu para continuar (a Lia segue)', e) }
      if (noCadastro) continue
      try {
        const r = await atenderComercial(depsCom(), { telefone: m.telefone, texto: m.texto, nomePerfil: m.nome ?? null })
        respostas.push(`comercial[${r.acao}]`)
        if (r.erro) console.error('comercial:', r.erro)
        const bolhas = r.bolhas?.length ? r.bolhas : r.responder ? [r.responder] : []
        const atraso = Math.round(Math.max(0, Math.min(30, Number(r.pausa ?? 2) || 0)) * 1000)
        for (const b of bolhas) {
          const env = await enviarPor('evolution', { telefone: m.telefone, corpo: b, identificador: m.instancia, atraso })
          if (!env.ok) { console.error('comercial: a resposta não saiu:', env.erro); break }
        }
        // ela quer contratar: o cadastro começa agora, por aqui (a equipe já foi avisada pela Lia)
        if (r.cadastro) {
          try {
            const o = await atenderOnboarding(depsOnb(), { telefone: m.telefone, texto: r.semente || 'Quero criar a minha conta na MIMO Agenda.', nomePerfil: m.nome ?? null }, { comercial: true, origem: 'cta', instancia: m.instancia as string, contexto: r.semente, sugestoes: {...(r.dados?.salao ? {nome:r.dados.salao}:{}),...(r.dados?.autonoma ? {profissionais:'1'}:{})} })
            respostas.push(`comercial[cadastro começou:${o.acao}]`)
            if (o.erro) console.error('cadastro pelo comercial:', o.erro)
            await mandarCadastro(o)
          } catch (e) { console.error('cadastro pelo comercial: não deu para começar', e) }
        }
      } catch (e) {
        console.error('comercial: não deu para atender', e)
      }
      continue
    }
    if (guia && m.instancia && doGuia.has(m.instancia)) {
      await fixarRotaDoGuia(db, m.telefone, m.instancia)   // quem escreve para um número do guia fica nele
      // 4.42 (migração 274): a equipe está falando com esse número pelo celular; o robô não responde (o voto da enquete segue)
      if (!m.enquete) {
        let quieto = false
        try { const { data: c } = await db.rpc('guia_whats_calado', { tel: m.telefone }); quieto = c === true } catch { quieto = false }
        if (quieto) { respostas.push('guia[não responde este número]'); continue }
      }
      // 3.57: um voto na enquete não é conversa de onboarding: vai direto à Mel, que amarra ao pedido do salão
      // 3.55: o agente de onboarding olha primeiro. Se a mensagem é dele (conversa de onboarding aberta deste número, ou um
      // gatilho), ele atende e a Mel-cliente nem vê; se não é ("passa"), segue para a Mel como sempre. Qualquer erro aqui
      // (a migração 203 ainda não aplicada, por exemplo) também passa: o agente novo nunca derruba o atendimento da cliente.
      // 3.76: com o comercial ligado, o gatilho do onboarding volta 'comercial' e a Mel responde com o link da assistente
      let sobreAgenda = false
      if (!m.enquete) try {
        const o = await atenderOnboarding(depsOnb(), { telefone: m.telefone, texto: m.texto, nomePerfil: m.nome ?? null })
        if (o.acao === 'comercial') { sobreAgenda = true; respostas.push('onboarding[comercial]') }
        else if (o.acao !== 'passa') {
          respostas.push(`onboarding[${o.acao}]`)
          if (o.erro) console.error('onboarding:', o.erro)
          // 3.56: em bolhas (um parágrafo por mensagem), cada uma com a pausa da Plataforma como "digitando…". 3.61: uma
          // bolha pode pedir uma espera maior (o "um minutinho, criando…" antes do link): o que passa da pausa é silêncio.
          const bolhas = o.bolhas?.length ? o.bolhas : o.responder ? [o.responder] : []
          const pausaSeg = Math.max(0, Math.min(30, Number(o.pausa ?? 2) || 0))
          const atraso = Math.round(pausaSeg * 1000)
          for (let i = 0; i < bolhas.length; i++) {
            const espera = Math.max(0, Math.min(90, Number(o.pausas?.[i] ?? pausaSeg) || 0))
            if (espera > pausaSeg) await new Promise((r) => setTimeout(r, Math.round((espera - pausaSeg) * 1000)))
            const env = await enviarPor('evolution', { telefone: m.telefone, corpo: bolhas[i], identificador: m.instancia, atraso })
            if (!env.ok) { console.error('onboarding: a resposta não saiu:', env.erro); break }
          }
          continue
        }
      } catch (e) {
        console.error('onboarding: não deu para atender (a Mel segue)', e)
      }
      try {
        const r = await atenderGuia(depsGuia(), { telefone: m.telefone, texto: m.texto, nomePerfil: m.nome ?? null, citado: m.citado ?? null, enquete: m.enquete ?? null }, { sobreAgenda })
        respostas.push(`guia[${r.acao}]`)
        if (r.erro) console.error('guia:', r.erro)
        if (r.responder) {
          const env = await enviarPor('evolution', { telefone: m.telefone, corpo: r.responder, identificador: m.instancia })
          if (!env.ok) console.error('guia: a resposta não saiu:', env.erro)
          // 4.2 (migração 252): o convite do Instagram, numa mensagem só dele, uns segundos depois (só se a resposta saiu)
          if (env.ok && r.depois) {
            await new Promise((ok) => setTimeout(ok, 4000))
            const env2 = await enviarPor('evolution', { telefone: m.telefone, corpo: r.depois, identificador: m.instancia })
            if (!env2.ok) console.error('guia: o convite do Instagram não saiu:', env2.erro)
            // 4.8 (migração 263): o convite fica na conversa (a Plataforma e as exportações passam a mostrá-lo)
            else if (r.conversaId) await db.rpc('guia_whats_conversa_nota', { id_: r.conversaId, texto_: r.depois }).then(() => {}, () => {})
          }
        }
      } catch (e) {
        console.error('guia: não deu para atender', e)
      }
      continue
    }
    // A CASCATA -------------------------------------------------------
    // O porteiro (migração 030) diz se vale gastar uma chamada de modelo.
    // Ele resolve sozinho os casos baratos: "1", "sim", "cancelar" voltam
    // com motivo 'resposta_simples', e aí nem se toca no modelo. Só o que
    // ele libera — texto solto, de salão com IA ligada, dentro dos tetos —
    // chega ao Groq.
    let intencao: string | null = null
    let salao: string | null = null

    const { data: porteiro } = await db.rpc('ia_permitida', {
      tel: m.telefone,
      texto: m.texto,
      instancia: m.instancia ?? null,
    })
    const p = porteiro as any
    salao = p?.salon_id ?? null

    // com o agente ligado (069) o classificador antigo fica de lado: é o
    // agente que lê texto solto, uma chamada só
    const agenteLigado = (config?.ia_agente ?? 'ligado') === 'ligado'
    if (p?.permitido && !agenteLigado) {
      const leitura = await classificar(m.texto)
      // registrar SEMPRE, inclusive o erro: é o que conta contra o teto,
      // é o que mostra na tela do admin, e é o que responde depois
      // "quanto isso está me custando"
      await db.rpc('registrar_chamada_ia', {
        salao,
        tel: m.telefone,
        modelo_usado: leitura.modelo,
        duracao_ms: leitura.ms,
        deu_erro: leitura.erro ?? null,
      })
      if (!leitura.erro) intencao = leitura.intencao
    }

    // receber_mensagem é a porta única: ela decide entre o bot (conversa
    // em andamento, ou intenção de marcar com o bot ligado) e o caminho
    // de sempre. A ordem importa — no meio de um menu, "2" é a segunda
    // opção, nunca "cancele meu horário".
    const { data } = await db.rpc('receber_mensagem', {
      tel: m.telefone,
      texto: m.texto,
      id_provedor: m.id,
      id_enquete: m.enquete ?? null,
      intencao_do_modelo: intencao,
      salao,
    })

    // Aviso com prazo correndo não pode esperar a fila. Quando o bot abre
    // um pedido de horário, a profissional tem um cronômetro — e a fila
    // só é escoada quando alguém a empurra. Então esse aviso sai aqui,
    // na mesma requisição, e a linha da fila é marcada como enviada.
    // Se falhar, ela continua 'na_fila' e o escoamento normal pega depois.
    const avisar = (data as any)?.avisar
    if (avisar?.telefone && avisar?.corpo) {
      // pelo canal do salão, não pelo histórico de quem vai receber: a
      // profissional pode nunca ter recebido nada por aqui
      const { data: canalAviso } = await db.rpc('canal_para_responder', {
        tel: avisar.telefone,
        instancia: m.instancia ?? null,
        salao,
      })
      const ca = Array.isArray(canalAviso) ? canalAviso[0] : canalAviso
      if (ca?.canal && ca.canal !== 'manual') {
        try {
          const env = await enviarPor(ca.canal, {
            telefone: avisar.telefone,
            corpo: avisar.corpo,
            identificador: ca.identificador ?? null,
          })
          // marcar como enviada SÓ quando saiu mesmo. Marcar no erro
          // apagaria a mensagem da fila sem ela ter chegado a ninguém —
          // e o pedido morreria em silêncio, que é o pior desfecho.
          if (env.ok) {
            await db.rpc('avisei_na_hora', {
              fila_id: avisar.fila_id,
              id_provedor: env.providerId ?? null,
            })
          } else {
            console.error('aviso não saiu; fica na fila:', env.erro)
          }
        } catch (e) {
          console.error('não consegui avisar na hora; fica para a fila', e)
        }
      }
    }

    const responder: string | null = (data as any)?.responder ?? null
    const acao = String((data as any)?.acao ?? '')
    // 3.98.4: com a assistente ligada, a resposta pronta antiga ("Recebi! Pra marcar ou mudar um horário, é só abrir o
    // app") não tira a vez dela: o "sim" ao resumo que ela mesma fez é resposta para ela. A pronta só vale se a
    // assistente não responder (desligada, em pausa, no teto do dia).
    if (salao && ['nada', 'sem_cadastro', 'fora_de_contexto', 'sem_horario'].includes(acao)) {
      const feito = await naVez(salao, m.telefone, m.id ?? null, async () => {
        // 389: ela estava quieta com este número por achar a conversa pessoal e a pessoa falou de serviço ou horário: volta
        if (temAssuntoDoSalao(m.texto)) await db.rpc('bot_voltar_a_ouvir', { salao, tel: m.telefone }).then(() => {}, () => {})
        const ag = await conversar(db, salao!, m.telefone, m.texto, { instancia: m.instancia ?? null })
        // 390: ela já tinha respondido com educação e veio só outro emoji ou "ok": nada sai (nem a resposta pronta antiga)
        if (ag.motivo === 'sem_assunto') { respostas.push('assistente[sem assunto: quieta]'); return 'calada' as const }
        // 3.99 (248): número que ela não responde (a equipe, a lista do salão): nada sai, nem a resposta pronta
        if (ag.motivo === 'nao_responder') { respostas.push('assistente[não responde este número]'); return 'calada' as const }
        // 3.95: no número próprio, no horário do salão, a dona pode querer que a equipe responda primeiro: a mensagem
        // espera; o relógio responde se ninguém responder pelo celular até lá
        if (ag.motivo === 'esperar') {
          await db.rpc('assistente_esperar', { salao, tel: m.telefone, instancia_: m.instancia ?? null, texto_: m.texto, ate: ag.responderEm ?? null }).then(() => {}, (e) => console.error('assistente: não deu para esperar', e))
          respostas.push('assistente[esperando a equipe]')
          return 'esperou' as const
        }
        // só conta (teto e custo) o que chegou a falar com um modelo
        if (ag.provedor || ag.erro) await db.rpc('registrar_chamada_ia', registroDaConversa(salao!, m.telefone, ag)).then(() => {}, () => {})
        if (ag.erro) console.error('agente:', ag.erro)
        if (ag.falhas.length && ag.resposta) console.error('agente: a reserva respondeu depois de', ag.falhas.join(' | '))
        // 390: mensagem automática, corrente ou propaganda: silêncio, sem a resposta pronta antiga (a conversa pessoal recebe
        // a despedida educada dela, que sai normalmente abaixo)
        if (ag.motivo === 'quieta') { respostas.push('assistente[mensagem automática: quieta 12 h]'); return 'calada' as const }
        if (!ag.resposta) return 'sem_resposta' as const
        // 389: chegou mensagem nova enquanto ela escrevia e ela ainda não fez nada na agenda: a resposta velha não sai;
        // a mensagem nova responde as duas (o que ela já fez, marcar ou cancelar, sai sempre)
        const a = ag.acoes
        if (!(a.marcou || a.remarcou || a.cancelou || a.chamou || a.encerrou || a.calou) && await chegouOutra(salao!, m.telefone, m.id ?? null)) return 'pulou_tarde' as const
        respostas.push(`agente[${ag.provedor}:${ag.ferramentas.join(',')}]`)
        respostas.push(`${m.telefone}: ${ag.resposta}`)
        // dentro da vez: a próxima mensagem desse número já encontra esta resposta no histórico
        const saiu = await responderCliente({ salao, telefone: m.telefone, instancia: m.instancia ?? null, corpo: ag.resposta, doAgente: true })
        if (saiu) for (const d of ag.depois ?? []) await responderCliente({ salao, telefone: m.telefone, instancia: m.instancia ?? null, corpo: d, doAgente: true })
        return 'respondeu' as const
      })
      if (feito === 'pulou' || feito === 'pulou_tarde') { respostas.push('assistente[juntou com a mensagem seguinte]'); continue }
      if (feito === 'esperou' || feito === 'respondeu' || feito === 'calada') continue
    }
    if (!responder) continue
    respostas.push(`${m.telefone}: ${responder}`)

    // Ela acabou de escrever, então a janela de 24h está aberta: a
    // confirmação sai na hora, sem template e sem custo. E sem passar
    // pela fila — resposta que chega meia hora depois não é resposta.
    await responderCliente({ salao, telefone: m.telefone, instancia: m.instancia ?? null, corpo: responder, doAgente: false })
  }

  // O WhatsApp reenvia o evento se a gente demorar ou devolver erro:
  // responde 200 sempre que o evento foi processado, mesmo que a ação
  // tenha sido "não entendi".
  return json({ mensagens: mensagens.length, status: status.length, respostas })
})
