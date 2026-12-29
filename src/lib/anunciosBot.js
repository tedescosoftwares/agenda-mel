// 5.135.0 (migração 446): o bot do WhatsApp dos anúncios do guia, do lado da Plataforma.
export const BOT_DOS_ANUNCIOS = true

export const fraseSugerida = (titulo) => {
  const t = String(titulo ?? '').trim().replace(/["“”]/g, '').replace(/[.!?:]+$/, '')
  return (t ? `Oi! Vi o anúncio "${t.length > 60 ? t.slice(0, 60).trim() : t}" no guia da MIMO e quero saber mais.` : 'Oi! Vi o anúncio no guia da MIMO e quero saber mais.').slice(0, 160)
}
export const linkDoBot = (numero, frase) => (numero ? `https://wa.me/${numero}?text=${encodeURIComponent(frase ?? '')}` : '')

// '5513988881234' → '(13) 98888-1234'
export function telefoneBonito(t) {
  const d = String(t ?? '').replace(/\D/g, '')
  if (d.length === 13 && d.startsWith('55')) return `(${d.slice(2, 4)}) ${d.slice(4, 9)}-${d.slice(9)}`
  if (d.length === 12 && d.startsWith('55')) return `(${d.slice(2, 4)}) ${d.slice(4, 8)}-${d.slice(8)}`
  return d ? '+' + d : ''
}

// o estado da conexão do chip, como a Evolution devolve
const ESTADOS = { open: ['Conectado', 'menta'], connecting: ['Conectando…', 'ambar'], close: ['Desconectado', 'rosa'], nao_existe: ['Ainda não conectado', 'cinza'], sem_funcao: ['Falta a opção 9', 'ambar'], erro: ['Não deu para ver', 'rosa'] }
export const estadoDaConexao = (e) => ESTADOS[e] ?? ['Não deu para ver', 'cinza']

export const QUEM_FALA = { cliente: 'Cliente', bot: 'Bot', equipe: 'Equipe' }

// o que está acontecendo na conversa, para a etiqueta da lista
export function situacaoDaConversa(c) {
  if (c.pausada) return ['Bot pausado', 'cinza']
  if (c.com_a_equipe) return ['Com a equipe', 'azul']
  if (c.pediu_humano_em && c.ultima_de !== 'equipe') return ['Pediu uma pessoa', 'ambar']
  return ['Com o bot', 'menta']
}

export function haQuanto(iso) {
  const ms = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(ms)) return ''
  const min = Math.round(ms / 60000)
  if (min < 1) return 'agora'
  if (min < 60) return `há ${min} min`
  const h = Math.round(min / 60)
  if (h < 24) return `há ${h} h`
  const d = Math.round(h / 24)
  return d === 1 ? 'ontem' : `há ${d} dias`
}
export const horaCurta = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }

// 5.137.1: o contexto inteiro vai para a IA a cada mensagem. Acima disto, a tela avisa que a IA precisa ter limite folgado.
export const CONTEXTO_LONGO = 15000
// o erro da IA em palavras de gente, quando é de tamanho ou de limite da conta
export function erroDaIa(erro) {
  const e = String(erro ?? '')
  if (!e) return ''
  if (/\b413\b|too large|tokens per minute|\bTPM\b|rate.?limit|\b429\b|context.?length|maximum context/i.test(e)) return 'A IA recusou esta mensagem pelo tamanho ou pelo limite da conta: o contexto é grande demais para ela. Em "Como ela atende", troque a IA, ou encurte o contexto do anúncio.'
  if (/não configurada/i.test(e)) return 'A chave dessa IA não está configurada nesta instalação.'
  return 'A IA não respondeu agora (' + e.slice(0, 140) + ').'
}
