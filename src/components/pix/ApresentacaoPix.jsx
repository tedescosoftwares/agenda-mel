import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, X } from 'lucide-react'
import Portal from '../Portal'
import { formatCents, simularSinal, NOME_PIX } from '../../lib/pagamento'
import '../../pix-apresentacao.css'

// 5.116: a apresentação do Pix pelo app. Abre sozinha na primeira vez que o salão entra na tela (e de novo pelo
// "Rever a apresentação", na aba Como funciona). Quatro passos, cada um com um desenho: o que é, como a cliente
// paga, quanto custa (com as tarifas de verdade daquele salão) e como sacar.
// 5.117 (425): quem viu fica gravado no banco (a MIMO vê na Plataforma e a apresentação não repete em outro
// aparelho). O aparelho guarda '1' (vi aqui) ou '2' (vi e o banco já sabe) só para não perguntar de novo a cada visita.
const CHAVE = 'mimo-pix-apresentado'
export function vistaNoAparelho(salaoId) {
  try { return localStorage.getItem(`${CHAVE}-${salaoId}`) } catch { return null }
}
export function marcarVista(salaoId, noBanco = false) {
  try { localStorage.setItem(`${CHAVE}-${salaoId}`, noBanco ? '2' : '1') } catch { /* sem armazenamento */ }
}

