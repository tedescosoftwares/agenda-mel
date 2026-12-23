import { Star, Check, X } from 'lucide-react'

// Peças pequenas que mais de uma aba da ficha da cliente usa.
export function Estrelas({ nota, tamanho = 15 }) {
  return <span className="plat-cli-estrelas" role="img" aria-label={`${nota} de 5 estrelas`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} size={tamanho} className={i <= Math.round(nota) ? 'cheia' : ''} />)}</span>
}
export const SimNao = ({ v, sim, nao }) => <span className={'plat-cli-simnao ' + (v ? 'sim' : 'nao')}>{v ? <Check size={14} /> : <X size={14} />} {v ? sim : nao}</span>
