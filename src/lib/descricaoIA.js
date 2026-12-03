import { supabase, isDemo } from './supabase'

// A descrição do serviço escrita pela IA (5.15). O limite (5 a cada 10 minutos por salão) é contado no banco;
// na demo, uma conta local faz o mesmo papel para a tela se comportar igual.
const LIMITE = 5
const JANELA_MS = 10 * 60 * 1000
const usosDemo = []

// 5.15.1: os três jeitos de escrever (os mesmos nomes vão para a função)
export const TONS = [
  { id: 'elegante', nome: 'Elegante', dica: 'sóbria e sofisticada' },
  { id: 'descontraida', nome: 'Descontraída', dica: 'leve e próxima' },
  { id: 'ousada', nome: 'Ousada', dica: 'divertida e cheia de atitude' },
]
const EXEMPLOS = {
  elegante: [
    (n) => `${n} realizada com técnica apurada e atenção a cada detalhe, para um resultado refinado e duradouro. Indicada para quem valoriza um cuidado feito com calma e precisão.`,
    (n) => `Um atendimento de ${n.toLowerCase()} conduzido com cuidado e discrição, pensado para realçar a sua beleza com naturalidade.`,
  ],
  descontraida: [
    (n) => `${n} feita com calma e atenção aos detalhes, para você sair com o resultado que combina com o seu dia a dia. Indicada para quem quer cuidar de si sem pressa.`,
    (n) => `Um atendimento de ${n.toLowerCase()} pensado para o seu tipo e o seu jeito. A gente conversa antes de começar para acertar o que você procura.`,
  ],
  ousada: [
    (n) => `${n} para sair daqui se achando, e com razão! A gente capricha em cada detalhe para o espelho virar o seu maior fã.`,
    (n) => `Chegou a hora da sua ${n.toLowerCase()}! Senta, relaxa e deixa com a gente: você sai pronta para arrasar e colecionar elogio.`,
  ],
}

// { salao, nome, tom, categoria, subcategoria, duracao, atual } → { texto, restam } ou { erro }
export async function gerarDescricao(p) {
  const nome = String(p?.nome ?? '').trim()
  if (nome.length < 2) return { erro: 'Escreva o nome do serviço primeiro.' }
  if (isDemo) {
    const agora = Date.now()
    while (usosDemo.length && usosDemo[0] < agora - JANELA_MS) usosDemo.shift()
    if (usosDemo.length >= LIMITE) return { erro: `Você já gerou ${LIMITE} descrições nos últimos 10 minutos. Tente de novo em ${Math.max(1, Math.ceil((usosDemo[0] + JANELA_MS - agora) / 60000))} min.` }
    usosDemo.push(agora)
    await new Promise((r) => setTimeout(r, 1100))
    const lista = EXEMPLOS[p?.tom] ?? EXEMPLOS.descontraida
    return { texto: lista[(usosDemo.length - 1) % lista.length](nome), restam: LIMITE - usosDemo.length }
  }
  try {
    const { data, error } = await supabase.functions.invoke('descricao-servico', { body: { salao: p.salao, nome, tom: p.tom ?? 'descontraida', categoria: p.categoria ?? null, subcategoria: p.subcategoria ?? null, duracao: p.duracao ?? null, atual: p.atual ?? null } })
    if (error) {
      // a função responde o motivo no corpo mesmo quando o status não é 200
      let msg = null
      try { msg = (await error.context?.json?.())?.erro ?? null } catch { /* sem corpo */ }
      return { erro: msg || 'Não deu para gerar agora. Tente de novo em instantes.' }
    }
    if (!data?.ok || !data?.texto) return { erro: data?.erro || 'Não deu para gerar agora. Tente de novo em instantes.' }
    return { texto: data.texto, restam: data.restam ?? null }
  } catch {
    return { erro: 'Não deu para gerar agora. Confira a internet e tente de novo.' }
  }
}
