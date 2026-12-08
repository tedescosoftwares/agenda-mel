// O tema de Natal do guia (5.46): um fio de luzinhas que brilham sob a barra do topo, enfeites pendurados nas laterais
// (em telas largas), uma arvorezinha ao lado da marca e uma neve bem leve. É só enfeite: não ocupa espaço, não recebe
// clique e fica parado para quem pede menos movimento.
import './tema-natal.css'

export function Arvorezinha({ tamanho = 30 }) {
  return (
    <svg className="natal-arvore" width={tamanho} height={tamanho} viewBox="0 0 32 32" aria-hidden="true">
      <defs>
        <linearGradient id="natal-verde" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#3fc48b" /><stop offset="1" stopColor="#1f7a53" /></linearGradient>
      </defs>
      <rect x="14" y="25.5" width="4" height="4.5" rx="1.2" fill="#8a5a3c" />
      <path d="M16 13.5c2.2 3.6 5.4 6.6 9.4 9 .9.6.5 2-.6 2H7.2c-1.1 0-1.5-1.4-.6-2 4-2.4 7.2-5.4 9.4-9z" fill="url(#natal-verde)" />
      <path d="M16 8.5c1.8 3 4.4 5.5 7.6 7.4.8.5.5 1.8-.5 1.8H8.9c-1 0-1.3-1.3-.5-1.8 3.2-1.9 5.8-4.4 7.6-7.4z" fill="url(#natal-verde)" />
      <path d="M16 4.2c1.3 2.2 3.2 4 5.5 5.4.7.4.4 1.6-.4 1.6H10.900c-.8 0-1.1-1.2-.4-1.600 2.300-1.400 4.200-3.200 5.500-5.400z" fill="url(#natal-verde)" />
      <path className="natal-estrela" d="m16 .6 1.05 2.2 2.4.32-1.75 1.68.43 2.4L16 6.05 13.870 7.200l.43-2.400-1.750-1.680 2.400-.320z" fill="#ffc233" />
      <circle cx="12.600" cy="15.400" r="1.300" fill="#ff2d7a" /><circle cx="19.600" cy="14.200" r="1.200" fill="#ffc233" />
      <circle cx="11" cy="22" r="1.400" fill="#fff" /><circle cx="16.400" cy="20.600" r="1.300" fill="#aa4cff" /><circle cx="21.400" cy="22.200" r="1.400" fill="#ff2d7a" />
    </svg>
  )
}

const FLOCOS = Array.from({ length: 16 }, (_, i) => i)

export default function EnfeiteNatal() {
  return (
    <>
      <div className="natal-luzes" aria-hidden="true"><i /><i /><i /></div>
      <div className="natal-pendente esq" aria-hidden="true" />
      <div className="natal-pendente dir" aria-hidden="true" />
      <div className="natal-neve" aria-hidden="true">{FLOCOS.map((i) => <i key={i} />)}</div>
    </>
  )
}