// ---- os desenhos (viewBox 360×210, sobre o roxo da casa) ----
const Brilho = ({ x, y, r = 6, cor = '#ffd27a' }) => (
  <path d={`M${x} ${y - r} L${x + r * 0.28} ${y - r * 0.28} L${x + r} ${y} L${x + r * 0.28} ${y + r * 0.28} L${x} ${y + r} L${x - r * 0.28} ${y + r * 0.28} L${x - r} ${y} L${x - r * 0.28} ${y - r * 0.28} Z`} fill={cor} />
)
const Qr = ({ x, y, t = 6, cor = '#2a0b37' }) => {
  // um QR de desenho: os três cantos e um miolo de quadradinhos
  const pts = ['0,0', '1,0', '2,0', '0,1', '2,1', '0,2', '1,2', '2,2', '6,0', '7,0', '8,0', '6,1', '8,1', '6,2', '7,2', '8,2', '0,6', '1,6', '2,6', '0,7', '2,7', '0,8', '1,8', '2,8',
    '4,0', '4,2', '3,3', '5,3', '4,4', '6,4', '8,4', '3,5', '5,5', '7,5', '4,6', '6,6', '8,6', '5,7', '7,7', '4,8', '6,8', '8,8', '1,4', '0,4']
  return <g fill={cor}>{pts.map((p) => { const [a, b] = p.split(',').map(Number); return <rect key={p} x={x + a * t} y={y + b * t} width={t - 0.8} height={t - 0.8} rx="1" /> })}</g>
}
function Fundo() {
  return (
    <>
      <circle cx="318" cy="18" r="92" fill="#fff" opacity="0.05" />
      <circle cx="318" cy="18" r="58" fill="none" stroke="#fff" strokeOpacity="0.14" />
      <circle cx="28" cy="214" r="84" fill="none" stroke="#fff" strokeOpacity="0.1" />
      <path d="M-10 168 C 80 132, 190 196, 372 142" fill="none" stroke="#ff7baa" strokeOpacity="0.4" strokeWidth="1.5" />
    </>
  )
}
function ArteChegou() {
  return (
    <svg viewBox="0 0 360 210" role="img" aria-label="Um celular com um Pix recebido ao lado de um horário confirmado na agenda">
      <Fundo />
      {/* a agenda, atrás */}
      <g transform="rotate(-7 110 112)">
        <rect x="52" y="58" width="118" height="108" rx="16" fill="#fff" opacity="0.96" />
        <rect x="52" y="58" width="118" height="30" rx="16" fill="#ff2d7a" />
        <rect x="52" y="74" width="118" height="14" fill="#ff2d7a" />
        <rect x="78" y="50" width="8" height="20" rx="4" fill="#fff" /><rect x="136" y="50" width="8" height="20" rx="4" fill="#fff" />
        {[0, 1, 2, 3].map((i) => <rect key={i} x={66 + i * 24} y="100" width="16" height="14" rx="4" fill="#f1e6f4" />)}
        {[0, 1, 3].map((i) => <rect key={i} x={66 + i * 24} y="124" width="16" height="14" rx="4" fill="#f1e6f4" />)}
        <rect x="114" y="124" width="16" height="14" rx="4" fill="#16a34a" />
        <path d="M118 131 l3 3 l5 -6" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      {/* o celular, na frente */}
      <g transform="rotate(6 236 108)">
        <rect x="190" y="26" width="96" height="168" rx="20" fill="#1a0722" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
        <rect x="197" y="34" width="82" height="152" rx="14" fill="#fff" />
        <rect x="224" y="38" width="28" height="5" rx="2.5" fill="#1a0722" />
        <text x="238" y="68" textAnchor="middle" fontSize="9" fontWeight="600" fill="#8a7b92">Pix recebido</text>
        <text x="238" y="90" textAnchor="middle" fontSize="19" fontWeight="800" fill="#2a0b37">R$ 50</text>
        <circle cx="238" cy="126" r="20" fill="#dcfce7" /><circle cx="238" cy="126" r="13" fill="#16a34a" />
        <path d="M232 126 l4.5 4.5 l8 -9" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="212" y="158" width="52" height="8" rx="4" fill="#f1e6f4" /><rect x="222" y="171" width="32" height="6" rx="3" fill="#f6eff8" />
      </g>
      <Brilho x={178} y={38} r={9} /><Brilho x={318} y={150} r={6} cor="#ff9cc4" /><Brilho x={42} y={44} r={5} cor="#ff9cc4" />
    </svg>
  )
}
function ArtePaga() {
  return (
    <svg viewBox="0 0 360 210" role="img" aria-label="A cliente lê o QR do Pix no celular e o horário fica confirmado">
      <Fundo />
      <rect x="132" y="18" width="96" height="176" rx="20" fill="#1a0722" stroke="#ffffff" strokeOpacity="0.5" strokeWidth="1.5" />
      <rect x="139" y="26" width="82" height="160" rx="14" fill="#fff" />
      <rect x="166" y="30" width="28" height="5" rx="2.5" fill="#1a0722" />
      <text x="180" y="56" textAnchor="middle" fontSize="8.5" fontWeight="600" fill="#8a7b92">Sinal do horário</text>
      <text x="180" y="74" textAnchor="middle" fontSize="15" fontWeight="800" fill="#2a0b37">R$ 30,00</text>
      <rect x="150" y="84" width="60" height="60" rx="8" fill="#fbf6fc" stroke="#eadff0" />
      <Qr x={153.5} y={87.5} t={6} />
      <rect x="150" y="154" width="60" height="18" rx="9" fill="#ff2d7a" />
      <text x="180" y="166.5" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="#fff">Copiar o Pix</text>
      {/* o balão: horário confirmado */}
      <g>
        <rect x="228" y="62" width="124" height="46" rx="14" fill="#fff" />
        <path d="M234 96 l-12 10 l16 -2 z" fill="#fff" />
        <circle cx="248" cy="85" r="11" fill="#16a34a" /><path d="M243 85 l3.6 3.6 l6.4 -7.2" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        <text x="265" y="82" fontSize="9" fontWeight="700" fill="#2a0b37">Pago</text>
        <text x="265" y="94" fontSize="8" fill="#8a7b92">Horário confirmado</text>
      </g>
      {/* o balão: ela escolhendo */}
      <g>
        <rect x="14" y="96" width="104" height="50" rx="14" fill="#ffffff" fillOpacity="0.14" stroke="#fff" strokeOpacity="0.3" />
        <text x="28" y="116" fontSize="8.5" fontWeight="700" fill="#fff">Sexta, 15:00</text>
        <text x="28" y="129" fontSize="8" fill="#e9d9f0">Escova com a Ana</text>
        <rect x="28" y="134" width="46" height="4" rx="2" fill="#ff7baa" />
      </g>
      <Brilho x={118} y={48} r={7} /><Brilho x={330} y={150} r={6} cor="#ff9cc4" />
    </svg>
  )
}
function ArteCusta({ ex }) {
  // a barra do que fica com o salão: proporcional, mas com um mínimo para as fatias pequenas aparecerem
  const L = 300
  const pix = ex ? Math.max(22, Math.round((ex.pix / ex.valor) * L)) : 26
  const mimo = ex ? Math.max(22, Math.round((ex.mimo / ex.valor) * L)) : 26
  const fica = L - pix - mimo
  return (
    <svg viewBox="0 0 360 210" role="img" aria-label="De cada pagamento, uma parte pequena é tarifa e o restante entra no saldo do salão">
      <Fundo />
      <text x="30" y="46" fontSize="10" fontWeight="600" fill="#e9d9f0">A cliente pagou</text>
      <text x="30" y="72" fontSize="24" fontWeight="800" fill="#fff">{ex ? formatCents(ex.valor) : 'R$ 100,00'}</text>
      <rect x="30" y="92" width={L} height="34" rx="12" fill="#ffffff" fillOpacity="0.12" />
      <rect x="30" y="92" width={fica} height="34" rx="12" fill="#16a34a" />
      <rect x={30 + fica - 12} y="92" width="12" height="34" fill="#16a34a" />
      <rect x={30 + fica} y="92" width={pix} height="34" fill="#ffd27a" />
      <rect x={30 + fica + pix} y="92" width={mimo - 12} height="34" fill="#ff7baa" />
      <rect x={30 + fica + pix} y="92" width={mimo} height="34" rx="12" fill="#ff7baa" />
      <rect x={30 + fica + pix} y="92" width="12" height="34" fill="#ff7baa" />
      <text x="44" y="114" fontSize="11" fontWeight="800" fill="#fff">Fica com você</text>
      {/* as legendas */}
      <circle cx="36" cy="150" r="5" fill="#16a34a" /><text x="48" y="154" fontSize="10" fontWeight="700" fill="#fff">{ex ? formatCents(ex.fica) : 'quase tudo'}</text><text x="48" y="168" fontSize="8.5" fill="#e9d9f0">no seu saldo</text>
      <circle cx="150" cy="150" r="5" fill="#ffd27a" /><text x="162" y="154" fontSize="10" fontWeight="700" fill="#fff">{ex ? formatCents(ex.pix) : 'tarifa'}</text><text x="162" y="168" fontSize="8.5" fill="#e9d9f0">tarifa do Pix</text>
      <circle cx="250" cy="150" r="5" fill="#ff7baa" /><text x="262" y="154" fontSize="10" fontWeight="700" fill="#fff">{ex ? formatCents(ex.mimo) : 'taxa'}</text><text x="262" y="168" fontSize="8.5" fill="#e9d9f0">taxa da MIMO</text>
      <Brilho x={316} y={52} r={8} />
    </svg>
  )
}
function ArteSaque({ minutos }) {
  return (
    <svg viewBox="0 0 360 210" role="img" aria-label="O saldo sai da carteira do app e chega na conta do salão por Pix">
      <Fundo />
      {/* a carteira */}
      <rect x="34" y="70" width="108" height="78" rx="18" fill="#fff" />
      <rect x="34" y="70" width="108" height="24" rx="12" fill="#ff2d7a" /><rect x="34" y="82" width="108" height="12" fill="#ff2d7a" />
      <text x="48" y="87" fontSize="8.5" fontWeight="700" fill="#fff">Seu saldo</text>
      <text x="48" y="122" fontSize="17" fontWeight="800" fill="#2a0b37">R$ 480</text>
      <rect x="48" y="130" width="52" height="6" rx="3" fill="#f1e6f4" />
      <rect x="112" y="104" width="38" height="24" rx="12" fill="#2a0b37" /><circle cx="124" cy="116" r="5" fill="#ffd27a" />
      {/* o caminho */}
      <path d="M158 109 C 186 78, 206 78, 232 100" fill="none" stroke="#ffd27a" strokeWidth="2.5" strokeDasharray="2 7" strokeLinecap="round" />
      <path d="M226 91 l8 10 l-12 2" fill="none" stroke="#ffd27a" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="170" y="46" width="62" height="22" rx="11" fill="#ffffff" fillOpacity="0.16" stroke="#fff" strokeOpacity="0.35" />
      <circle cx="183" cy="57" r="5.5" fill="none" stroke="#fff" strokeWidth="1.5" /><path d="M183 54 v3.4 l2.4 1.4" fill="none" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" />
      <text x="193" y="60.5" fontSize="8.5" fontWeight="700" fill="#fff">até {minutos} min</text>
      {/* o banco */}
      <path d="M244 96 L290 72 L336 96 Z" fill="#fff" />
      <rect x="250" y="100" width="80" height="6" rx="2" fill="#fff" />
      {[0, 1, 2, 3].map((i) => <rect key={i} x={256 + i * 20} y="110" width="9" height="30" rx="2" fill="#fff" />)}
      <rect x="244" y="144" width="92" height="9" rx="3" fill="#fff" />
      <circle cx="290" cy="87" r="5" fill="#16a34a" />
      <circle cx="326" cy="140" r="15" fill="#16a34a" stroke="#2a0b37" strokeWidth="3" /><path d="M319.5 140 l4.6 4.6 l8.4 -9.4" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <Brilho x={62} y={44} r={7} /><Brilho x={206} y={170} r={6} cor="#ff9cc4" />
    </svg>
  )
}

