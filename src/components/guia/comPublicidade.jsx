import Publicidade from './Publicidade'
import { ANUNCIOS_NO_GUIA } from '../../lib/guiaAnuncios'

// encaixa o espaço na lista de cartões: depois dos seis primeiros salões (ou no fim, se a lista for curta)
export function comPublicidade(cartoes, { cidade, categoria }) {
  if (!ANUNCIOS_NO_GUIA || !cartoes.length) return cartoes
  const i = Math.min(7, cartoes.length)
  return [...cartoes.slice(0, i), <Publicidade key="ga-faixa" cidade={cidade} categoria={categoria} posicao="lista" />, ...cartoes.slice(i)]
}
