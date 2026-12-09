// Bancada isolada: sem Supabase, sem IA e sem dados reais.
// deno test --no-check scripts/abordagem-contexto-regressao.ts
import { historicoDoSalao, REGRAS_DA_INSTRUCAO } from '../supabase/functions/_shared/abordagem_contexto.ts'

const igual = (a: unknown, b: unknown, o: string) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${o}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`) }

Deno.test('salão que respondeu QUERO à Mel: a IA fica sabendo', () => {
  const h = historicoDoSalao({ status: 'respondeu', tentativas: 0, mel: { quer: 1, quer_em: '2026-11-30T12:00:00Z', pedidos: 0 }, dono: null })
  igual(h, { situacao: 'respondeu à MIMO', salao_respondeu_que_QUER_conhecer_a_mimo: true, respondeu_que_quer_em: '2026-11-30T12:00:00Z' }, 'histórico')
})

Deno.test('pedido de cliente, voto do salão e dona que pediu contato; a nota interna da equipe não vai para a IA', () => {
  const h = historicoDoSalao({ status: 'abordado', tentativas: 2, ultimo_contato_em: '2026-12-01T10:00:00Z', nota: ' ligar à tarde ',
    mel: { pedidos: 3, vai: 1, nao: 1, sem: 1, dona_em: '2026-12-04T10:00:00Z' }, dono: { nome: 'Fulana', mensagem: 'quero saber dos planos' } })
  igual(h.contatos_que_a_mimo_ja_fez, 2, 'contatos'); igual(h.clientes_que_pediram_horario_neste_salao_pelo_whatsapp_da_mimo, 3, 'pedidos')
  igual([h.pedidos_que_o_salao_disse_que_vai_atender, h.pedidos_que_o_salao_disse_que_nao_vai_atender, h.pedidos_que_ficaram_sem_resposta_do_salao], [1, 1, 1], 'votos')
  igual(h.alguem_do_salao_pediu_contato_pelo_guia, true, 'dono'); igual(h.recado_de_quem_pediu_contato, 'quero saber dos planos', 'recado'); igual('nota_interna_da_equipe' in h, false, 'nota fica de fora')
})

Deno.test('salão sem nada registrado: só a situação, sem fato inventado', () => {
  igual(historicoDoSalao({ status: 'a_abordar', tentativas: 0, mel: { pedidos: 0, quer: 0 }, dono: null }), { situacao: 'ainda não abordado pela MIMO' }, 'vazio')
  igual(historicoDoSalao(null), {}, 'sem item')
})

Deno.test('as regras dizem que a instrução manda e que o texto da caixa não é o assunto', () => {
  for (const trecho of ['PRIORIDADE DA INSTRUÇÃO', 'siga a instrução', 'contexto.historico', 'não escreva como se fosse o primeiro contato', 'rascunho_atual']) {
    if (!REGRAS_DA_INSTRUCAO.includes(trecho)) throw new Error('faltou: ' + trecho)
  }
})
