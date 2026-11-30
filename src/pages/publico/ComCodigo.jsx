import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import LeitorQr from '../../components/LeitorQr'
import { LogoMimo } from '../../components/icons'
import RodapeSocial from '../../components/RodapeSocial'
import { urlDoAmbiente } from '../../lib/ambiente'
import { codigoDoQueLeu } from '../../lib/convite'
import { ScanLine } from 'lucide-react'
import BotaoGoogle, { OuLinha } from '../../components/BotaoGoogle'
import { erroDoRetornoOAuth } from '../../lib/oauth'

// /entrar — a PORTA do MIMO para quem não está logada. Ninguém chega
// aqui do nada: sempre foi uma profissional ou um salão que chamou. Então
// a primeira tela pergunta pelo código, não pelo e-mail:
//   Escanear o QR  ·  Digitar o código  ·  Google  ·  Criar conta sem código (3.65)  ·  Já tenho conta
// O código leva para /v/<código>, que mostra quem convidou e cria a
// conta já com o vínculo. Cadastro solto não existe (a rota até aceita,
// mas nenhuma tela leva lá). 3.61.1: "Continuar com Google" também aqui, para
// quem já tem conta (ou prefere criar assim): entra, completa o WhatsApp se for
// nova e, sem vínculo ainda, o app pede o código da profissional.
export default function ComCodigo() {
  const navigate = useNavigate()
  const [modo, setModo] = useState('menu')
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState(() => erroDoRetornoOAuth())

  const seguir = useCallback(async (bruto) => {
    // 4.72: aceita também o QR e o link novos (o endereço do salão ou da profissional)
    const achado = await codigoDoQueLeu(bruto)
    if (!achado) { setErro('Isso não parece um QR ou link da MIMO. Tente de novo, ou digite as seis letras do código.'); setModo('codigo'); return }
    navigate(`/v/${achado.codigo}${achado.viaQr ? '?via=qr' : ''}`)
  }, [navigate])
  const erroCamera = useCallback((m) => { setErro(m); setModo('codigo') }, [])

  return (
    <div className="page-center login-bg">
      <div className="card login-card entrar-card">
        <div className="brand">
          <LogoMimo altura={60} className="brand-logo" />
        </div>
        <h2 className="login-titulo">Bem-vinda ao MIMO</h2>
        <p className="muted login-sub">Sua profissional te mostrou um QR ou te passou um código de seis letras. É por ele que você entra na agenda dela.</p>

        {erro && <div className="alert alert-error">{erro}</div>}

        {modo === 'menu' && (
          <div className="entrar-opcoes">
            <button className="btn btn-primary btn-block" onClick={() => { setErro(''); setModo('camera') }}><ScanLine size={18} /> Escanear o QR</button>
            <button className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('codigo') }}>Digitar o código</button>
          </div>
        )}
        {modo === 'camera' && (
          <>
            <LeitorQr onLido={seguir} onErro={erroCamera} />
            <button className="btn btn-ghost btn-block" onClick={() => setModo('menu')}>Cancelar</button>
          </>
        )}
        {modo === 'codigo' && (
          <form className="form" onSubmit={(e) => { e.preventDefault(); seguir(texto) }}>
            <label>Código ou link<input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="ANA7K2" autoCapitalize="characters" autoCorrect="off" spellCheck={false} /></label>
            <button type="submit" className="btn btn-primary btn-block" disabled={!texto.trim()}>Continuar</button>
            <button type="button" className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('menu') }}>Voltar</button>
          </form>
        )}

        {modo === 'menu' && (
          <div className="entrar-conta">
            <OuLinha />
            <BotaoGoogle voltar="/" onErro={setErro} />
            <Link to="/cadastro" className="btn btn-ghost btn-block">Criar conta sem código</Link>
            <Link to="/login" className="btn btn-ghost btn-block">Já tenho conta</Link>
          </div>
        )}
        <p className="login-troca muted" style={{ marginTop: '1rem' }}>Atende clientes? <a href={urlDoAmbiente('pro', '/comecar')} className="link-ver">MIMO Pro</a></p>
        <p className="brand-slogan" style={{ marginTop: '0.8rem', marginBottom: 0, textAlign: 'center' }}>Beleza na palma da mão</p>
        <RodapeSocial />
      </div>
    </div>
  )
}
