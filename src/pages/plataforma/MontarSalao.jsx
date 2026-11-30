import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, NavLink, Navigate, useNavigate, useParams } from 'react-router-dom'
import Shell from '../../components/plataforma/Shell'
import { Vazio } from '../../components/plataforma/Pecas'
import { AuthContext, useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import AdminServices from '../admin/AdminServices'
import AdminProfissionais from '../admin/AdminProfissionais'
import AdminHours from '../admin/AdminHours'
import AdminSalao from '../admin/AdminSalao'
import DadosDoCadastro from '../../components/plataforma/DadosDoCadastro'
import { Scissors, Users, Clock, Image, ArrowLeft, ClipboardList } from 'lucide-react'

// A montagem (4.61, migração 286): a Plataforma cadastra serviços, equipe, horários e fotos de um salão a pedido da
// cliente, usando as MESMAS telas do painel dela. Desde a 289 a conta da Plataforma administra qualquer salão no banco; aqui as telas recebem o salão por um contexto próprio, com a moldura da Plataforma.

const PARTES = [
  { k: 'dados', rotulo: 'Dados do cadastro', Icon: ClipboardList, Tela: DadosDoCadastro },
  { k: 'servicos', rotulo: 'Serviços', Icon: Scissors, Tela: AdminServices },
  { k: 'equipe', rotulo: 'Equipe', Icon: Users, Tela: AdminProfissionais },
  { k: 'horarios', rotulo: 'Horários', Icon: Clock, Tela: AdminHours },
  { k: 'pagina', rotulo: 'Página e fotos', Icon: Image, Tela: AdminSalao },
]
// os links do painel que têm tela aqui dentro; os outros (agenda, contrato…) ficam para a cliente
const DAQUI = { servicos: 'servicos', equipe: 'equipe', horarios: 'horarios', salao: 'pagina' }

export default function MontarSalao() {
  const { id, parte = 'servicos' } = useParams()
  const auth = useAuth()
  const navigate = useNavigate()
  const [salao, setSalao] = useState(null)
  const [acesso, setAcesso] = useState(null)
  const [erro, setErro] = useState('')

  const carregar = useCallback(async () => {
    const { data, error } = await supabase.from('salons').select('*').eq('id', id).maybeSingle()
    if (error || !data) { setErro(error?.message ?? 'Salão não encontrado.'); return null }
    setSalao(data)
    supabase.rpc('acesso_do_salao', { salao: id }).then(({ data: a }) => setAcesso(a ?? null))
    return data
  }, [id])

  useEffect(() => {
    let vivo = true
    setSalao(null); setErro('')
    // 4.66 (migração 289): a Plataforma administra qualquer salão, sem licença por salão. A conferência fica só como
    // diagnóstico no console, para o suporte; não segura a tela.
    supabase.rpc('plataforma_montagem_abrir', { salao: id }).then(({ data, error }) => console.info('[montagem]', error?.message ?? data))
    carregar().then(() => { if (!vivo) return })
    return () => { vivo = false }
  }, [id, carregar])

  const Moldura = useMemo(() => function MolduraDaMontagem({ children }) {
    // um link do painel clicado aqui dentro: abre a parte correspondente da montagem, ou não sai do lugar
    function aoClicar(e) {
      const a = e.target.closest?.('a[href^="/admin"]')
      if (!a) return
      e.preventDefault(); e.stopPropagation()
      const destino = DAQUI[(a.getAttribute('href').split('?')[0].split('/')[2] ?? '')]
      if (destino && a.getAttribute('href').split('/').length === 3) navigate(`/plataforma/saloes/${id}/montar/${destino}`)
    }
    return (
      <Shell>
        <div className="plat-montar">
          <div className="plat-montar-topo">
            <Link to={`/plataforma/saloes/${id}`} className="plat-link"><ArrowLeft size={14} aria-hidden="true" /> Ficha do salão</Link>
            <div><strong>Montando {salao?.name ?? 'o salão'}</strong><small className="muted">Você está cadastrando no lugar da cliente. Tudo o que salvar aqui já vale na agenda dela.</small></div>
          </div>
          <nav className="plat-montar-abas" aria-label="Partes da montagem">
            {PARTES.map((p) => <NavLink key={p.k} to={`/plataforma/saloes/${id}/montar/${p.k}`} className={({ isActive }) => (isActive ? 'on' : '')} data-teste={`montar-${p.k}`}><p.Icon size={15} aria-hidden="true" /> {p.rotulo}</NavLink>)}
          </nav>
          <div className="plat-montar-miolo admin-content" onClickCapture={aoClicar}><div className="miolo">{children}</div></div>
        </div>
      </Shell>
    )
  }, [id, salao?.name, navigate])

  const valor = useMemo(() => ({
    ...auth, salao, saloes: salao ? [salao] : [], negocio: salao, professional: null, acesso,
    role: 'admin', papelNoSalao: 'admin', montando: { id, Moldura },
    recarregarPerfil: carregar, recarregarNegocio: carregar, recarregarAcesso: carregar, trocarSalao: () => {},
  }), [auth, salao, acesso, id, Moldura, carregar])

  const atual = PARTES.find((p) => p.k === parte)
  if (!atual) return <Navigate to={`/plataforma/saloes/${id}/montar/servicos`} replace />
  if (erro) return <Shell><div className="alert alert-error">{erro}</div><Link to={`/plataforma/saloes/${id}`} className="plat-link">← Ficha do salão</Link></Shell>
  if (!salao) return <Shell><Vazio>Abrindo a montagem…</Vazio></Shell>
  return <AuthContext.Provider value={valor}><atual.Tela key={parte} /></AuthContext.Provider>
}
