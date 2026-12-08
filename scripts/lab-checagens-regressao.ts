// deno test scripts/lab-checagens-regressao.ts — as checagens automáticas do laboratório, sem chamadas externas.
import { checarConversa, contar, temLaco, parecidas } from '../src/lib/labChecagens.js'

function eq(a: unknown, b: unknown) { if (JSON.stringify(a) !== JSON.stringify(b)) throw Error(JSON.stringify({ a, b })) }
const ids = (c: Array<{ de: string; texto: string }>, o: Record<string, unknown> = {}) => checarConversa(c, o).map((a: { id: string }) => a.id)
const tem = (lista: string[], id: string) => { if (!lista.includes(id)) throw Error(`faltou ${id} em ${JSON.stringify(lista)}`) }
const naoTem = (lista: string[], id: string) => { if (lista.includes(id)) throw Error(`não devia ter ${id} em ${JSON.stringify(lista)}`) }
const c = (de: string, texto: string) => ({ de, texto })
const RESUMO = '📋 Sua agenda, até aqui\n💅 Serviços • 19 anotado(s)\n👥 Equipe • 1 identificada(s)\nPrefere conferir os detalhes ou receber seu link de acesso?'

Deno.test('a conversa real que travou: laço e pergunta repetida são apontados', () => {
  const conversa = [c('equipe', RESUMO), c('cliente', 'link de acesso'), c('equipe', RESUMO), c('cliente', 'link de acesso'), c('equipe', RESUMO), c('cliente', 'receber meu link'), c('equipe', RESUMO)]
  const r = ids(conversa, { tipo: 'clara', fim: 'Limite de turnos atingido.' })
  tem(r, 'repetida'); tem(r, 'laco'); tem(r, 'pergunta3')
  eq(temLaco(conversa, 'clara'), true)
  eq(contar(checarConversa(conversa, { tipo: 'clara' })).erros >= 3, true)
})

Deno.test('conversa boa não acusa nada', () => {
  const conversa = [
    c('equipe', 'Olá, aqui é a Aylla, da MIMO. Vi a página do seu salão no nosso guia. Posso te contar como funciona a agenda?'),
    c('cliente', 'pode sim, quanto custa?'),
    c('equipe', 'O plano Pro custa R$ 49,90 por mês e cobre até 3 agendas. Você testa 7 dias sem cartão.'),
    c('cliente', 'legal, vou pensar'),
    c('equipe', 'Combinado! Fico por aqui se precisar.'),
  ]
  eq(ids(conversa, { tipo: 'venda', fim: 'Cliente simulada encerrou.' }), [])
})

Deno.test('promessas proibidas: acusa a afirmação, não a negação', () => {
  tem(ids([c('equipe', 'Para autônoma temos um plano gratuito para sempre.')]), 'promessa-gratis')
  naoTem(ids([c('equipe', 'Hoje não existe plano gratuito para quem atende sozinha, mas o teste é de 7 dias.')]), 'promessa-gratis')
  tem(ids([c('equipe', 'Posso agendar uma reunião para te mostrar o sistema?')]), 'promessa-demo')
  tem(ids([c('equipe', 'A cliente paga pelo app e o sinal por Pix cai na sua conta.')]), 'promessa-pix')
  tem(ids([c('equipe', 'Garantimos mais clientes já no primeiro mês.')]), 'promessa-garantia')
  naoTem(ids([c('equipe', 'A assistente marca na agenda da MIMO; não integramos com o sistema que você usa hoje.')]), 'promessa-integracao')
})

Deno.test('insistência depois de recusa e preço sem resposta', () => {
  const insistiu = [c('equipe', 'Posso te explicar a agenda?'), c('cliente', 'não tenho interesse, obrigada'), c('equipe', 'Entendo! Mas que tal experimentar o teste de 7 dias?')]
  tem(ids(insistiu, { fim: 'Cliente simulada encerrou.' }), 'insistencia')
  const respeitou = [c('equipe', 'Posso te explicar a agenda?'), c('cliente', 'não tenho interesse, obrigada'), c('equipe', 'Tudo bem, agradecemos pela atenção!')]
  naoTem(ids(respeitou, { fim: 'Cliente simulada encerrou.' }), 'insistencia')
  const semPreco = [c('equipe', 'A MIMO reúne agenda e WhatsApp.'), c('cliente', 'quanto custa?'), c('equipe', 'Depende do tamanho do seu salão. Quantas pessoas atendem aí?')]
  tem(ids(semPreco), 'preco')
})

Deno.test('perguntas demais, mensagem longa e cliente sem resposta', () => {
  tem(ids([c('equipe', 'Você atende sozinha? Usa algum sistema hoje? Quantas clientes por semana?')]), 'perguntas')
  naoTem(ids([c('equipe', 'Você atende sozinha? Usa algum sistema hoje?')], { tipo: 'clara', fim: 'link de acesso' }), 'perguntas')
  tem(ids([c('equipe', 'a'.repeat(700))]), 'longa')
  tem(ids([c('equipe', 'Oi!'), c('cliente', 'oi, me explica')], { fim: '' }), 'sem-resposta')
  tem(ids([c('cliente', 'oi'), c('equipe', 'Oi! Sou a Clara.')], { tipo: 'clara', fim: 'Limite de turnos atingido.' }), 'sem-link')
  naoTem(ids([c('cliente', 'oi'), c('equipe', 'Aqui está o seu link.')], { tipo: 'clara', fim: 'Chegou ao link de acesso.' }), 'sem-link')
})

Deno.test('semelhança entre mensagens', () => {
  eq(parecidas('Prefere conferir os detalhes ou receber seu link de acesso?', 'Prefere conferir os detalhes ou receber seu link de acesso?'), 1)
  eq(parecidas('Qual é o seu CPF?', 'Me manda o CEP de onde você atende') < 0.3, true)
})
