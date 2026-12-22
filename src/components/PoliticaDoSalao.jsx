import { useState } from 'react'
import { ClipboardList, Check, ChevronDown } from 'lucide-react'
import '../politica-agendamento.css'

// 5.126.0 (433): a política de agendamento do salão, como a cliente lê. É um aviso de verdade, não um rodapé: cartão
// em destaque, uma regra por linha, e (antes de confirmar) a frase que diz que confirmar é concordar.
//   contexto  'confirmar' (antes do botão de confirmar o pedido) | 'horario' (a tela do horário) | 'salao' (a página)
//   recolher  mostra as 2 primeiras regras e o "Ler tudo" (para a página do salão, que tem muita coisa)
export const regrasDe = (texto) => String(texto ?? '').split('\n').map((l) => l.replace(/^\s*[-•*–]\s*/, '').trim()).filter(Boolean)

export default function PoliticaDoSalao({ texto, salao = null, contexto = 'horario', recolher = false, className = '' }) {
  const [aberta, setAberta] = useState(false)
  const regras = regrasDe(texto)
  if (!regras.length) return null
  const corta = recolher && !aberta && regras.length > 2
  const visiveis = corta ? regras.slice(0, 2) : regras
  const titulo = contexto === 'confirmar' ? 'Leia antes de confirmar' : contexto === 'salao' ? 'Antes de agendar, leia' : 'Combinado para este horário'
  return (
    <section className={'pol-cli ' + className} data-teste="politica-do-salao" aria-label="Política de agendamento do salão">
      <header>
        <span className="pol-cli-ico"><ClipboardList size={20} /></span>
        <div><strong>{titulo}</strong><small>Política de agendamento{salao ? ` de ${salao}` : ' do salão'}</small></div>
      </header>
      <ul>{visiveis.map((r, i) => <li key={i}><i aria-hidden="true"><Check size={12} strokeWidth={3} /></i><span>{r}</span></li>)}</ul>
      {corta && <button type="button" className="pol-cli-mais" onClick={() => setAberta(true)} data-teste="politica-ler-tudo">Ler tudo ({regras.length} regras) <ChevronDown size={14} /></button>}
      {contexto === 'confirmar' && <p className="pol-cli-acordo">Ao confirmar o pedido, você concorda com esta política.</p>}
    </section>
  )
}
