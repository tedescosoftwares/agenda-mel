// deno test scripts/implantacao-cadastro-conversa-regressao.ts — sem chamadas externas, com dados fictícios.
// Refaz os trechos de uma conversa real de implantação (08/12) em que a Clara, na etapa de cadastro:
//   1. recebeu o nome do salão, respondeu "anotei, confirmo em seguida" e parou, três vezes
//   2. disse "não preciso de mais nada" com o cadastro no meio, quando a dona avisou que estava sem tempo
//   3. respondeu "assim que o sistema liberar o próximo passo" a um "Continuar"
//   4. trocou o endereço do CEP por um texto solto quando a dona só corrigiu o número
import { atenderOnboarding, type Config, type Dados, type Deps } from '../supabase/functions/_shared/guia_onboarding.ts'

function tem(texto: string, trecho: string) { if (!texto.includes(trecho)) throw Error(`faltou "${trecho}" em: ${texto}`) }
function naoTem(texto: string, trecho: string) { if (texto.includes(trecho)) throw Error(`não devia ter "${trecho}" em: ${texto}`) }
function eq(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(JSON.stringify({ a, b })) }

const TEL = '5513999990000'
const cep = { logradouro: 'Rua das Acácias', bairro: 'Centro', cidade: 'Itanhaém', uf: 'SP', cep: '11740000' }
// uma ficha já aberta pela Clara, no passo pedido
function mundo(dados: Dados, ia: (texto: string) => Record<string, unknown> | null) {
  const conversa = { id: 1, telefone: TEL, origem: 'dona', estado: 'coletando', dados: { implantacao_v1: true, tipo: 'salao', cpf: '52998224725', sem_cnpj: true, perguntado: ['documento', 'cpf'], ...dados } as Dados, mensagens: [{ q: 'mel', t: 'Qual é o nome do negócio, do jeito que as clientes conhecem?', em: '2026-12-08T00:00:00Z' }] as { q: string; t: string; em: string }[] }
  let chamadas = 0
  const deps = {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      if (nome === 'guia_onboarding_contexto') return { data: { config: { ligado: true, provedor: 'claude', modelo: 'teste', gatilhos: [] } as unknown as Config, mel: null, conversa: structuredClone(conversa) }, error: null }
      if (nome === 'guia_onboarding_conversa_salvar') { conversa.dados = structuredClone(args.dados_) as Dados; conversa.estado = String(args.estado_); conversa.mensagens.push(...(args.novas_ as typeof conversa.mensagens)); return { data: 1, error: null } }
      return { data: {}, error: null }
    },
    ia: async (a: { mensagens: { content: string }[] }) => { chamadas++; const l = ia(a.mensagens.at(-1)?.content ?? ''); return l ? { leitura: l } : { leitura: null, erro: 'Timeout' } },
    enviar: async () => ({ ok: true }),
    consultarCnpj: async () => ({ ok: false, motivo: 'indisponivel' }), consultarCep: async () => ({ ok: false, motivo: 'indisponivel' }), consultarRua: async () => ({ ok: false, motivo: 'indisponivel' }),
  } as unknown as Deps
  const falar = async (texto: string) => { const r = await atenderOnboarding(deps, { telefone: TEL, texto }, { comercial: true }); return (r.bolhas?.length ? r.bolhas : [r.responder ?? '']).join('\n') }
  return { falar, deps, dados: () => conversa.dados, chamadas: () => chamadas }
}
const leitura = (acao: string, fala: string, x: Record<string, unknown> = {}) => ({ resposta: fala, servicos: JSON.stringify({ acao, atual: '', campos: {}, operacao: '', ...x }) })
const noNome: Dados = { passo: 'nome', endereco: { ...cep, numero: '10' }, perguntado: ['documento', 'cpf', 'nome'] }

Deno.test('1. a IA acha o nome mas classifica como conversa: o nome vale e a Clara pede a confirmação', async () => {
  const m = mundo(noNome, () => leitura('conversar', 'Que nome lindo! Anotei aqui pra confirmar com você em seguida.', { campos: { nome: 'Studio Azul' } }))
  const r = await m.falar('Studio Azul')
  tem(r, 'Studio Azul'); tem(r, 'Está certo?'); naoTem(r, 'confirmar com você em seguida'); eq(m.dados().confirmando, { campo: 'nome', valor: 'Studio Azul' })
})

Deno.test('1b. repetir o valor que está sendo confirmado é confirmar, e a conversa segue para a próxima pergunta', async () => {
  const m = mundo({ ...noNome, confirmando: { campo: 'nome', valor: 'Studio Azul' } }, () => leitura('conversar', 'Perfeito! Anotei do jeitinho que você escreveu.', { campos: { nome: 'studio azul' } }))
  const r = await m.falar('Isso mesmo studio azul')
  eq(m.dados().nome, 'Studio Azul'); eq(m.dados().confirmando ?? null, null); tem(r, 'responsável')
})

