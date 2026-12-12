// Fechar um horário direto na Agenda (5.77.0): fecha um horário de uma profissional sem sair da tela.
// Abre pelo mesmo clique do encaixe: o horário vazio pergunta "para quem é" e oferece "Fechar este horário".
// Antes o caminho era Profissionais › a profissional › Horários › "Almoço, folga e compromissos". Grava na mesma tabela
// (professional_blocks), então a cliente deixa de ver o horário e a faixa aparece sombreada na agenda.
// Também mostra um horário já fechado (clicando na faixa) com o botão de reabrir.
import { useMemo, useState } from 'react'
import { Lock, LockOpen, X, TriangleAlert } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { min, primeiroNome } from './agendaComum'

const DIAS = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado']
const dataCurta = (iso) => { const d = new Date(iso + 'T12:00:00'); return `${DIAS[d.getDay()]}, ${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}` }
const todoDia = (wd) => (wd === 0 || wd === 6 ? 'todo ' : 'toda ') + DIAS[wd]   // todo sábado, toda segunda
const hhmm = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

export default function FecharHorario({ profs, inicial, itens = [], onFechar, onMudou }) {
  const [prof, setProf] = useState(inicial?.prof ?? (profs.length === 1 ? profs[0].id : ''))
  const [dia, setDia] = useState(inicial?.dia)
  const [diaTodo, setDiaTodo] = useState(false)
  const [de, setDe] = useState(inicial?.hora || '12:00')
  const [ate, setAte] = useState(() => hhmm(Math.min(23 * 60 + 59, min(inicial?.hora || '12:00') + 60)))
  const [repete, setRepete] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const wd = dia ? new Date(dia + 'T12:00:00').getDay() : 0

  // os horários já marcados dentro do que vai ser fechado: continuam marcados, e a dona fica sabendo
  const dentro = useMemo(() => itens.filter((a) => a.professional_id === prof && a.dia === dia && !['cancelado', 'recusado'].includes(a.status)
    && (diaTodo || (a.ini < min(ate) && a.fim > min(de)))).length, [itens, prof, dia, diaTodo, de, ate])

  const salvar = async (e) => {
    e.preventDefault()
    if (!prof) return setErro('Escolha a profissional.')
    if (!dia) return setErro('Escolha o dia.')
    if (!diaTodo && de >= ate) return setErro('O fim precisa ser depois do início.')
    setSalvando(true); setErro('')
    const { error } = await supabase.from('professional_blocks').insert({
      professional_id: prof, kind: repete ? 'semanal' : 'data', weekday: repete ? wd : null, date: repete ? null : dia,
      all_day: diaTodo, start_time: diaTodo ? null : de, end_time: diaTodo ? null : ate, reason: motivo.trim() || null,
    })
    setSalvando(false)
    if (error) return setErro('Não deu para fechar: ' + error.message)
    onMudou?.(); onFechar()
  }

  return (
    <div className="modal-fundo" onClick={onFechar}>
      <form className="modal-caixa form fh" role="dialog" aria-modal="true" aria-labelledby="fh-t" onClick={(e) => e.stopPropagation()} onSubmit={salvar} data-teste="fechar-horario">
        <button type="button" className="modal-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        <h3 id="fh-t"><Lock size={18} /> Fechar horário</h3>
        <p className="muted fh-sub">A cliente deixa de ver esse horário para agendar.</p>

        {inicial?.prof && <p className="fh-de-quem"><b>{profs.find((p) => p.id === inicial.prof)?.name ?? 'Profissional'}</b></p>}
        {!inicial?.prof && profs.length > 1 && (
          <div className="fh-campo">
            <span className="fh-rotulo">De quem</span>
            <div className="fh-chips" role="radiogroup" aria-label="Profissional">
              {profs.map((p) => <button key={p.id} type="button" role="radio" aria-checked={prof === p.id} className={'chip' + (prof === p.id ? ' active' : '')} onClick={() => setProf(p.id)}>{primeiroNome(p.name)}</button>)}
            </div>
          </div>
        )}

        <div className="fh-linha">
          <label>Dia<input type="date" value={dia ?? ''} onChange={(e) => setDia(e.target.value)} required /></label>
          {!diaTodo && <label>Das<input type="time" value={de} onChange={(e) => setDe(e.target.value)} /></label>}
          {!diaTodo && <label>Até<input type="time" value={ate} onChange={(e) => setAte(e.target.value)} /></label>}
        </div>

        <label className="linha-check"><input type="checkbox" checked={diaTodo} onChange={(e) => setDiaTodo(e.target.checked)} /><span>O dia todo</span></label>
        <label className="linha-check"><input type="checkbox" checked={repete} onChange={(e) => setRepete(e.target.checked)} /><span>Repetir {todoDia(wd)}</span></label>

        <label>Motivo (opcional)<input type="text" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Almoço, folga…" maxLength={60} /></label>

        {dentro > 0 && <p className="fh-aviso" role="status" data-teste="fh-aviso"><TriangleAlert size={15} /> Já {dentro === 1 ? 'existe 1 horário marcado' : `existem ${dentro} horários marcados`} nesse período. {dentro === 1 ? 'Ele continua marcado' : 'Eles continuam marcados'}: fechar só impede novos agendamentos.</p>}
        {erro && <div className="alert alert-error">{erro}</div>}

        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
          <button type="submit" className="btn btn-primary" disabled={salvando} data-teste="fh-salvar"><Lock size={15} /> {salvando ? 'Fechando…' : 'Fechar horário'}</button>
        </div>
      </form>
    </div>
  )
}

// o horário fechado, aberto pela faixa sombreada da agenda: o que é, de quem, e o botão de reabrir
export function HorarioFechado({ bloco, prof, dia, onFechar, onMudou }) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const semanal = bloco.kind === 'semanal'
  const reabrir = async () => {
    setOcupado(true); setErro('')
    const { error } = await supabase.from('professional_blocks').delete().eq('id', bloco.id)
    setOcupado(false)
    if (error) return setErro('Não deu para reabrir: ' + error.message)
    onMudou?.(); onFechar()
  }
  return (
    <div className="modal-fundo" onClick={onFechar}>
      <div className="modal-caixa fh fh-ver" role="dialog" aria-modal="true" aria-labelledby="fhv-t" onClick={(e) => e.stopPropagation()} data-teste="horario-fechado">
        <button type="button" className="modal-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        <h3 id="fhv-t"><Lock size={18} /> Horário fechado</h3>
        <dl className="fh-dados">
          <div><dt>De quem</dt><dd>{prof?.name ?? 'Profissional'}</dd></div>
          <div><dt>Quando</dt><dd>{semanal ? (() => { const t = todoDia(new Date(dia + 'T12:00:00').getDay()); return t[0].toUpperCase() + t.slice(1) })() : dataCurta(dia)}{bloco.diaTodo ? ', o dia todo' : `, das ${hhmm(bloco.ini)} às ${hhmm(bloco.fim)}`}</dd></div>
          {bloco.motivo && <div><dt>Motivo</dt><dd>{bloco.motivo}</dd></div>}
        </dl>
        <p className="muted fh-sub">{semanal ? 'Reabrir libera esse horário em todas as semanas.' : 'Reabrir devolve esse horário para a cliente agendar.'}</p>
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onFechar}>Deixar fechado</button>
          <button type="button" className="btn btn-primary" onClick={reabrir} disabled={ocupado || !bloco.id} data-teste="fh-reabrir"><LockOpen size={15} /> {ocupado ? 'Reabrindo…' : 'Reabrir horário'}</button>
        </div>
      </div>
    </div>
  )
}
