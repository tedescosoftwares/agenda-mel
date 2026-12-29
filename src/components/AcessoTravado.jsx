import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Lock, CreditCard, LogOut, ShieldCheck } from 'lucide-react'
import Portal from './Portal'
import { useAuth } from '../context/AuthContext'
import '../acesso-travado.css'

// O acesso do salão bloqueado pela MIMO (migrações 447 a 449).
// 5.137.0: o bloqueio é uma tela que NÃO SAI DA FRENTE. Sem botão de fechar, sem "só olhar", sem Esc: a pessoa não vê
// a agenda, as clientes nem nada do painel. Ela tem duas saídas: pagar a mensalidade ou sair da conta. O que já está
// marcado continua como está; ninguém do salão altera nada (o banco recusa de qualquer jeito, pelo gatilho).
//
// Este componente embrulha o miolo do painel:
//   bloqueado, fora da tela de pagamento   mostra só a tela de bloqueio (o miolo nem é montado)
//   bloqueado, na tela de pagamento        mostra a tela de pagamento, com uma tarja fixa (pagar ou sair)
//   sem bloqueio                           mostra o miolo, como sempre
// O bloqueio entra para quem já está com o painel aberto e sai sozinho quando o pagamento cai (448): o acesso é
// conferido de minuto em minuto, a cada troca de tela e quando a pessoa volta para a aba.
//   dona  true para quem paga a conta; a equipe do salão vê o bloqueio sem o caminho de pagar
// A equipe da MIMO, quando abre o painel de um salão pela Plataforma, vê a mesma tela, com um botão a mais para entrar
// mesmo assim (o suporte precisa conseguir olhar). Esse botão não existe para o salão.
const PAGAR = '/admin/assinatura'
const COMO_EQUIPE = 'mimo-travado-equipe'

export default function AcessoTravado({ dona = true, children }) {
  const { acesso, salao, signOut, recarregarAcesso, mestre } = useAuth()
  const { pathname } = useLocation()
  const travado = Boolean(acesso?.travado)
  const [comoEquipe, setComoEquipe] = useState(() => { try { return sessionStorage.getItem(COMO_EQUIPE) === '1' } catch { return false } })
  const recarregar = useRef(recarregarAcesso)
  useEffect(() => { recarregar.current = recarregarAcesso })   // a função muda a cada tela; o relógio abaixo não pode recomeçar junto
  // 5.137.0: quem já está com o painel aberto também cai no bloqueio, sem precisar sair e entrar. O acesso é conferido
  // de minuto em minuto, quando a aba volta a ficar visível, a cada troca de tela (no máximo uma vez a cada 15 s) e na
  // hora em que o banco recusa uma alteração (o cliente do banco solta 'mimo-travado'). O mesmo relógio tira o bloqueio
  // quando o pagamento cai.
  const ultima = useRef(0)
  useEffect(() => {
    const conferir = () => { if (document.hidden) return; ultima.current = Date.now(); recarregar.current?.() }
    const t = setInterval(conferir, 60000)
    document.addEventListener('visibilitychange', conferir)
    window.addEventListener('mimo-travado', conferir)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', conferir); window.removeEventListener('mimo-travado', conferir) }
  }, [])
  useEffect(() => {
    if (Date.now() - ultima.current < 15000) return
    ultima.current = Date.now(); recarregar.current?.()
  }, [pathname])
  const pagando = dona && pathname === PAGAR
  const fechado = travado && !pagando && !(mestre && comoEquipe)
  // com a tela de bloqueio na frente, o fundo não rola
  useEffect(() => {
    if (!fechado) return undefined
    const antes = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = antes }
  }, [fechado])

  if (!travado) return children
  const nome = salao?.name || 'o salão'
  const recado = String(acesso.travado_recado ?? '').trim()

  if (mestre && comoEquipe) return (
    <>
      {children}
      <Portal><div className="trava-tarja equipe" role="status" data-teste="trava-tarja-equipe"><ShieldCheck size={18} /><span><b>Este salão está bloqueado.</b> Você entrou como equipe MIMO; para a dona e a equipe dela aparece só a tela de bloqueio.</span></div></Portal>
      <style>{'.miolo { padding-bottom: 110px; }'}</style>
    </>
  )

  if (pagando) return (
    <>
      {children}
      <Portal><div className="trava-tarja" role="alert" data-teste="trava-tarja">
        <span className="trava-tarja-icone"><Lock size={20} /></span>
        <span><b>Acesso bloqueado.</b> Pague a mensalidade nesta tela: o acesso volta sozinho assim que o pagamento cair.</span>
        <button type="button" className="trava-tarja-sair" onClick={signOut} data-teste="trava-tarja-sair"><LogOut size={15} /> Sair</button>
      </div></Portal>
      <style>{'.miolo { padding-bottom: 130px; }'}</style>
    </>
  )

  return (
    <Portal><div className="trava-tela" role="alertdialog" aria-modal="true" aria-labelledby="trava-t" data-teste="trava-tela">
      <div className="trava-aviso">
        <span className="trava-cadeado"><Lock size={36} /></span>
        <h2 id="trava-t">Acesso bloqueado</h2>
        <p className="trava-sub">{dona
          ? <>O acesso de <b>{nome}</b> à MIMO está bloqueado por falta de pagamento.</>
          : <>O acesso de <b>{nome}</b> à MIMO está bloqueado.</>}</p>
        {recado && dona && <blockquote className="trava-recado"><small>Recado da MIMO</small>{recado}</blockquote>}
        <p className="trava-explica">{dona
          ? 'Nada foi apagado e os horários já marcados continuam valendo. Enquanto o bloqueio durar, o painel fica fechado e o link do salão não recebe agendamento novo.'
          : 'Nada foi apagado e os horários já marcados continuam valendo. Só a responsável pelo salão consegue regularizar; assim que ela resolver, tudo volta sozinho.'}</p>
        <div className="trava-botoes">
          {dona && <Link to={PAGAR} className="btn btn-primary trava-pagar" data-teste="trava-pagar" autoFocus><CreditCard size={19} /> Pagar a mensalidade</Link>}
          <button type="button" className="btn btn-ghost trava-sair-botao" onClick={signOut} data-teste="trava-sair"><LogOut size={17} /> Sair da conta</button>
        </div>
        {dona && <small className="trava-nota">Assim que o pagamento cair, o acesso volta sozinho, na hora.</small>}
        {mestre && <button type="button" className="trava-equipe-entrar" onClick={() => { try { sessionStorage.setItem(COMO_EQUIPE, '1') } catch { /* sem armazenamento: vale só nesta tela */ } setComoEquipe(true) }} data-teste="trava-entrar-equipe"><ShieldCheck size={15} /> Sou da equipe MIMO: entrar mesmo assim</button>}
      </div>
    </div></Portal>
  )
}
