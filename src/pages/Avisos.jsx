import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { useNotificacoes } from '../context/NotificacoesContext'
import LimparAvisos from '../components/LimparAvisos'
import { X } from 'lucide-react'
import { homeDoPapel } from '../lib/roles'
import { lerTema, aplicarTema } from '../lib/tema'

// cada tipo de aviso tem sua cor — o mesmo vocabulário de estado
// usado na agenda, em vez de emoji
const TOM = {
  vaga_disponivel: 'menta',
  agenda_adiantada: 'azul',
  agendamento_confirmado: 'menta',
  agendamento_cancelado: 'carmim',
  agendamento_recusado: 'carmim',
  indicacao_creditada: 'latao',
  novo_agendamento: 'menta',
  afiliado_novo: 'latao',
  afiliado_cashback: 'latao',
  lembrete_agendamento: 'azul',
  pos_atendimento: 'menta',
  convite_retorno: 'latao',
}

export default function Avisos() {
  const { role, profile, recarregarPerfil } = useAuth()
  const { avisos, naoLidos, loading, marcarTodosLidos, apagarAviso } = useNotificacoes()
  const navigate = useNavigate()
  // 4.27: quem vem do painel do salão (a dona) continua no tema que escolheu lá
  const doPainel = role === 'admin'
  useEffect(() => {
    if (!doPainel) return
    aplicarTema(lerTema())
    return () => aplicarTema('claro')
  }, [doPainel])
  const [salvandoPref, setSalvandoPref] = useState(false)
  const [erroPref, setErroPref] = useState('')

  // a cliente manda nos próprios avisos: desligou, ninguém chama
  async function trocarPreferencia(aceita) {
    setSalvandoPref(true)
    const { error } = await supabase
      .from('profiles')
      .update({ accepts_reminders: aceita })
      .eq('id', profile.id)
    setSalvandoPref(false)
    if (error) setErroPref('Não deu para salvar: ' + error.message)
    else {
      setErroPref('')
      if (recarregarPerfil) recarregarPerfil()
    }
  }

  // abriu a caixa, leu tudo — só depois que os avisos chegaram
  useEffect(() => {
    if (role === 'profissional') return
    if (!loading && naoLidos > 0) marcarTodosLidos()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, naoLidos])

  // 3.90: a profissional tem a caixa dentro da área dela, com as abas (links antigos e o toque no push caem aqui)
  if (role === 'profissional') return <Navigate to="/pro/avisos" replace />

  return (
    <div className={'layout' + (doPainel ? ' avisos-do-painel' : '')}>
      <header className="topbar">
        <span className="brand-inline">
          <Link to={homeDoPapel(role)} className="back-link" aria-label="Voltar">
            ←
          </Link>
          Avisos
        </span>
      </header>

      <main className="content">
        {loading ? (
          <p className="muted">Carregando…</p>
        ) : avisos.length === 0 ? (
          <div className="card empty-state">
            <p>Nenhum aviso por aqui.</p>
            <p className="muted">
              Avisamos você quando algo mudar nos seus horários.
            </p>
          </div>
        ) : (
          <div className="aviso-list">
            <LimparAvisos className="limpar-avisos-topo" />
            {avisos.map((a) => (
              <div key={a.id} className="aviso-linha">
              <button
                className={a.read_at ? 'card aviso-row lido' : 'card aviso-row'}
                onClick={() => a.action_url && navigate(a.action_url)}
              >
                <span className={`aviso-tom tom-${TOM[a.kind] ?? 'latao'}`} />
                <span className="aviso-texto">
                  <strong>{a.title}</strong>
                  {a.body && <span className="muted">{a.body}</span>}
                  <span className="muted aviso-quando">{quando(a.created_at)}</span>
                </span>
                {!a.read_at && <span className="aviso-ponto" aria-hidden="true" />}
              </button>
              <button type="button" className="aviso-apagar" onClick={() => apagarAviso(a.id)} aria-label={`Apagar o aviso: ${a.title}`} title="Apagar" data-teste="apagar-aviso"><X size={15} /></button>
              </div>
            ))}
          </div>
        )}

        {role === 'cliente' && profile && (
          <section className="secao">
            <h3 className="secao-titulo">Como você quer ser avisada</h3>
            {erroPref && <div className="alert alert-error">{erroPref}</div>}
            <label className="card linha-ajuste linha-ajuste-solta">
              <span>
                <strong>Lembretes e convites</strong>
                <span className="muted">
                  Lembrete de véspera, obrigada pela visita e convite para
                  voltar. Desligando, sua profissional não consegue te chamar
                  pelo app.
                </span>
              </span>
              <span className="switch">
                <input
                  type="checkbox"
                  checked={profile.accepts_reminders !== false}
                  disabled={salvandoPref}
                  onChange={(e) => trocarPreferencia(e.target.checked)}
                />
                <span></span>
              </span>
            </label>
          </section>
        )}
      </main>
    </div>
  )
}

function quando(iso) {
  const d = new Date(iso)
  const minutos = Math.floor((Date.now() - d.getTime()) / 60000)
  if (minutos < 1) return 'agora'
  if (minutos < 60) return `há ${minutos} min`
  if (minutos < 60 * 24) return `há ${Math.floor(minutos / 60)} h`
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
}
