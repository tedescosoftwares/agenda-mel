import { useCallback, useEffect, useState } from 'react'
import { Lock, LockOpen, History } from 'lucide-react'
import Portal from '../Portal'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { Pilula } from './Pecas'
import '../../acesso-travado.css'

// 5.136.0 (migração 447): a trava de acesso de um salão, na mão da equipe da MIMO.
// Travado, a dona e a equipe do salão encontram uma tela que não sai da frente (pagar ou sair), ninguém do salão
// altera nada e o link não recebe agendamento novo.
const SEM_BANCO = 'Não deu certo. Se a migração 447 ainda não foi aplicada, rode a opção B.'
const RECADO_PADRAO = 'A mensalidade está em aberto. Assim que o pagamento cair, liberamos o acesso.'
const dia = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')
const diaHora = (d) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')

// os salões bloqueados agora, por id
export function useTravas() {
  const [travas, setTravas] = useState(null)
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('plataforma_travas', { salao_: null })
    if (error) return setTravas({})   // banco sem a 447: ninguém aparece como bloqueado
    setTravas(Object.fromEntries((data?.travados ?? []).map((t) => [t.salon_id, t])))
  }, [])
  useEffect(() => { carregar() }, [carregar])
  return { travas, recarregar: carregar }
}

export const SeloTravado = ({ trava }) => (trava ? <Pilula tom="carmim"><Lock size={11} /> Acesso bloqueado</Pilula> : null)

// o botão da lista e da ficha: bloqueia (com o recado) ou desbloqueia
export function BotaoDaTrava({ salao, trava, aoMudar, className = 'btn btn-ghost' }) {
  const { confirmar, avisar } = useDialogo()
  const [aberto, setAberto] = useState(false)
  async function destravar() {
    if (!(await confirmar({ titulo: `Desbloquear ${salao.nome}?`, texto: 'A dona e a equipe voltam a alterar tudo e o link volta a receber agendamento, na hora.', ok: 'Desbloquear' }))) return
    const { data, error } = await supabase.rpc('plataforma_salao_destravar', { salao_: salao.id })
    if (error || !data?.ok) return avisar({ titulo: 'Não deu certo', texto: data?.motivo || SEM_BANCO })
    aoMudar?.()
  }
  return (
    <>
      {trava
        ? <button type="button" className={className} onClick={destravar} data-teste="trava-desbloquear"><LockOpen size={14} /> Desbloquear</button>
        : <button type="button" className={className + ' trava-botao-bloquear'} onClick={() => setAberto(true)} data-teste="trava-bloquear"><Lock size={14} /> Bloquear acesso</button>}
      {aberto && <JanelaDeTravar salao={salao} onFechar={() => setAberto(false)} onFeito={() => { setAberto(false); aoMudar?.() }} />}
    </>
  )
}

function JanelaDeTravar({ salao, onFechar, onFeito }) {
  const [recado, setRecado] = useState(RECADO_PADRAO)
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  async function travar(e) {
    e.preventDefault(); setIndo(true); setErro('')
    const { data, error } = await supabase.rpc('plataforma_salao_travar', { salao_: salao.id, recado_: recado })
    setIndo(false)
    if (error) return setErro(SEM_BANCO)
    if (!data?.ok) return setErro(data?.motivo || 'Não foi possível bloquear.')
    onFeito()
  }
  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <form className="modal-caixa plat-modal trava-janela" onClick={(e) => e.stopPropagation()} onSubmit={travar} role="dialog" aria-modal="true" aria-label="Bloquear o acesso do salão" data-teste="trava-janela">
        <span className="trava-janela-icone"><Lock size={24} /></span>
        <h3>Bloquear o acesso de {salao.nome}?</h3>
        <ul className="trava-janela-lista">
          <li>Ao entrar, a dona encontra uma <b>tela de bloqueio que não sai da frente</b>. Só dá para <b>pagar a mensalidade ou sair</b>: ela não vê a agenda, as clientes nem nada do painel.</li>
          <li>A equipe do salão vê a mesma tela, só com o botão de sair.</li>
          <li><b>Nada é apagado nem alterado.</b> Os horários já marcados continuam valendo e os lembretes continuam saindo. O link do salão para de receber agendamento novo.</li>
          <li>O bloqueio <b>sai sozinho quando o pagamento da mensalidade cai</b> (pelo Pix ou cartão do app, ou quando você dá baixa). Também dá para desbloquear na mão.</li>
        </ul>
        <label><span className="trava-janela-rotulo">Recado que aparece para a dona (opcional) <span className="muted">{recado.length} de 400</span></span>
          <textarea rows={3} value={recado} onChange={(e) => setRecado(e.target.value)} maxLength={400} data-teste="trava-recado" />
        </label>
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="modal-acoes">
          <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={indo}>Voltar</button>
          <button className="btn btn-primary trava-confirmar" disabled={indo} data-teste="trava-confirmar"><Lock size={15} /> {indo ? 'Bloqueando…' : 'Bloquear acesso'}</button>
        </div>
      </form>
    </div></Portal>
  )
}

// a faixa na ficha do salão: a situação, o botão e o histórico
export function TravaNaFicha({ salaoId, nome }) {
  const [d, setD] = useState(null)
  const carregar = useCallback(async () => {
    const { data, error } = await supabase.rpc('plataforma_travas', { salao_: salaoId })
    setD(error ? { travados: [], historico: [] } : data)
  }, [salaoId])
  useEffect(() => { carregar() }, [carregar])
  if (!d || !salaoId) return null
  const trava = (d.travados ?? []).find((t) => t.salon_id === salaoId) ?? null
  const historico = d.historico ?? []
  return (
    <section className={'trava-ficha' + (trava ? ' travado' : '')} data-teste="trava-ficha">
      <span className="trava-ficha-icone">{trava ? <Lock size={20} /> : <LockOpen size={20} />}</span>
      <div className="trava-ficha-texto">
        <strong>{trava ? 'Acesso bloqueado' : 'Acesso liberado'}</strong>
        <span className="muted">{trava ? `Desde ${dia(trava.desde)}${trava.por ? `, por ${trava.por}` : ''}. A dona só consegue pagar a mensalidade ou sair; o painel fica fechado e o link não recebe agendamento novo.` : 'Dá para bloquear o acesso de quem está devendo: ao entrar, a pessoa só consegue pagar a mensalidade ou sair.'}</span>
        {trava?.recado && <span className="trava-ficha-recado">Recado para a dona: "{trava.recado}"</span>}
        {historico.length > 0 && <details className="trava-ficha-hist"><summary><History size={13} /> Histórico ({historico.length})</summary>
          <ul>{historico.map((h, i) => <li key={i}><b>{h.acao === 'travou' ? 'Bloqueou' : 'Desbloqueou'}</b> em {diaHora(h.em)}{h.por ? `, ${h.por}` : ''}{h.recado ? (h.acao === 'travou' ? ` · "${h.recado}"` : ` · ${h.recado}`) : ''}</li>)}</ul>
        </details>}
      </div>
      <BotaoDaTrava salao={{ id: salaoId, nome }} trava={trava} aoMudar={carregar} className={trava ? 'btn btn-primary' : 'btn btn-ghost'} />
    </section>
  )
}
