import { useEffect, useState } from 'react'
import { Check, Ban, UserX, CalendarClock, MessageCircle, X, RotateCcw, Clock, Sparkles, Phone, Hourglass, Move, CircleDollarSign, HandCoins } from 'lucide-react'
import Portal from '../Portal'
import { useDialogo } from '../../context/DialogoContext'
import { formatPreco } from '../../lib/format'
import { informarValor, faltaValor, textoDoValor, concluirHorario, marcarFalta, cancelarHorario, decidirPedido, perdoarFalta, jaComecou, passouDaTolerancia, ativo, zapDaCliente, aindaCorrige, podeCorrigirValor, naoVeioDepois, pixDoSalao, podePedirSinal, pedirSinal, sinalPedidoEm } from '../../lib/acoesDoHorario'
import { useAuth } from '../../context/AuthContext'
import { corDa, primeiroNome, iniciais, rotuloLongo } from './agendaComum'
import { LinhaDoTempo } from '../QuadroDoDia'
import { JaMarcarRetorno } from '../Retorno'

// 4.0: as ações de um horário numa folha: sobe de baixo no celular (lista) e fica no meio da tela no computador.
// 4.1: `completo` (a Semana e a aba Profissional no computador): as informações do agendamento inteiras: o estado
// explicado, dia e hora, serviço e valor, telefone, o histórico da cliente na casa, e as ações.
// O horário vem no formato da pdv_dia (cliente, servico, profissional, telefone).
// 4.43: preço zero aparece como "a combinar" (ou "sem valor", depois de concluído), nunca como R$ 0
const valor = (a) => (a.price_cents != null ? textoDoValor(a, (c) => formatPreco(c / 100).replace(',00', '')) : '')
const ESTADO = {
  pendente: ['a confirmar', 'Pedido esperando o salão: confirme ou recuse. Ela é avisada na hora.'],
  confirmado: ['confirmado', 'Horário garantido. Ela recebe o lembrete antes.'],
  concluido: ['concluído', 'Atendimento feito.'],
  faltou: ['não veio', 'Marcado como falta. Se foi engano, dá para perdoar.'],
}

