import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { homeDoPapel } from '../lib/roles'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import { FraseDeAceite } from '../components/LinkLegal'
import { useDocumentosLegais, aceitesPara, versaoMaior } from '../lib/legal'
import CascaDeEntrada, { TituloDeEntrada, CampoDeEntrada } from '../components/CascaDeEntrada'
import { extrairCodigo, guardarConvite, guardarDepois } from '../lib/convite'
import { AMBIENTE, urlDoAmbiente, ambienteDoPapel } from '../lib/ambiente'
import { ArrowLeft, ArrowRight, Heart, MailCheck, MessageCircle, Store, UserRound } from 'lucide-react'
import CampoSenha from '../components/CampoSenha'
import { chamar } from '../lib/pagamento'
import { formatarFone } from '../lib/fone'
import { MSG_CONTA_ERRADA, lerContaErrada, limparContaErrada } from '../lib/oauth'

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
  const navigate = useNavigate()
  const convite = extrairCodigo(q.get('convite'))
  const papel = ['autonoma', 'salao', 'equipe', 'ativar'].includes(q.get('papel')) ? q.get('papel') : ''
  const equipe = (q.get('equipe') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
  // o link de acesso que o salão mandou (119): a conta nasce ligada à ficha já configurada
  const ativar = (q.get('ativar') || '').toLowerCase().replace(/[^a-f0-9]/g, '').slice(0, 16)
  const [modo, setModo] = useState(q.get('modo') === 'cadastro' ? 'cadastro' : (q.get('modo') === 'esqueci' || q.get('whats') === '1') ? 'esqueci' : 'login') // login | cadastro | esqueci
  // 5.83: entrar em dois passos, um campo por vez: primeiro quem é (e-mail ou WhatsApp), depois a senha
  // 5.83: quem digita o WhatsApp vai direto para o código de 6 números (quase ninguém ali tem senha); a senha fica
  // como segundo caminho, e é por ?senha=1 que a tela do código devolve para cá
  const [passo, setPasso] = useState(q.get('senha') === '1' && q.get('email') ? 'senha' : 'quem')   // quem | senha
  const porNumero = modo !== 'cadastro'   // 3.98: entrar (e, 5.83, recuperar a senha) com o e-mail ou com o WhatsApp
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
  const [info, setInfo] = useState(() => (q.get('whats') === '1' ? 'Digite o seu WhatsApp e toque em "Enviar link".' : ''))
  const [enviando, setEnviando] = useState(false)
  const [quemConvidou, setQuemConvidou] = useState(null)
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

  if (loading) return <CascaDeEntrada pro={pro}><p className="muted">Carregando…</p></CascaDeEntrada>
  if (user && !conferindoConta && !contaErrada) return <Navigate to={homeDoPapel(role)} replace />
  // cadastro solto não existe: sem código de convite e sem "sou
  // profissional", quem quer criar conta volta para a porta do código
  if (modo === 'cadastro' && !convite && !papel) return <Navigate to="/cadastro" replace />
  // o cadastro da cliente tem tela própria (065)
  if (modo === 'cadastro' && convite && !papel) return <Navigate to={`/cadastro?convite=${convite}`} replace />

  async function enviar(e) {
    e.preventDefault()
    setErro(''); setInfo('')
    if (!isSupabaseConfigured) { setErro('Supabase ainda não configurado. Veja o README.'); return }
    setEnviando(true)
    try {
      if (modo === 'login' && passo === 'quem') {
        if (!String(email).includes('@') && !pareceNumero(email)) { setErro('Digite o e-mail da conta, ou o WhatsApp com DDD.'); return }
        if (pareceNumero(email)) { irParaCodigo(); return }
        setSenha(''); setPasso('senha')
      } else if (modo === 'login') {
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
      } else if (await mandarLink()) { setModo('login'); setPasso('quem') }
    } finally { setEnviando(false) }
  }

  // Senha nova: o link vai pelo canal do que foi digitado. 3.98: quem se cadastrou pelo WhatsApp não tem e-mail, então
  // o número recebe pelo WhatsApp da MIMO. A resposta é a mesma tendo ou não cadastro.
  async function mandarLink() {
    setErro(''); setInfo('')
    if (pareceNumero(email)) {
      try {
        await chamar('acesso', { acao: 'pedir_link', telefone: email })
        setInfo('Pronto! Se esse WhatsApp tiver cadastro na MIMO, o link chega em instantes. Toque nele para criar sua senha.')
        return true
      } catch (er) { setErro(er.message || 'Não deu para mandar o link agora.'); return false }
    }
    if (!String(email).includes('@')) { setErro('Digite o e-mail da conta, ou o WhatsApp com DDD.'); return false }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + '/senha' })
    if (error) { setErro(traduz(error.message)); return false }
    setInfo('Se esse e-mail tiver conta, mandamos um link para criar uma senha nova.')
    return true
  }
  async function esqueciNoPasso() {
    setEnviando(true)
    try { await mandarLink() } finally { setEnviando(false) }
  }
  // o código de 6 números: com o WhatsApp já digitado, a tela do código abre com ele e já manda
  function irParaCodigo() {
    navigate(pareceNumero(email) ? `/entrar-codigo?fone=${encodeURIComponent(email.replace(/\D/g, ''))}&enviar=1` : '/entrar-codigo')
  }

  const naSenha = modo === 'login' && passo === 'senha'
  const titulo = naSenha ? 'Agora, a sua senha' : modo === 'login' ? (pro ? 'Sua agenda te espera' : 'Bem-vinda de volta')
    : modo === 'esqueci' ? 'Recuperar senha'
    : papel === 'salao' ? 'Cadastrar meu salão'
    : papel === 'autonoma' ? 'Criar minha agenda'
    : papel === 'equipe' ? 'Entrar na equipe'
    : papel === 'ativar' ? 'Ativar meu acesso'
    : 'Criar sua conta'
  const sub = naSenha ? ''
    : modo === 'login' ? (pro ? 'Entre com o e-mail ou o WhatsApp da sua conta.' : 'Entre com o e-mail ou o WhatsApp do seu cadastro.')
    : modo === 'esqueci' ? 'Digite o e-mail ou o WhatsApp da conta. Mandamos um link para você criar uma senha nova.'
    : papel === 'equipe' ? 'Crie a conta e você já entra na equipe do salão, com a sua agenda.'
    : papel === 'ativar' ? 'Crie a senha e você entra com a agenda que o salão já configurou. Use o e-mail em que o acesso chegou.'
    : papel ? 'Leva um minuto. Depois é só compartilhar seu código com as clientes.'
    : 'Leva menos de um minuto'

  const trocar = (m) => { setModo(m); setPasso('quem'); setErro(''); setInfo('') }
  const pe = pro
    ? <>É cliente? <a href={urlDoAmbiente('cliente', '/login')}>Entrar como cliente</a></>
    : <>É do salão? <a href={urlDoAmbiente('pro', '/pro/entrar')}>Entrar no MIMO Pro</a></>
  return (
    <CascaDeEntrada pro={pro} teste="login" pe={pe}>
      {modo !== 'login' && <button type="button" className="ent-link ent-voltar" onClick={() => trocar('login')}><ArrowLeft size={15} aria-hidden="true" /> Voltar</button>}
      <TituloDeEntrada titulo={titulo} sub={sub} selo={modo === 'login' && !naSenha ? (pro ? 'Salões e profissionais' : 'Área da cliente') : ''} Icone={pro ? Store : Heart} />
      {naSenha && (
        <div className="ent-quem">
          <span aria-hidden="true"><UserRound size={17} /></span>
          <strong>{pareceNumero(email) ? formatarFone(email) : email}</strong>
          <button type="button" onClick={() => { setPasso('quem'); setErro(''); setInfo('') }}>Trocar</button>
        </div>
      )}

      {quemConvidou && !naSenha && (
        <div className="ent-faixa">
          <MailCheck size={18} aria-hidden="true" />
          <span><strong>{quemConvidou.nome}</strong> te convidou. {modo === 'cadastro' ? 'Crie a conta e você já entra na agenda.' : 'Entre e você já cai na agenda.'}</span>
        </div>
      )}

      <form onSubmit={enviar} className="ent-form">
        {modo === 'cadastro' && (
          <>
            <label>Nome completo<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Maria da Silva" autoComplete="name" /></label>
            <label>WhatsApp<input type="tel" inputMode="numeric" value={fone} onChange={(e) => setFone(formatarFone(e.target.value))} placeholder="(11) 99999-9999" autoComplete="tel" required /></label>
            {papel === 'salao' && <label>Nome do salão<input value={negocio} onChange={(e) => setNegocio(e.target.value)} placeholder="Espaço Bela" /></label>}
            {papel && papel !== 'equipe' && papel !== 'ativar' && <label>Cidade<input value={cidade} onChange={(e) => setCidade(e.target.value)} placeholder="Santos" /></label>}
          </>
        )}
        {naSenha
          // o campo de quem é continua na página, escondido, para o gerenciador de senhas casar usuário e senha
          ? <input className="ent-oculto" type="text" value={email} readOnly tabIndex={-1} aria-hidden="true" autoComplete="username" />
          : porNumero
            ? <CampoDeEntrada Icone={UserRound} rotulo="E-mail ou WhatsApp" type="text" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail ou WhatsApp" autoComplete="username" required autoFocus data-teste="login-quem" />
            : <label>E-mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="voce@email.com" autoComplete="email" required /></label>}
        {(naSenha || modo === 'cadastro') && (
          <CampoSenha valor={senha} onChange={(e) => setSenha(e.target.value)} placeholder="Sua senha" autoComplete={modo === 'login' ? 'current-password' : 'new-password'} autoFocus={naSenha} />
        )}

        {naSenha && (
          <div className="ent-linha">
            <label className="ent-manter"><input type="checkbox" checked={manter} onChange={(e) => setManter(e.target.checked)} /> Manter conectado</label>
            <button type="button" className="ent-link" onClick={esqueciNoPasso} disabled={enviando}>Esqueci a senha</button>
          </div>
        )}

        {modo === 'cadastro' && (
          <label className="aceite-termos">
            <input type="checkbox" checked={termos} onChange={(e) => setTermos(e.target.checked)} />
            <span><FraseDeAceite papel={papelDoAceite} /></span>
          </label>
        )}

        {erroMostrado && <div className="alert alert-error">{erroMostrado}{contaErrada && <> <a href={urlDoAmbiente(contaErrada, contaErrada === 'pro' ? '/pro/entrar' : '/login')} className="ent-link">{contaErrada === 'pro' ? 'Ir para o MIMO Pro' : 'Ir para o MIMO'}</a></>}</div>}
        {info && <div className="alert alert-info">{info}</div>}

        <button type="submit" className="btn btn-primary btn-block" disabled={enviando || (modo === 'cadastro' && !termos)} data-teste="login-enviar">
          {enviando ? 'Aguarde…' : naSenha ? 'Entrar' : modo === 'login' ? 'Continuar' : modo === 'cadastro' ? (papel ? 'Criar e começar' : 'Criar conta') : 'Enviar link'}
          {!enviando && <ArrowRight size={18} aria-hidden="true" />}
        </button>
      </form>

      {naSenha && (
        <>
          <div className="ent-ou" aria-hidden="true">ou</div>
          <button type="button" className="btn btn-ghost btn-block ent-whats" onClick={irParaCodigo} data-teste="login-por-codigo"><MessageCircle size={18} aria-hidden="true" /> {pareceNumero(email) ? 'Receber código no WhatsApp' : 'Entrar com código no WhatsApp'}</button>
        </>
      )}

      {modo === 'login' && !naSenha && (
        <p className="ent-rodape">
          {(convite || papel)
            ? <>Não tem conta? <button type="button" className="ent-link" onClick={() => trocar('cadastro')}>Cadastre-se</button></>
            : pro
              ? <>Ainda não usa? <Link to="/comecar" className="ent-link">Criar minha agenda</Link></>
              : <>Primeira vez aqui? <Link to="/cadastro" className="ent-link">Criar conta</Link></>}
        </p>
      )}
    </CascaDeEntrada>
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
