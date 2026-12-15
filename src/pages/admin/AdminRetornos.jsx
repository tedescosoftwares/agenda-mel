import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BellRing, CalendarPlus, Check, ChevronDown, Clock, MessageCircle, RefreshCw, Settings2, TrendingUp } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import '../../retornos.css'
import { AjudaRetorno, RetornoAoConcluir } from '../../components/Retorno'

// Retornos (5.90): quem está na hora de voltar. Cada serviço tem o seu prazo de volta (Serviços); aqui o salão vê
// quem chega no prazo esta semana, quem passou dele, quem já foi chamada e quem voltou. O lembrete automático manda a
// mensagem pelo WhatsApp do salão na hora certa; a lista serve para acompanhar e para chamar à mão quem ficou.
const iniciais = (n) => String(n ?? '').split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase()
const dia = (iso) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }).replace('.', '') : '')
const real = (v) => Number(v ?? 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const ABAS = [['chamar', 'Para chamar'], ['chamadas', 'Já chamadas'], ['voltaram', 'Voltaram']]
const QUANDO = [[0, 'No dia do prazo'], [3, '3 dias antes'], [7, '7 dias antes']]
const LIMITE = [10, 20, 30]

function prazo(c) {
  if (c.atraso > 0) return { texto: `atrasada ${c.atraso} ${c.atraso === 1 ? 'dia' : 'dias'}`, tom: 'atrasada' }
  if (c.faltam === 0) return { texto: 'é hoje', tom: 'hoje' }
  return { texto: `em ${c.faltam} ${c.faltam === 1 ? 'dia' : 'dias'}`, tom: 'semana' }
}

export default function AdminRetornos() {
  const { salao } = useAuth()
  const [d, setD] = useState(null)
  const [aba, setAba] = useState('chamar')
  const [ajustando, setAjustando] = useState(false)
  const [indo, setIndo] = useState('')
  const [aviso, setAviso] = useState(null)       // { tom: 'ok' | 'erro', texto }
  const [marcando, setMarcando] = useState(null) // a linha da lista em que ela tocou em "Marcar para ela"
  const ler = useCallback(() => { if (salao?.id) supabase.rpc('retornos_do_salao', { salao: salao.id }).then(({ data }) => setD(data ?? {}), () => setD({})) }, [salao?.id])
  useEffect(() => { ler() }, [ler])

  const cfg = d?.config ?? {}
  async function salvar(novo) {
    setD((x) => ({ ...x, config: { ...x.config, ...novo } }))
    await supabase.rpc('retornos_config_salvar', { salao: salao.id, cfg: novo })
  }
  // "Chamar agora": com o WhatsApp do salão conectado a mensagem entra na fila; sem ele, o banco devolve o texto
  // pronto e o WhatsApp da própria dona abre com ele escrito.
  async function chamar(c) {
    setIndo(c.id); setAviso(null)
    const { data, error } = await supabase.rpc('retorno_chamar', { retorno: c.id })
    setIndo('')
    if (error || data?.ok === false) { setAviso({ tom: 'erro', texto: error?.message || data?.motivo || 'Não deu para chamar agora.' }); return }
    if (data?.enviado) setAviso({ tom: 'ok', texto: `Mensagem para ${c.nome.split(' ')[0]} na fila do WhatsApp do salão.` })
    else if (data?.telefone && data?.texto) {
      window.open(`https://wa.me/${String(data.telefone).replace(/\D/g, '')}?text=${encodeURIComponent(data.texto)}`, '_blank', 'noopener')
      setAviso({ tom: 'ok', texto: `Abrimos o seu WhatsApp com a mensagem para ${c.nome.split(' ')[0]} pronta. É só enviar.` })
    }
    ler()
  }

  const lista = aba === 'chamar' ? d?.para_chamar : aba === 'chamadas' ? d?.chamadas : d?.voltaram
  const r = d?.resumo ?? {}
  const exemplo = d?.para_chamar?.[0]
  return (
    <AdminShell>
      <div className="rt" data-teste="retornos">
        <header className="rt-cab">
          <div>
            <h1>Retornos</h1>
            <p className="muted">Quem está na hora de voltar. A MIMO lembra a cliente no WhatsApp e você acompanha por aqui.</p>
          </div>
          <AjudaRetorno rotulo="Como funciona" />
        </header>

        <section className="rt-resumo" aria-label="Resumo">
          <div><b>{r.semana ?? 0}</b><span>para voltar esta semana</span></div>
          <div className="atrasada"><b>{r.atrasadas ?? 0}</b><span>passaram do prazo</span></div>
          <div><b>{r.chamadas ?? 0}</b><span>chamadas, sem resposta</span></div>
          <div className="voltou"><b>{r.voltaram ?? 0}</b><span>voltaram este mês{r.valor ? ` · ${real(r.valor)}` : ''}</span></div>
        </section>

        <section className={'rt-auto' + (cfg.ligado ? ' ligado' : '')} data-teste="rt-auto">
          <div className="rt-auto-linha">
            <span className="rt-auto-icone" aria-hidden="true"><BellRing size={20} /></span>
            <div className="rt-auto-texto">
              <strong>Lembrete automático {cfg.ligado ? 'ligado' : 'desligado'}</strong>
              <small>{cfg.ligado
                ? `Sai ${QUANDO.find((q) => q[0] === cfg.dias_antes)?.[1].toLowerCase() ?? 'no dia do prazo'}, pelo WhatsApp do salão, depois das ${cfg.hora ?? '10:00'}. Até ${cfg.limite ?? 20} por dia.`
                : 'Ninguém é avisada sozinha. Você chama uma a uma pela lista abaixo.'}</small>
              {d && cfg.canal_ok === false && <small className="rt-auto-falta" data-teste="rt-sem-canal">O lembrete só sai sozinho com o WhatsApp do salão conectado. <Link to="/admin/whatsapp">Conectar</Link></small>}
            </div>
            <button type="button" className={'switch' + (cfg.ligado ? ' on' : '')} role="switch" aria-checked={Boolean(cfg.ligado)} aria-label="Lembrete automático" onClick={() => salvar({ ligado: !cfg.ligado })} />
            <button type="button" className="rt-auto-ajustar" aria-expanded={ajustando} onClick={() => setAjustando(!ajustando)}><Settings2 size={15} aria-hidden="true" /> Ajustar <ChevronDown size={14} aria-hidden="true" /></button>
          </div>
          {ajustando && (
            <div className="rt-auto-ajustes" data-teste="rt-ajustes">
              <div className="rt-auto-campos">
                <div className="rt-campo">
                  <span>Quando avisar</span>
                  <div className="rt-chips">{QUANDO.map(([v, t]) => <button key={v} type="button" className={cfg.dias_antes === v ? 'on' : ''} onClick={() => salvar({ dias_antes: v })}>{t}</button>)}</div>
                </div>
                <div className="rt-campo">
                  <span>Limite por dia</span>
                  <div className="rt-chips">{LIMITE.map((v) => <button key={v} type="button" className={cfg.limite === v ? 'on' : ''} onClick={() => salvar({ limite: v })}>{v} mensagens</button>)}</div>
                  <small>Um limite baixo protege o número do salão.</small>
                </div>
                <div className="rt-campo">
                  <span>Se ela não responder</span>
                  <div className="rt-chips">
                    <button type="button" className={!cfg.segunda ? 'on' : ''} onClick={() => salvar({ segunda: false })}>Não insistir</button>
                    <button type="button" className={cfg.segunda ? 'on' : ''} onClick={() => salvar({ segunda: true })}>Lembrar mais uma vez, 7 dias depois</button>
                  </div>
                </div>
                <ul className="rt-travas">
                  <li><Check size={14} aria-hidden="true" /> Não manda para quem já tem horário marcado</li>
                  <li><Check size={14} aria-hidden="true" /> Respeita quem pediu para não receber avisos</li>
                  <li><Check size={14} aria-hidden="true" /> Uma mensagem por retorno, nunca de madrugada</li>
                </ul>
              </div>
              <div className="rt-previa" aria-label="Como a mensagem chega">
                <small>Como chega para a cliente</small>
                <div className="rt-zap">
                  <div className="rt-zap-topo"><span>{iniciais(salao?.name)}</span><b>{salao?.name}</b></div>
                  <p className="rt-bolha">Oi, {exemplo?.nome?.split(' ')[0] ?? 'Marina'}! 💗 Já faz {exemplo?.dias ?? 21} dias da sua <b>{exemplo?.servico ?? 'Esmaltação em gel'}</b> com a {exemplo?.profissional?.split(' ')[0] ?? 'Ana'} aqui no {salao?.name}.<br /><br />Quer deixar o próximo horário marcado? É só responder aqui ou tocar no link:<br /><u>{d?.link ?? 'studiomel.mimo.com.vc'}</u><i>10:00</i></p>
                  {cfg.assistente && <><p className="rt-bolha dela">Quero sim! Tem sexta à tarde?<i>10:12</i></p>
                  <p className="rt-bolha">Tem sim! Sexta com a Ana tem 14:00 e 16:30. Qual prefere?<i>10:12</i></p></>}
                </div>
                <small className="muted">{cfg.assistente ? 'Quando ela responde, a assistente do salão continua a conversa e marca.' : 'Quando ela responde, a conversa chega no WhatsApp do salão, para você combinar o horário.'}</small>
              </div>
            </div>
          )}
        </section>

        {aviso && <div className={'alert ' + (aviso.tom === 'erro' ? 'alert-error' : 'alert-info')} role="status" data-teste="rt-aviso">{aviso.texto}</div>}
        {d && cfg.servicos_com_prazo === 0 && (
          <div className="card rt-comeco" data-teste="rt-comeco">
            <strong>Para começar, ligue o prazo de retorno nos serviços</strong>
            <p>Em cada serviço, ligue "Lembrar a cliente de voltar" e diga de quanto em quanto tempo ela volta. A lista daqui se monta sozinha a partir dos atendimentos concluídos.</p>
            <Link to="/admin/servicos" className="btn btn-primary btn-sm">Ir para Serviços</Link>
          </div>
        )}

        <div className="rt-abas" role="tablist">
          {ABAS.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={aba === k} className={aba === k ? 'on' : ''} onClick={() => setAba(k)}>{t} <em>{(k === 'chamar' ? d?.para_chamar : k === 'chamadas' ? d?.chamadas : d?.voltaram)?.length ?? 0}</em></button>)}
        </div>

        {d === null ? <p className="muted">Carregando…</p> : !lista?.length ? (
          <div className="card rt-vazio">{aba === 'chamar' ? 'Ninguém para chamar agora. Quando uma cliente chegar no prazo de volta do serviço, ela aparece aqui.' : aba === 'chamadas' ? 'Ninguém aguardando resposta.' : 'Quando uma cliente chamada marcar de novo, ela aparece aqui.'}</div>
        ) : (
          <div className="rt-lista">
            {lista.map((c) => {
              const p = prazo(c)
              return (
                <article key={c.id} className="card rt-linha" data-teste="rt-linha">
                  <span className="rt-avatar" aria-hidden="true">{iniciais(c.nome)}</span>
                  <div className="rt-quem">
                    <strong>{c.nome}{aba === 'chamar' && <em className={'rt-prazo ' + p.tom}>{p.texto}</em>}</strong>
                    <span>{c.servico} com {c.profissional?.split(' ')[0]} · última vez {dia(c.ultima)} (há {c.dias} dias)</span>
                    {aba === 'chamar' && c.auto && <small className="rt-auto-nota"><Clock size={12} aria-hidden="true" /> lembrete automático sai {c.auto}</small>}
                    {aba === 'chamadas' && <small className="rt-auto-nota"><MessageCircle size={12} aria-hidden="true" /> chamada {dia(c.chamada_em)}{c.como === 'auto' ? ', pelo lembrete automático' : ', pelo salão'}</small>}
                    {aba !== 'voltaram' && c.pode === false && <small className="rt-auto-nota">{c.motivo === 'sem_whatsapp' ? 'sem WhatsApp cadastrado: não dá para chamar' : 'pediu para não receber avisos'}</small>}
                    {aba === 'voltaram' && <small className="rt-auto-nota voltou"><TrendingUp size={12} aria-hidden="true" /> marcou para {dia(c.marcou_para)}{c.valor ? ` · ${real(c.valor)}` : ''}</small>}
                  </div>
                  <div className="rt-acoes">
                    {aba !== 'voltaram' && c.pode !== false && <button type="button" className="btn btn-primary btn-sm" onClick={() => chamar(c)} disabled={indo === c.id} data-teste="rt-chamar"><MessageCircle size={15} aria-hidden="true" /> {indo === c.id ? 'Enviando…' : aba === 'chamadas' ? 'Chamar de novo' : 'Chamar agora'}</button>}
                    {aba !== 'voltaram' && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setMarcando(c)} data-teste="rt-marcar"><CalendarPlus size={15} aria-hidden="true" /> Marcar para ela</button>}
                    {aba === 'voltaram' && <span className="rt-voltou"><RefreshCw size={14} aria-hidden="true" /> voltou</span>}
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
      {marcando && <RetornoAoConcluir titulo={`Marcar a volta da ${marcando.nome.split(' ')[0]}`} alvo={{ appointment: marcando.id }} dica={{ cliente: marcando.nome, servico: marcando.servico, profissional: marcando.profissional }}
        onFechar={() => { setMarcando(null); ler() }} onNada={() => { setMarcando(null); setAviso({ tom: 'erro', texto: 'Não achamos horário para sugerir. Marque pela Agenda.' }) }} />}
    </AdminShell>
  )
}
