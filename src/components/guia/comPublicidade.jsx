import Publicidade from './Publicidade'
import { ANUNCIOS_NO_GUIA, lugaresNaLista } from '../../lib/guiaAnuncios'

// encaixa o anúncio dentro da grade de salões: no meio (depois do sexto salão) e, em lista comprida, mais abaixo
// (depois do décimo oitavo). O do alto e o de depois da lista ficam na própria página. `saloes`: quantos estão à mostra.
export function comPublicidade(cartoes, { cidade, categoria, saloes }) {
  if (!ANUNCIOS_NO_GUIA || !cartoes.length) return cartoes
  const { meio, baixo } = lugaresNaLista(saloes ?? cartoes.length)
  const saida = []
  cartoes.forEach((c, i) => {
    saida.push(c)
    if (i + 1 === meio) saida.push(<Publicidade key="ga-meio" cidade={cidade} categoria={categoria} vez={1} />)
    if (i + 1 === baixo) saida.push(<Publicidade key="ga-baixo" cidade={cidade} categoria={categoria} vez={2} />)
  })
  return saida
}
