import { useEffect, useState } from 'react'
import { ClipboardList, Plus, Check } from 'lucide-react'
import { supabase, isDemo } from '../lib/supabase'
import { POLITICA_AGENDAMENTO_LIGADA, LIMITE_POLITICA, SUGESTOES_DE_POLITICA } from '../lib/politicaAgendamento'
import '../politica-agendamento.css'

// 5.126.0 (migração 433): o salão escreve a política de agendamento. Vai junto com a confirmação de todo horário.
export default function PoliticaDeAgendamento({ salaoId, salaoNome = 'seu salão' }) {
  const [salvo, setSalvo] = useState(undefined)   // undefined = carregando ou banco sem a 433 (o bloco não aparece)
  const [texto, setTexto] = useState('')
  const [indo, setIndo] = useState(false)
  const [msg, setMsg] = useState('')
  const [erro, setErro] = useState('')
  const [previa, setPrevia] = useState('confirmacao')   // qual mensagem a prévia mostra: confirmacao | lembrete
  const visivel = POLITICA_AGENDAMENTO_LIGADA || isDemo
  useEffect(() => {
    if (!salaoId || !visivel) return
    let vivo = true
    supabase.rpc('politica_do_salao', { salao: salaoId }).then(({ data, error }) => { if (vivo && !error) { setSalvo(data ?? ''); setTexto(data ?? '') } }, () => {})
    return () => { vivo = false }
  }, [salaoId, visivel])
  if (!visivel || salvo === undefined) return null

  const limpo = texto.trim()
  const mudou = limpo !== (salvo ?? '').trim()
  const sobra = LIMITE_POLITICA - texto.length
  const acrescentar = (frase) => { setMsg(''); setTexto((t) => (t.trim() ? t.trimEnd() + '\n' : '') + frase) }
  async function salvar() {
    setIndo(true); setMsg(''); setErro('')
    const { data, error } = await supabase.rpc('salao_politica_agendamento', { salao: salaoId, texto: limpo })
    setIndo(false)
    if (error) { setErro(error.message); return }
    setSalvo(data ?? ''); setTexto(data ?? '')
    setMsg(data ? 'Salvo. Já vai junto com as próximas confirmações.' : 'Política apagada: as confirmações voltam a sair sem ela.')
  }

  return (
    <div className="card cl-ajuste pol" data-teste="politica-de-agendamento">
      <header className="pol-cab">
        <span className="pol-ico"><ClipboardList size={18} /></span>
        <div><strong>Política de agendamento</strong><small>Um recado seu que vai junto com a confirmação de todo horário e com o lembrete da véspera: atraso, remarcação, o que a cliente precisa saber.</small></div>
      </header>
      <textarea className="pol-texto" rows={5} maxLength={LIMITE_POLITICA} value={texto} onChange={(e) => { setTexto(e.target.value); setMsg('') }}
        placeholder="Exemplo: Tolerância de 10 minutos de atraso. Para remarcar, avise com 24 horas de antecedência." aria-label="Política de agendamento" data-teste="politica-texto" />
      <div className="pol-linha">
        <div className="pol-sugestoes" aria-label="Frases prontas">
          {SUGESTOES_DE_POLITICA.map(([rotulo, frase]) => <button key={rotulo} type="button" onClick={() => acrescentar(frase)} disabled={texto.includes(frase) || texto.length + frase.length + 1 > LIMITE_POLITICA}><Plus size={12} /> {rotulo}</button>)}
        </div>
        <span className={'pol-conta' + (sobra < 60 ? ' pouco' : '')}>{texto.length}/{LIMITE_POLITICA}</span>
      </div>

      <div className="pol-previa" data-teste="politica-previa">
        <div className="pol-previa-topo">
          <small>Como chega no WhatsApp da cliente</small>
          <div className="pol-abas" role="tablist">
            <button type="button" role="tab" aria-selected={previa === 'confirmacao'} className={previa === 'confirmacao' ? 'ativa' : ''} onClick={() => setPrevia('confirmacao')}>Confirmação</button>
            <button type="button" role="tab" aria-selected={previa === 'lembrete'} className={previa === 'lembrete' ? 'ativa' : ''} onClick={() => setPrevia('lembrete')} data-teste="politica-previa-lembrete">Lembrete da véspera</button>
          </div>
        </div>
        <div className="pol-balao">
          {previa === 'confirmacao' ? (
            <>
              <b>✅ {salaoNome}: Horário confirmado</b>
              <p>Oi, Juliana! Está tudo certo:</p>
              <p>✨ Manicure<br />👩 com <b>Ana</b><br />🗓️ sexta, 15/01 às 14:00</p>
              <p>Te esperamos! 💛</p>
            </>
          ) : (
            <>
              <b>📅 {salaoNome}: Seu horário é amanhã</b>
              <p>Oi, Juliana! Só passando pra lembrar:</p>
              <p>✨ Manicure<br />👩 com <b>Ana</b><br />🗓️ sexta, 15/01 às 14:00</p>
              <p>Responda <b>1</b> pra confirmar, ou <b>2</b> se precisar remarcar.</p>
            </>
          )}
          {limpo ? <p className="pol-balao-pol"><b>📌 Política de agendamento</b><br />{limpo}</p> : <p className="pol-balao-vazio">Sem política escrita: a mensagem termina aqui.</p>}
        </div>
      </div>
      <p className="pol-onde">No app e no link do salão ela aparece em destaque: antes de a cliente confirmar o pedido, na tela do horário dela e na página do salão.</p>

      <div className="pol-acoes">
        {(msg || erro) && <span className={erro ? 'as-erro-linha' : 'pol-msg'}>{!erro && <Check size={14} />} {erro || msg}</span>}
        <button type="button" className="btn btn-primary" onClick={salvar} disabled={indo || !mudou} data-teste="politica-salvar">{indo ? 'Salvando…' : limpo || !salvo ? 'Salvar política' : 'Apagar política'}</button>
      </div>
    </div>
  )
}
