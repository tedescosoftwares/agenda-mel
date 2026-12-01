import { useEffect, useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { homeDoPapel } from '../lib/roles'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import RodapeSocial from '../components/RodapeSocial'
import { FraseDeAceite } from '../components/LinkLegal'
import { useDocumentosLegais, aceitesPara, versaoMaior } from '../lib/legal'
import { VERSAO } from '../lib/versao'
import { LogoMimo } from '../components/icons'
import { extrairCodigo, guardarConvite, guardarDepois } from '../lib/convite'
import { AMBIENTE, urlDoAmbiente, ambienteDoPapel, ehPro } from '../lib/ambiente'
import { MailCheck, MessageCircle } from 'lucide-react'
import CampoSenha from '../components/CampoSenha'
import { chamar } from '../lib/pagamento'
import { formatarFone } from '../lib/fone'
import BotaoGoogle, { OuLinha } from '../components/BotaoGoogle'
import { MSG_CONTA_ERRADA, lerContaErrada, limparContaErrada } from '../lib/oauth'
import { FORCADOS, useProvedores } from '../lib/oauth'

// Login (tela 02): "Bem-vinda de volta!", e-mail, senha, manter
// conectado, e a porta para quem esqueceu a senha ou não tem conta.
// O cadastro fica na mesma tela, trocado por um link.
//
// Duas coisas podem chegar pela URL e mudam o que o cadastro grava:
//   ?convite=ANA7K2   veio de um QR/link de uma agenda: o código vai nos
//                     metadados da conta e o servidor cria o vínculo
//   ?papel=autonoma|salao   veio de /comecar: a conta nasce como
//                     profissional (salão de uma) ou dona de salão

// 3.98: a cliente que se cadastrou pelo WhatsApp entra com o número (função acesso); o e-mail continua valendo
const pareceNumero = (v) => !String(v ?? '').includes('@') && String(v ?? '').replace(/\D/g, '').length >= 10

export default function Login({ ambiente = AMBIENTE }) {
  const pro = ambiente === 'pro'
  const { user, role, loading, signIn, signUp } = useAuth()
  const [q] = useSearchParams()
  const convite = extrairCodigo(q.get('convite'))
  const papel = ['autonoma', 'salao', 'equipe', 'ativar'].includes(q.get('papel')) ? q.get('papel') : ''
  const equipe = (q.get('equipe') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  // o link de acesso que o salão mandou (119): a conta nasce ligada à ficha já configurada
  const ativar = (q.get('ativar') || '').toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 16)
  const [modo, setModo] = useState(q.get('modo') === 'cadastro' ? 'cadastro' : q.get('modo') === 'esqueci' ? 'esqueci' : 'login') // login | cadastro | esqueci
  const porNumero = !pro && modo === 'login'   // 3.98: no app da cliente, entrar com o e-mail ou com o WhatsApp
  const [email, setEmail] = useState(q.get('email') || '')
  const [senha, setSenha] = useState('')
  const [nome, setNome] = useState('')
  const [fone, setFone] = useState(q.get('fone') || '')
  const [negocio, setNegocio] = useState(q.get('negocio') || '')
  const [cidade, setCidade] = useState(q.get('cidade') || '')
  const [manter, setManter] = useState(true)
  const [termos, setTermos] = useState(false)
  // o link do e-mail pode chegar aqui com erro no hash (já usado, vencido, ou "lido" antes pelo antispam do e-mail)
  const [erro, setErro] = useState(() => {
    try {
      const h = new URLSearchParams(window.location.hash.replace(/^#/, ''))
      const cod = h.get('error_code') || ''; const desc = h.get('error_description') || ''
      if (!cod && !desc) return ''
      window.history.replaceState(null, '', window.location.pathname + window.location.search)
      if (/otp_expired|expired|invalid/i.test(cod + desc)) return 'Esse link de confirmação já foi usado ou venceu. Se você já confirmou, é só entrar com e-mail e senha. Se não, peça um novo link em "Esqueci a senha".'
      return decodeURIComponent(desc.replace(/\+/g, ' '))
    } catch { return '' }
  })
  const [info, setInfo] = useState(() => (q.get('whats') === '1' ? 'Digite seu WhatsApp no campo de cima e toque em "Receber link no WhatsApp".' : ''))
  const [enviando, setEnviando] = useState(false)
  const [quemConvidou, setQuemConvidou] = useState(null)
  // 3.60: o Google aparece na ponta da cliente assim que o provedor está ligado no
  // Supabase; no Pro (e o Apple em qualquer lugar) só com VITE_OAUTH=google,apple
  const prov = useProvedores()
  const social = { google: Boolean(prov.google) && (!pro || FORCADOS.includes('google')), apple: Boolean(prov.apple) && FORCADOS.includes('apple') }
  const [conferindoConta, setConferindoConta] = useState(false)
  const docs = useDocumentosLegais()
  const papelDoAceite = papel || 'cliente'
  const [contaErrada, setContaErrada] = useState(() => lerContaErrada()) // 'pro' | 'cliente' (3.61.2: também o que o AuthContext deixou do Google)
  const erroMostrado = erro || (contaErrada ? MSG_CONTA_ERRADA[contaErrada] : '')

  useEffect(() => {
    if (!convite) return
    guardarConvite(convite)
    supabase.rpc('resolver_codigo', { chave: convite }).then(({ data }) => setQuemConvidou(data ?? null))
  }, [convite])
  // 3.79: veio da página pública do salão (marcar um serviço, falar com o salão): a Home leva para lá depois
  const depois = q.get('depois')
  useEffect(() => { if (depois) guardarDepois(depois) }, [depois])

  if (loading) return <div className="page-center"><p className="muted">Carregando…</p></div>
  if (user && !conferindoConta && !contaErrada) return <Navigate to={homeDoPapel(role)} replace />
  // cadastro solto não existe: sem código de convite e sem "sou
  // profissional", quem quer criar conta volta para a porta do código
  if (modo === 'cadastro' && !convite && !papel) return <Navigate to="/entrar" replace />
  // o cadastro da cliente tem tela própria (065)
  if (modo === 'cadastro' && convite && !papel) return <Navigate to={`/cadastro?convite=${convite}`} replace />

  async function enviar(e) {
    e.preventDefault()
    setErro(''); setInfo('')
    if (!isSupabaseConfigured) { setErro('Supabase ainda não configurado. Veja o README.'); return }
    setEnviando(true)
    try {
      if (modo === 'login') {
        try { if (!manter) sessionStorage.setItem('mimo-sessao-temporaria', '1') } catch { /* sem storage */ }
        setConferindoConta(true); setContaErrada(null); limparContaErrada()
        // 3.98: no app da cliente, o campo aceita o WhatsApp (quem se cadastrou pela assistente não tem e-mail)
        if (porNumero && pareceNumero(email)) {
          // quem não pôs e-mail entra direto pela entrada do WhatsApp; quem pôs, a função acesso acha a conta pelo número
          let d = email.replace(/\D/g, '')
          if (d.length === 10 || d.length === 11) d = '55' + d
          const direto = await supabase.auth.signInWithPassword({ email: `${d}@whatsapp.mimo.com.vc`, password: senha })
          if (direto.error) {
            try {
              const r = await chamar('acesso', { acao: 'entrar', telefone: email, senha })
              const { error: es } = await supabase.auth.setSession(r.sessao)
              if (es) throw es
            } catch (er) { setConferindoConta(false); setErro(er.message || 'Não deu para entrar agora.'); return }
          }
        } else {
          const { error } = await signIn(email, senha)
          if (error) { setConferindoConta(false); setErro(traduz(error.message)); return }
        }
        if (ativar) { window.location.href = `/ativar/${ativar}`; return }
        if (equipe) { window.location.href = `/equipe/${equipe}`; return }
        // a conta é deste ambiente? senão, sai na hora e avisa
        const { data: sessao } = await supabase.auth.getSession()
        const uid = sessao?.session?.user?.id
        const { data: perfil } = uid ? await supabase.from('profiles').select('role').eq('id', uid).maybeSingle() : { data: null }
        const certo = ambienteDoPapel(perfil?.role)
        if (certo && certo !== ambiente) {
          await supabase.auth.signOut()
          setContaErrada(certo)
          setErro(certo === 'pro'
            ? 'Essa conta é de profissional ou salão. Entre pelo MIMO Pro.'
            : 'Essa conta é de cliente. Entre pelo MIMO, o app da cliente.')
        }
        setConferindoConta(false)
      } else if (modo === 'cadastro') {
        if (!nome.trim()) { setErro('Diga seu nome.'); return }
        if (!fone.trim()) { setErro('Precisamos do seu WhatsApp: é por ele que os avisos chegam.'); return }
        if (papel === 'salao' && !negocio.trim()) { setErro('Diga o nome do salão.'); return }
        if (!termos) { setErro('Para criar a conta, é preciso aceitar os Termos e a Política de privacidade.'); return }
        // um WhatsApp, uma conta (067)
        const { data: livre } = await supabase.rpc('telefone_disponivel', { fone: fone.trim() })
        if (livre && livre.disponivel === false) {
          // 3.89.4: no convite da equipe, o número já ter conta é comum (ela já usava a MIMO como cliente, ou é o
          // número de quem está testando). A ficha que o salão criou não conta: o que existe é uma conta de acesso.
          const deEquipe = papel === 'ativar' || papel === 'equipe'
          setErro(livre.em_uso || livre.email
            ? (deEquipe
              ? 'Esse WhatsApp já tem uma conta na MIMO (não é a ficha que o salão criou: é uma conta de acesso, de cliente ou de salão). Se a conta é sua, toque em Entrar aqui embaixo e use ela. Se não é, use o seu próprio número.'
              : 'Esse WhatsApp já está em uso e não dá pra cadastrar de novo. Se o número é seu, fale com o suporte.')
            : (livre.motivo || 'Confere o WhatsApp.'))
          return
        }
        const aceites = aceitesPara(papelDoAceite, docs)
        const extra = { termos: versaoMaior(aceites), aceites }
        if (convite) extra.codigo_convite = convite
        if (papel === 'ativar' && ativar) extra.ativar_token = ativar
        else if (papel === 'equipe' && equipe) extra.equipe_codigo = equipe
        else if (papel) { extra.papel_desejado = papel; extra.nome_negocio = negocio.trim() || null; extra.cidade = cidade.trim() || null }
        const { error } = await signUp(email, senha, nome.trim(), fone.trim(), extra)
        if (error) setErro(traduz(error.message))
        else { setInfo('Conta criada! Confira seu e-mail para confirmar e depois entre aqui.'); setModo('login') }
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/senha' })
        if (error) setErro(traduz(error.message))
        else { setInfo('Se esse e-mail tiver conta, mandamos um link para criar uma senha nova.'); setModo('login') }
      }
    } finally { setEnviando(false) }
  }

  // 3.98: primeiro acesso de quem se cadastrou pelo WhatsApp (ou esqueceu a senha): o link vai pelo WhatsApp da MIMO.
  // A resposta é a mesma tendo ou não cadastro.
  async function pedirLink() {
    setErro(''); setInfo('')
    if (!pareceNumero(email)) { setErro('Digite o seu WhatsApp com DDD no campo de cima e toque de novo.'); return }
    setEnviando(true)
    try {
      await chamar('acesso', { acao: 'pedir_link', telefone: email })
      setInfo('Pronto! Se esse WhatsApp tiver cadastro na MIMO, o link chega em instantes. Toque nele para criar sua senha.')
    } catch (er) { setErro(er.message || 'Não deu para mandar o link agora.') } finally { setEnviando(false) }
  }

  // Apple (VITE_OAUTH=apple): depois do login a pessoa volta para o código,
  // se veio por um, ou para o início. O Google vive em BotaoGoogle (lib/oauth).
  async function socialApple() {
    setErro('')
    if (convite) guardarConvite(convite)
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'apple',
      options: { redirectTo: window.location.origin + (convite ? `/v/${convite}` : '/') },
    })
    if (error) setErro(traduz(error.message))
  }

  const titulo = modo === 'login' ? (pro ? 'Sua agenda te espera' : 'Bem-vinda de volta!')
    : modo === 'esqueci' ? 'Recuperar senha'
    : papel === 'salao' ? 'Cadastrar meu salão'
    : papel === 'autonoma' ? 'Criar minha agenda'
    : papel === 'equipe' ? 'Entrar na equipe'
    : papel === 'ativar' ? 'Ativar meu acesso'
    : 'Criar sua conta'
  const sub = modo === 'login' ? (pro ? 'Entre para ver os horários de hoje' : 'Entre para continuar')
    : modo === 'esqueci' ? 'Mandamos um link para o seu e-mail'
    : papel === 'equipe' ? 'Crie a conta e você já entra na equipe do salão, com a sua agenda.'
    : papel === 'ativar' ? 'Crie a senha e você entra com a agenda que o salão já configurou. Use o e-mail em que o acesso chegou.'
    : papel ? 'Leva um minuto. Depois é só compartilhar seu código com as clientes.'
    : 'Leva menos de um minuto'

  return (
    <div className="page-center login-bg">
      <div className="card login-card">
        <div className="brand">
          <LogoMimo altura={68} pro={ehPro} className="brand-logo" />
          {pro ? <p className="brand-assinatura brand-pro"><span className="selo-pro">PRO</span> a agenda de quem atende</p> : <p className="brand-assinatura">Agenda Mel</p>}
        </div>

        {quemConvidou && (
          <div className="convite-faixa">
            <span aria-hidden="true" className="faixa-icone"><MailCheck size={18} /></span>
            <span><strong>{quemConvidou.nome}</strong> te convidou. {modo === 'cadastro' ? 'Crie a conta e você já entra na agenda.' : 'Entre e você já cai na agenda.'}</span>
          </div>
        )}

        <h2 className="login-titulo">{titulo}</h2>
        <p className="muted login-sub">{sub}</p>

        <form onSubmit={enviar} className="form">
          {modo === 'cadastro' && (
            <>
              <label>Nome completo<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Maria da Silva" autoComplete="name" /></label>
              <label>WhatsApp<input type="tel" inputMode="numeric" value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} placeholder="(11) 99999-9999" autoComplete="tel" required /></label>
              {papel === 'salao' && <label>Nome do salão<input value={negocio} onChange={(e) => setNegocio(e.target.value)} placeholder="Espaço Bela" /></label>}
              {papel && papel !== 'equipe' && papel !== 'ativar' && <label>Cidade<input value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Santos" /></label>}
            </>
          )}
          {porNumero
            ? <label>E-mail ou WhatsApp<input type="text" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com ou (13) 99999-9999" autoComplete="username" required autoFocus={q.get('whats') === '1'} /></label>
            : <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" autoComplete="email" required /></label>}
          {modo !== 'esqueci' && (
            <CampoSenha valor={senha} onChange={(e) => setSenha(e.target.value)} placeholder="••••••••" autoComplete={modo === 'login' ? 'current-password' : 'new-password'} />
          )}

          {modo === 'login' && (
            <div className="login-linha">
              <span className="chave-linha">
                <button type="button" className={'switch' + (manter ? ' on' : '')} onClick={() => setManter(!manter)} role="switch" aria-checked={manter} aria-label="Manter conectado" />
                <span>Manter conectado</span>
              </span>
              <button type="button" className="link-ver" onClick={() => { setModo('esqueci'); setErro('') }}>Esqueci a senha</button>
            </div>
          )}

          {modo === 'cadastro' && (
            <label className="aceite-termos">
              <input type="checkbox" checked={termos} onChange={(e) => setTermos(e.target.checked)} />
              <span><FraseDeAceite papel={papelDoAceite} /></span>
            </label>
          )}

          {erroMostrado && <div className="alert alert-error">{erroMostrado}{contaErrada && <> <a href={urlDoAmbiente(contaErrada, contaErrada === 'pro' ? '/pro/entrar' : '/login')} className="link-ver">{contaErrada === 'pro' ? 'Ir para o MIMO Pro' : 'Ir para o MIMO'}</a></>}</div>}
          {info && <div className="alert alert-info">{info}</div>}

          <button type="submit" className="btn btn-primary btn-block" disabled={enviando || (modo === 'cadastro' && !termos)}>
            {enviando ? 'Aguarde…' : modo === 'login' ? 'Entrar' : modo === 'cadastro' ? (papel ? 'Criar e começar' : 'Criar conta') : 'Enviar link'}
          </button>
        </form>

        {porNumero && (
          <div className="login-whats">
            <p className="login-ou"><span>primeiro acesso ou esqueceu a senha?</span></p>
            <Link to="/entrar-codigo" className="btn btn-ghost btn-block login-whats-btn" data-teste="login-por-codigo"><MessageCircle size={17} /> Entrar com código no WhatsApp</Link>
            <button type="button" className="link-ver" onClick={pedirLink} disabled={enviando}>Prefiro criar uma senha: receber link no WhatsApp</button>
          </div>
        )}

        {(social.google || social.apple) && modo !== 'esqueci' && (
          <div className="login-social">
            <OuLinha />
            {social.google && <BotaoGoogle convite={convite} voltar={convite ? `/v/${convite}` : '/'} onErro={setErro} />}
            {social.apple && <button type="button" className="btn btn-ghost btn-block" onClick={socialApple}>Continuar com Apple</button>}
          </div>
        )}

        <p className="login-troca muted">
          {modo === 'login' ? (
            (convite || papel)
              ? <>Não tem conta? <button type="button" className="link-ver" onClick={() => { setModo('cadastro'); setErro('') }}>Cadastre-se</button></>
              : pro
                ? <>Ainda não tem agenda no MIMO? <Link to="/comecar" className="link-ver">Criar minha agenda</Link></>
                : <>Recebeu um QR ou código? <Link to="/entrar" className="link-ver">Entrar por ele</Link></>
          ) : (
            <>Já tem conta? <button type="button" className="link-ver" onClick={() => { setModo('login'); setErro('') }}>Entrar</button></>
          )}
        </p>

        <p className="brand-slogan" style={{ marginTop: '1.2rem', marginBottom: 0, textAlign: 'center' }}>Beleza na palma da mão</p>
        <p className="login-troca muted troca-ambiente">
          {pro
            ? <>É cliente? <a href={urlDoAmbiente('cliente', '/login')} className="link-ver">Entrar como cliente</a></>
            : <>Atende clientes? <a href={urlDoAmbiente('pro', '/pro/entrar')} className="link-ver">MIMO Pro</a></>}
        </p>
        <RodapeSocial />
        <p className="versao-marca">v{VERSAO}</p>
      </div>
    </div>
  )
}

function traduz(msg) {
  const mapa = {
    'Invalid login credentials': 'E-mail ou senha incorretos.',
    'Email not confirmed': 'Confirme seu e-mail antes de entrar.',
    'User already registered': 'Este e-mail já tem conta. Entre com a senha, ou use "Esqueci a senha".',
    'Password should be at least 6 characters': 'A senha precisa ter pelo menos 6 caracteres.',
    'email rate limit exceeded': 'Muitos e-mails de confirmação em pouco tempo. Espere uns minutos e tente de novo (ou fale com o suporte).',
    'Failed to fetch': 'Não foi possível conectar. Confira sua internet.',
    'Database error saving new user': 'Não deu para criar a conta: esse WhatsApp já está em uso ou algum dado veio errado.',
  }
  return mapa[msg] || msg
}
