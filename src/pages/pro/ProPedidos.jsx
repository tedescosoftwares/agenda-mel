import { useCallback, useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import ProShell from '../../components/ProShell'
import SemFicha from './SemFicha'
import FilaEspera from '../../components/FilaEspera'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Repeat } from 'lucide-react'
import { pode } from '../../lib/equipe'
import FichaCliente from '../../components/FichaCliente'
import { ehDaEquipe, useMeuSalao } from '../../lib/meuSalao'

// Pedidos pendentes (tela 16): duas abas — o que espera o seu sim, e
// quem está na fila de espera. Cada pedido mostra quanto tempo falta
// para o prazo vencer, porque passado o prazo o sistema decide sozinho
// do jeito que ela configurou embaixo.

function prazo(min) {
  if (min == null) return ''
  if (min <= 0) return 'vencendo'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60), m = min % 60
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`
}

export default function ProPedidos() {
  const { professional, negocio } = useAuth()
  const equipe = ehDaEquipe({ professional, negocio })
  // 4.11: a profissional da equipe responde os próprios pedidos quando o salão deixa a confirmação com ela
  const meuSalao = useMeuSalao()
  const confirma = meuSalao?.aceite_modo === 'profissional'
  const soVer = equipe && !confirma
  const [aba, setAba] = useState('pendentes')
  const [pedidos, setPedidos] = useState([])
  const [cfg, setCfg] = useState(null)
  const [respondendo, setRespondendo] = useState('')
  const [erro, setErro] = useState('')
  const [loading, setLoading] = useState(true)
  const profId = professional?.id

  const buscar = useCallback(async () => {
    if (!profId || soVer) return
    const [lista, conf] = await Promise.all([
      supabase.rpc('meus_pedidos'),
      supabase.from('professionals').select('aceite_manual, minutos_para_aceitar, ao_expirar, confirmar_historico_ruim').eq('id', profId).maybeSingle(),
    ])
    if (lista.error) setErro(lista.error.message)
    else { setPedidos(lista.data ?? []); setCfg(conf.data ?? null); setErro('') }
    setLoading(false)
  }, [profId, soVer])
  useEffect(() => { buscar() }, [buscar])

  if (!professional) return <SemFicha />
  // 3.91: no modo "a casa confirma", a profissional da equipe só vê a agenda; quem responde os pedidos é o salão
  if (equipe && !meuSalao) return <ProShell titulo="Pedidos"><p className="muted">Carregando…</p></ProShell>
  if (soVer) return <Navigate to="/pro/agenda" replace />

  async function responder(id, aceitou) {
    setRespondendo(id)
    const { error } = await supabase.rpc('responder_pedido', { appt: id, aceitou })
    if (error) setErro(error.message)
    else await buscar()
    setRespondendo('')
  }

  async function salvar(mudanca) {
    const { error } = await supabase.from('professionals').update(mudanca).eq('id', profId)
    if (error) setErro(error.message)
    else setCfg((c) => ({ ...c, ...mudanca }))
  }

  return (
    <ProShell titulo={equipe ? 'Pedidos' : 'Pedidos pendentes'} voltar={equipe ? undefined : '/pro/agenda'}>
      {equipe && (
        <div className="page-head pe-pedidos-topo">
          <h2>Pedidos esperando você</h2>
          <p className="muted">No {meuSalao?.name ?? 'salão'}, quem confirma os horários é você. A cliente é avisada na hora da sua resposta.</p>
        </div>
      )}
      {!equipe && <div className="abas">
        <button className={aba === 'pendentes' ? 'aba active' : 'aba'} onClick={() => setAba('pendentes')}>Pendentes{pedidos.length ? ` (${pedidos.length})` : ''}</button>
        <button className={aba === 'fila' ? 'aba active' : 'aba'} onClick={() => setAba('fila')}>Fila de espera</button>
      </div>}

      {erro && <div className="alert alert-error">{erro}</div>}

      {aba === 'fila' && <FilaEspera professionalId={profId} />}

      {aba === 'pendentes' && (loading ? <p className="muted">Carregando…</p> : pedidos.length === 0 ? (
        <div className="card empty-state"><p>Nenhum pedido esperando você.</p><p className="muted">{equipe ? 'Quando uma cliente marcar com você, o pedido aparece aqui e chega um aviso no seu celular.' : 'Quando uma cliente marcar, aparece aqui e no seu WhatsApp.'}</p></div>
      ) : (
        <div className="cliente-list">
          {pedidos.map((p) => (
            <div key={p.appointment_id} className={'card pedido-card' + (p.remarcacao ? ' troca' : '')}>
              <div className="pedido-topo">
                <strong>{p.cliente}</strong>
                <span className={'pedido-prazo' + (p.faltam_min != null && p.faltam_min < 30 ? ' urgente' : '')}>⏱ {prazo(p.faltam_min)}</span>
              </div>
              <span className="pedido-servico">{p.remarcacao ? <><Repeat size={13} /> Quer remarcar · </> : null}{p.servico}</span>
              <FichaCliente modo="linha" atendimentos={p.ficha?.comigo?.concluidos ?? p.atendimentos} faltas={p.ficha?.comigo?.faltas ?? p.faltas} cancelamentos={p.ficha?.comigo?.cancelamentos ?? p.cancelamentos} tardios={p.ficha?.comigo?.cancelamentos_tardios ?? 0} remarcacoes={p.ficha?.comigo?.remarcacoes ?? p.remarcacoes} outras={p.ficha ? p.ficha.outras : undefined} compacta />
            {p.por_historico && <span className="pedido-historico">Passou por você porque ela já faltou ou cancelou com você.</span>}
              {p.remarcacao ? (
                <>
                  <span className="muted pedido-era">era {p.antes}</span>
                  <span className="pedido-quer">quer {p.quando}</span>
                </>
              ) : (
                <span className="muted">{p.quando}</span>
              )}
              <div className="pedido-acoes">
                {!pode(professional, 'confirmar') ? <span className="muted pedido-so-ver">O salão confirma os pedidos por você.</span> : <>
                <button className="btn btn-ghost" disabled={respondendo === p.appointment_id} onClick={() => responder(p.appointment_id, false)}>{p.remarcacao ? 'Manter como está' : 'Recusar'}</button>
                <button className="btn btn-primary" disabled={respondendo === p.appointment_id} onClick={() => responder(p.appointment_id, true)}>{p.remarcacao ? 'Aceitar troca' : 'Aceitar'}</button></>}
              </div>
            </div>
          ))}
        </div>
      ))}

      {/* 5.9: a profissional de equipe também ajusta, quando o salão deixa a confirmação com cada uma */}
      {aba === 'pendentes' && cfg && (!equipe || confirma) && (
        <>
          <h3 className="secao-titulo">Como você aprova</h3>
          <div className="card cl-ajuste">
            <div className="cliente-info">
              <span className="cliente-nome"><span className="nome-txt">Pedir minha confirmação</span></span>
              <span className="muted cliente-meta">Desligado, todo horário entra confirmado direto</span>
            </div>
            <button className={'switch' + (cfg.aceite_manual ? ' on' : '')} role="switch" aria-checked={cfg.aceite_manual} onClick={() => salvar({ aceite_manual: !cfg.aceite_manual })} aria-label="Pedir minha confirmação" />
          </div>
          {!cfg.aceite_manual && (
            <div className="card cl-ajuste">
              <div className="cliente-info">
                <span className="cliente-nome"><span className="nome-txt">Quem já faltou ou cancelou comigo passa pela minha confirmação</span></span>
                <span className="muted cliente-meta">Mesmo com o automático ligado, o pedido dessa cliente vem para você decidir, com a ficha dela na frente. Para ela é só "aguardando confirmação".</span>
              </div>
              <button className={'switch' + (cfg.confirmar_historico_ruim !== false ? ' on' : '')} role="switch" aria-checked={cfg.confirmar_historico_ruim !== false} onClick={() => salvar({ confirmar_historico_ruim: cfg.confirmar_historico_ruim === false })} aria-label="Quem já faltou passa pela minha confirmação" />
            </div>
          )}
          {cfg.aceite_manual && (
            <div className="card">
              <p className="muted" style={{ margin: '0 0 0.5rem', fontSize: '0.85rem' }}>Tempo limite para responder</p>
              <div className="filtro-chips">
                {[30, 60, 120, 240, 480].map((m) => (
                  <button key={m} className={cfg.minutos_para_aceitar === m ? 'chip active' : 'chip'} onClick={() => salvar({ minutos_para_aceitar: m })}>{prazo(m)}</button>
                ))}
              </div>
              <p className="muted" style={{ margin: '0.9rem 0 0.5rem', fontSize: '0.85rem' }}>Se o tempo passar</p>
              <div className="filtro-chips">
                <button className={cfg.ao_expirar === 'confirma' ? 'chip active' : 'chip'} onClick={() => salvar({ ao_expirar: 'confirma' })}>confirmar sozinho</button>
                <button className={cfg.ao_expirar === 'cancela' ? 'chip active' : 'chip'} onClick={() => salvar({ ao_expirar: 'cancela' })}>cancelar</button>
              </div>
            </div>
          )}
        </>
      )}
    </ProShell>
  )
}
