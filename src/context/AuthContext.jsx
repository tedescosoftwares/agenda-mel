import { createContext, useContext, useEffect, useState } from 'react'
import { supabase, isSupabaseConfigured } from '../lib/supabase'
import { lerCodigoGuardado, limparCodigoGuardado } from '../lib/indicacao'
import { lerConvite, limparConvite } from '../lib/convite'
import { AMBIENTE, ambienteDoPapel, urlDoAmbiente } from '../lib/ambiente'
import { contaSocial, guardarContaErrada } from '../lib/oauth'
import { conferirPush, soltarPush, novaChanceDeConferir } from '../lib/push'
import { observarInstalacaoPro, observarInstalacaoCliente } from '../lib/instalacaoPro'

// 4.94: o modo master. A equipe da MIMO (conta da Plataforma) abre o painel de um salão numa aba própria, com
// /admin?mestre=<id do salão>. A aba guarda o salão (sessionStorage: vale só para ela) e este contexto passa a
// responder como a dona daquele salão: mesmas telas, mesmos menus. Só vale para quem é da Plataforma de verdade
// (o perfil vem do banco), e quem autoriza cada gravação é o banco (289: a Plataforma administra qualquer salão).
const CHAVE_MESTRE = 'mimo-mestre-salao'
function lerMestre() {
  if (typeof window === 'undefined') return null
  try {
    const u = new URL(window.location.href)
    const id = u.searchParams.get('mestre')
    if (id && /^[\w-]{1,40}$/.test(id)) {
      sessionStorage.setItem(CHAVE_MESTRE, id)
      u.searchParams.delete('mestre')
      window.history.replaceState(null, '', u.pathname + (u.search || '') + u.hash)
    }
    return sessionStorage.getItem(CHAVE_MESTRE)
  } catch { return null }
}
const MESTRE = lerMestre()

// 5.116: as telas carregavam duas vezes. A biblioteca de login avisa "entrou" de novo logo depois de abrir e toda
// vez que a aba volta ao foco, sempre com um objeto novo de sessão; cada aviso refazia o perfil inteiro e entregava
// objetos novos (conta, perfil, salão, ficha), e toda tela que dependia deles buscava tudo outra vez.
// Agora o que não mudou continua sendo o MESMO objeto: quem depende dele não percebe nada.
const igual = (a, b) => { if (a === b) return true; try { return JSON.stringify(a) === JSON.stringify(b) } catch { return false } }
const manter = (novo) => (antes) => (igual(antes, novo) ? antes : novo)
function firmarSessao(antes, nova) {
  if (!antes || !nova || antes.user?.id !== nova.user?.id) return nova
  const mesmaConta = igual(antes.user, nova.user)
  if (mesmaConta && antes.access_token === nova.access_token && antes.refresh_token === nova.refresh_token) return antes
  return mesmaConta ? { ...nova, user: antes.user } : nova
}

