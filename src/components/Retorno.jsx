import { useEffect, useState } from 'react'
import { BellRing, CalendarCheck, Check, CircleHelp, ListChecks, RefreshCw, Sparkles, X } from 'lucide-react'
import Portal from './Portal'
import { supabase } from '../lib/supabase'
import '../retornos.css'

// Retorno (5.90): as peças que aparecem fora da tela Retornos.
//   AjudaRetorno     o "?" que explica a ferramenta inteira, em quatro passos
//   JaMarcarRetorno  a pergunta que aparece quando um atendimento é concluído: "já marcar o retorno dela?"
// A pergunta só existe para serviço com o prazo de retorno ligado (Serviços) e cliente que ainda não tem a volta
// marcada; quem decide isso é o banco (retorno_sugerir), que devolve o dia do prazo e os horários livres.

const PASSOS = [
  [Sparkles, 'Ligue o prazo em cada serviço', 'Em Serviços, ligue "Lembrar a cliente de voltar" e diga de quanto em quanto tempo ela volta: cílios em 15 dias, corte em 45. Serviço com o prazo desligado fica de fora de tudo.'],
  [CalendarCheck, 'Ao concluir, a MIMO pergunta se você já quer marcar', 'Quando você conclui o atendimento (ou fecha a comanda), aparece o dia do prazo com os horários livres da mesma profissional. Um toque e a volta está marcada.'],
  [ListChecks, 'Quem não marcou aparece em Retornos', 'Quando o prazo chega, a cliente entra na lista "Para chamar". Dali você manda a mensagem ou marca para ela. Quem volta sai da lista sozinha.'],
  [BellRing, 'Com o lembrete automático, a mensagem sai sozinha', 'Ligado em Retornos, a MIMO manda a mensagem pelo WhatsApp do salão no dia do prazo. Não manda para quem já tem horário marcado nem para quem pediu para não receber avisos.'],
]

export function AjudaRetorno({ rotulo = '', className = '' }) {
  const [aberta, setAberta] = useState(false)
  useEffect(() => {
    if (!aberta) return undefined
    const esc = (e) => { if (e.key === 'Escape') setAberta(false) }
    window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc)
  }, [aberta])
  return (
    <>
      <button type="button" className={'rt-ajuda' + (rotulo ? ' com-rotulo' : '') + (className ? ' ' + className : '')} onClick={() => setAberta(true)} aria-label="Como funciona o retorno" data-teste="rt-ajuda">
        <CircleHelp size={rotulo ? 16 : 18} aria-hidden="true" />{rotulo}
      </button>
      {aberta && (
        <Portal><div className="modal-fundo" onClick={() => setAberta(false)}>
          <div className="modal-caixa rt-ajuda-caixa" role="dialog" aria-modal="true" aria-labelledby="rt-ajuda-t" onClick={(e) => e.stopPropagation()} data-teste="rt-ajuda-caixa">
            <button type="button" className="modal-fechar" onClick={() => setAberta(false)} aria-label="Fechar"><X size={18} /></button>
            <span className="rt-ajuda-selo"><RefreshCw size={14} aria-hidden="true" /> Retornos</span>
            <h3 id="rt-ajuda-t">Como funciona o retorno</h3>
            <p className="muted">Cada serviço tem um tempo certo para a cliente voltar. A MIMO cuida para que ela não suma depois desse prazo.</p>
            <ol className="rt-ajuda-passos">
              {PASSOS.map(([Icone, titulo, texto], i) => (
                <li key={titulo}>
                  <span aria-hidden="true"><Icone size={18} /></span>
                  <div><strong>{i + 1}. {titulo}</strong><p>{texto}</p></div>
                </li>
              ))}
            </ol>
            <button type="button" className="btn btn-primary btn-block" onClick={() => setAberta(false)}>Entendi</button>
          </div>
        </div></Portal>
      )}
    </>
  )
}

const diaLongo = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit' })
const diaCurto = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
const primeiro = (n) => String(n ?? '').trim().split(' ')[0] || 'cliente'
const amanha = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toLocaleDateString('en-CA') }

