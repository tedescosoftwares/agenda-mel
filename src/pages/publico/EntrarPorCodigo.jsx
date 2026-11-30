import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { LogoMimo } from '../../components/icons'
import { extrairCodigo, guardarConvite, guardarDepois, tomarDepois } from '../../lib/convite'
import { iniciais } from '../../lib/booking'
import BotaoGoogle from '../../components/BotaoGoogle'
import VitrineDoSalao from './VitrineDoSalao'
import { erroDoRetornoOAuth, precisaCompletar } from '../../lib/oauth'

// /v/ANA7K2 — o que está dentro do QR e o que vai no link do WhatsApp.
// Diz quem convidou e leva para o lugar certo:
//   logada como cliente  -> entra na agenda agora
//   logada como equipe   -> avisa para trocar de conta
//   sem conta            -> guarda o código e manda criar conta (o
//                           código vai junto no cadastro e o vínculo
//                           nasce no servidor), entrar, ou continuar com
//                           o Google (3.60: volta logada aqui, o vínculo
//                           nasce no app e o WhatsApp é pedido em seguida)
//
// No endereço próprio do salão (studiomel.mimo.com.vc, 2.80) chega com o
// código e o alvo já resolvidos, por props.
export default function EntrarPorCodigo({ codigo: codigoPronto, alvo: alvoPronto }) {
  const { codigo: bruto } = useParams()
  const navigate = useNavigate()
  const { user, role, loading, recarregarVinculos, profile } = useAuth()
  const codigo = codigoPronto ?? extrairCodigo(bruto)
  // 3.79: a página pública do salão manda ?depois= (o serviço que ela quis marcar); vale também na volta do Google
  const [q] = useSearchParams()
  const depois = q.get('depois')
  useEffect(() => { if (depois) guardarDepois(depois) }, [depois])
  const [alvo, setAlvo] = useState(alvoPronto ?? undefined)
  const [erro, setErro] = useState(() => erroDoRetornoOAuth())
  const [entrando, setEntrando] = useState(false)

  useEffect(() => {
    if (!codigo) { setAlvo(null); return }
    guardarConvite(codigo)
    if (alvoPronto) { setAlvo(alvoPronto); return }
    supabase.rpc('resolver_codigo', { chave: codigo }).then(({ data }) => setAlvo(data ?? null))
  }, [codigo, alvoPronto])

  async function entrar() {
    setEntrando(true); setErro('')
    const { data, error } = await supabase.rpc('vincular', { codigo, jeito: 'link' })
    setEntrando(false)
    if (error) { setErro(error.message); return }
    if (!data?.ok) { setErro(data?.motivo || 'não deu para entrar'); return }
    await recarregarVinculos?.()
    navigate(tomarDepois() ?? '/cliente/home', { replace: true })
  }

  if (loading || alvo === undefined) return <div className="page-center"><p className="muted">Carregando…</p></div>
  // voltou do Google sem WhatsApp: o vínculo já nasceu (AuthContext); falta só o número
  if (user && precisaCompletar(user, profile)) return <Navigate to="/cliente/completar" replace />
  // 4.69: o salão sem endereço próprio (nome.mimo.com.vc) também abre a página nova por aqui: quem leu o QR, e quem
  // chega pelo link sem estar logada. A volta do Google e do login (com ?depois=) e os avisos de erro seguem no cartão.
  if (!codigoPronto && alvo?.salao?.id && !depois && !erro && (q.get('via') === 'qr' || !user)) return <VitrineDoSalao r={alvo} />

  return (
    <div className="page-center login-bg">
      <div className="card login-card entrar-card">
        <div className="brand">
          <LogoMimo altura={60} className="brand-logo" />
        </div>

        {!alvo ? (
          <>
            <h2 className="login-titulo">Código não encontrado</h2>
            <p className="muted login-sub">Confere as seis letras com a profissional, ou pede o QR de novo.</p>
            <Link to="/" className="btn btn-ghost btn-block">Ir para o início</Link>
          </>
        ) : (
          <>
            <div className="convite-quem">
              {alvo.foto ? <img src={alvo.foto} alt="" /> : <span className="convite-ini">{iniciais(alvo.nome)}</span>}
              <div>
                <strong>{alvo.nome}</strong>
                <span className="muted">{alvo.tipo === 'profissional' ? (alvo.especialidade || (alvo.salao?.tipo === 'autonoma' ? 'Profissional autônoma' : alvo.salao?.nome)) : 'Salão'}{alvo.salao?.cidade ? ` · ${alvo.salao.cidade}` : ''}</span>
              </div>
            </div>
            <h2 className="login-titulo">{alvo.tipo === 'profissional' ? `${alvo.nome.split(' ')[0]} te convidou` : `${alvo.nome} te convidou`}</h2>
            <p className="muted login-sub">
              {alvo.salao?.tipo === 'autonoma' || alvo.tipo === 'salao'
                ? 'Entre na agenda para ver horários e marcar pelo app.'
                : `Entre na agenda do ${alvo.salao?.nome} para ver horários e marcar pelo app.`}
            </p>

            {erro && <div className="alert alert-error">{erro}</div>}

            {user && role === 'cliente' && (
              <button className="btn btn-primary btn-block" onClick={entrar} disabled={entrando}>{entrando ? 'Entrando…' : 'Entrar na agenda'}</button>
            )}
            {user && role !== 'cliente' && (
              <div className="alert alert-info">Você está logada como equipe. Saia da conta e entre como cliente para usar este convite.</div>
            )}
            {!user && (
              <div className="entrar-opcoes">
                <BotaoGoogle convite={codigo} voltar={`/v/${codigo}`} onErro={setErro} />
                <Link to={`/cadastro?convite=${codigo}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`} className="btn btn-primary btn-block">Criar minha conta</Link>
                <Link to={`/login?convite=${codigo}${depois ? `&depois=${encodeURIComponent(depois)}` : ''}`} className="btn btn-ghost btn-block">Já tenho conta</Link>
              </div>
            )}
          </>
        )}
        <p className="brand-slogan" style={{ marginTop: '1.2rem', marginBottom: 0, textAlign: 'center' }}>Beleza na palma da mão</p>
      </div>
    </div>
  )
}
