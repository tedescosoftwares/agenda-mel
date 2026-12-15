import { useCallback, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import LeitorQr from '../../components/LeitorQr'
import CascaDeEntrada, { TituloDeEntrada } from '../../components/CascaDeEntrada'
import { urlDoAmbiente } from '../../lib/ambiente'
import { codigoDoQueLeu } from '../../lib/convite'
import { ScanLine } from 'lucide-react'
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
    <CascaDeEntrada teste="entrar" pe={<>É do salão? <a href={urlDoAmbiente('pro', '/comecar')}>Conhecer o MIMO Pro</a></>}>
      <TituloDeEntrada selo="Primeira vez" titulo="Criar sua conta" sub="Seu salão te passou um QR ou um código de seis letras? Comece por ele e você já entra na agenda certa." />

      {erro && <div className="alert alert-error">{erro}</div>}

      {modo === 'menu' && (
        <div className="ent-outros">
          <button className="btn btn-primary btn-block" onClick={() => { setErro(''); setModo('camera') }}><ScanLine size={18} aria-hidden="true" /> Escanear o QR</button>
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
        <form className="ent-form" onSubmit={(e) => { e.preventDefault(); seguir(texto) }}>
          <label>Código ou link<input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="ANA7K2" autoCapitalize="characters" autoCorrect="off" spellCheck={false} autoFocus /></label>
          <button type="submit" className="btn btn-primary btn-block" disabled={!texto.trim()}>Continuar</button>
          <button type="button" className="btn btn-ghost btn-block" onClick={() => { setErro(''); setModo('menu') }}>Voltar</button>
        </form>
      )}

      {modo === 'menu' && <p className="ent-rodape">Não tem código? <Link to="/cadastro" className="ent-link">Criar conta sem ele</Link></p>}
      <p className="ent-rodape" style={{ marginTop: 0 }}>Já tem conta? <Link to="/login" className="ent-link">Entrar</Link></p>
    </CascaDeEntrada>
  )
}