export default function FolhaDoHorario({ a, dia, profs, onFechar, onRemarcar, onMudou, completo = false, salaoId = null }) {
  const { confirmar, pedirValor, avisar } = useDialogo()
  const { mestre, salao } = useAuth()
  // 5.114 (422): o salão que cobra pelo Pix pelo app pode pedir o sinal deste horário já marcado
  const [pix, setPix] = useState(null)
  const [pedidoEm, setPedidoEm] = useState(null)
  useEffect(() => {
    if (!podePedirSinal(a)) return
    let vivo = true
    pixDoSalao(salaoId ?? salao?.id).then((r) => { if (vivo) setPix(r) })
    sinalPedidoEm(a).then((v) => { if (vivo) setPedidoEm(v) })
    return () => { vivo = false }
  }, [a.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 60000); return () => clearInterval(t) }, [])
  useEffect(() => { const esc = (e) => { if (e.key === 'Escape') onFechar() }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onFechar])
  const d = dia ?? a.date
  // 5.106.2: concluído (sozinho ou por engano) ainda pode virar "não veio": antes este botão só existia no quadro do dia, no computador
  const corrige = aindaCorrige(a, d, { semPrazo: Boolean(mestre), agora })
  // retorno (5.90): concluiu um serviço com prazo de volta? A folha fica aberta e pergunta se já quer marcar
  const [concluiu, setConcluiu] = useState(false)
  async function concluir() {
    setIndo(true); setErro('')
    const r = await concluirHorario(a, confirmar, pedirValor)
    setIndo(false)
    if (!r.ok) { if (r.erro) setErro(r.erro); return }
    onMudou?.()
    setConcluiu(true)
  }

  async function agir(fn) {
    setIndo(true); setErro('')
    const r = await fn()
    setIndo(false)
    if (!r.ok) { if (r.erro) setErro(r.erro); return }
    onFechar()
    onMudou?.()
  }

  const c = corDa(profs, a.professional_id)
  const visitas = typeof a.atendimentos === 'number' ? (a.atendimentos === 0 ? 'Primeira vez na casa' : `${a.atendimentos + 1}ª visita`) : ''
  const faltas = a.faltas > 0 ? `${a.faltas} ${a.faltas === 1 ? 'falta' : 'faltas'}` : ''
  const situacao = concluiu ? 'concluido' : a.status   // acabou de concluir: a folha ainda tem o horário de antes
  const [estado, explica0] = ESTADO[situacao] ?? [situacao, '']
  const explica = concluiu ? '' : explica0
  const tel = a.telefone || a.profiles?.phone || a.guest_phone
  return (
    <Portal><div className="ags-folha-fundo" onClick={onFechar}>
      <div className={'ags-folha' + (completo ? ' completa' : '')} role="dialog" aria-modal="true" aria-labelledby="ags-folha-t" onClick={(e) => e.stopPropagation()}>
        <span className="ags-folha-pega" aria-hidden="true" />
        <div className="ags-folha-cab">
          <span className="ags-av" style={{ background: c.veu, color: c.cor }}>{iniciais(a.cliente)}</span>
          <div>
            {completo && <span className={'ags-estado ' + situacao}>{estado}</span>}
            <b id="ags-folha-t">{a.cliente}</b>
            {!completo && <small>{a.servico} · {a.start_time.slice(0, 5)}–{a.end_time.slice(0, 5)} · {primeiroNome(a.profissional)}{valor(a) ? ` · ${valor(a)}` : ''}</small>}
            {a.client_id ? ((visitas || faltas) && <small>{[visitas, faltas].filter(Boolean).join(' · ')}</small>) : <small>Cliente avulsa, sem conta no MIMO</small>}
          </div>
          <button type="button" className="ags-folha-x" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        </div>
        {completo && (
          <ul className="ags-folha-info">
            <li><Clock size={15} /> {rotuloLongo(d)}, das {a.start_time.slice(0, 5)} às {a.end_time.slice(0, 5)}</li>
            <li><Sparkles size={15} /> {a.servico || 'Serviço'}{valor(a) ? ` · ${valor(a)}` : ''} · com {a.profissional}</li>
            {tel && <li><Phone size={15} /> {tel}</li>}
            {explica && <li className={'ags-folha-explica ' + a.status}>{a.status === 'pendente' ? <Hourglass size={15} /> : null}{explica}</li>}
          </ul>
        )}
        {erro && <div className="alert alert-error">{erro}</div>}
        {concluiu && (
          <div className="ags-folha-concluiu" data-teste="ags-concluiu">
            <p className="rt-feito"><Check size={17} strokeWidth={3} aria-hidden="true" /> Atendimento concluído</p>
            <JaMarcarRetorno alvo={{ appointment: a.id }} dica={{ cliente: a.cliente || a.profiles?.full_name || a.guest_name, servico: a.servico, profissional: a.profissional }} onNada={onFechar} />
            <button type="button" className="btn btn-ghost btn-block" onClick={onFechar}>Fechar</button>
          </div>
        )}
        <div className="ags-folha-acoes" style={concluiu ? { display: 'none' } : undefined}>
          {a.status === 'pendente' && <>
            <button type="button" className="ags-acao ok" disabled={indo} onClick={() => agir(() => decidirPedido(a, true, confirmar))}><Check size={18} /> Confirmar pedido</button>
            <button type="button" className="ags-acao nao" disabled={indo} onClick={() => agir(() => decidirPedido(a, false, confirmar))}><Ban size={18} /> Recusar</button>
          </>}
          {a.status === 'confirmado' && jaComecou(a, d, agora) && <button type="button" className="ags-acao ok" disabled={indo} onClick={concluir} data-teste="ags-concluir"><Check size={18} /> Concluir atendimento</button>}
          {a.status === 'confirmado' && passouDaTolerancia(a, d, 15, agora) && <button type="button" className="ags-acao" disabled={indo} onClick={() => agir(() => marcarFalta(a, confirmar))}><UserX size={18} /> Não veio</button>}
          {a.status === 'faltou' && <button type="button" className="ags-acao" disabled={indo} onClick={() => agir(() => perdoarFalta(a))}><RotateCcw size={18} /> Perdoar a falta</button>}
          {ativo(a) && !a.comanda_id && <button type="button" className="ags-acao" disabled={indo} onClick={() => { onFechar(); onRemarcar(a) }}><CalendarClock size={18} /> Remarcar</button>}
          {pix && podePedirSinal(a) && <button type="button" className="ags-acao" disabled={indo} data-teste="ags-pedir-sinal" onClick={() => agir(() => pedirSinal(a, confirmar, pix, avisar))}><HandCoins size={18} /> {pedidoEm ? 'Pedir o sinal de novo' : 'Pedir sinal'}</button>}
          {pix && podePedirSinal(a) && pedidoEm && <p className="muted ags-folha-nota" data-teste="ags-sinal-pedido">Sinal pedido em {new Date(pedidoEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}. Ela ainda não pagou.</p>}
          {zapDaCliente(a) && <a className="ags-acao" href={zapDaCliente(a)} target="_blank" rel="noopener noreferrer"><MessageCircle size={18} /> Mandar WhatsApp</a>}
          {a.status === 'confirmado' && !a.comanda_id && <button type="button" className="ags-acao nao" disabled={indo} onClick={() => agir(() => cancelarHorario(a, confirmar))}><X size={18} /> Cancelar horário</button>}
          {corrige && <button type="button" className="ags-acao" disabled={indo} data-teste="ags-nao-veio-depois" onClick={() => agir(() => naoVeioDepois({ ...a, date: a.date ?? d }, confirmar))}><UserX size={18} /> Não veio</button>}
          {faltaValor(a) && <button type="button" className="ags-acao ok" disabled={indo} onClick={() => agir(() => informarValor(a, pedirValor))}><CircleDollarSign size={18} /> Informar o valor</button>}
          {podeCorrigirValor(a, d, { semPrazo: Boolean(mestre), agora }) && <button type="button" className="ags-acao" disabled={indo} data-teste="ags-corrigir-valor" onClick={() => agir(() => informarValor(a, pedirValor, { corrigindo: true }))}><CircleDollarSign size={18} /> Corrigir o valor</button>}
          {a.status === 'concluido' && (corrige
            ? <p className="muted ags-folha-nota" data-teste="ags-da-para-corrigir">Atendimento concluído. Se ela não veio, dá para corrigir{mestre ? '' : ' por até 30 dias'}.</p>
            : !completo && <p className="muted ags-folha-nota">Atendimento concluído{a.comanda_id ? ', com a comanda fechada' : ''}.</p>)}
        </div>
        {completo && ativo(a) && !concluiu && <p className="muted ags-folha-dica"><Move size={13} /> Também dá para remarcar arrastando o cartão para outro dia ou hora.</p>}
        {completo && a.client_id && salaoId && <LinhaDoTempo salaoId={salaoId} clienteId={a.client_id} atualId={a.id} />}
      </div>
    </div></Portal>
  )
}