// exportado para a montagem da Plataforma (4.61), que mostra as telas do painel com o salão que ela está montando
export const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [professional, setProfessional] = useState(null)
  const [salao, setSalao] = useState(null)
  const [saloes, setSaloes] = useState([])      // todos os salões que a admin administra
  const [papeis, setPapeis] = useState({})      // salão → 'admin' | 'recepcao'
  const [negocio, setNegocio] = useState(null)   // o negócio que ela é dona (salão ou a agenda de autônoma): quem passa pelo onboarding
  // as agendas em que a cliente entrou (053). Sem nenhuma, não há app.
  // null = ainda não sei (carregando ou a rede falhou); [] = sei que não tem
  const [vinculos, setVinculos] = useState(null)
  const [acesso, setAcesso] = useState(null)   // teste grátis / modo leitura do salão em que ela está (126)
  const [erroRede, setErroRede] = useState('')
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [mestreAtivo, setMestreAtivo] = useState(false)   // 4.94: a Plataforma dentro do painel de um salão
  const [vez, setVez] = useState(0)   // 5.116: confere o perfil de novo, em silêncio, quando a aba volta depois de um tempo fora

  // Antes, todo retorno à aba refazia o perfil (e as telas junto). O que valia a pena ali era pegar o que mudou
  // enquanto ela estava fora (plano, dados do salão): continua, só que depois de pelo menos 1 minuto fora e sem
  // mexer em nada na tela quando está tudo igual.
  useEffect(() => {
    if (!isSupabaseConfigured) return
    let saiuEm = 0
    function mudou() {
      if (document.visibilityState === 'hidden') { saiuEm = Date.now(); return }
      if (saiuEm && Date.now() - saiuEm > 60 * 1000) setVez((v) => v + 1)
      saiuEm = 0
    }
    document.addEventListener('visibilitychange', mudou)
    return () => document.removeEventListener('visibilitychange', mudou)
  }, [])

  useEffect(() => {
    if (!isSupabaseConfigured) return

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession((antes) => firmarSessao(antes, session))
      if (!session) setLoading(false)
    })

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((evento, session) => {
      setSession((antes) => firmarSessao(antes, session))
      if (!session) {
        setProfile(null)
        setProfessional(null)
        setSalao(null)
        setNegocio(null)
        setVinculos(null)
        setAcesso(null)
        setLoading(false)
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session?.user) return
    let cancelled = false

    async function carregarPerfil() {
      const { data: perfil } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', session.user.id)
        .single()
      if (cancelled) return
      // 3.61.2: entrou pelo Google numa conta do outro ambiente (a dona, no mimo.com.vc,
      // com o mesmo e-mail): sai e manda para o login avisar, como o login por e-mail faz.
      // Só contas sociais: a sessão por e-mail já passou por essa conferência ao entrar.
      const ambienteCerto = ambienteDoPapel(perfil?.role)
      if (ambienteCerto && ambienteCerto !== AMBIENTE && contaSocial(session.user)) {
        guardarContaErrada(ambienteCerto)
        await supabase.auth.signOut()
        if (!cancelled && window.location.pathname !== '/login') window.location.replace('/login')
        return
      }
      setProfile(manter(perfil))
      // 4.94: modo master. Abre a licença do salão (meus_saloes, migração 286/287) e carrega o salão no lugar do "meu".
      let emMestre = false
      if (perfil?.role === 'plataforma' && MESTRE) {
        await supabase.rpc('plataforma_montagem_abrir', { salao: MESTRE })
        const { data: s } = await supabase.from('salons').select('*').eq('id', MESTRE).maybeSingle()
        if (cancelled) return
        if (s) {
          emMestre = true
          setSaloes(manter([s])); setSalao(manter(s)); setNegocio(manter(s)); setPapeis(manter({})); setProfessional(null)
          await carregarAcesso(s.id)
          if (cancelled) return
        }
      }
      setMestreAtivo(emMestre)
      if (perfil?.role === 'admin' || perfil?.role === 'profissional') { await carregarNegocio(session.user.id); if (cancelled) return } else if (!emMestre) setNegocio(null)

      // admin: carrega os salões que ela administra. Com mais de um, vale o
      // que ela escolheu por último neste aparelho (Ajustes › Trocar de salão);
      // antes era sempre o primeiro da lista, e quem tinha dois gravava no errado
      if (perfil?.role === 'admin') {
        const { data: vinculos } = await supabase
          .from('salon_members')
          .select('salon_id, papel, salons (*)')
          .eq('user_id', session.user.id)
          .in('papel', ['admin', 'recepcao'])
        if (cancelled) return
        // 4.51 (migração 279): o papel dela em cada salão (a recepção vê só agenda, clientes e comanda)
        setPapeis(manter(Object.fromEntries((vinculos ?? []).filter((v) => v.salons).map((v) => [v.salon_id, v.papel]))))
        const lista = (vinculos ?? []).map((v) => v.salons).filter(Boolean).sort((a, b) => String(a.name).localeCompare(String(b.name)))
        let preferido = null
        try { preferido = localStorage.getItem('mimo-salao-admin') } catch { /* sem armazenamento */ }
        setSaloes(manter(lista))
        const atual = lista.find((x) => x.id === preferido) ?? lista[0] ?? null
        setSalao(manter(atual))
        await carregarAcesso(atual?.id)
        if (cancelled) return
        // a dona que também atende (2.99): a ficha dela no salão, ativa, vira a "Minha agenda"
        if (atual?.id) {
          const { data: ficha } = await supabase.from('professionals').select('*').eq('user_id', session.user.id).eq('salon_id', atual.id).maybeSingle()
          if (cancelled) return
          setProfessional(manter(ficha && ficha.situacao !== 'inativa' ? ficha : null))
        } else setProfessional(null)
      } else if (!emMestre) {
        setSaloes([])
        setSalao(null)
      }

      // profissional: carrega a ficha dela (agenda, serviços, link)
      if (perfil?.role === 'profissional') {
        const { data: ficha } = await supabase
          .from('professionals')
          .select('*')
          .eq('user_id', session.user.id)
          .maybeSingle()
        if (cancelled) return
        setProfessional(manter(ficha ?? null))
        await carregarAcesso(ficha?.salon_id)
        if (cancelled) return
      } else if (perfil?.role !== 'admin') {
        setProfessional(null)
      }

      // veio por um convite de indicação: registra uma única vez
      const codigo = lerCodigoGuardado()
      if (codigo && perfil?.role === 'cliente') {
        const { data: resultado } = await supabase.rpc('registrar_indicacao', {
          codigo,
        })
        // qualquer desfecho encerra a tentativa: não insistimos
        if (resultado !== 'codigo_invalido') limparCodigoGuardado()
      }

      // cliente: entrou por um link /v/<código> antes de logar? entra agora.
      // (quem se cadastrou já entrou pelo servidor; aqui é quem já tinha conta)
      if (perfil?.role === 'cliente') {
        const convite = lerConvite()
        if (convite) {
          const { error } = await supabase.rpc('vincular', { codigo: convite, jeito: 'link' })
          if (!error) limparConvite()
        }
        const { data: agendas, error: erroAgendas } = await supabase.rpc('minhas_agendas')
        if (cancelled) return
        // falhou a rede? fica "não sei" — a tela espera e tenta de novo,
        // em vez de mandar para o QR como se não houvesse agenda nenhuma
        if (erroAgendas) { setErroRede(erroAgendas.message); setVinculos(null) }
        else { setErroRede(''); setVinculos(manter(Array.isArray(agendas) ? agendas : [])) }
      } else {
        setVinculos([])
      }

      setLoading(false)
    }

    carregarPerfil()
    return () => {
      cancelled = true
    }
  }, [session, vez])

  // usada quando a própria pessoa muda algo no seu perfil
  async function recarregarPerfil() {
    if (!session?.user) return
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .maybeSingle()
    if (data) setProfile(manter(data))
    if (!mestreAtivo) await carregarNegocio(session.user.id)
    // 4.9: quem acabou de ativar o convite (ou de salvar a página do salão) não precisa recarregar a tela
    let ficha = professional
    if (data?.role === 'profissional') {
      const r = await supabase.from('professionals').select('*').eq('user_id', session.user.id).maybeSingle()
      ficha = r.data ?? null
      setProfessional(manter(ficha))
    }
    if ((data?.role === 'admin' || mestreAtivo) && salao?.id) {
      const r = await supabase.from('salons').select('*').eq('id', salao.id).maybeSingle()
      if (r.data) { if (mestreAtivo) setNegocio(manter(r.data)); setSalao(manter(r.data)); setSaloes((l) => manter(l.map((x) => (x.id === r.data.id ? r.data : x)))(l)) }
    }
    await carregarAcesso(salao?.id ?? ficha?.salon_id)
  }

  // em que pé está o acesso do salão (126): dias de teste, modo leitura, pausado
  async function carregarAcesso(salaoId) {
    if (!salaoId) { setAcesso(null); return null }
    const { data } = await supabase.rpc('acesso_do_salao', { salao: salaoId })
    setAcesso(manter(data ?? null))
    return data ?? null
  }

  // o negócio que a conta é dona (114): é por ele que o onboarding sabe onde está
  async function carregarNegocio(uid) {
    const { data } = await supabase.from('salons').select('*').eq('owner_id', uid).order('created_at', { ascending: false }).limit(1).maybeSingle()
    setNegocio(manter(data ?? null))
    return data ?? null
  }

  // usada quando a profissional edita a própria ficha (foto, etc.)
  async function recarregarProfessional() {
    if (!session?.user) return
    const { data } = await supabase
      .from('professionals')
      .select('*')
      .eq('user_id', session.user.id)
      .maybeSingle()
    setProfessional(manter(data ?? null))
  }

  async function signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return { error }
  }

  // `extra` vai nos metadados da conta e é lido pelo servidor quando o
  // perfil nasce: codigo_convite (entrar numa agenda), papel_desejado
  // (autonoma | salao), nome_negocio, cidade. Ver 053.
  async function signUp(email, password, fullName, phone, extra = {}) {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: fullName, phone, ...extra },
        // o link de confirmação volta pro lugar certo: quem abre negócio cai no onboarding, quem entra numa equipe no convite
        // quem abre negócio ou entra numa equipe volta pro app da profissional (pro.), logada, no lugar certo
        emailRedirectTo: extra.papel_desejado ? urlDoAmbiente('pro', '/email-confirmado') : extra.ativar_token ? urlDoAmbiente('pro', '/pro/agenda') : extra.equipe_codigo ? urlDoAmbiente('pro', `/equipe/${extra.equipe_codigo}`) : window.location.origin + '/',
      },
    })
    // Com "confirmar e-mail" ligado, o Supabase NÃO dá erro para e-mail
    // repetido (para não revelar quem tem conta): devolve um usuário
    // fantasma sem identidades. Sem esta linha o app diria "confira seu
    // e-mail" e nada chegaria.
    if (!error && data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
      return { error: { message: 'User already registered' } }
    }
    return { error }
  }

  async function recarregarVinculos() {
    if (!session?.user) return
    const { data, error } = await supabase.rpc('minhas_agendas')
    if (error) { setErroRede(error.message); return }
    setErroRede('')
    setVinculos(manter(Array.isArray(data) ? data : []))
  }

  // o app voltou do fundo (iPhone corta a rede lá): confere as agendas
  useEffect(() => {
    if (!isSupabaseConfigured) return
    function acordou() {
      if (document.visibilityState === 'visible' && session?.user && profile?.role === 'cliente') recarregarVinculos()
    }
    document.addEventListener('visibilitychange', acordou)
    return () => document.removeEventListener('visibilitychange', acordou)
  }, [session?.user?.id, profile?.role])

  async function signOut() {
    // 4.85: o convite de instalar volta a abrir na próxima entrada
    try { sessionStorage.removeItem('mimo-convite-instalar-visto') } catch { /* sem armazenamento */ }
    // 4.17: o aparelho para de receber os avisos desta conta (com limite de tempo: sair não espera a rede)
    await Promise.race([soltarPush(), new Promise((r) => setTimeout(r, 2500))])
    await supabase.auth.signOut()
  }

  // 4.17: os avisos deste aparelho vão para a conta que está logada nele (migração 269)
  useEffect(() => {
    if (!session?.user?.id || profile?.id !== session.user.id) return
    const certo = ambienteDoPapel(profile.role)
    if (certo && certo !== AMBIENTE) return
    const conferir = () => { if (document.visibilityState === 'visible') conferirPush(session.user.id) }
    conferir()
    const voltou = () => { novaChanceDeConferir(); conferir() }
    document.addEventListener('visibilitychange', voltou)
    window.addEventListener('online', voltou)
    const timer = setInterval(conferir, 15000)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', voltou); window.removeEventListener('online', voltou) }
  }, [session?.user?.id, profile?.id, profile?.role])

  // Instalação observada, não uso do navegador. Nunca usa o papel simulado do modo master.
  useEffect(() => {
    if (AMBIENTE !== 'pro' || !session?.user?.id || profile?.id !== session.user.id || !['admin', 'profissional'].includes(profile?.role)) return
    return observarInstalacaoPro(session.user.id)
  }, [session?.user?.id, profile?.id, profile?.role])
  // 5.91.0: o mesmo para o app da cliente. Quem já tinha instalado entra na conta ao abrir pelo ícone.
  useEffect(() => {
    if (AMBIENTE !== 'cliente' || !session?.user?.id || profile?.id !== session.user.id || profile?.role !== 'cliente') return
    return observarInstalacaoCliente(session.user.id)
  }, [session?.user?.id, profile?.id, profile?.role])

  // a admin com mais de um salão escolhe em qual está trabalhando
  function trocarSalao(id) {
    const alvo = saloes.find((x) => x.id === id)
    if (!alvo) return
    try { localStorage.setItem('mimo-salao-admin', id) } catch { /* sem armazenamento */ }
    setSalao(manter(alvo))
    carregarAcesso(alvo.id)
  }

  function sairDoMestre() {
    const id = salao?.id
    try { sessionStorage.removeItem(CHAVE_MESTRE) } catch { /* sem armazenamento */ }
    window.location.href = id ? `/plataforma/saloes/${id}` : '/plataforma/saloes'
  }

  const value = {
    session,
    user: session?.user ?? null,
    profile,
    professional,
    salao,
    saloes,
    // 'dona' | 'admin' | 'recepcao' no salão aberto
    papelNoSalao: salao ? (mestreAtivo || salao.owner_id === session?.user?.id ? 'dona' : papeis[salao.id] ?? 'admin') : null,
    // 4.94: preenchido quando a Plataforma está dentro do painel de um salão
    mestre: mestreAtivo ? { salao: salao?.id ?? null, sair: sairDoMestre } : null,
    negocio,
    recarregarNegocio: () => (mestreAtivo ? recarregarPerfil().then(() => salao) : session?.user ? carregarNegocio(session.user.id) : Promise.resolve(null)),
    trocarSalao,
    vinculos,
    erroRede,
    recarregarVinculos,
    recarregarPerfil,
    acesso,
    recarregarAcesso: () => carregarAcesso(salao?.id ?? professional?.salon_id),
    recarregarProfessional,
    role: mestreAtivo ? 'admin' : profile?.role ?? null,
    loading,
    signIn,
    signUp,
    signOut,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth deve ser usado dentro de AuthProvider')
  return ctx
}
