import { iniciais } from '../../lib/booking'
import '../../capa-gerada.css'

// 5.115: a capa de quem ainda não pôs foto. Em vez de um ícone solto num fundo liso, uma capa
// desenhada com o nome do salão: cores escolhidas pelo nome (sempre as mesmas para o mesmo salão),
// formas suaves e a inicial ao fundo. É desenho, não imagem: não baixa nada e serve em qualquer tamanho.
const PALETAS = [
  ['#2f0d3d', '#b3246b', '#ff9cc4'],   // ameixa → rosa
  ['#22104f', '#8a3bd1', '#ffbfe0'],   // índigo → roxo
  ['#4d0f2e', '#f0527f', '#ffd3b0'],   // vinho → rosa quente
  ['#1c1140', '#c63b82', '#c6a4ff'],   // noite → magenta
  ['#3d1038', '#e8795a', '#ffe0c2'],   // ameixa → pêssego
  ['#0f2a3f', '#7b4ad6', '#b8e6ff'],   // azul fundo → violeta
]

export function paletaDoNome(nome) {
  let h = 0
  for (const c of String(nome ?? '')) h = (h * 31 + c.codePointAt(0)) >>> 0
  return PALETAS[h % PALETAS.length]
}

// mini: a miniatura do cartão (só as iniciais); cheia: a capa da página, com o nome por extenso
export default function CapaGerada({ nome, linha = null, mini = false, className = '' }) {
  const [c1, c2, luz] = paletaDoNome(nome)
  const limpo = String(nome ?? '').trim()
  const letra = (limpo.match(/\p{L}|\p{N}/u)?.[0] ?? 'M').toUpperCase()
  const porte = limpo.length <= 12 ? ' curto' : limpo.length <= 22 ? '' : limpo.length <= 34 ? ' longo' : ' enorme'
  return (
    <div className={'capa-g' + (mini ? ' mini' : porte) + (className ? ' ' + className : '')} style={{ '--cg1': c1, '--cg2': c2, '--cg-luz': luz }} aria-hidden="true" data-teste="capa-gerada">
      <svg className="capa-g-arte" viewBox="0 0 800 400" preserveAspectRatio="xMidYMid slice" focusable="false">
        <circle cx="690" cy="60" r="210" fill="#fff" opacity="0.06" />
        <circle cx="690" cy="60" r="140" fill="none" stroke="#fff" strokeOpacity="0.16" strokeWidth="1.5" />
        <circle cx="90" cy="420" r="190" fill="none" stroke="#fff" strokeOpacity="0.12" strokeWidth="1.5" />
        <circle cx="90" cy="420" r="120" fill="#fff" opacity="0.05" />
        <path d="M-20 300 C 180 210, 380 380, 820 230" fill="none" stroke="var(--cg-luz)" strokeOpacity="0.45" strokeWidth="2" />
        <path d="M-20 330 C 200 250, 400 400, 820 270" fill="none" stroke="#fff" strokeOpacity="0.14" strokeWidth="1.5" />
        <g fill="var(--cg-luz)" opacity="0.7">
          <circle cx="560" cy="300" r="3" /><circle cx="590" cy="322" r="2" /><circle cx="528" cy="330" r="2" />
          <circle cx="250" cy="70" r="3" /><circle cx="282" cy="52" r="2" /><circle cx="226" cy="44" r="2" />
        </g>
      </svg>
      {mini
        ? <span className="capa-g-sigla">{iniciais(limpo) || letra}</span>
        : (
          <>
            <span className="capa-g-letra">{letra}</span>
            <span className="capa-g-texto">
              {linha && <span className="capa-g-linha">{linha}</span>}
              <span className="capa-g-nome">{limpo}</span>
              <span className="capa-g-fio" />
            </span>
          </>
        )}
    </div>
  )
}
