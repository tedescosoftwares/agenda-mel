import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { useNotificacoes } from '../context/NotificacoesContext'
import { useDialogo } from '../context/DialogoContext'

// 5.5 (migração 307): "Limpar tudo" das caixas de avisos (painel, profissional e cliente). Apaga de verdade.
export default function LimparAvisos({ className = '' }) {
  const { avisos, limparTodos } = useNotificacoes()
  const { confirmar } = useDialogo()
  const [erro, setErro] = useState('')
  if (!avisos.length && !erro) return null
  async function limpar() {
    const ok = await confirmar({ titulo: 'Limpar todos os avisos?', texto: `${avisos.length === 1 ? 'O aviso desta lista some' : `Os ${avisos.length} avisos desta lista somem`} de vez. Os horários e pedidos continuam onde estão; só a caixa de avisos fica vazia.`, ok: 'Limpar tudo', cancelar: 'Voltar', perigo: true })
    if (!ok) return
    setErro(await limparTodos())
  }
  return (
    <div className={'limpar-avisos ' + className}>
      {avisos.length > 0 && <button type="button" className="btn btn-ghost btn-mini" onClick={limpar} data-teste="limpar-avisos"><Trash2 size={14} aria-hidden="true" /> Limpar tudo</button>}
      {erro && <span className="limpar-avisos-erro" role="alert">{erro}</span>}
    </div>
  )
}