Deno.test('1c. fala livre sem pergunta nunca fica sozinha: a pergunta pendente vai junto', async () => {
  const m = mundo(noNome, () => leitura('conversar', 'Pode ser o nome do salão ou o seu nome profissional.'))
  const r = await m.falar('pode ser qualquer um')
  tem(r, 'Pode ser o nome do salão'); tem(r, 'Qual é o nome do negócio')
})

Deno.test('2. "sem tempo": diz o que ainda falta e como retomar, em vez de "não preciso de mais nada"', async () => {
  const m = mundo(noNome, () => leitura('conversar', 'Por enquanto não preciso de mais nada além do que você já me passou.'))
  const r = await m.falar('Precisa mais de algo pq tô sem tempo')
  naoTem(r, 'não preciso de mais nada'); tem(r, 'Ainda falta'); tem(r, 'o nome do negócio'); tem(r, 'serviços, equipe e horários'); tem(r, '*continuar*')
})

Deno.test('3. "Continuar" retoma a pergunta pendente sem chamar a IA', async () => {
  for (const fala of ['Continuar', 'continuar', 'voltei', 'vamos continuar']) {
    const m = mundo(noNome, () => { throw Error('não devia chamar a IA para: ' + fala) })
    const r = await m.falar(fala)
    tem(r, 'Qual é o nome do negócio'); naoTem(r, 'sistema liberar'); eq(m.chamadas(), 0)
  }
  const c = mundo({ ...noNome, confirmando: { campo: 'nome', valor: 'Studio Azul' } }, () => { throw Error('não devia chamar a IA') })
  tem(await c.falar('Continuar'), 'Studio Azul')
})

Deno.test('4. a rua do CEP com outro número corrige só o número; bairro, cidade e CEP ficam', async () => {
  const m = mundo({ passo: 'endereco', endereco_cep: cep, endereco: { ...cep, numero: '159', complemento: '151' }, confirmando_endereco_ok: true }, () => leitura('responder', '', { atual: 'Rua das acacias 151' }))
  const r = await m.falar('Rua das acacias 151')
  eq(m.dados().endereco, { ...cep, numero: '151' }); tem(r, 'Centro'); tem(r, '151'); naoTem(r, '159')
})

Deno.test('5. "Aim" no lugar de "sim" confirma o endereço sem chamar a IA', async () => {
  const m = mundo({ passo: 'endereco', endereco_cep: cep, endereco: { ...cep, numero: '151' }, confirmando_endereco_ok: true }, () => { throw Error('não devia chamar a IA') })
  const r = await m.falar('Aim')
  eq(m.dados().confirmando_endereco_ok ?? false, false); tem(r, 'nome'); eq(m.chamadas(), 0)
})

// 5.25: mensagens cruzadas. A dona escreveu antes de a pergunta chegar; a resposta não vale para essa pergunta.
Deno.test('6. "sim" que cruzou com a pergunta não confirma nada: a Clara avisa e refaz a pergunta, sem chamar a IA', async () => {
  const m = mundo({ ...noNome, confirmando: { campo: 'nome', valor: 'Studio Azul' } }, () => leitura('confirmar', ''))
  const falarCruzado = async (texto: string) => { const r = await atenderOnboarding((m as unknown as { deps: Deps }).deps, { telefone: TEL, texto }, { comercial: true, cruzou: 'tudo' }); return (r.bolhas?.length ? r.bolhas : [r.responder ?? '']).join('\n') }
  for (const fala of ['Sim', 'Tá ótimo', 'ok', 'não']) {
    const r = await falarCruzado(fala)
    tem(r, 'se cruzaram'); tem(r, 'Studio Azul'); tem(r, 'Está certo?')
    eq(m.dados().confirmando, { campo: 'nome', valor: 'Studio Azul' }); eq(m.dados().nome ?? null, null)
  }
  eq(m.chamadas(), 0)
})

Deno.test('6b. o mesmo "sim", quando não cruzou, confirma normalmente', async () => {
  const m = mundo({ ...noNome, confirmando: { campo: 'nome', valor: 'Studio Azul' } }, () => leitura('confirmar', ''))
  const r = await m.falar('Sim')
  eq(m.dados().nome, 'Studio Azul'); naoTem(r, 'se cruzaram')
})

Deno.test('6c. dado de verdade que cruzou (o nome do salão) continua valendo', async () => {
  const m = mundo(noNome, () => leitura('responder', '', { atual: 'Studio Azul', campos: { nome: 'Studio Azul' } }))
  const r = await atenderOnboarding((m as unknown as { deps: Deps }).deps, { telefone: TEL, texto: 'Studio Azul' }, { comercial: true, cruzou: 'tudo' })
  tem(r.responder ?? '', 'Studio Azul'); eq(m.dados().confirmando, { campo: 'nome', valor: 'Studio Azul' })
})
