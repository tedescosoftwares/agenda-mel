// Testes do agente do WhatsApp (3.95), sem rede e sem banco:
//
//   node --experimental-strip-types supabase/functions/_shared/agente.teste.ts
//
// O banco (bot_*) e os provedores (Claude, Groq) são de mentira. Confere: o pedido ao Claude (sem temperatura, esforço
// baixo, cache na parte fixa e na última mensagem, raciocínio devolvido inteiro com as ferramentas), a reserva no Groq,
// que depois de marcar ninguém recomeça em outro provedor, o que o salão desligou, o ensaio e a personalidade.
import assert from 'node:assert/strict'
import { conversar, mensagensDaConversa, textoSalao, textoNucleo, custoClaude, corpoClaude, registroDaConversa, afirmouSemFazer, tipoDeMensagem, deveCalar, ehCortesia, despedidaPessoal, temAssuntoDoSalao, NOTA_DO_SILENCIO, FERRAMENTAS, type Ctx } from './agente.ts'

let ok = 0
async function caso(nome: string, f: () => Promise<void> | void) {
  try { await f(); ok++; console.log('  ✓', nome) } catch (e) { console.error('  ✗', nome); throw e }
}

const SALAO = 's-1'
function ctxDe(extra: Partial<Ctx> = {}): Ctx {
  return {
    permitido: true, provedor: 'claude', modelo: 'openai/gpt-oss-120b', modelo_claude: 'claude-haiku-5-5',
    orientacao: 'Você atende as clientes de um salão.', orientacao_salao: null,
    assistente: { nome: 'Bia', tom: 'profissional', emojis: 'nenhum', tratamento: 'voce', tamanho: 'curtas', preco: 'informa', pode_marcar: true, pode_remarcar: true, pode_cancelar: true },
    numero_proprio: true,
    salao: { id: SALAO, nome: 'Studio Rosa', cidade: 'Santos', endereco: 'Rua A, 1', tipo: 'salao', app: 'https://mimo.com.vc', horario: 'seg 09:00–18:00; dom fechado', aberto_agora: true },
    agora: { data: '2026-11-17', hora: '10:00', dia_semana: 'terça-feira', texto: '17/11/2026 10:00' },
    cliente: { id: 'c-1', nome: 'Ana Souza', primeiro_nome: 'Ana', vinculada: true },
    proximos: [], historico: [{ quem: 'cliente', texto: 'oi, tem horário amanhã?' }],
    ...extra,
  }
}

// o banco: devolve o contexto e anota as chamadas
function bancoDe(ctx: Ctx | null, extra: Record<string, unknown> = {}) {
  const chamadas: Array<{ nome: string; args: Record<string, unknown> }> = []
  return {
    chamadas,
    rpc: async (nome: string, args: Record<string, unknown> = {}) => {
      chamadas.push({ nome, args })
      if (nome === 'bot_contexto') return { data: ctx, error: null }
      if (nome === 'bot_servicos') return { data: [{ servico_id: 'sv1', nome: 'Escova', preco: 60, a_partir: false, minutos: 45 }], error: null }
      if (nome === 'bot_marcar') return { data: { ok: true, appointment_id: 'ap1', status: 'confirmado', servico: 'Escova', profissional: 'Carla', dia: '18/11', hora: '10:00', aviso: 'já está confirmado' }, error: null }
      if (nome in extra) return { data: extra[nome], error: null }
      return { data: { ok: true }, error: null }
    },
  }
}

type Resp = { status: number; corpo: unknown }
function provedorDe(respostas: Record<string, Resp[]>) {
  const pedidos: Array<{ url: string; corpo: Record<string, unknown> }> = []
  const fetcher = async (url: string, init: Record<string, unknown>) => {
    const corpo = JSON.parse(String(init.body))
    pedidos.push({ url, corpo })
    const fila = respostas[url.includes('anthropic') ? 'claude' : 'groq'] ?? []
    const r = fila.shift() ?? { status: 500, corpo: { error: { message: 'sem resposta preparada' } } }
    return { status: r.status, text: async () => JSON.stringify(r.corpo) }
  }
  return { pedidos, fetcher }
}
const amb = (v: Record<string, string>) => ({ get: (n: string) => v[n] })
const AMBOS = amb({ ANTHROPIC_API_KEY: 'sk-ant-x', GROQ_API_KEY: 'gsk-x' })
const usoClaude = { input_tokens: 300, output_tokens: 40, cache_read_input_tokens: 1200, cache_creation_input_tokens: 0 }
const textoClaude = (t: string) => ({ status: 200, corpo: { content: [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text: t }], stop_reason: 'end_turn', usage: usoClaude } })
const ferramentaClaude = (nome: string, input: Record<string, unknown>, id = 'tu1') => ({ status: 200, corpo: { content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, { type: 'tool_use', id, name: nome, input }], stop_reason: 'tool_use', usage: usoClaude } })

console.log('agente.teste.ts')

await caso('a conversa começa e termina na cliente, juntando as seguidas', () => {
  const m = mensagensDaConversa([{ quem: 'mimo', texto: 'lembrete' }, { quem: 'cliente', texto: 'oi' }, { quem: 'cliente', texto: 'tem horário?' }], 'tem horário?')
  assert.deepEqual(m, [{ role: 'user', content: 'oi\ntem horário?' }])
  const n = mensagensDaConversa([{ quem: 'cliente', texto: 'oi' }, { quem: 'mimo', texto: 'Oi! Em que posso ajudar?' }], 'quero escova')
  assert.equal(n.length, 3); assert.equal(n[2].role, 'user')
})

await caso('no número do salão: o nome e o tom escolhidos; no da casa: a Mel, da MIMO', () => {
  const proprio = textoSalao(ctxDe())
  assert.match(proprio, /Seu nome é Bia/); assert.match(proprio, /assistente virtual do Studio Rosa/)
  assert.match(proprio, /profissional: educada/); assert.match(proprio, /não use emoji/); assert.match(proprio, /por "você"/)
  assert.match(proprio, /Horário de funcionamento: seg 09:00–18:00/)
  const casa = textoSalao(ctxDe({ numero_proprio: false }))
  assert.match(casa, /Você é a Mel, assistente virtual da MIMO, atendendo em nome do Studio Rosa/)
  assert.doesNotMatch(casa, /Bia/)
  const autonoma = textoSalao(ctxDe({ salao: { ...ctxDe().salao, tipo: 'autonoma', nome: 'Carla Nails' } }))
  assert.match(autonoma, /assistente virtual da Carla Nails/)
})

