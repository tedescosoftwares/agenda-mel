// Comercial › Conversas (5.32): o Copiloto aberto na própria tela, com todas as conversas de WhatsApp com os salões.
// É o mesmo componente da janela que abre pela fila de salões; aqui ele só não fica por cima de nada.
import CopilotoAbordagem from './CopilotoAbordagem'
import { useCopilotoAvisos } from './useCopilotoAvisos'

export default function ConversasComercial() {
  const avisos = useCopilotoAvisos()
  return <CopilotoAbordagem pagina avisos={avisos} inicial={null} dias={30} onFechar={() => {}} />
}
