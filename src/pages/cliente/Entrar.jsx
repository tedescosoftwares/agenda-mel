import { useCallback, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import LeitorQr from '../../components/LeitorQr'
import { LogoMimo } from '../../components/icons'
import { codigoDoQueLeu } from '../../lib/convite'
import { ScanLine, Search } from 'lucide-react'

// A única tela de quem ainda não entrou em agenda nenhuma. Não tem
// abas, não tem home: sem vínculo não há app. Três jeitos, um só
// mecanismo (vincular() no banco): escanear o QR, digitar o código,
// colar o link. Quem já tem agendas também chega aqui pelo perfil,
// para entrar em mais uma.
export default function Entrar() {
  const navigate = useNavigate()
  const [q] = useSearchParams()
  const { vinculos, recarregarVinculos, signOut, profile } = useAuth()
  const { avisar, confirmar } = useDialogo()
  const [modo, setModo] = useState(q.get('modo') === 'camera' ? 'camera' : q.get('modo') === 'link' ? 'codigo' : 'menu') // menu | camera | codigo
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const jaTem = (vinculos ?? []).length > 0

  const vincular = useCallback(async (bruto, jeito) => {
    setEnviando(true); setErro('')
    // 4.72: aceita também o QR e o link novos, que são o endereço do salão ou da profissional
    const achado = await codigoDoQueLeu(bruto)
    if (!achado) { setEnviando(false); setErro('Isso não parece um QR ou link da MIMO. Tente de novo, ou cole o link que o salão te mandou.'); setModo('codigo'); return }
    const codigo = achado.codigo
    const { data, error } = await supabase.rpc('vincular', { codigo, jeito })
    // leu o QR pela câmera: conta como leitura presencial (4.69)
    if (jeito === 'qr' && !error && data?.ok) supabase.rpc('visita_qr_registrar', { codigo_: codigo }).then(() => {}, () => {})
    setEnviando(false)
    if (error) { setErro(error.message); setModo('codigo'); return }
    if (!data?.ok) { setErro(data?.motivo || 'não deu para entrar'); setModo('codigo'); return }
    await recarregarVinculos?.()
    const quem = data.trazida_por ? ` Você entrou pela ${data.trazida_por.split(' ')[0]}.` : ''
    await avisar({ titulo: data.novo ? `Você entrou na agenda de ${data.salao?.nome}` : `Você já estava em ${data.salao?.nome}`, texto: data.novo ? `Agora dá para marcar com quem atende lá.${quem}` : 'Nada mudou.', ok: 'Ver agenda' })
    navigate('/cliente/home', { replace: true })
  }, [recarregarVinculos, avisar, navigate])

  const lido = useCallback((t) => vincular(t, 'qr'), [vincular])
  const erroCamera = useCallback((m) => { setErro(m); setModo('codigo') }, [])

  // 5.87.2: quem ainda não tem salão é recebida no Início (que explica e oferece o guia, o QR e o link); esta tela
  // fica só para ler o QR e colar o link. Quem abrir o endereço antigo, ou voltar do campo do link, vai para lá.
  if (!jaTem && modo === 'menu' && vinculos) return <Navigate to="/cliente/home" replace />

  return (
    <div className="page-center login-bg entrar-bg">
      <div className="card login-card entrar-card">
        <div className="brand">
          <LogoMimo altura={60} className="brand-logo" />
        </div>

        <h2 className="login-titulo">{jaTem ? 'Entrar numa agenda' : `Oi${profile?.full_name ? ', ' + profile.full_name.split(' ')[0] : ''}!`}</h2>
        <p className="muted login-sub">
          {modo === 'camera' ? 'Aponte para o QR da profissional ou do salão.' : modo === 'codigo' ? 'Cole aqui o link que o salão te mandou.' : jaTem ? 'Encontre outro salão no guia, ou leia o QR que fica no salão.' : 'Você ainda não está na agenda de nenhum salão. Encontre o seu no guia, ou leia o QR que fica no salão.'}
        </p>

        {erro && <div className="alert alert-error">{erro}</div>}

        {modo === 'menu' && (
          <div className="entrar-opcoes">
            {/* 5.86: quem criou a conta sem salão acha o salão no guia; o QR e o link continuam valendo */}
            <button className="btn btn-primary btn-block" onClick={() => navigate('/saloes')} data-teste="entrar-guia"><Search size={18} /> Encontrar meu salão</button>
            <button className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('camera') }}><ScanLine size={18} /> Ler o QR do salão</button>
            <button className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('codigo') }}>Colar o link do salão</button>
          </div>
        )}

        {modo === 'camera' && (
          <>
            <LeitorQr onLido={lido} onErro={erroCamera} />
            <button className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('codigo') }} disabled={enviando}>Colar o link do salão</button>
            <button className="btn btn-ghost btn-block" onClick={() => navigate(-1)} disabled={enviando}>{enviando ? 'Entrando…' : 'Cancelar'}</button>
          </>
        )}

        {modo === 'codigo' && (
          <form className="form" onSubmit={(e) => { e.preventDefault(); vincular(texto, texto.includes('/') ? 'link' : 'codigo') }}>
            <label>Link do salão
              <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="nome.mimo.com.vc" autoCapitalize="none" autoCorrect="off" spellCheck={false} />
            </label>
            <button type="submit" className="btn btn-primary btn-block" disabled={enviando || !texto.trim()}>{enviando ? 'Entrando…' : 'Entrar na agenda'}</button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('menu') }}>Voltar</button>
          </form>
        )}

        <p className="login-troca muted">
          {jaTem ? (
            <button type="button" className="link-ver" onClick={() => navigate('/cliente/home')}>Voltar para minhas agendas</button>
          ) : (
            <button type="button" className="link-ver" onClick={async () => { if (await confirmar({ titulo: 'Sair da conta?', ok: 'Sair', cancelar: 'Ficar' })) signOut() }}>Sair da conta</button>
          )}
        </p>
      </div>
    </div>
  )
}
