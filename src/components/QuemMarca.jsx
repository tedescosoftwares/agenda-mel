import { useEffect, useState } from 'react'
import { TriangleAlert, CalendarCheck } from 'lucide-react'
import { supabase, isDemo } from '../lib/supabase'
import { useDialogo } from '../context/DialogoContext'
import { SO_SALAO_MARCA_LIGADO } from '../lib/soSalaoMarca'
import '../so-salao-marca.css'

// 5.125.0 (migração 432): quem marca os horários. Para o salão que combina com a cliente (WhatsApp, balcão) e lança
// ele mesmo na agenda. O aviso é explícito de propósito: com a opção ligada, cliente nenhuma agenda sozinha.
export const O_QUE_MUDA = [
  'O link e a página do salão mostram serviços e preços, mas sem o botão de agendar: no lugar, o seu WhatsApp.',
  'Pelo app e pelo guia de salões, a cliente não marca, não remarca e não entra na fila de espera.',
  'A assistente do WhatsApp, se estiver ligada, atende e passa para a equipe em vez de marcar.',
  'Você e a equipe marcam pelo painel, como sempre. A cliente continua vendo os horários dela e recebendo os lembretes.',
]

export default function QuemMarca({ salaoId }) {
  const { confirmar } = useDialogo()
  const [so, setSo] = useState(null)   // null = ainda não sabe (ou o banco não tem a 432): o bloco não aparece
  const [indo, setIndo] = useState(false)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const visivel = SO_SALAO_MARCA_LIGADO || isDemo
  useEffect(() => {
    if (!salaoId || !visivel) return
    let vivo = true
    supabase.rpc('regras_da_cliente', { salao: salaoId }).then(({ data, error }) => { if (vivo && !error && typeof data?.so_salao_marca === 'boolean') setSo(data.so_salao_marca) }, () => {})
    return () => { vivo = false }
  }, [salaoId, visivel])
  if (!visivel || so === null) return null

  async function alternar() {
    const ligar = !so
    const ok = await confirmar(ligar
      ? { titulo: 'As clientes vão parar de agendar sozinhas', texto: 'Com esta opção ligada, NENHUMA cliente consegue marcar horário: nem pelo link do salão, nem pelo app, nem pela assistente do WhatsApp. Só você e a equipe marcam, pelo painel. Quer ligar mesmo assim?', ok: 'Ligar: só o salão marca', perigo: true }
      : { titulo: 'Voltar a deixar as clientes agendarem?', texto: 'O botão de agendar volta para o link do salão e para o app, e a assistente volta a marcar.', ok: 'Deixar as clientes agendarem' })
    if (!ok) return
    setIndo(true); setMsg(''); setErro('')
    const { data, error } = await supabase.rpc('salao_quem_marca', { salao: salaoId, so_salao: ligar })
    setIndo(false)
    if (error) { setErro(error.message); return }
    setSo(data?.so_salao_marca === true); setMsg('Salvo.')
  }

  return (
    <div className="card cl-ajuste qm" data-teste="quem-marca">
      <div className="qm-chave">
        <span><strong>Só o salão marca</strong><small>Para quem combina os horários com a cliente e lança na agenda por conta própria.</small></span>
        <label className="switch" title={so ? 'Desligar' : 'Ligar'}><input type="checkbox" checked={so} disabled={indo} onChange={alternar} data-teste="quem-marca-chave" aria-label="Só o salão marca os horários" /><span></span></label>
      </div>
      {so ? (
        <div className="qm-aviso ligado" role="status" data-teste="quem-marca-aviso">
          <TriangleAlert size={17} />
          <div><b>Ligado: as clientes NÃO conseguem agendar sozinhas.</b>
            <ul>{O_QUE_MUDA.map((t) => <li key={t}>{t}</li>)}</ul></div>
        </div>
      ) : (
        <div className="qm-aviso" data-teste="quem-marca-aviso">
          <CalendarCheck size={17} />
          <div><b>Desligado: as clientes agendam sozinhas</b>pelo link do salão, pelo app e pela assistente. Se ligar, elas deixam de conseguir: só você e a equipe marcam.</div>
        </div>
      )}
      {(msg || erro) && <p className={erro ? 'as-erro-linha' : 'qm-msg'}>{erro || msg}</p>}
    </div>
  )
}