await caso('o que o salão desligou aparece no texto; valores estranhos voltam ao padrão', () => {
  const t = textoSalao(ctxDe({ assistente: { pode_marcar: false, preco: 'nao_fala', tom: 'xyz', nome: '   ' } }))
  assert.match(t, /Marcar: NÃO/); assert.match(t, /Não informe preços/)
  assert.match(t, /Seu nome é Mel/); assert.match(t, /acolhedora: calorosa/)
})

await caso('a parte fixa é igual para todos os salões (é ela que vai no cache)', () => {
  assert.equal(textoNucleo(ctxDe()), textoNucleo(ctxDe({ salao: { ...ctxDe().salao, nome: 'Outro' }, assistente: { nome: 'Lu' } })))
})

await caso('o custo do Haiku: entrada, saída, cache lido (0,1) e gravado (1,25)', () => {
  assert.equal(custoClaude('claude-haiku-5-5', { input_tokens: 1_000_000 }), 0.1)
  assert.equal(custoClaude('claude-haiku-5-5', { output_tokens: 1_000_000 }), 0.5)
  assert.equal(custoClaude('claude-haiku-5-5', { cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 1_000_000 }), 0.135)
  assert.equal(custoClaude('modelo-que-nao-existe', { input_tokens: 10 }), null)
})

await caso('o pedido ao Claude: sem temperatura, esforço baixo, cache só na parte fixa e na última mensagem', () => {
  const c = corpoClaude('claude-haiku-5-5', 'NUCLEO', 'SALAO', [{ role: 'user', content: 'oi' }, { role: 'assistant', content: 'olá' }, { role: 'user', content: 'quero escova' }])
  assert.equal(c.temperature, undefined)
  assert.deepEqual(c.output_config, { effort: 'low' })
  const sys = c.system as Array<Record<string, unknown>>
  assert.deepEqual(sys[0].cache_control, { type: 'ephemeral' }); assert.equal(sys[1].cache_control, undefined)
  const msgs = c.messages as Array<{ content: unknown }>
  assert.equal(typeof msgs[0].content, 'string')
  assert.deepEqual(msgs[2].content, [{ type: 'text', text: 'quero escova', cache_control: { type: 'ephemeral' } }])
  assert.equal((c.tools as unknown[]).length, 9)
})

await caso('Claude com ferramenta: lista os serviços, devolve o raciocínio inteiro e responde; soma uso e custo', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({ claude: [ferramentaClaude('listar_servicos', {}), textoClaude('Temos escova por R$ 60.')] })
  const r = await conversar(db, SALAO, '+5513999990000', 'oi, tem horário amanhã?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, 'Temos escova por R$ 60.')
  assert.equal(r.provedor, 'claude'); assert.equal(r.modelo, 'claude-haiku-5-5')
  assert.deepEqual(r.ferramentas, ['listar_servicos'])
  assert.equal(p.pedidos.length, 2)
  const segunda = p.pedidos[1].corpo.messages as Array<{ role: string; content: unknown }>
  // o raciocínio (com a assinatura) e a chamada voltam exatamente como vieram
  assert.deepEqual(segunda[1], { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'sig-1' }, { type: 'tool_use', id: 'tu1', name: 'listar_servicos', input: {} }] })
  const res = segunda[2].content as Array<Record<string, unknown>>
  assert.equal(res[0].type, 'tool_result'); assert.equal(res[0].tool_use_id, 'tu1')
  assert.deepEqual(res[res.length - 1].cache_control, { type: 'ephemeral' })
  // o marcador da rodada anterior não fica para trás (no máximo 2 por pedido)
  const marcas = JSON.stringify(p.pedidos[1].corpo).split('cache_control').length - 1
  assert.equal(marcas, 2)
  assert.equal(r.tokensEntrada, 600); assert.equal(r.cacheLidos, 2400); assert.equal(r.tokensSaida, 80)
  assert.equal(r.custoUsd, custoClaude('claude-haiku-5-5', { input_tokens: 600, output_tokens: 80, cache_read_input_tokens: 2400 }))
  const reg = registroDaConversa(SALAO, '+5513999990000', r)
  assert.equal(reg.provedor_, 'claude'); assert.equal(reg.respondeu_, true); assert.equal(reg.ensaio_, false)
})

await caso('Claude fora do ar (duas vezes): a reserva no Groq responde', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({
    claude: [{ status: 529, corpo: { error: { message: 'overloaded' } } }, { status: 529, corpo: { error: { message: 'overloaded' } } }],
    groq: [{ status: 200, corpo: { choices: [{ message: { content: 'Oi! Tenho às 10h e às 14h.' } }], usage: { prompt_tokens: 900, completion_tokens: 30 } } }],
  })
  const r = await conversar(db, SALAO, '+5513999990000', 'tem horário?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, 'Oi! Tenho às 10h e às 14h.')
  assert.equal(r.provedor, 'groq'); assert.equal(r.falhas.length, 1); assert.match(r.falhas[0], /Claude 529/)
  assert.equal(r.custoUsd, 0)   // o Claude não cobrou nada (sem uso) e o Groq não tem preço aqui
  const g = p.pedidos.find((x) => x.url.includes('groq'))!
  assert.match(String((g.corpo.messages as Array<{ content: string }>)[0].content), /Seu nome é Bia/)
})

await caso('Claude recusou (política): não vai para o Groq; encerra com educação e o número fica em silêncio', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({
    claude: [{ status: 200, corpo: { content: [], stop_reason: 'refusal', usage: { input_tokens: 10, output_tokens: 0 } } }],
    groq: [{ status: 200, corpo: { choices: [{ message: { content: 'NÃO DEVIA CHAMAR' } }] } }],
  })
  const r = await conversar(db, SALAO, '+55', 'conteúdo que viola a política', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.provedor, 'claude'); assert.match(r.falhas[0], /recusou/)
  assert.match(String(r.resposta), /só consigo ajudar com horários e serviços do Studio Rosa/)
  assert.equal(p.pedidos.filter((x) => x.url.includes('groq')).length, 0)
  const enc = db.chamadas.find((c) => c.nome === 'bot_encerrar')!
  assert.equal(enc.args.motivo, 'politica'); assert.equal(r.acoes.encerrou, 1)
})

