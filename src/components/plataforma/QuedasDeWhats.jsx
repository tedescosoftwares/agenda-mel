import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { MessageCircleOff, CircleCheck, TriangleAlert, Clock, Moon, Repeat, Headset, Eye, X, Send, LoaderCircle, Check } from 'lucide-react'
import Portal from '../Portal'
import { supabase, isDemo } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { Painel, Pilula, haQuanto } from './Pecas'
import { QUEDA_WHATS_LIGADO, mensagemDeQueda, situacaoDaQueda, ofereceAvisar } from '../../lib/quedaDeWhats'
import '../../cobranca-plataforma.css'
import '../../quedas-whats.css'

// 5.123.0 (migração 430): o WhatsApp dos salões que desconectou da MIMO, e a chave do aviso à dona.
// O relógio de 5 minutos anota quem caiu; com a chave ligada, quem ficou 10 a 15 minutos fora recebe um aviso no app
// e no WhatsApp (por um número da MIMO), e um lembrete 24 horas depois se continuar fora.
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`
const hora = (iso) => new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const desdeQuando = (iso) => {
  const d = new Date(iso)
  return d.toDateString() === new Date().toDateString() ? `desde as ${hora(iso)}` : `desde ${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${hora(iso)}`
}
const REGRAS = [
  [Clock, 'Só depois de uns 15 minutos fora', 'Queda que volta sozinha não gera aviso.'],
  [Moon, 'Nunca das 21h às 8h', 'O que cair de noite é avisado às 8h, se ainda estiver fora.'],
  [Repeat, 'Um lembrete 24 horas depois', 'Se continuar desconectado. Depois disso, não insiste.'],
  [Headset, 'A resposta fica com a equipe', 'Se a dona responder, cai no sino da Plataforma; nenhum robô responde.'],
]

function Previa({ onFechar }) {
  const [vez, setVez] = useState(1)
  const m = mensagemDeQueda({ vez, desde: vez === 2 ? '20/12 às 14:32' : 'as 14:32' })
  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <div className="modal-caixa plat-modal qw-previa" onClick={(e) => e.stopPropagation()} data-teste="quedas-previa">
        <button type="button" className="qw-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        <h3>O que a dona recebe</h3>
        <p className="muted qw-previa-sub">No WhatsApp dela, por um número da MIMO. O mesmo aviso sai no sino e no push do painel.</p>
        <div className="qw-abas" role="tablist">
          <button type="button" role="tab" aria-selected={vez === 1} className={vez === 1 ? 'ativa' : ''} onClick={() => setVez(1)}>Quando cai</button>
          <button type="button" role="tab" aria-selected={vez === 2} className={vez === 2 ? 'ativa' : ''} onClick={() => setVez(2)} data-teste="quedas-previa-lembrete">Lembrete de 24 horas</button>
        </div>
        <div className="qw-conversa">
          <div className="qw-balao">
            <b>{m.titulo}</b>
            {m.linhas.map((l, i) => <p key={i}>{l.split('\n').map((t, j) => <span key={j}>{j > 0 && <br />}{t.startsWith('http') ? <u>{t}</u> : t}</span>)}</p>)}
            <time>{vez === 2 ? '14:47' : '14:47'}</time>
          </div>
        </div>
        <ul className="qw-regras">
          {REGRAS.map(([Icone, titulo, texto]) => <li key={titulo}><span><Icone size={15} /></span><div><b>{titulo}</b><small>{texto}</small></div></li>)}
        </ul>
        <p className="pc-nota">Não recebe: salão que nunca conectou, quem desligou o número pelo painel e a dona que desligou os lembretes por WhatsApp (essa vê só no app).</p>
      </div>
    </div></Portal>
  )
}

export default function QuedasDeWhats() {
  const { confirmar } = useDialogo()
  const [q, setQ] = useState(null)
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const [previa, setPrevia] = useState(false)
  const [todos, setTodos] = useState(false)
  const [avisando, setAvisando] = useState('')   // o salão que está sendo avisado à mão
  const [feito, setFeito] = useState('')
  const visivel = QUEDA_WHATS_LIGADO || isDemo
  useEffect(() => {
    if (!visivel) return
    supabase.rpc('plataforma_whats_quedas').then(({ data, error }) => setQ(error ? null : data), () => setQ(null))
  }, [visivel])
  if (!visivel || !q) return null   // sem a migração 430 o quadro não aparece

  const ligado = q.avisar === true
  const fora = q.fora ?? []
  const lista = todos ? fora : fora.slice(0, 5)

  async function alternar() {
    const ligar = !ligado
    const esperando = fora.filter((f) => f.fora_desde && !f.avisos).length
    const ok = await confirmar(ligar
      ? { titulo: 'Avisar os salões que desconectarem?', texto: `Quando o WhatsApp de um salão ficar uns 15 minutos desconectado da MIMO, a dona recebe um aviso no app e no WhatsApp dela, por um número da MIMO, entre 8h e 21h.${esperando ? ` ${plural(esperando, 'salão que está fora agora recebe', 'salões que estão fora agora recebem')} o aviso em instantes.` : ''}`, ok: 'Ligar' }
      : { titulo: 'Parar de avisar os salões?', texto: 'As quedas continuam aparecendo aqui, mas ninguém é avisado. O que estiver esperando na fila do WhatsApp é cancelado.', ok: 'Desligar', perigo: true })
    if (!ok) return
    setIndo(true); setErro('')
    const { data, error } = await supabase.rpc('plataforma_whats_quedas_salvar', { ligar })
    setIndo(false)
    if (error) { setErro(error.message); return }
    setQ(data)
  }

  // 5.124.0 (431): avisar à mão quem já estava desconectado quando o acompanhamento começou (ou avisar de novo)
  async function avisar(f) {
    const ok = await confirmar({ titulo: `Avisar ${f.salao} agora?`, texto: `A dona recebe o aviso no app${f.tem_telefone && f.aceita !== false ? ' e no WhatsApp dela, por um número da MIMO' : ' (no WhatsApp não: ' + (f.tem_telefone ? 'ela desligou os lembretes' : 'o cadastro está sem telefone') + ')'}, com o link para reconectar. Fora do horário (21h às 8h), a mensagem do WhatsApp sai às 8h.`, ok: 'Avisar' })
    if (!ok) return
    setAvisando(f.salon_id); setErro(''); setFeito('')
    const { data, error } = await supabase.rpc('plataforma_whats_queda_avisar', { salao: f.salon_id })
    setAvisando('')
    if (error) { setErro(/plataforma_whats_queda_avisar|schema cache/.test(error.message) ? 'Falta aplicar a migração 431 no banco (opção B).' : error.message); return }
    if (data?.quadro) setQ(data.quadro)
    setFeito(data?.whatsapp ? (data.sai_em ? `Aviso para ${f.salao} na fila: o WhatsApp sai às 8h.` : `Aviso para ${f.salao} a caminho.`) : `${f.salao} foi avisado no app (sem WhatsApp).`)
  }

  return (
    <Painel titulo="WhatsApp dos salões" sub="Quem desconectou da MIMO, e o aviso para a dona reconectar">
      <div className="pc-auto qw" data-teste="quedas-de-whats">
        <div className="pc-auto-chave">
          <span><b>{ligado ? 'Avisando' : 'Sem avisar'}</b><small>{ligado ? 'A dona é avisada no app e no WhatsApp quando o número do salão cai' : 'A queda aparece aqui, mas a dona não é avisada'}</small></span>
          <label className="switch" title={ligado ? 'Desligar' : 'Ligar'}><input type="checkbox" checked={ligado} disabled={indo} onChange={alternar} data-teste="quedas-chave" aria-label="Avisar o salão quando o WhatsApp dele desconectar" /><span></span></label>
        </div>
        {erro && <div className="alert alert-error">{erro}</div>}
        {feito && <p className="qw-feito" data-teste="quedas-feito"><Check size={14} /> {feito}</p>}
        {q.segurado && <p className="pc-nota aviso" data-teste="quedas-segurado"><TriangleAlert size={13} /> Muitos salões fora ao mesmo tempo: parece problema nosso, não deles. Os avisos ficam segurados até passar.</p>}

        {fora.length === 0 ? (
          <div className="qw-tudo-ok" data-teste="quedas-vazio"><CircleCheck size={18} /><span><b>Ninguém desconectado</b><small>{Number(q.acompanhados ?? 0) > 0 ? `${plural(Number(q.acompanhados), 'salão com número próprio, conectado', 'salões com número próprio, todos conectados')}` : 'Nenhum salão conectou o próprio número ainda'}</small></span></div>
        ) : (
          <>
            <div className="qw-titulo"><MessageCircleOff size={14} /> <b>Desconectados agora</b><em>{fora.length}</em></div>
            <ul className="qw-lista">
              {lista.map((f) => {
                const [rot, tom] = situacaoDaQueda(f, ligado)
                return (
                  <li key={f.salon_id} data-teste="quedas-linha">
                    <Link to={`/plataforma/saloes/${f.salon_id}`} className="qw-salao">
                      <b>{f.salao}</b>
                      <small>{f.fora_desde ? `${desdeQuando(f.fora_desde)} · ${haQuanto(f.fora_desde)}` : 'antes de começarmos a acompanhar'}{f.motivo === '401' ? ' · o WhatsApp encerrou a sessão' : ''}</small>
                    </Link>
                    <span className="qw-acoes">
                      <Pilula tom={tom}>{rot}</Pilula>
                      {ofereceAvisar(f, ligado) && <button type="button" className="qw-avisar" disabled={!!avisando} onClick={() => avisar(f)} data-teste="quedas-avisar">{avisando === f.salon_id ? <LoaderCircle size={13} className="girando" /> : <Send size={13} />} {f.avisos > 0 ? 'Avisar de novo' : 'Avisar agora'}</button>}
                    </span>
                  </li>
                )
              })}
            </ul>
            {fora.length > 5 && <button type="button" className="qw-mais" onClick={() => setTodos((v) => !v)}>{todos ? 'Mostrar menos' : `Ver os ${fora.length}`}</button>}
          </>
        )}

        <p className="pc-nota">{plural(Number(q.acompanhados ?? 0), 'salão acompanhado', 'salões acompanhados')}{q.relogio_em ? ` · conferido ${haQuanto(q.relogio_em)}` : ''}{Number(q.enviados_7d ?? 0) > 0 ? ` · ${plural(Number(q.enviados_7d), 'aviso enviado', 'avisos enviados')} em 7 dias` : ''}</p>
        <button type="button" className="btn btn-ghost btn-block plat-btn-suave pc-hist-abrir" onClick={() => setPrevia(true)} data-teste="quedas-ver-mensagem"><Eye size={14} /> Ver a mensagem do aviso</button>
      </div>
      {previa && <Previa onFechar={() => setPrevia(false)} />}
    </Painel>
  )
}
