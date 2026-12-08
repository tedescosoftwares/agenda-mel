// deno test scripts/implantacao-conversa-regressao.ts — sem chamadas externas.
// Refaz os trechos de uma conversa real de implantação (07/12) em que a Clara travou ou errou:
//   1. "link de acesso" / "receber meu link" não eram entendidos e o resumo se repetia sem fim
//   2. a pergunta "você também atende?" foi feita três vezes ("sim isso" não valia; a 2ª redação não era reconhecida)
//   3. a foto da tabela foi lida e a resposta sobre ela, descartada
//   4. a pergunta sobre o link de agendamento recebeu o resumo de novo
//   5. o intervalo de almoço virou "começa às 12:45" e depois sumiu
import { atenderOperacaoV1, mesclarOperacaoV1, resumoOperacaoV1, type OperacaoV1 } from '../supabase/functions/_shared/implantacao_v1.ts'
import type { Config, Dados, Deps, LeituraOnb } from '../supabase/functions/_shared/guia_onboarding.ts'

function eq(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(JSON.stringify({ a, b })) }
function tem(texto: string, trecho: string) { if (!texto.includes(trecho)) throw Error(`faltou "${trecho}" em: ${texto}`) }
function naoTem(texto: string, trecho: string) { if (texto.includes(trecho)) throw Error(`não devia ter "${trecho}" em: ${texto}`) }

const cfg = { provedor: 'claude', modelo: 'teste' } as Config
const semana = (ini = '08:00', fim = '22:00') => [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, open: weekday !== 0, start_time: ini, end_time: fim }))
const delta = (x: Record<string, unknown> = {}) => ({ servicos: [], equipe: [], quantidade: null, horarios: [], pausas: [], remover_pausas: false, pendencias: [], remover_servicos: [], remover_equipe: [], ...x })
const servico = (nome: string, preco: number | null = 40, duracao: number | null = 60) => ({ nome, preco, duracao, a_partir: null, catalogo_id: null, categoria_id: null, observacao: null })
// rascunho completo: nada pendente
const pronto = (): OperacaoV1 => ({ servicos: [servico('Corte feminino'), servico('Escova')].map((s) => ({ ...s, a_partir: false })), equipe: [{ nome: 'Maria Souza', telefone: '13991112233', servicos: ['Corte feminino', 'Escova'], herda: true, horarios: [] }], quantidade: 1, horarios: semana(), pendencias: [], pausas: [] })
// IA de mentira: conta as chamadas e devolve o que o teste mandar
function fabrica(resposta: () => Partial<LeituraOnb> | null) {
  let chamadas = 0
  const deps = { rpc: async () => ({ data: [], error: null }), ia: async () => { chamadas++; const l = resposta(); return l ? { leitura: l as LeituraOnb } : { leitura: null, erro: 'Timeout' } } } as unknown as Deps
  return { deps, chamadas: () => chamadas }
}
const PERGUNTA = 'Prefere conferir os detalhes ou receber seu link de acesso?'

Deno.test('1. as palavras da própria pergunta liberam o acesso, sem chamar a IA', async () => {
  for (const fala of ['link de acesso', 'receber meu link', 'Link de acesso!', 'quero receber o link de acesso por favor', 'pode mandar o link', 'manda meu link', 'link', 'pode finalizar']) {
    const d: Dados = { implantacao_v1: true, responsavel_nome: 'Maria Souza', dona_atende: true, operacao_v1: pronto(), operacao_revisao: true, implantacao_operacao_pendentes: [] }
    const { deps, chamadas } = fabrica(() => { throw Error('não devia chamar a IA para: ' + fala) })
    const r = await atenderOperacaoV1(deps, cfg, d, fala, [{ role: 'assistant', content: resumoOperacaoV1(pronto()) + '\n\n' + PERGUNTA }])
    tem(r, 'Vou te passar o acesso'); eq(d.operacao_confirmada, true); eq(chamadas(), 0)
  }
})

Deno.test('1b. resposta que ninguém entende não repete o resumo: pergunta de forma direta', async () => {
  const o = pronto()
  const d: Dados = { implantacao_v1: true, responsavel_nome: 'Maria Souza', dona_atende: true, operacao_v1: o, operacao_revisao: true, implantacao_operacao_pendentes: [] }
  const { deps } = fabrica(() => ({ resposta: resumoOperacaoV1(o) + '\n\n' + PERGUNTA, servicos: JSON.stringify(delta()), passo_concluido: true }))
  const ultima = resumoOperacaoV1(o) + '\n\n' + PERGUNTA
  const r = await atenderOperacaoV1(deps, cfg, d, 'hmm sei la', [{ role: 'assistant', content: ultima }])
  naoTem(r, '📋 *Sua agenda, até aqui*'); tem(r, '*conferir*'); tem(r, '*link de acesso*')
})