await caso('mensagem ofensiva: encerra (24 h no banco), despede-se e não comenta o conteúdo', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({ claude: [ferramentaClaude('encerrar_conversa', { motivo: 'ofensiva' }), textoClaude('Vou encerrar nosso atendimento por aqui. Até mais!')] })
  const r = await conversar(db, SALAO, '+55', 'mensagem ofensiva', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, 'Vou encerrar nosso atendimento por aqui. Até mais!')
  assert.equal(db.chamadas.find((c) => c.nome === 'bot_encerrar')!.args.motivo, 'ofensiva')
  assert.equal(r.acoes.encerrou, 1)
  const seg = p.pedidos[1].corpo.messages as Array<{ content: Array<Record<string, unknown>> }>
  assert.match(JSON.stringify(seg[seg.length - 1].content), /Você encerrou a conversa/)
  // a regra do assunto está na parte fixa (vale para todos os salões, mesmo com a orientação editada)
  assert.match(String((p.pedidos[0].corpo.system as Array<{ text: string }>)[0].text), /encerrar_conversa com motivo fora_do_assunto/)
})

await caso('encerrou e o Claude caiu antes de se despedir: sai a despedida pronta', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({ claude: [ferramentaClaude('encerrar_conversa', { motivo: 'fora_do_assunto' }), { status: 500, corpo: { error: { message: 'x' } } }, { status: 500, corpo: { error: { message: 'x' } } }] })
  const r = await conversar(db, SALAO, '+55', 'me ajuda com a lição de casa?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.match(String(r.resposta), /Vou encerrar nosso atendimento por agora/)
  assert.equal(p.pedidos.filter((x) => x.url.includes('groq')).length, 0)
})

await caso('marcou e o Claude caiu depois: não recomeça no Groq (marcaria de novo); responde o resumo', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({
    claude: [ferramentaClaude('marcar', { profissional_id: 'p1', servico_id: 'sv1', dia: '2026-11-18', hora: '10:00', cliente_confirmou: true }),
             { status: 500, corpo: { error: { message: 'boom' } } }, { status: 500, corpo: { error: { message: 'boom' } } }],
    groq: [{ status: 200, corpo: { choices: [{ message: { content: 'NÃO DEVIA CHAMAR' } }] } }],
  })
  const r = await conversar(db, SALAO, '+55', 'sim, pode marcar', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.match(String(r.resposta), /Pronto! Escova com Carla no dia 18\/11 às 10:00/)
  assert.equal(r.acoes.marcou, 1)
  assert.equal(p.pedidos.filter((x) => x.url.includes('groq')).length, 0)
  assert.equal(db.chamadas.filter((c) => c.nome === 'bot_marcar').length, 1)
})