// alvo: { appointment } (concluiu pela agenda) ou { comanda } (fechou no caixa). O banco responde com o dia do prazo
// e os horários livres da profissional, ou nada (serviço sem prazo ligado, cliente sem contato, volta já marcada):
// aí a pergunta não aparece e onNada avisa quem chamou.
export function JaMarcarRetorno({ alvo, dica = {}, onNada, onMarcou, onTem, semPergunta = false }) {
  const [sug, setSug] = useState(undefined)          // undefined = perguntando ao banco
  const [outroDia, setOutroDia] = useState('')       // o dia que ela escolheu no lugar do sugerido
  const [escolhendo, setEscolhendo] = useState(false)
  const [hora, setHora] = useState('')
  const [estado, setEstado] = useState('pergunta')   // pergunta | indo | marcado | depois
  const [erro, setErro] = useState('')
  const chave = alvo ? JSON.stringify(alvo) : ''
  useEffect(() => {
    if (!chave) return undefined
    let vivo = true
    supabase.rpc('retorno_sugerir', { ...JSON.parse(chave), ...(outroDia ? { dia: outroDia } : {}) }).then(({ data }) => {
      if (!vivo) return
      const s = data?.dia ? data : null
      setSug((antes) => (s ?? (outroDia ? antes : null)))
      setHora(s?.preferida ?? s?.horas?.[0] ?? '')
      if (!s && !outroDia) onNada?.()
      if (s) onTem?.()
    }, () => { if (vivo && !outroDia) { setSug(null); onNada?.() } })
    return () => { vivo = false }
  }, [chave, outroDia]) // eslint-disable-line react-hooks/exhaustive-deps
  if (!sug || estado === 'depois') return null
  const horas = sug.horas ?? []
  const cliente = primeiro(sug.cliente || dica.cliente)
  const servico = sug.servico || dica.servico || 'Esse serviço'
  const prof = primeiro(sug.profissional || dica.profissional || '')

  async function marcar() {
    setEstado('indo'); setErro('')
    const { data, error } = await supabase.rpc('retorno_marcar', { origem: sug.origem, dia: sug.dia, hora })
    if (error || data?.ok === false) { setErro(error?.message || data?.motivo || 'Não deu para marcar agora.'); setEstado('pergunta'); return }
    setEstado('marcado'); onMarcou?.()
  }

  if (estado === 'marcado') {
    return (
      <div className="rt-ja marcado" data-teste="rt-ja-marcado">
        <span className="rt-ja-ok" aria-hidden="true"><Check size={18} strokeWidth={3} /></span>
        <div>
          <strong>Retorno marcado</strong>
          <p>{diaLongo(sug.dia)} às {hora}{prof ? `, com ${prof}` : ''}. {cliente} recebe a confirmação e o lembrete um dia antes.</p>
        </div>
      </div>
    )
  }
  return (
    <div className="rt-ja" data-teste="rt-ja">
      <div className="rt-ja-topo">
        <span className="rt-ja-icone" aria-hidden="true"><RefreshCw size={18} /></span>
        <strong>{semPergunta ? `Retorno da ${cliente}` : `Já marcar o retorno da ${cliente}?`}</strong>
        <AjudaRetorno />
      </div>
      <p><b>{servico}</b> volta em {sug.prazo} dias{outroDia ? '. Dia escolhido: ' : ': '}<b>{diaLongo(sug.dia)}</b>{prof ? `, com ${prof}` : ''}.</p>
      {horas.length > 0
        ? <div className="rt-chips rt-ja-horas" role="group" aria-label="Horário">{horas.map((h) => <button key={h} type="button" className={h === hora ? 'on' : ''} onClick={() => setHora(h)}>{h}</button>)}</div>
        : <p className="rt-ja-nota">Sem horário livre nesse dia. Escolha outro dia.</p>}
      {escolhendo && <label className="rt-ja-dia">Outro dia<input type="date" min={amanha()} value={outroDia || sug.dia} onChange={(e) => e.target.value && setOutroDia(e.target.value)} /></label>}
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="rt-ja-acoes">
        {horas.length > 0 && <button type="button" className="btn btn-primary" onClick={marcar} disabled={estado === 'indo' || !hora} data-teste="rt-ja-marcar">{estado === 'indo' ? 'Marcando…' : `Marcar ${diaCurto(sug.dia)} às ${hora}`}</button>}
        {!escolhendo && <button type="button" className="btn btn-ghost" onClick={() => setEscolhendo(true)} data-teste="rt-ja-outro">Outro dia</button>}
        {!semPergunta && <button type="button" className="rt-ja-depois" onClick={() => setEstado('depois')} data-teste="rt-ja-depois">Agora não</button>}
      </div>
      {!semPergunta && <small className="rt-ja-nota">Se não marcar agora, ela aparece em Retornos quando o prazo chegar.</small>}
    </div>
  )
}

// A mesma pergunta, numa folha própria, para as telas que não têm onde encaixá-la (o Quadro, a agenda e a baixa da
// profissional). Se o banco disser que não é o caso de perguntar, a folha nem aparece.
export function RetornoAoConcluir({ alvo, dica, onFechar, onNada, titulo = '' }) {
  const [tem, setTem] = useState(false)
  if (!alvo) return null
  return (
    <Portal><div className="modal-fundo" style={tem ? undefined : { display: 'none' }} onClick={onFechar}>
      <div className="modal-caixa rt-folha" role="dialog" aria-modal="true" aria-label="Marcar o retorno" onClick={(e) => e.stopPropagation()} data-teste="rt-folha">
        <button type="button" className="modal-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        {titulo ? <p className="rt-feito neutro">{titulo}</p> : <p className="rt-feito"><Check size={17} strokeWidth={3} aria-hidden="true" /> Atendimento concluído</p>}
        <JaMarcarRetorno alvo={alvo} dica={dica} onNada={onNada ?? onFechar} onTem={() => setTem(true)} semPergunta={Boolean(titulo)} />
        <button type="button" className="btn btn-ghost btn-block" onClick={onFechar}>Fechar</button>
      </div>
    </div></Portal>
  )
}