Deno.test('1c. "conferir os detalhes" mostra os detalhes sem depender da IA', async () => {
  const d: Dados = { implantacao_v1: true, responsavel_nome: 'Maria Souza', dona_atende: true, operacao_v1: pronto(), operacao_revisao: true, implantacao_operacao_pendentes: [] }
  const { deps, chamadas } = fabrica(() => { throw Error('não devia chamar a IA') })
  const r = await atenderOperacaoV1(deps, cfg, d, 'conferir os detalhes', [])
  tem(r, 'Corte feminino'); tem(r, 'Está tudo certo ou quer ajustar alguma coisa?'); eq(chamadas(), 0)
})

Deno.test('2. "você também atende?": "sim isso" vale, e a segunda redação da pergunta também', async () => {
  const base = (): Dados => ({ implantacao_v1: true, responsavel_nome: 'Maria Souza', telefone_salao: '13991112233', operacao_v1: { ...pronto(), equipe: [] } })
  const p1 = 'Só para confirmar: você também realiza os atendimentos? Posso vincular a agenda à sua conta de responsável, Maria Souza? Responda sim ou não.'
  const p2 = 'Só para confirmar o acesso: é você mesma quem realiza os atendimentos ou é outra profissional? Responda sim se for você, ou não se for outra pessoa.'
  for (const [pergunta, fala] of [[p1, 'sim isso'], [p1, 'isso sou apenas eu'.replace('isso ', '')], [p2, 'sim'], [p2, 'sou eu mesma'], [p1, 'Sim!']]) {
    const d = base(); const { deps, chamadas } = fabrica(() => { throw Error('não devia chamar a IA') })
    const r = await atenderOperacaoV1(deps, cfg, d, fala, [{ role: 'assistant', content: pergunta }])
    eq(d.dona_atende, true); eq(chamadas(), 0); tem(r, 'ficarão no mesmo acesso'); tem(r, '2 serviços que você mandou já estão anotados')
  }
  const d = base(); const { deps } = fabrica(() => { throw Error('não devia chamar a IA') })
  await atenderOperacaoV1(deps, cfg, d, 'não, é outra pessoa'.replace('não, ', ''), [{ role: 'assistant', content: p1 }]); eq(d.dona_atende, false)
})

Deno.test('3. a foto da tabela é reconhecida antes da pergunta sobre quem atende', async () => {
  const d: Dados = { implantacao_v1: true, responsavel_nome: 'Maria Souza', implantacao_sugestoes: { profissionais: '1' } }
  const { deps } = fabrica(() => ({ resposta: 'Consegui ler sua tabela 💇', servicos: JSON.stringify(delta({ servicos: [servico('Corte feminino', 32.99, null), servico('Escova', 34.99, null), servico('Progressiva', 99.99, null)] })), passo_concluido: false }))
  const r = await atenderOperacaoV1(deps, cfg, d, '[Dados extraídos de imagem; confirmar com a cliente]\nCorte feminino 32,99\nEscova 34,99\nProgressiva 99,99', [])
  tem(r, 'Recebi a foto da sua tabela e anotei 3 serviços como rascunho'); tem(r, 'você também realiza os atendimentos?')
  eq(d.operacao_v1?.servicos.length, 3)
})

Deno.test('4. pergunta sobre o link de agendamento não é pedido de acesso nem devolve o resumo', async () => {
  const d: Dados = { implantacao_v1: true, responsavel_nome: 'Maria Souza', dona_atende: true, operacao_v1: pronto(), operacao_revisao: true, implantacao_operacao_pendentes: [] }
  const { deps, chamadas } = fabrica(() => { throw Error('não devia chamar a IA') })
  const r = await atenderOperacaoV1(deps, cfg, d, 'e quanto ao meu link de agendamento', [])
  tem(r, 'link de agendamento'); tem(r, 'próxima etapa'); naoTem(r, '📋 *Sua agenda, até aqui*'); eq(d.operacao_confirmada, undefined); eq(d.operacao_revisao, true); eq(chamadas(), 0)
})

Deno.test('5. intervalo de almoço fica guardado como intervalo; o dia continua das 8 às 22', () => {
  const pausas = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, start_time: '11:30', end_time: '12:45', profissional: null }))
  const o = mesclarOperacaoV1(pronto(), delta({ pausas }))
  eq(o.horarios.find((h) => h.weekday === 1), { weekday: 1, open: true, start_time: '08:00', end_time: '22:00' })
  eq(o.pausas?.length, 6)
  tem(resumoOperacaoV1(o), 'Intervalo sem atendimento · Seg, Ter, Qua, Qui, Sex, Sáb: 11:30 às 12:45')
  // uma mudança que não fala de intervalo preserva o que já estava; remover_pausas limpa
  eq(mesclarOperacaoV1(o, delta({ servicos: [servico('Hidratação')] })).pausas?.length, 6)
  eq(mesclarOperacaoV1(o, delta({ remover_pausas: true })).pausas?.length, 0)
  // intervalo inválido (fim antes do início, hora torta) é descartado
  eq(mesclarOperacaoV1(pronto(), delta({ pausas: [{ weekday: 1, start_time: '13:00', end_time: '12:00', profissional: null }, { weekday: 9, start_time: '11:30', end_time: '12:45', profissional: null }] })).pausas?.length, 0)
})
