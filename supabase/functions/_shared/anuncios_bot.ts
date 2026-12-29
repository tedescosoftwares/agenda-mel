// O bot do WhatsApp dos anúncios do guia (5.135.0, migração 446).
//
// Um número só para isso: outra instância na mesma Evolution, outra configuração (anuncios_bot_config, em Plataforma ›
// Guia › Publicidade › Bot do WhatsApp). O botão do anúncio abre o WhatsApp com uma frase já escrita; é por essa frase
// que o banco sabe de qual anúncio a pessoa veio (anuncios_bot_entrada) e devolve o contexto daquela oferta. A IA
// (Groq ou Claude, em JSON: ia_json.ts) conversa com a orientação geral e com esse contexto, e nada mais.
//
// O que não passa pela IA: o bot desligado; o silêncio quando alguém da equipe entrou ou a conversa está pausada; o
// teto de respostas por dia; "apagar meus dados"; a resposta de reserva quando a IA falha; o aviso à equipe quando a
// pessoa quer fechar ou pede alguém. É sempre a pessoa que escreve primeiro: aqui não existe disparo.
//
// Como a Mel e a comercial, este arquivo não fala com a rede nem com o banco por conta própria: tudo vem em `Deps`.

import { so, telefoneBonito, MODELO_PADRAO } from './guia_whats.ts'
import { iaJsonDe, type Ambiente, type Fetch, type Mensagem } from './ia_json.ts'

export type Resultado = { ok: true; providerId: string | null } | { ok: false; erro: string }
export type Leitura = { resposta: string; nome: string; quer_humano: boolean }
export type PedidoIa = { provedor: string; modelo: string; sistema: string; mensagens: Mensagem[] }
export type Deps = {
  rpc: (nome: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message?: string } | null }>
  ia: (p: PedidoIa) => Promise<{ leitura: Leitura | null; erro?: string; modelo?: string }>
  enviar: (instancia: string, telefone: string, texto: string) => Promise<Resultado>
}
export type Entrada = { telefone: string; texto: string; nomePerfil?: string | null }
export type Opcoes = { teste?: boolean; anuncio?: string | null }
export type Saida = { acao: string; bolhas: string[]; erro?: string; aviso?: string | null; anuncio?: string | null; modelo?: string }

type Config = { ligado: boolean; nome: string; provedor: string; modelo: string | null; orientacao: string; numero_avisos: string | null; instancia: string }
type Conversa = { id: number; primeira: boolean; nome: string | null; teste: boolean; calada: boolean; teto: boolean; pediu_humano: boolean }
type Anuncio = { id: string; anunciante: string; titulo: string; texto: string | null; contexto: string | null }
type Oferta = { anunciante: string; titulo: string; texto: string | null }
type Chegada = { ok: boolean; config: Config; conversa: Conversa; anuncio: Anuncio | null; ofertas: Oferta[]; historico: Array<{ de: string; texto: string }> }

export const ESQUEMA = {
  type: 'object',
  additionalProperties: false,
  properties: { resposta: { type: 'string' }, nome: { type: 'string' }, quer_humano: { type: 'boolean' } },
  required: ['resposta', 'nome', 'quer_humano'],
}
const CAMPOS = 'Responda só com um objeto JSON com exatamente estes campos: "resposta" (a sua mensagem para a pessoa, em texto simples, sem markdown), "nome" (o nome que ela disse NESTA conversa; vazio se não disse; não invente) e "quer_humano" (true quando ela quer comprar, reservar, fechar ou falar com uma pessoa, ou quando a pergunta não tem resposta em A OFERTA; senão false).'
export function montarLeitura(lido: Record<string, unknown>): Leitura | null {
  if (typeof lido?.resposta !== 'string' || !lido.resposta.trim()) return null
  return { resposta: lido.resposta.trim(), nome: String(lido.nome ?? '').trim(), quer_humano: lido.quer_humano === true }
}
export function iaAnunciosDe(env: Ambiente, fetcher: Fetch): Deps['ia'] {
  return iaJsonDe<Leitura>(env, fetcher, { esquema: ESQUEMA, campos: CAMPOS, montar: montarLeitura, maxTokens: { claude: 1200, groq: 2000 } })
}

