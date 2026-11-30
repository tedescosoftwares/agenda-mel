// Dois serviços da mesma cliente no mesmo horário: quando pode (4.73, migração 292).
//
// Cada serviço é feito numa parte do corpo. A categoria dá o padrão (Cabelo é cabelo, Depilação é corpo) e o serviço
// pode afinar (em Unhas, manicure é mãos e pedicure é pés). Dois horários da mesma cliente só podem se cruzar se o
// salão permitir atendimento ao mesmo tempo E as partes forem diferentes. "Mais de uma" não cruza com nada.
import { isDemo } from './supabase'

// A chave geral. As telas ainda conferem se o banco já tem a migração 292 (a coluna existe), para o site novo não
// quebrar se subir antes do banco.
export const MESMO_HORARIO_LIGADO = true
export { isDemo as MESMO_HORARIO_NO_DEMO }

export const REGIOES = [
  { id: 'cabelo', rotulo: 'Cabelo' },
  { id: 'rosto', rotulo: 'Rosto' },
  { id: 'maos', rotulo: 'Mãos' },
  { id: 'pes', rotulo: 'Pés' },
  { id: 'corpo', rotulo: 'Corpo' },
  { id: 'varias', rotulo: 'Mais de uma' },
]
export const rotuloDaRegiao = (id) => REGIOES.find((r) => r.id === id)?.rotulo ?? null

// o padrão de cada categoria da MIMO (as do salão são informadas por ele ao criar)
const DA_CATEGORIA = {
  'cabelo': 'cabelo', 'unhas': 'maos', 'sobrancelhas e cílios': 'rosto', 'rosto': 'rosto', 'corpo': 'corpo',
  'depilação': 'corpo', 'maquiagem': 'rosto', 'massagem e bem-estar': 'corpo', 'barba': 'rosto',
}
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()

// o palpite pelo nome do serviço, que afina o padrão da categoria (pedicure em Unhas é pés)
export function regiaoSugerida(nomeDoServico, nomeDaCategoria) {
  const n = semAcento(nomeDoServico)
  if (/(pedicur|\bpes?\b|podolog|spa dos pes|plantar)/.test(n) && /(manicur|\bmaos?\b)/.test(n)) return 'varias'
  if (/(pedicur|\bpes?\b|podolog|plantar)/.test(n)) return 'pes'
  if (/(manicur|\bmaos?\b|unha|esmalt|alongamento)/.test(n)) return 'maos'
  if (/(sobrancelh|cilio|lash|brow|maquiag|make|limpeza de pele|facial|buco)/.test(n)) return 'rosto'
  if (/(corte|escova|colora|mecha|luzes|tintura|progressiva|hidrata|penteado|tranca|capilar|cabelo)/.test(n)) return 'cabelo'
  if (/(massag|drenag|depila|corporal|bronze)/.test(n)) return 'corpo'
  return DA_CATEGORIA[String(nomeDaCategoria ?? '').toLowerCase()] ?? null
}

// podem ser feitos ao mesmo tempo? só com as duas partes conhecidas, diferentes, e nenhuma "mais de uma"
export function partesCombinam(a, b) {
  return Boolean(a && b && a !== b && a !== 'varias' && b !== 'varias')
}

const minutos = (h) => { const [x, y] = String(h).split(':').map(Number); return x * 60 + (y || 0) }
// para um horário que ela quer (início + duração) e o que ela já tem no dia: livre | junto | cruza
export function situacaoDoHorario(hora, duracao, regiao, meus, salaoPermite) {
  const ini = minutos(hora), fim = ini + Number(duracao || 0)
  const cruzados = (meus ?? []).filter((m) => ini < minutos(m.fim) && fim > minutos(m.inicio))
  if (!cruzados.length) return { tipo: 'livre' }
  const pode = salaoPermite && cruzados.every((m) => partesCombinam(regiao, m.regiao))
  return { tipo: pode ? 'junto' : 'cruza', com: cruzados[0] }
}