await caso('o salão não deixa marcar: a ferramenta recusa e o banco nem é chamado', async () => {
  const db = bancoDe(ctxDe({ assistente: { pode_marcar: false } }))
  const p = provedorDe({ claude: [ferramentaClaude('marcar', { profissional_id: 'p1', servico_id: 'sv1', dia: '2026-11-18', hora: '10:00', cliente_confirmou: true }), textoClaude('Vou chamar alguém da equipe para confirmar.')] })
  const r = await conversar(db, SALAO, '+55', 'pode marcar', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(db.chamadas.filter((c) => c.nome === 'bot_marcar').length, 0)
  const res = (p.pedidos[1].corpo.messages as Array<{ content: Array<Record<string, unknown>> }>)[2].content[0]
  assert.match(String(res.content), /não deixa você marcar/)
  assert.equal(r.acoes.marcou, 0)
})

await caso('sem falar preço: listar_servicos chega sem o preço', async () => {
  const db = bancoDe(ctxDe({ assistente: { preco: 'nao_fala' } }))
  const p = provedorDe({ claude: [ferramentaClaude('listar_servicos', {}), textoClaude('Temos escova! O valor o salão te passa.')] })
  await conversar(db, SALAO, '+55', 'quanto é a escova?', { ambiente: AMBOS, fetcher: p.fetcher })
  const res = (p.pedidos[1].corpo.messages as Array<{ content: Array<Record<string, unknown>> }>)[2].content[0]
  assert.doesNotMatch(String(res.content), /preco/)
})

await caso('ensaio: marcar e chamar alguém só fingem; a conversa do teste vem de fora', async () => {
  const db = bancoDe(ctxDe({ ensaio: true }))
  const p = provedorDe({ claude: [ferramentaClaude('marcar', { profissional_id: 'p1', servico_id: 'sv1', dia: '2026-11-18', hora: '10:00', cliente_confirmou: true }), ferramentaClaude('chamar_humano', { motivo: 'teste' }, 'tu2'), textoClaude('Marcado (teste)!')] })
  const r = await conversar(db, SALAO, 'ensaio', 'sim', { ambiente: AMBOS, fetcher: p.fetcher, rascunho: { assistente: { nome: 'Lu' } }, historico: [{ quem: 'cliente', texto: 'quero escova amanhã 10h' }, { quem: 'mimo', texto: 'Posso marcar?' }] })
  assert.equal(r.resposta, 'Marcado (teste)!')
  assert.equal(db.chamadas.filter((c) => ['bot_marcar', 'bot_chamar_humano'].includes(c.nome)).length, 0)
  // o marcar do teste pergunta ao banco o que aconteceria, sem gravar (238)
  assert.equal(db.chamadas.filter((c) => c.nome === 'bot_marcar_simular').length, 1)
  const res = JSON.stringify(p.pedidos[1].corpo.messages)
  assert.doesNotMatch(res, /nada foi marcado/)
  assert.equal(r.acoes.marcou, 1); assert.equal(r.acoes.chamou, 1)
  const ctxPedido = db.chamadas.find((c) => c.nome === 'bot_contexto')!
  assert.deepEqual(ctxPedido.args.rascunho, { assistente: { nome: 'Lu' } })
  const primeira = p.pedidos[0].corpo.messages as Array<{ role: string; content: unknown }>
  assert.equal(primeira.length, 3)
  // depois de chamar alguém, o lembrete vai junto dos resultados
  const terceira = p.pedidos[2].corpo.messages as Array<{ content: Array<Record<string, unknown>> }>
  assert.match(JSON.stringify(terceira[terceira.length - 1].content), /Você chamou uma pessoa/)
})

await caso('esperar a equipe: o motivo e a hora voltam para o webhook, sem chamar modelo', async () => {
  const db = bancoDe({ permitido: false, motivo: 'esperar', responder_em: '2026-11-17T13:10:00Z' } as unknown as Ctx)
  const p = provedorDe({})
  const r = await conversar(db, SALAO, '+55', 'oi', { ambiente: AMBOS, fetcher: p.fetcher, instancia: 'salao-x' })
  assert.equal(r.motivo, 'esperar'); assert.equal(r.responderEm, '2026-11-17T13:10:00Z'); assert.equal(r.provedor, null)
  assert.equal(p.pedidos.length, 0)
  assert.equal(db.chamadas[0].args.instancia, 'salao-x')
})

await caso('Groq escolhido na Plataforma: ele primeiro; sem chave nenhuma: erro claro', async () => {
  const p = provedorDe({ groq: [{ status: 200, corpo: { choices: [{ message: { content: 'oi!' } }] } }] })
  const r = await conversar(bancoDe(ctxDe({ provedor: 'groq' })), SALAO, '+55', 'oi', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.provedor, 'groq'); assert.equal(p.pedidos.length, 1)
  const s = await conversar(bancoDe(ctxDe()), SALAO, '+55', 'oi', { ambiente: amb({}), fetcher: p.fetcher })
  assert.match(String(s.erro), /nenhuma chave/)
})

await caso('banco sem a 235: cai no contexto antigo (salao, tel)', async () => {
  const chamadas: Array<Record<string, unknown>> = []
  const db = { rpc: async (nome: string, args: Record<string, unknown>) => {
    chamadas.push(args)
    if (nome === 'bot_contexto' && 'instancia' in args) return { data: null, error: { message: 'Could not find the function public.bot_contexto(instancia, rascunho, salao, sem_espera, tel)' } }
    if (nome === 'bot_contexto') return { data: ctxDe({ assistente: undefined, numero_proprio: undefined, provedor: undefined, modelo_claude: undefined }), error: null }
    return { data: null, error: null }
  } }
  const p = provedorDe({ claude: [textoClaude('Oi!')] })
  const r = await conversar(db, SALAO, '+55', 'oi', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, 'Oi!'); assert.deepEqual(chamadas[1], { salao: SALAO, tel: '+55' })
  assert.equal(p.pedidos[0].corpo.model, 'claude-haiku-5-5')
})

// 3.98: o banco com o cadastro (auth.admin.createUser) de mentira
function bancoComCadastro(ctx: Ctx, bot: Record<string, unknown> | null = null) {
  const db = bancoDe(ctx, bot ? { bot_marcar: bot } : {})
  const criados: Array<Record<string, unknown>> = []
  const rpcOriginal = db.rpc
  db.rpc = async (nome: string, args: Record<string, unknown> = {}) => {
    if (nome === 'bot_marcar' && bot) { db.chamadas.push({ nome, args }); return { data: bot, error: null } }
    return rpcOriginal(nome, args)
  }
  return Object.assign(db, { criados, auth: { admin: { createUser: async (a: Record<string, unknown>) => { criados.push(a); return { data: { user: { id: 'conta-nova' } }, error: null } } } } })
}
const marcarCom = (extra: Record<string, unknown> = {}, id = 'tu1') => ferramentaClaude('marcar', { profissional_id: 'p1', servico_id: 'sv1', dia: '2026-11-18', hora: '10:00', cliente_confirmou: true, ...extra }, id)

await caso('sem cadastro: o texto manda pedir nome e sobrenome só na hora de marcar', () => {
  const t = textoSalao(ctxDe({ cliente: null }))
  assert.match(t, /ainda NÃO tem cadastro/); assert.match(t, /peça o nome e o sobrenome/); assert.match(t, /não escreva link/)
  assert.doesNotMatch(t, /não pode marcar/)
})

await caso('sem cadastro: marca com o nome, cria a conta, e o link vai numa mensagem depois', async () => {
  const db = bancoComCadastro(ctxDe({ cliente: null }))
  const p = provedorDe({ claude: [marcarCom({ nome: 'ana  souza' }), textoClaude('Marcado, Ana! Seu cadastro na MIMO está feito.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'sim', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, 'Marcado, Ana! Seu cadastro na MIMO está feito.')
  assert.deepEqual(db.criados, [{ email: '5513999991234@whatsapp.mimo.com.vc', email_confirm: true, user_metadata: { full_name: 'Ana Souza', phone: '(13) 99999-1234', origem: 'whatsapp' } }])
  assert.deepEqual(db.chamadas.find((c) => c.nome === 'cliente_do_whatsapp')?.args, { conta: 'conta-nova' })
  assert.equal(db.chamadas.find((c) => c.nome === 'bot_marcar')?.args.cliente, 'conta-nova')
  const link = db.chamadas.find((c) => c.nome === 'link_de_acesso_guardar')!
  assert.equal(link.args.conta, 'conta-nova'); assert.equal(link.args.origem_, 'assistente'); assert.match(String(link.args.hash), /^[0-9a-f]{64}$/)
  assert.equal(r.depois.length, 1)
  assert.match(r.depois[0], /^Ana, quer acompanhar seus horários pelo app\? Toque aqui para criar sua senha:\nhttps:\/\/mimo\.com\.vc\/s\/[A-Za-z0-9]{16}\n/)
  assert.equal(r.acoes.marcou, 1); assert.equal(r.acoes.cadastrou, 1)
  // a ferramenta avisa o modelo que o link vai sozinho
  assert.match(JSON.stringify(p.pedidos[1].corpo.messages), /não escreva link nenhum/)
})

await caso('sem cadastro: sem nome ou com nome estranho, a ferramenta pede o nome e não cria nada', async () => {
  const db = bancoComCadastro(ctxDe({ cliente: null }))
  const p = provedorDe({ claude: [marcarCom(), marcarCom({ nome: 'kkkk' }, 'tu2'), textoClaude('Me diz seu nome e sobrenome?')] })
  const r = await conversar(db, SALAO, '5513999991234', 'sim', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(db.criados.length, 0); assert.equal(db.chamadas.filter((c) => c.nome === 'bot_marcar').length, 0)
  const tudo = JSON.stringify(p.pedidos[2].corpo.messages)
  assert.match(tudo, /ela ainda não tem cadastro: peça o nome e o sobrenome/); assert.match(tudo, /não parece nome e sobrenome de verdade/)
  assert.equal(r.depois.length, 0); assert.equal(r.acoes.cadastrou, 0)
})

await caso('passou do limite: a ferramenta manda chamar a equipe; com cadastro, nenhuma conta nova', async () => {
  const db = bancoComCadastro(ctxDe(), { erro: 'Você já tem 2 horários marcados neste salão. Para marcar mais, fale com o salão.', limite: true, chamar_equipe: true })
  const p = provedorDe({ claude: [marcarCom(), ferramentaClaude('chamar_humano', { motivo: 'limite' }, 'tu2'), textoClaude('Já chamei alguém da equipe.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'sim', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.match(JSON.stringify(p.pedidos[1].corpo.messages), /Você já tem 2 horários marcados neste salão.*use chamar_humano/)
  assert.equal(r.acoes.marcou, 0); assert.equal(r.acoes.chamou, 1); assert.equal(db.criados.length, 0)
})

// ---- 3.98.4: o ref curto, a conferência do que foi feito, o negrito do WhatsApp ------------------------------------
const DOIS = [
  { appointment_id: 'aaaaaaaa-1111-4111-8111-111111111111', servico: 'Progressiva', profissional: 'Melissa', dia: '2026-11-19', dia_semana: 'quinta-feira', hora: '08:00', status: 'confirmado' },
  { appointment_id: 'bbbbbbbb-2222-4222-8222-222222222222', servico: 'Progressiva', profissional: 'Melissa', dia: '2026-11-22', dia_semana: 'domingo', hora: '12:00', status: 'confirmado' },
]

await caso('os horários dela vão com ref curto (1, 2), sem o código longo que a IA copia errado', () => {
  const t = textoSalao(ctxDe({ proximos: DOIS }))
  assert.match(t, /ref 1: Progressiva com Melissa em quinta-feira 2026-11-19 às 08:00/)
  assert.match(t, /ref 2: Progressiva com Melissa em domingo 2026-11-22 às 12:00/)
  assert.doesNotMatch(t, /aaaaaaaa-1111/)
})

await caso('cancelar pelo ref: o banco recebe o código certo do horário', async () => {
  const db = bancoDe(ctxDe({ proximos: DOIS }), { bot_cancelar: { ok: true, dia: '22/11', hora: '12:00' } })
  const p = provedorDe({ claude: [ferramentaClaude('cancelar', { appointment_id: '2', cliente_confirmou: true }), textoClaude('Pronto, cancelei o de domingo.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'sim, pode cancelar o de domingo', { ambiente: AMBOS, fetcher: p.fetcher })
  const c = db.chamadas.find((x) => x.nome === 'bot_cancelar')
  assert.equal(c?.args.appt, 'bbbbbbbb-2222-4222-8222-222222222222')
  assert.equal(r.acoes.cancelou, 1); assert.equal(r.resposta, 'Pronto, cancelei o de domingo.')
  assert.equal(p.pedidos.length, 2)   // cancelou de verdade: nada de conferência
})

await caso('código copiado errado: não chama o banco e a IA fica sabendo que não foi feito', async () => {
  const db = bancoDe(ctxDe({ proximos: DOIS }))
  const p = provedorDe({ claude: [ferramentaClaude('cancelar', { appointment_id: 'bbbbbbbc-2222-4222-8222-22222222222', cliente_confirmou: true }), textoClaude('Não encontrei esse horário; vou chamar alguém.')] })
  await conversar(db, SALAO, '5513999991234', 'sim', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(db.chamadas.some((x) => x.nome === 'bot_cancelar'), false)
  assert.match(JSON.stringify(p.pedidos[1].corpo.messages), /não achei esse horário/)
})

await caso('o banco recusou: a ferramenta volta dizendo, sem margem, que não foi feito', async () => {
  const db = bancoDe(ctxDe({ proximos: DOIS }), { bot_remarcar: { erro: 'já existe um pedido aberto para esse horário' } })
  const p = provedorDe({ claude: [ferramentaClaude('remarcar', { appointment_id: '1', dia: '2026-11-18', hora: '13:00', cliente_confirmou: true }), textoClaude('Não deu: já existe um pedido aberto.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'sim', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.match(JSON.stringify(p.pedidos[1].corpo.messages), /NÃO foi feito/)
  assert.equal(r.acoes.remarcou, 0)
})

await caso('disse "está cancelada" sem cancelar: uma rodada pede para conferir e vale a resposta corrigida', async () => {
  const db = bancoDe(ctxDe({ proximos: DOIS }))
  const p = provedorDe({ claude: [textoClaude('Pronto, Bruno! A de domingo está cancelada. ✅'), textoClaude('Ainda não cancelei a de domingo: posso cancelar agora?')] })
  const r = await conversar(db, SALAO, '5513999991234', 'pode cancelar o de domingo', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(p.pedidos.length, 2)
  const segunda = p.pedidos[1].corpo.messages as Array<{ role: string; content: unknown }>
  assert.equal(segunda[segunda.length - 2].role, 'assistant')
  assert.match(JSON.stringify(segunda[segunda.length - 1]), /conferência do sistema.*cancelou o horário/)
  assert.equal(r.resposta, 'Ainda não cancelei a de domingo: posso cancelar agora?')
})

await caso('a conferência é uma vez só: se insistir, a resposta sai como veio (sem laço)', async () => {
  const db = bancoDe(ctxDe({ proximos: DOIS }))
  const p = provedorDe({ claude: [textoClaude('Seu horário foi cancelado.'), textoClaude('Seu horário foi cancelado antes, pela equipe.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'meu horário foi cancelado?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(p.pedidos.length, 2); assert.equal(r.resposta, 'Seu horário foi cancelado antes, pela equipe.')
})

await caso('negrito do WhatsApp: dois asteriscos viram um; título de markdown sai', async () => {
  const db = bancoDe(ctxDe())
  const p = provedorDe({ claude: [textoClaude('## Pronto\nSua progressiva é **hoje, às 13:00**.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'que horas é?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, 'Pronto\nSua progressiva é *hoje, às 13:00*.')
})

await caso('as regras fixas: só diz que fez com ok, usa o ref, negrito com um asterisco e horários com •', () => {
  const t = textoNucleo({ orientacao: '' })
  assert.match(t, /Só diga que marcou, cancelou ou remarcou depois que a ferramenta devolveu ok/)
  assert.match(t, /ref do horário/); assert.match(t, /• 13:00/)
  assert.match(t, /Você fala em nome do salão/); assert.match(t, /o salão ainda precisa confirmar a troca/)
})

// ---- 5.81 (389): o que a leitura de 60 conversas reais mudou. Todos os textos abaixo são fictícios. ----
const Z = { marcou: 0, remarcou: 0, cancelou: 0, chamou: 0, encerrou: 0, cadastrou: 0, calou: 0 }
const haMin = (m: number) => new Date(Date.now() - m * 60_000).toISOString()

await caso('reação, risada e agradecimento não são pergunta; "sim" e "confirmado" são resposta', () => {
  for (const x of ['❤', '😂😂', '🙏🏻', 'kkkk', 'KKKKKKKK', 'Kkk', 'rsrs', 'hahaha', '...', '😍']) assert.equal(tipoDeMensagem(x), 'reacao', x)
  for (const x of ['sim', 'Sim!', 'ok', 'Tá bom', 'pode ser', 'Confirmar', 'confirmado 🥰', '👍', 'não', 'Isso']) assert.equal(tipoDeMensagem(x), 'resposta', x)
  for (const x of ['Obrigada', 'obg', 'Amém 🙏', 'Verdade', 'Até', 'bjs', 'Amei', 'Nossa']) assert.equal(tipoDeMensagem(x), 'social', x)
  for (const x of ['oi', 'Bom dia', 'tem horário amanhã?', 'quanto é a escova', 'kkkk tem horário hoje?', 'não vou conseguir ir']) assert.equal(tipoDeMensagem(x), 'normal', x)
})

await caso('educada sempre: coração, "amém" e "obrigada" recebem resposta (a primeira vez, e depois de uma fala nossa de verdade)', () => {
  assert.equal(deveCalar('❤', [{ quem: 'cliente', texto: '❤' }]), false)
  assert.equal(deveCalar('Amém 🙏', []), false)
  assert.equal(deveCalar('kkkk', [{ quem: 'mimo', texto: 'Posso te ajudar com algum serviço ou horário?', quando: haMin(1) }, { quem: 'cliente', texto: 'kkkk', quando: haMin(0) }]), false)
  const marcou = 'Pronto, Ana! Sua escova com a Carla está marcada para sábado (21/11) às 10:00. O salão ainda vai confirmar e você recebe a resposta por aqui.'
  assert.equal(deveCalar('Obrigada', [{ quem: 'mimo', texto: marcou, quando: haMin(1) }, { quem: 'cliente', texto: 'Obrigada', quando: haMin(0) }]), false)
  assert.equal(deveCalar('😍', [{ quem: 'mimo', texto: marcou, quando: haMin(1) }, { quem: 'cliente', texto: '😍', quando: haMin(0) }]), false)
})

await caso('só a tréplica é segurada: depois de uma gentileza nossa, outro emoji não puxa conversa', () => {
  for (const nossa of ['De nada! 😊', 'Amém! 🙏', 'Obrigada pelo carinho!', 'Combinado! Quando quiser, é só me chamar por aqui.', 'Até logo, tenha um ótimo dia!']) {
    assert.equal(ehCortesia(nossa), true, nossa)
    for (const dela of ['❤', '👍😘', 'kkk', 'Amém', 'tá bom', 'Obrigada']) {
      assert.equal(deveCalar(dela, [{ quem: 'mimo', texto: nossa, quando: haMin(1) }, { quem: 'cliente', texto: dela, quando: haMin(0) }]), true, `${nossa} → ${dela}`)
    }
  }
  assert.equal(ehCortesia('Tudo bem! Quer ver os horários de amanhã?'), false)
  // no dia seguinte é outra conversa: ela volta a responder com educação
  assert.equal(deveCalar('❤', [{ quem: 'mimo', texto: 'De nada! 😊', quando: haMin(60 * 20) }, { quem: 'cliente', texto: '❤', quando: haMin(0) }]), false)
})

await caso('"sim", "ok" e "confirmar" a uma pergunta ou a um aviso nosso sempre passam', () => {
  const pergunta = { quem: 'mimo', texto: 'Posso marcar? Responda sim para confirmar.', quando: haMin(2) }
  assert.equal(deveCalar('sim', [pergunta, { quem: 'cliente', texto: 'sim', quando: haMin(0) }]), false)
  assert.equal(deveCalar('👍', [pergunta, { quem: 'cliente', texto: '👍', quando: haMin(0) }]), false)
  assert.equal(deveCalar('Confirmar', [{ quem: 'mimo', texto: 'Oi! Seu horário está marcado: Escova, 18/12 às 19:00.', quando: haMin(3) }, { quem: 'cliente', texto: 'Confirmar', quando: haMin(0) }]), false)
  assert.equal(deveCalar('pode ser', [{ quem: 'mimo', texto: 'Tenho 10:00, 11:30 e 15:00 com a Carla. Os três são de 45 minutos e o valor é R$ 60 cada um deles.', quando: haMin(2) }, { quem: 'cliente', texto: 'pode ser', quando: haMin(0) }]), false)
  // fala nossa curta e sem "?" que era uma oferta: o "pode ser" e o "ok" dela não se perdem
  for (const dela of ['pode ser', 'ok', 'sim', '👍']) assert.equal(deveCalar(dela, [{ quem: 'mimo', texto: 'Tenho 10:00, 11:30 e 15:00 com a Carla.', quando: haMin(2) }, { quem: 'cliente', texto: dela, quando: haMin(0) }]), false, dela)
})

await caso('rajada: se uma das mensagens pede algo, ela responde; saudação nunca é silenciada', () => {
  const gentil = { quem: 'mimo', texto: 'De nada! 😊', quando: haMin(2) }
  assert.equal(deveCalar('kkk', [gentil, { quem: 'cliente', texto: 'tem horário hoje?', quando: haMin(1) }, { quem: 'cliente', texto: 'kkk', quando: haMin(0) }]), false)
  assert.equal(deveCalar('oi', [gentil, { quem: 'cliente', texto: 'oi', quando: haMin(0) }]), false)
  assert.equal(deveCalar('Bom dia', []), false)
})

await caso('a tréplica segurada não chama modelo; no teste da dona aparece a nota', async () => {
  const hist = [{ quem: 'mimo' as const, texto: 'De nada! 😊', quando: haMin(1) }, { quem: 'cliente' as const, texto: '❤', quando: haMin(0) }]
  const p = provedorDe({ claude: [textoClaude('❤️')] })
  const r = await conversar(bancoDe(ctxDe({ historico: hist })), SALAO, '5513999991234', '❤', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, null); assert.equal(r.motivo, 'sem_assunto'); assert.equal(p.pedidos.length, 0); assert.equal(r.provedor, null)
  const e = await conversar(bancoDe(ctxDe({ ensaio: true })), SALAO, 'ensaio', 'kkkk', { ambiente: AMBOS, fetcher: p.fetcher, rascunho: {}, historico: [{ quem: 'mimo', texto: 'Amém! 🙏' }] })
  assert.equal(e.resposta, NOTA_DO_SILENCIO); assert.equal(p.pedidos.length, 0)
  // o primeiro coração, sem fala nossa antes: o modelo responde com educação
  const p2 = provedorDe({ claude: [textoClaude('❤️ Obrigada pelo carinho!')] })
  const r2 = await conversar(bancoDe(ctxDe({ historico: [{ quem: 'cliente', texto: '❤' }] })), SALAO, '5513999991234', '❤', { ambiente: AMBOS, fetcher: p2.fetcher })
  assert.equal(r2.resposta, '❤️ Obrigada pelo carinho!'); assert.equal(p2.pedidos.length, 1)
})

await caso('conversa pessoal: silencia no banco e ainda se despede com educação, em uma frase', async () => {
  const db = bancoDe(ctxDe({ cliente: null, historico: [{ quem: 'cliente', texto: 'amor, já fiz a janta, que horas você vem?' }] }))
  const p = provedorDe({ claude: [ferramentaClaude('ficar_quieta', { motivo: 'conversa_pessoal' }), textoClaude('Oi! Aqui é a Bia, assistente virtual do Studio Rosa. Acho que essa mensagem não era para mim, então deixo para a equipe responder.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'amor, já fiz a janta, que horas você vem?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.match(String(r.resposta), /deixo para a equipe responder/); assert.equal(r.motivo, undefined); assert.equal(r.acoes.calou, 1); assert.equal(p.pedidos.length, 2)
  assert.deepEqual(db.chamadas.find((x) => x.nome === 'bot_silenciar')?.args, { salao: SALAO, tel: '5513999991234', motivo: 'conversa_pessoal' })
  // a segunda rodada leva a orientação da despedida: uma frase, sem comentar o que a pessoa escreveu
  assert.match(JSON.stringify(p.pedidos[1].corpo.messages), /Você vai deixar esta conversa para quem atende/)
  assert.match(JSON.stringify(p.pedidos[1].corpo.messages), /Não comente o que a pessoa escreveu/)
})

await caso('conversa pessoal e o modelo caiu antes de se despedir: sai a despedida pronta, educada', async () => {
  const db = bancoDe(ctxDe({ cliente: null, historico: [{ quem: 'cliente', texto: 'vizinha, me empresta uma xícara de açúcar?' }] }))
  const p = provedorDe({ claude: [ferramentaClaude('ficar_quieta', { motivo: 'conversa_pessoal' }), { status: 500, corpo: { error: { message: 'caiu' } } }, { status: 500, corpo: { error: { message: 'caiu' } } }] })
  const r = await conversar(db, SALAO, '5513999991234', 'vizinha, me empresta uma xícara de açúcar?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, despedidaPessoal({ salao: ctxDe().salao }))
  assert.match(String(r.resposta), /assistente virtual do Studio Rosa/); assert.match(String(r.resposta), /deixo para a equipe responder/)
})

await caso('mensagem automática de outra empresa, corrente ou propaganda: nada sai', async () => {
  const db = bancoDe(ctxDe({ cliente: null, historico: [{ quem: 'cliente', texto: 'Olá! No momento estou fora do horário de atendimento. Retorno em breve.' }] }))
  const p = provedorDe({ claude: [ferramentaClaude('ficar_quieta', { motivo: 'mensagem_automatica' }), textoClaude('NÃO DEVIA SAIR')] })
  const r = await conversar(db, SALAO, '5513999991234', 'Olá! No momento estou fora do horário de atendimento. Retorno em breve.', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(r.resposta, null); assert.equal(r.motivo, 'quieta'); assert.equal(r.acoes.calou, 1); assert.equal(p.pedidos.length, 1)
  assert.equal(registroDaConversa(SALAO, '5513999991234', r).respondeu_, false); assert.deepEqual(r.depois, [])
})

await caso('ficar_quieta existe, com os três motivos, e encerrar_conversa aponta para ela', () => {
  const f = FERRAMENTAS.find((x) => x.nome === 'ficar_quieta')!
  assert.deepEqual(((f.parametros as { properties: { motivo: { enum: string[] } } }).properties.motivo.enum), ['conversa_pessoal', 'mensagem_automatica', 'nao_e_cliente'])
  assert.match(f.descricao, /Na dúvida entre cliente e conversa pessoal, trate como cliente/)
  assert.match(f.descricao, /UMA frase educada de despedida/); assert.match(f.descricao, /mensagem_automatica: nada é enviado/)
  assert.match(FERRAMENTAS.find((x) => x.nome === 'encerrar_conversa')!.descricao, /é ficar_quieta/)
})

await caso('falou de serviço ou horário: é assunto do salão (desfaz o silêncio que ela mesma pôs)', () => {
  for (const x of ['tem horário amanhã?', 'Quanto custa a manicure', 'quero agendar', 'vocês atendem sábado?', 'qual o valor', 'preciso desmarcar', 'me passa o endereço']) assert.equal(temAssuntoDoSalao(x), true, x)
  for (const x of ['oi amor', 'kkkk', 'já fiz a janta', 'bom dia prima', 'passa o pix']) assert.equal(temAssuntoDoSalao(x), false, x)
})

await caso('apresenta-se uma vez por conversa: já falou hoje, não se apresenta de novo (nem repete a saudação do salão)', () => {
  const novo = textoSalao(ctxDe({ assistente: { nome: 'Bia', saudacao: 'Bem-vinda ao Studio!' } }))
  assert.match(novo, /Na primeira mensagem da conversa, apresente-se/); assert.match(novo, /Bem-vinda ao Studio!/)
  const velho = textoSalao(ctxDe({ ja_falou: true, assistente: { nome: 'Bia', saudacao: 'Bem-vinda ao Studio!' } }))
  assert.match(velho, /JÁ se apresentou nesta conversa/); assert.doesNotMatch(velho, /apresente-se \(ex/); assert.doesNotMatch(velho, /Bem-vinda ao Studio!/)
  assert.match(textoSalao(ctxDe({ ja_falou: true, numero_proprio: false })), /Você JÁ disse isso nesta conversa/)
})

await caso('horário marcado pelo salão para quem não tem conta: ela vê, pode cancelar, e a troca é com a equipe', () => {
  const t = textoSalao(ctxDe({ cliente: null, convidada: { nome: 'Marina Teste' }, proximos: [{ appointment_id: 'ap-9', servico: 'Escova', profissional: 'Carla', dia_semana: 'sexta-feira', dia: '2026-11-20', hora: '19:00', status: 'confirmado', pelo_salao: true }] }))
  assert.match(t, /o salão já marcou horário para este telefone \(no nome de Marina Teste\)/)
  assert.match(t, /ref 1: Escova com Carla em sexta-feira 2026-11-20 às 19:00 \(confirmado; marcado pelo salão\)/)
  assert.match(t, /Trocar o dia ou a hora de um horário marcado pelo salão é com a equipe/)
  assert.match(t, /Para marcar um horário NOVO:/); assert.doesNotMatch(t, /ainda NÃO tem cadastro/)
  // sem horário nenhum, o texto de quem não tem cadastro segue igual
  assert.match(textoSalao(ctxDe({ cliente: null })), /Quem escreve ainda NÃO tem cadastro na MIMO/)
})

await caso('cancelar o horário marcado pelo salão: o banco recebe o telefone; remarcar esse horário chama a equipe', async () => {
  const prox = [{ appointment_id: '11111111-1111-4111-8111-111111111111', servico: 'Escova', profissional: 'Carla', dia_semana: 'sexta-feira', dia: '2026-11-20', hora: '19:00', status: 'confirmado', pelo_salao: true }]
  const db = bancoDe(ctxDe({ cliente: null, convidada: { nome: 'Marina Teste' }, proximos: prox, historico: [{ quem: 'cliente', texto: 'não vou conseguir ir, pode cancelar' }] }), { bot_cancelar: { ok: true, dia: '20/11', hora: '19:00' } })
  const p = provedorDe({ claude: [ferramentaClaude('cancelar', { appointment_id: '1', cliente_confirmou: true }), textoClaude('Pronto, cancelei a escova de sexta às 19:00.')] })
  const r = await conversar(db, SALAO, '5513999991234', 'não vou conseguir ir, pode cancelar', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.deepEqual(db.chamadas.find((x) => x.nome === 'bot_cancelar')?.args, { salao: SALAO, cliente: null, appt: prox[0].appointment_id, tel: '5513999991234' })
  assert.equal(r.acoes.cancelou, 1); assert.equal(r.resposta, 'Pronto, cancelei a escova de sexta às 19:00.')
  const db2 = bancoDe(ctxDe({ cliente: null, proximos: prox, historico: [{ quem: 'cliente', texto: 'dá pra passar para sábado às 10?' }] }))
  const p2 = provedorDe({ claude: [ferramentaClaude('remarcar', { appointment_id: '1', dia: '2026-11-21', hora: '10:00', cliente_confirmou: true }), textoClaude('Essa troca é com a equipe: já chamo alguém.')] })
  await conversar(db2, SALAO, '5513999991234', 'dá pra passar para sábado às 10?', { ambiente: AMBOS, fetcher: p2.fetcher })
  assert.equal(db2.chamadas.some((x) => x.nome === 'bot_remarcar'), false)
  assert.match(JSON.stringify(p2.pedidos[1].corpo.messages), /a troca é com a equipe/)
})

await caso('a conferência não confunde negação com afirmação ("ainda não marquei nada")', () => {
  for (const x of ['Combinado! Ainda não marquei nada, fico no aguardo.', 'Não cancelei seu horário, ele continua na agenda.', 'Seu horário não foi cancelado.', 'Fique tranquila, nada foi marcado ainda: não agendei.', 'Ainda não foi marcado, falta o seu sim.']) {
    assert.equal(afirmouSemFazer(x, Z), null, x)
  }
  assert.match(String(afirmouSemFazer('Pronto, marquei para sábado!', Z)), /marcou o horário/)
  assert.match(String(afirmouSemFazer('Não se preocupe. Seu horário foi cancelado.', Z)), /cancelou o horário/)
  assert.equal(afirmouSemFazer('Verifiquei e o horário das 09:00 está livre.', Z), null)
})

await caso('a conferência conhece o que foi feito antes: agradecer um cancelamento de minutos atrás não vira "não foi feito"', async () => {
  assert.equal(afirmouSemFazer('De nada! Seu horário foi cancelado, qualquer coisa é só chamar.', Z, { cancelou: 1 }), null)
  assert.match(String(afirmouSemFazer('De nada! Seu horário foi cancelado.', Z, { marcou: 1, cancelou: 0 })), /cancelou o horário/)
  const db = bancoDe(ctxDe({ feitos: { marcou: 1, cancelou: 1, remarcou: 0 }, historico: [{ quem: 'mimo', texto: 'Pronto, a escova de hoje às 18:00 foi cancelada.' }, { quem: 'cliente', texto: 'ah que bom, e amanhã tem vaga?' }] }))
  const p = provedorDe({ claude: [textoClaude('O de hoje foi cancelado, sim. Para amanhã, qual serviço?'), textoClaude('NÃO DEVIA PEDIR CONFERÊNCIA')] })
  const r = await conversar(db, SALAO, '5513999991234', 'ah que bom, e amanhã tem vaga?', { ambiente: AMBOS, fetcher: p.fetcher })
  assert.equal(p.pedidos.length, 1); assert.equal(r.resposta, 'O de hoje foi cancelado, sim. Para amanhã, qual serviço?')
})

await caso('as regras novas estão no texto fixo: não nega serviço, não repete pergunta, não chama de "amiga", confirma aviso', () => {
  const t = textoNucleo({ orientacao: '' })
  assert.match(t, /nunca diga que o salão não faz nem que "não temos"/)
  assert.match(t, /Nunca faça a mesma pergunta duas vezes/)
  assert.match(t, /ofereça marcar a de menor preço/)
  assert.match(t, /amiga, amor, linda, querida, miga, nega, gata e flor são jeito de falar, não nome/)
  assert.match(t, /Quando ela responde a um aviso do salão/)
  assert.match(t, /Pergunta de confirmação é sempre de sim ou não/)
  assert.match(t, /isso confirma o cancelamento, não o desmente/)
  assert.match(t, /Educação sempre\. Emoji, risada, bênção \("amém"\), elogio, agradecimento ou despedida: responda com gentileza, em UMA frase curta/)
  assert.match(t, /não ofereça serviço e não faça pergunta/)
  assert.match(t, /use ficar_quieta com motivo conversa_pessoal e despeça-se com educação em uma frase/)
  assert.match(t, /em outro serviço, não fale de cabelo/); assert.doesNotMatch(t, /depende do tipo, do tamanho e do volume do cabelo e é confirmado/)
})

console.log(`\n${ok} casos ok`)