export default function ApresentacaoPix({ d, salaoId, prazoMin = 15, onFechar }) {
  const [i, setI] = useState(0)
  const ex = d?.pix_tarifa_cents != null ? simularSinal(10000, d.taxa, d.pix_tarifa_cents) : null
  const fixoMimo = d?.taxa?.modo === 'fixo'
  const taxaMimo = fixoMimo ? formatCents(d.taxa.fixo_cents) : `${String(d?.taxa?.pct ?? 0).replace('.', ',')}%`
  const passos = [
    { arte: <ArteChegou />, selo: 'Novo na MIMO', titulo: `${NOME_PIX}: receba antes de atender`,
      texto: 'A cliente paga o sinal, ou o serviço inteiro, por Pix na hora de marcar. Menos falta, menos cobrança no balcão e o horário já chega garantido.' },
    { arte: <ArtePaga />, selo: 'Para a cliente', titulo: 'Ela marca e já paga',
      texto: 'O Pix aparece ao escolher o horário. Pagou, o horário fica confirmado na sua agenda, sem você conferir comprovante.',
      itens: ['Você decide: só um sinal ou o valor todo', 'Horário que já estava marcado? Toque em “Pedir sinal”'] },
    { arte: <ArteCusta ex={ex} />, selo: 'Quanto custa', titulo: 'Você só paga quando recebe',
      texto: 'Sem mensalidade a mais e sem taxa de adesão. As tarifas saem de cada pagamento e o resto entra no seu saldo na hora.',
      precos: [
        [d?.pix_tarifa_cents != null ? formatCents(d.pix_tarifa_cents) : 'tarifa fixa', 'por Pix recebido'],
        [taxaMimo, fixoMimo ? 'da MIMO, por pagamento' : 'da MIMO, de cada pagamento'],
        [d?.saque_tarifa_cents != null ? formatCents(d.saque_tarifa_cents) : 'tarifa fixa', 'por saque'],
      ] },
    { arte: <ArteSaque minutos={prazoMin} />, selo: 'O seu dinheiro', titulo: 'Saque quando quiser',
      texto: `Vai por Pix para a sua chave, no mesmo CPF ou CNPJ do cadastro. A MIMO analisa cada saque e aprova em até ${prazoMin} minutos.`,
      itens: ['Sem limite de saques por dia', 'O saldo também paga a sua mensalidade da MIMO'] },
  ]
  const p = passos[i]
  const ultimo = i === passos.length - 1
  // concluiu = chegou ao último passo e tocou em "Começar a usar"
  const fechar = (concluiu = false) => { if (!vistaNoAparelho(salaoId)) marcarVista(salaoId); onFechar?.(concluiu === true) }
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') { if (!vistaNoAparelho(salaoId)) marcarVista(salaoId); onFechar?.(false) } else if (e.key === 'ArrowRight') setI((v) => Math.min(passos.length - 1, v + 1)); else if (e.key === 'ArrowLeft') setI((v) => Math.max(0, v - 1)) }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [salaoId, onFechar, passos.length])

  return (
    <Portal><div className="modal-fundo pxi-fundo" onClick={() => fechar(false)}>
      <div className="modal-caixa pxi" role="dialog" aria-modal="true" aria-labelledby="pxi-t" onClick={(e) => e.stopPropagation()} data-teste="pix-apresentacao">
        <div className="pxi-arte" key={i}>
          {p.arte}
          <button type="button" className="pxi-fechar" onClick={() => fechar(false)} aria-label="Fechar"><X size={18} /></button>
        </div>
        <div className="pxi-corpo">
          <span className="pxi-selo">{p.selo}</span>
          <h3 id="pxi-t">{p.titulo}</h3>
          <p>{p.texto}</p>
          {p.itens && <ul className="pxi-itens">{p.itens.map((t) => <li key={t}>{t}</li>)}</ul>}
          {p.precos && <ul className="pxi-precos">{p.precos.map(([v, r]) => <li key={r}><b>{v}</b><span>{r}</span></li>)}</ul>}
        </div>
        <div className="pxi-rodape">
          <div className="pxi-pontos" aria-label={`Passo ${i + 1} de ${passos.length}`}>
            {passos.map((_, k) => <button key={k} type="button" className={k === i ? 'on' : ''} onClick={() => setI(k)} aria-label={`Ir para o passo ${k + 1}`} />)}
          </div>
          <div className="pxi-botoes">
            {i > 0 && <button type="button" className="btn btn-ghost pxi-voltar" onClick={() => setI(i - 1)} aria-label="Voltar" data-teste="pix-apresentacao-voltar"><ChevronLeft size={16} /> <span>Voltar</span></button>}
            {ultimo
              ? <button type="button" className="btn btn-primary" onClick={() => fechar(true)} data-teste="pix-apresentacao-ok">Começar a usar</button>
              : <button type="button" className="btn btn-primary" onClick={() => setI(i + 1)} data-teste="pix-apresentacao-proximo">Continuar <ArrowRight size={16} /></button>}
          </div>
        </div>
      </div>
    </div></Portal>
  )
}
