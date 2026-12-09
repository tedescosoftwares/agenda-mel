// Bancada isolada: sem IA e sem dados reais.
// deno test --no-check scripts/guardas-forcar-regressao.ts
import { aplicarGuardasComerciais, TEXTO_PEDIR_HUMANO, type Perfil, type MensagemComercial } from '../supabase/functions/_shared/copiloto_inteligencia.ts'

const igual = (a: unknown, b: unknown, o: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${o}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`) }
const perfil = (texto: string) => ({ texto, viabilidade: 'disponivel', acao_comercial: 'responder', intencao_compra: 'nao_confirmada', proximo_passo: '', estrategia: '', status: 'manter' } as unknown as Perfil)
const AUTO = 'Olá! Obrigada pelo contato. Para agilizar seu atendimento, me envie: seu nome, procedimento desejado, dia e horário de preferência.'
const m = (id: number, de: string, texto: string) => ({ id: String(id), de, texto } as unknown as MensagemComercial)

Deno.test('robô respondeu duas vezes: a regra é esperar e o rascunho fica vazio', () => {
  const p = aplicarGuardasComerciais(perfil('qualquer coisa'), [m(1, 'equipe', 'Oi'), m(2, 'cliente', AUTO), m(3, 'equipe', 'Queria falar com a responsável'), m(4, 'cliente', AUTO)])
  igual([p.texto, p.viabilidade, p.acao_comercial], ['', 'aguardar', 'aguardar'], 'espera')
})

Deno.test('"Escrever mesmo assim" no robô repetido: mantém o texto da IA; sem texto, pede a responsável', () => {
  const conversa = [m(1, 'equipe', 'Oi'), m(2, 'cliente', AUTO), m(3, 'cliente', AUTO)]
  const a = aplicarGuardasComerciais(perfil('Oi! Consegue me passar o contato de quem cuida da agenda?'), conversa, false, true)
  igual([a.texto, a.viabilidade], ['Oi! Consegue me passar o contato de quem cuida da agenda?', 'disponivel'], 'texto da IA')
  igual(aplicarGuardasComerciais(perfil(''), conversa, false, true).texto, TEXTO_PEDIR_HUMANO, 'texto padrão')
})

Deno.test('"Escrever mesmo assim" quando a última mensagem é nossa: a retomada passa', () => {
  const conversa = [m(1, 'equipe', 'Oi'), m(2, 'cliente', 'me explica melhor'), m(3, 'equipe', 'Claro! ...')]
  igual(aplicarGuardasComerciais(perfil('Oi! Conseguiu ver a mensagem?'), conversa).texto, '', 'sem forçar, espera')
  igual(aplicarGuardasComerciais(perfil('Oi! Conseguiu ver a mensagem?'), conversa, false, true).texto, 'Oi! Conseguiu ver a mensagem?', 'forçando, escreve')
})

Deno.test('forçar não passa por cima de bloqueio nem de pedido de não contato', () => {
  igual(aplicarGuardasComerciais(perfil('Oi de novo'), [m(1, 'equipe', 'Oi'), m(2, 'equipe', 'Tudo bem?')], true, true).texto, '', 'bloqueado')
  const p = aplicarGuardasComerciais({ ...perfil('Só mais uma coisa'), intencao_compra: 'recusou' } as unknown as Perfil, [m(1, 'equipe', 'Oi'), m(2, 'cliente', 'não quero contato, não me mande mais mensagem')], false, true)
  igual(p.texto, '', 'não contato')
})
