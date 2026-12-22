import { ClipboardList } from 'lucide-react'
import '../politica-agendamento.css'

// 5.126.0 (433): a política de agendamento do salão, como a cliente lê (antes de confirmar o pedido e na tela do horário)
export default function PoliticaDoSalao({ texto, salao = null, className = '' }) {
  if (!texto) return null
  return (
    <div className={'card pol-cli ' + className} data-teste="politica-do-salao">
      <span className="pol-cli-ico"><ClipboardList size={18} /></span>
      <div><strong>Política de agendamento{salao ? ` de ${salao}` : ''}</strong><p>{texto}</p></div>
    </div>
  )
}
