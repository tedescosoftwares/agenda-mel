import { useCallback, useEffect, useMemo, useState } from 'react'
import { RetornoAoConcluir } from './Retorno'
import { useDialogo } from '../context/DialogoContext'
import { supabase } from '../lib/supabase'
import AdiantarModal from './AdiantarModal'
import EncaixeModal from './EncaixeModal'
import { formatarCents } from '../lib/indicacao'
import { valorAoConcluir, informarValor, faltaValor, textoDoValor, aindaCorrige, podeCorrigirValor, naoVeioDepois } from '../lib/acoesDoHorario'
import { formatPreco, formatDuracao, toISODate } from '../lib/format'
import { SITUACAO_EQUIPE } from '../lib/situacoes'

const STATUS_LABEL = SITUACAO_EQUIPE

// Agenda de um dia — usada pelo admin (todas as profissionais ou uma
// filtrada) e pela própria profissional (só a agenda dela).
export default function AgendaDia({
  professionalId = null,
  salonId = null,          // a agenda da casa inteira: só os horários deste salão
  mostrarProfissional = false,
  diaInicial = null,
  // Quando quem hospeda a agenda já tem um botão "+" (a barra de baixo
  // do salão, por exemplo), ela abre o encaixe por aqui e pede para o
  // botão flutuante sumir — dois "+" na mesma tela é um a mais.
  pedidoDeEncaixe = 0,
  semFab = false,
  // 3.92: quem hospeda o encaixe fora daqui (o botão "Novo encaixe" da Agenda do salão) precisa
  // saber o dia que está na tela, e pede para recarregar quando o encaixe entra
  onDiaMudou = null,
  recarga = 0,
}) {
  const { confirmar, pedirValor } = useDialogo()
  const [retorno, setRetorno] = useState(null)
  const dias = useMemo(() => {
    const base = diaInicial ? new Date(diaInicial + 'T12:00:00') : new Date()
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base)
      d.setDate(base.getDate() + i)
      return d
    })
  }, [diaInicial])

  const [dataSel, setDataSel] = useState(() => diaInicial ?? toISODate(new Date()))
  const [appointments, setAppointments] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [mudandoId, setMudandoId] = useState(null)
  const [adiantando, setAdiantando] = useState(null)
  const [toleranciaMin, setToleranciaMin] = useState(15)
  const [encaixando, setEncaixando] = useState(false)
  // o relógio da tela: "Concluir" e "Não veio" dependem da hora, e a
  // profissional deixa a agenda aberta — sem isto o botão só apareceria
  // depois de sair e voltar
  const [agora, setAgora] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 60000)
    return () => clearInterval(t)
  }, [])

  const fetchAgenda = useCallback(async () => {
    let query = supabase
      .from('appointments')
      .select(
        '*, profiles (full_name, phone), services (name, price, duration_minutes), professionals (name), appointment_offers (id, status, proposed_start_time, expires_at)',
      )
      .eq('date', dataSel)
      .neq('status', 'cancelado')
      .order('start_time')


    if (professionalId) query = query.eq('professional_id', professionalId)
    if (salonId) query = query.eq('salon_id', salonId)

    const { data, error } = await query
    if (error) {
      setError('Erro ao carregar a agenda: ' + error.message)
    } else {
      setAppointments(data)
      setError('')
    }
    setLoading(false)
  }, [dataSel, professionalId, salonId])

  useEffect(() => {
    setLoading(true)
    fetchAgenda()
  }, [fetchAgenda, recarga])
  useEffect(() => { onDiaMudou?.(dataSel) }, [dataSel, onDiaMudou])

  // a tolerância de atraso é configurável por profissional
  useEffect(() => {
    if (!professionalId) return
    supabase
      .rpc('config_agenda_profissional', { prof: professionalId })
      .then(({ data }) => {
        if (data?.[0]?.no_show_tolerance_minutes != null) {
          setToleranciaMin(data[0].no_show_tolerance_minutes)
        }
      })
  }, [professionalId])

  // Ao concluir, se a cliente tem crédito de indicação, oferece o abatimento
  async function concluir(appt0) {
    // 4.43: serviço a combinar (ou "a partir de"): pergunta quanto ficou antes de concluir; dá para informar depois
    let appt = appt0
    const v = await valorAoConcluir(appt, pedirValor)
    if (!v.ok) { if (v.erro) setError(v.erro); return }
    if (v.cents != null) appt = { ...appt, price_cents: v.cents }
    if (v.cortesia) { mudarStatus(appt, 'concluido'); return }
    setMudandoId(appt.id)
    const { data: saldo } = await supabase.rpc('saldo_creditos', {
      cliente: appt.client_id,
    })

    if (saldo > 0) {
      const precoCents = appt.price_cents != null ? Number(appt.price_cents) : Math.round(Number(appt.services?.price ?? 0) * 100)
      const maximo = Math.min(saldo, precoCents || saldo)
      const usar = await confirmar({
        titulo: 'Ela tem crédito',
        texto: `${appt.profiles?.full_name ?? 'A cliente'} tem ${formatarCents(saldo)} de crédito. Abater ${formatarCents(maximo)} neste atendimento?`,
        ok: 'Abater', cancelar: 'Cobrar tudo',
      })
      if (usar) {
        const { error } = await supabase.rpc('usar_credito', {
          appt_id: appt.id,
          valor_cents: maximo,
        })
        if (error) {
          setError('Erro ao abater crédito: ' + error.message)
          setMudandoId(null)
          return
        }
      }
    }

    setMudandoId(null)
    mudarStatus(appt, 'concluido')
  }

  async function mudarStatus(appt, novo) {
    if (novo === 'faltou') {
      const ok = await confirmar({
        titulo: 'Ela não veio?',
        texto: `Marcar que ${appt.profiles?.full_name ?? 'a cliente'} não veio? O horário volta a ficar livre e quem está na lista de espera é avisada.`,
        ok: 'Marcar falta', perigo: true,
      })
      if (!ok) return
    }
    const pedido = appt.status === 'pendente'
    const quem = appt.profiles?.full_name ?? 'A cliente'
    const hora = appt.start_time.slice(0, 5)
    if (novo === 'cancelado') {
      const ok = await confirmar(pedido
        ? {
            titulo: appt.remarca_de ? 'Recusar a troca?' : 'Recusar este pedido?',
            texto: appt.remarca_de
              ? `${quem} pediu para trocar para as ${hora}. O horário de antes continua valendo e ela é avisada.`
              : `${quem}, às ${hora}. O horário volta a ficar livre e ela recebe o aviso para escolher outro.`,
            ok: 'Recusar', perigo: true,
          }
        : {
            titulo: 'Cancelar este horário?',
            texto: `${quem}, às ${hora}. O horário volta a ficar livre e ela é avisada.`,
            ok: 'Cancelar horário', perigo: true,
          })
      if (!ok) return
    }
    setMudandoId(appt.id)
    // 3.98.2: pedido (pendente) confirmado ou recusado passa por casa_decide, que avisa a cliente (app e WhatsApp) e,
    // se for troca, tira o horário de antes da agenda. Mudar o status direto não avisava ninguém.
    if (pedido && (novo === 'confirmado' || novo === 'cancelado')) {
      const { data, error } = await supabase.rpc('casa_decide', { appt: appt.id, aceitou: novo === 'confirmado' })
      setMudandoId(null)
      if (error) setError('Erro ao atualizar: ' + error.message)
      else if (data?.ok === false) setError(data.motivo ? 'Não deu: ' + data.motivo + '.' : 'Não deu para decidir esse pedido.')
      fetchAgenda()
      return
    }
    const { error } = await supabase
      .from('appointments')
      .update({ status: novo })
      .eq('id', appt.id)
    setMudandoId(null)
    if (error) setError('Erro ao atualizar: ' + error.message)
    else {
      fetchAgenda()
      // retorno (5.90): concluiu? pergunta se já quer marcar a volta
      if (novo === 'concluido') setRetorno({ alvo: { appointment: appt.id }, dica: { cliente: appt.profiles?.full_name ?? appt.guest_name, servico: appt.service_name || appt.services?.name, profissional: appt.professionals?.name } })
    }
  }

  async function perdoarFalta(appt) {
    const { data, error } = await supabase.rpc('perdoar_falta', { appt_id: appt.id })
    if (error) {
      setError('Erro ao perdoar: ' + error.message)
      return
    }
    if (data === 'ocupado') {
      setError('O horário já foi ocupado por outra pessoa — não dá para voltar atrás.')
      return
    }
    fetchAgenda()
  }

  async function cancelarConvite(oferta) {
    const ok = await confirmar({
      titulo: 'Desfazer o convite?',
      texto: `O das ${oferta.proposed_start_time.slice(0, 5)}. Se a cliente já tiver aceitado, o horário dela volta ao original.`,
      ok: 'Desfazer',
    })
    if (!ok) return
    const { error } = await supabase.rpc('cancelar_antecipacao', {
      oferta_id: oferta.id,
    })
    if (error) setError('Erro ao desfazer: ' + error.message)
    fetchAgenda()
  }

  const podeEncaixar = Boolean(professionalId) && !semFab

  useEffect(() => {
    if (pedidoDeEncaixe && professionalId) setEncaixando(true)
  }, [pedidoDeEncaixe, professionalId])

  // quem não veio não entra na previsão do dia; o valor é o congelado
  const previsao = appointments
    .filter((a) => a.status !== 'faltou')
    .reduce(
      (soma, a) =>
        soma +
        (a.price_cents != null
          ? a.price_cents / 100
          : Number(a.services?.price ?? 0)),
      0,
    )

  return (
    <>
      {retorno && <RetornoAoConcluir alvo={retorno.alvo} dica={retorno.dica} onFechar={() => setRetorno(null)} />}
      <div className="day-picker">
        {dias.map((d) => {
          const iso = toISODate(d)
          return (
            <button
              key={iso}
              className={iso === dataSel ? 'day-chip active' : 'day-chip'}
              onClick={() => setDataSel(iso)}
            >
              <span className="day-chip-nome">
                {d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}
              </span>
              <span className="day-chip-num">
                {String(d.getDate()).padStart(2, '0')}
              </span>
            </button>
          )
        })}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <p className="muted">Carregando…</p>
      ) : appointments.length === 0 ? (
        <div className="card empty-state">
          <p>Nenhum atendimento neste dia.</p>
          <p className="muted">Os agendamentos das clientes vão aparecer aqui.</p>
        </div>
      ) : (
        <>
          <p className="muted resumo-dia">
            {appointments.length}{' '}
            {appointments.length === 1 ? 'atendimento' : 'atendimentos'} · previsão{' '}
            {formatPreco(previsao)}
          </p>

          <div className="appt-list">
            {appointments.map((a) => (
              <div key={a.id} className="card appt-row appt-row-status">
                <div className="appt-time">
                  <span className="appt-hora">{a.start_time.slice(0, 5)}</span>
                  <span className="appt-dur">
                    {a.services ? formatDuracao(a.services.duration_minutes) : ''}
                  </span>
                </div>
                <div className="appt-info">
                  <span className="appt-cliente">
                    <span className="nome-txt">
                      {a.profiles?.full_name || a.guest_name || 'Cliente'}
                    </span>
                    {!a.client_id && <span className="badge badge-encaixe">encaixe</span>}
                    {a.pago_cents > 0 && <span className="badge badge-pago">{a.pago_cents < (a.price_cents ?? 0) ? 'sinal pago' : 'pago'}</span>}
                  </span>
                  <span className="appt-servico muted">
                    {a.service_name || a.services?.name}
                    {a.price_cents != null || a.services ? <> · <span className={faltaValor(a) ? 'ags-sem-valor' : undefined}>{textoDoValor(a, (c) => formatPreco(c / 100))}</span></> : ''}
                    {mostrarProfissional && a.professionals
                      ? ` · com ${a.professionals.name}`
                      : ''}
                  </span>
                  <div className="appt-btns">
                    {faltaValor(a) && (
                      <button className="btn-mini btn-mini-ok" disabled={mudandoId === a.id} onClick={async () => { const r = await informarValor(a, pedirValor); if (r.erro) setError(r.erro); else if (r.ok && !r.depois) fetchAgenda() }}>
                        Informar o valor
                      </button>
                    )}
                    {a.status === 'pendente' && (
                      <>
                        <button
                          className="btn-mini btn-mini-ok"
                          disabled={mudandoId === a.id}
                          onClick={() => mudarStatus(a, 'confirmado')}
                        >
                          Confirmar
                        </button>
                        <button
                          className="btn-mini btn-mini-nao"
                          disabled={mudandoId === a.id}
                          onClick={() => mudarStatus(a, 'cancelado')}
                        >
                          Recusar
                        </button>
                      </>
                    )}
                    {a.status === 'confirmado' && (
                      <>
                        {jaComecou(a, agora) && (
                          <button
                            className="btn-mini btn-mini-ok"
                            disabled={mudandoId === a.id}
                            onClick={() => concluir(a)}
                          >
                            Concluir
                          </button>
                        )}
                        {passouDaTolerancia(a, toleranciaMin, agora) && (
                          <button
                            className="btn-mini btn-mini-nao"
                            disabled={mudandoId === a.id}
                            onClick={() => mudarStatus(a, 'faltou')}
                          >
                            Não veio
                          </button>
                        )}
                        <button
                          className="btn-mini btn-mini-nao"
                          disabled={mudandoId === a.id}
                          onClick={() => mudarStatus(a, 'cancelado')}
                        >
                          Cancelar
                        </button>
                      </>
                    )}
                    {aindaCorrige(a, a.date, { agora }) && (
                      <button className="btn-mini btn-mini-neutro" disabled={mudandoId === a.id} data-teste="dia-nao-veio-depois"
                        onClick={async () => { const r = await naoVeioDepois(a, confirmar); if (r.erro) setError(r.erro); else if (r.ok) fetchAgenda() }}>
                        Não veio
                      </button>
                    )}
                    {podeCorrigirValor(a, a.date, { agora }) && (
                      <button className="btn-mini btn-mini-neutro" disabled={mudandoId === a.id} data-teste="dia-corrigir-valor"
                        onClick={async () => { const r = await informarValor(a, pedirValor, { corrigindo: true }); if (r.erro) setError(r.erro); else if (r.ok && !r.depois) fetchAgenda() }}>
                        Corrigir o valor
                      </button>
                    )}
                    {a.status === 'faltou' && (
                      <button
                        className="btn-mini btn-mini-neutro"
                        disabled={mudandoId === a.id}
                        onClick={() => perdoarFalta(a)}
                      >
                        Perdoar falta
                      </button>
                    )}
                    {podeAdiantar(a) &&
                      (convitePendente(a) ? (
                        <button
                          className="btn-mini btn-mini-neutro"
                          onClick={() => cancelarConvite(convitePendente(a))}
                        >
                          Aguardando resposta · desfazer
                        </button>
                      ) : (
                        <button
                          className="btn-mini btn-mini-neutro"
                          onClick={() => setAdiantando(a)}
                        >
                          Adiantar
                        </button>
                      ))}
                  </div>
                </div>
                <span className={`badge badge-${a.status}`}>
                  {STATUS_LABEL[a.status] ?? a.status}
                </span>
              </div>
            ))}
          </div>
        </>
      )}

      {podeEncaixar && (
        <button
          className="fab"
          onClick={() => setEncaixando(true)}
          aria-label="Encaixar atendimento"
        >
          +
        </button>
      )}

      {encaixando && (
        <EncaixeModal
          professionalId={professionalId}
          data={dataSel}
          onFechar={() => setEncaixando(false)}
          onPronto={() => {
            setEncaixando(false)
            fetchAgenda()
          }}
        />
      )}

      {adiantando && (
        <AdiantarModal
          appt={adiantando}
          onFechar={() => setAdiantando(null)}
          onPronto={() => {
            setAdiantando(null)
            fetchAgenda()
          }}
        />
      )}
    </>
  )
}

// só faz sentido adiantar o que ainda não começou
function podeAdiantar(a) {
  return a.status === 'pendente' || a.status === 'confirmado'
}

// o horário marcado, no fuso do aparelho (date + start_time, sem Z)
function inicioDe(a) {
  return new Date(`${a.date}T${a.start_time}`).getTime()
}

// "Concluir" só depois que o horário começou: antes disso um toque
// errado fechava um atendimento que nem aconteceu (o banco também recusa)
function jaComecou(a, agora) {
  return agora >= inicioDe(a)
}

// "Não veio" só aparece depois do horário marcado + tolerância
function passouDaTolerancia(a, toleranciaMin, agora) {
  return agora > inicioDe(a) + toleranciaMin * 60000
}

function convitePendente(a) {
  return (a.appointment_offers ?? []).find(
    (o) => o.status === 'pendente' && new Date(o.expires_at) > new Date(),
  )
}
