import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { homeDoPapel } from '../lib/roles'
import { AMBIENTE, ambienteDoPapel } from '../lib/ambiente'
import AmbienteErrado from './AmbienteErrado'
import Aguardando from '../pages/pro/Aguardando'
import AceiteGate from './AceiteGate'
import { precisaCompletar } from '../lib/oauth'
import { guardarDepois } from '../lib/convite'

// permitirSemVinculo: a tela "Entrar numa agenda" é a única que uma
// cliente sem vínculo pode ver. Todas as outras mandam para lá.
export default function ProtectedRoute({ children, requireRole, permitirSemVinculo = false, permitirPrimeiroAcesso = false, permitirOnboarding = false, permitirSemTelefone = false }) {
  const { user, role, loading, vinculos, profile, erroRede, recarregarVinculos, salao, negocio, professional, acesso, mestre } = useAuth()
  const { pathname, search } = useLocation()

  if (loading) {
    return (
      <div className="page-center">
        <p className="muted">Carregando…</p>
      </div>
    )
  }

  if (!user) {
    // 5.90.2: o link de avaliar que chega no WhatsApp (/cliente/agendamento/<id>?avaliar=1) aberto por quem não está
    // logada: guarda o destino, e depois de entrar ela cai na avaliação, não na Home
    if (AMBIENTE !== 'pro' && /^\/cliente\/agendamento\//.test(pathname)) guardarDepois(pathname + search)
    return <Navigate to={AMBIENTE === 'pro' ? '/pro/entrar' : '/login'} replace />
  }

  // profissional no endereço da cliente (ou o contrário): avisa, não pula
  const certo = ambienteDoPapel(role)
  if (certo && certo !== AMBIENTE) return <AmbienteErrado role={role} />

  // a cliente que entrou pelo Google (3.60) ainda não disse o WhatsApp: pede antes de tudo
  if (!permitirSemTelefone && precisaCompletar(user, profile)) return <Navigate to="/cliente/completar" replace />

  // a primeira entrada explica as permissões e recolhe o aceite (064);
  // a plataforma é painel de PC e não passa por ela
  if (!permitirPrimeiroAcesso && profile && !profile.primeiro_acesso_em && role !== 'plataforma' && !mestre) {
    return <Navigate to="/bem-vinda" replace />
  }

  // o negócio novo passa pelo onboarding (114) antes do painel; só a dona
  const meu = negocio ?? salao
  if (!permitirOnboarding && meu && !meu.onboarding_concluido_em && meu.owner_id === user.id && (role === 'admin' || role === 'profissional')) {
    return <Navigate to="/onboarding" replace />
  }

  // 2.81: depois que serviços/equipe ficaram prontos e a dona chegou à
  // decisão final, o fluxo é preso. Refresh, botão voltar ou URL digitada
  // voltam para a tela de ativação até escolher teste ou confirmar pagamento.
  // (o /onboarding fica de fora: é lá que a animação roda e a ativação aparece;
  //  derrubar a página no meio cortava a animação em 2 s e mandava pra Configurar)
  // (4.94: a Plataforma em modo master não fica presa na ativação: ela precisa ver o painel)
  if (role === 'admin' && !mestre && acesso?.ativacao_pendente && pathname !== '/admin/configurar' && !pathname.startsWith('/onboarding')) {
    return <Navigate to="/admin/configurar?etapa=ativacao" replace />
  }

  // a profissional cuja agenda o salão ainda não liberou (rascunho) ou desativou (119)
  if (role === 'profissional' && professional && (professional.situacao === 'rascunho' || professional.situacao === 'inativa')) {
    return <Aguardando situacao={professional.situacao} />
  }

  const donaAtende = requireRole === 'profissional' && role === 'admin' && Boolean(professional)
  if (requireRole && role !== requireRole && !donaAtende) {
    return <Navigate to={homeDoPapel(role)} replace />
  }

  // cliente: só mando para o QR quando SEI que não há agenda. Enquanto
  // não sei (rede falhou), espero e ofereço tentar de novo.
  if (role === 'cliente' && !permitirSemVinculo && vinculos === null) {
    return (
      <div className="page-center">
        <div className="card login-card sem-rede">
          <p className="muted">{erroRede ? 'Sem conexão agora.' : 'Carregando suas agendas…'}</p>
          {erroRede && <button className="btn btn-primary btn-block" onClick={() => recarregarVinculos?.()}>Tentar de novo</button>}
        </div>
      </div>
    )
  }
  if (role === 'cliente' && !permitirSemVinculo && vinculos.length === 0) {
    // 5.87: sem salão ela não para mais numa tela de bloqueio: vai para o início, que recebe e explica
    return <Navigate to="/cliente/home" replace />
  }

  // termos novos publicados pela plataforma (120): aceita antes de seguir
  return <AceiteGate>{children}</AceiteGate>
}
