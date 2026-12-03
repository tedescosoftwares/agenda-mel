import { supabase, isDemo } from './supabase'

// A descrição do serviço escrita pela IA (5.15). O limite (5 a cada 10 minutos por salão) é contado no banco;
// na demo, uma conta local faz o mesmo papel para a tela se comportar igual.
const LIMITE = 5
const JANELA_MS = 10 * 60 * 1000
const usosDemo = []

const EXEMPLOS = [
  (n) => `${n} feita com calma e atenção aos detalhes, para você sair com o resultado que combina com o seu dia a dia. Indicada para quem quer cuidar de si sem pressa.`,
  (n) => `Um atendimento de ${n.toLowerCase()} pensado para o seu tipo e o seu jeito. Conversamos antes de começar para acertar o que você procura.`,
  (n) => `${n} para quem quer se sentir bem cuidada do começo ao fim. Avaliamos o que você precisa e fazemos tudo com capricho.`,
]

// { salao, nome, categoria, subcategoria, duracao, atual } → { texto, restam } ou { erro }
export async function gerarDescricao(p) {
  const nome = String(p?.nome ?? '').trim()
  if (nome.length < 2) return { erro: 'Escreva o nome do serviço primeiro.' }
  if (isDemo) {
    const agora = Date.now()
    while (usosDemo.length && usosDemo[0] < agora - JANELA_MS) usosDemo.shift()
    if (usosDemo.length >= LIMITE) return { erro: `Você já gerou ${LIMITE} descrições nos últimos 10 minutos. Tente de novo em ${Math.max(1, Math.ceil((usosDemo[0] + JANELA_MS - agora) / 60000))} min.` }
    usosDemo.push(agora)
    await new Promise((r) => setTimeout(r, 1100))
    return { texto: EXEMPLOS[(usosDemo.length - 1) % EXEMPLOS.length](nome), restam: LIMITE - usosDemo.length }
  }
  try {
    const { data, error } = await supabase.functions.invoke('descricao-servico', { body: { salao: p.salao, nome, categoria: p.categoria ?? null, subcategoria: p.subcategoria ?? null, duracao: p.duracao ?? null, atual: p.atual ?? null } })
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