// o sistema: a orientação geral, a oferta do anúncio de onde ela veio (ou a lista do que está anunciado) e o que já se sabe
export function sistema(c: Chegada): string {
  const linhas = [String(c.config.orientacao ?? '').replaceAll('{nome}', c.config.nome || 'assistente'), '']
  if (c.anuncio) {
    linhas.push(`A OFERTA (o anúncio de onde a pessoa veio: "${c.anuncio.titulo}", de ${c.anuncio.anunciante})`)
    if (c.anuncio.texto) linhas.push(`O texto do anúncio: ${c.anuncio.texto}`)
    linhas.push(c.anuncio.contexto?.trim() || 'Não há mais detalhes escritos sobre esta oferta: diga que a equipe continua a conversa e marque quer_humano.', '')
  } else if (c.ofertas.length) {
    linhas.push('A pessoa não disse de qual anúncio veio. Estes são os anúncios no ar; pergunte qual deles interessa e NÃO dê detalhes de nenhum antes de ela dizer:')
    for (const o of c.ofertas.slice(0, 8)) linhas.push(`- ${o.titulo} (${o.anunciante})`)
    linhas.push('')
  } else {
    linhas.push('Não há nenhuma oferta no ar agora. Diga com gentileza que a equipe continua a conversa e marque quer_humano.', '')
  }
  if (c.conversa.nome) linhas.push(`O nome dela no WhatsApp: ${c.conversa.nome}.`)
  linhas.push(c.conversa.primeira ? 'Esta é a primeira mensagem dela.' : 'A conversa já começou: não se apresente de novo.')
  if (c.conversa.pediu_humano) linhas.push('A equipe já foi avisada de que ela quer falar com uma pessoa: não prometa de novo, só responda o que souber.')
  return linhas.join('\n')
}

const APAGAR = /\bapag(ar|a|ue|uem)\b.{0,20}\bmeus? dados\b|\bexclu(ir|a|am)\b.{0,20}\bmeus? dados\b/i
const RESERVA = 'Recebi a sua mensagem. Uma pessoa da equipe já continua a conversa por aqui.'

// o aviso que vai para o WhatsApp da equipe (nunca para a pessoa)
export function textoDoAviso(c: Chegada, e: Entrada, nome: string): string {
  const quem = [nome || c.conversa.nome || e.nomePerfil || 'Alguém', telefoneBonito(e.telefone)].filter(Boolean).join(', ')
  return [
    'Bot dos anúncios: tem gente querendo falar com uma pessoa.',
    c.anuncio ? `Anúncio: ${c.anuncio.titulo} (${c.anuncio.anunciante})` : 'Anúncio: não identificado',
    `Quem: ${quem}`,
    `Última mensagem: ${e.texto.slice(0, 300)}`,
    so(e.telefone) ? `Abrir a conversa: https://wa.me/${so(e.telefone)}` : '',
  ].filter(Boolean).join('\n')
}

export async function atenderAnuncio(deps: Deps, e: Entrada, o: Opcoes = {}): Promise<Saida> {
  const texto = String(e.texto ?? '').trim()
  if (!texto) return { acao: 'vazio', bolhas: [] }
  if (APAGAR.test(texto) && !o.teste) {
    await deps.rpc('anuncios_bot_apagar', { tel_: e.telefone })
    return { acao: 'apagou', bolhas: ['Pronto, apaguei esta conversa e os seus dados daqui. Se quiser falar de novo, é só chamar.'] }
  }
  const r = await deps.rpc('anuncios_bot_entrada', { tel_: e.telefone, texto_: texto, nome_: e.nomePerfil ?? null, teste_: !!o.teste, anuncio_: o.anuncio ?? null })
  const c = r.data as Chegada | null
  if (r.error || !c?.ok) return { acao: 'erro', bolhas: [], erro: r.error?.message ?? 'a entrada não voltou (a migração 446 está aplicada?)' }
  const titulo = c.anuncio?.titulo ?? null
  if (!c.config.ligado && !o.teste) return { acao: 'desligado', bolhas: [], anuncio: titulo }
  if (c.conversa.calada) return { acao: 'calada', bolhas: [], anuncio: titulo }
  if (c.conversa.teto) return { acao: 'teto', bolhas: [], anuncio: titulo }

  const mensagens: Mensagem[] = c.historico.map((m) => ({ role: m.de === 'cliente' ? 'user' as const : 'assistant' as const, content: m.texto }))
  const provedor = c.config.provedor === 'claude' ? 'claude' : 'groq'
  const ia = await deps.ia({ provedor, modelo: c.config.modelo || MODELO_PADRAO[provedor] || MODELO_PADRAO.groq, sistema: sistema(c), mensagens })
  const lida = ia.leitura
  const resposta = lida?.resposta || RESERVA
  const querHumano = lida ? lida.quer_humano : true   // a IA falhou: a equipe assume
  const s = await deps.rpc('anuncios_bot_saida', { conversa_: c.conversa.id, texto_: resposta, quer_humano_: querHumano, nome_: lida?.nome || null })
  const avisar = (s.data as { avisar?: boolean } | null)?.avisar === true
  let aviso: string | null = null
  if (avisar) {
    aviso = textoDoAviso(c, e, lida?.nome ?? '')
    if (!o.teste && c.config.numero_avisos) {
      const env = await deps.enviar(c.config.instancia, c.config.numero_avisos, aviso)
      if (!env.ok) return { acao: 'respondeu', bolhas: [resposta], erro: `o aviso à equipe não saiu: ${env.erro}`, aviso, anuncio: titulo, modelo: ia.modelo }
    }
  }
  return { acao: lida ? (querHumano ? 'chamou_equipe' : 'respondeu') : 'reserva', bolhas: [resposta], erro: lida ? undefined : ia.erro, aviso, anuncio: titulo, modelo: ia.modelo }
}
