import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Lock, Eye, CreditCard, X } from 'lucide-react'
import Portal from './Portal'
import { useAuth } from '../context/AuthContext'
import '../acesso-travado.css'

// 5.136.0 (migração 447): o acesso do salão foi bloqueado pela MIMO. A pessoa entra e vê tudo, mas não altera nada.
// Duas peças:
//   a faixa   fica presa embaixo da tela o tempo todo (acima do menu do celular), sem botão de fechar
//   o aviso   em tela cheia, ao entrar (uma vez por visita) e toda vez que o banco recusa uma alteração
// 5.136.1 (migração 448): o bloqueio sai sozinho quando o pagamento da mensalidade cai.
// Quem trava de verdade é o banco (o gatilho barrar_salao_travado); aqui é só o aviso. Por isso o aviso aparece também
// para qualquer tentativa que a tela deixou passar: o cliente do banco solta o evento 'mimo-travado' quando é recusado.
//   dona  true para quem paga a conta (vê o caminho para regularizar); a equipe vê só que está bloqueado
const VISTO = 'mimo-travado-visto'

export default function AcessoTravado({ dona = true }) {
  const { acesso, salao, signOut, recarregarAcesso } = useAuth()
  const { pathname } = useLocation()
  const [aberto, setAberto] = useState(() => { try { return sessionStorage.getItem(VISTO) !== '1' } catch { return true } })
  const [tentou, setTentou] = useState(false)
  const chegou = useRef(0)
  // o que a tela pede sozinha ao abrir não é tentativa de ninguém: os 2 primeiros segundos de cada tela não contam
  useEffect(() => { chegou.current = Date.now() }, [pathname])
  useEffect(() => {
    const recusou = () => { if (Date.now() - chegou.current < 2000) return; setTentou(true); setAberto(true) }
    window.addEventListener('mimo-travado', recusou)
    return () => window.removeEventListener('mimo-travado', recusou)
  }, [])
  useEffect(() => {
    if (!aberto) return undefined
    const tecla = (e) => { if (e.key === 'Escape') fechar() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [aberto])
  // 5.136.1: o bloqueio sai sozinho quando o pagamento cai (migração 448). Com o painel aberto, a tela confere de minuto
  // em minuto e quando a pessoa volta para a aba (ela costuma pagar o Pix no aplicativo do banco e voltar).
  const travado = Boolean(acesso?.travado)
  const recarregar = useRef(recarregarAcesso)
  useEffect(() => { recarregar.current = recarregarAcesso })   // a função muda a cada tela; o relógio abaixo não pode recomeçar junto
  useEffect(() => {
    if (!travado) return undefined
    const conferir = () => { if (!document.hidden) recarregar.current?.() }
    const t = setInterval(conferir, 60000)
    document.addEventListener('visibilitychange', conferir)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', conferir) }
  }, [travado])
  if (!acesso?.travado) return null
  function fechar() { try { sessionStorage.setItem(VISTO, '1') } catch { /* sem armazenamento: o aviso volta na próxima tela */ } setAberto(false); setTentou(false) }
  const naAssinatura = pathname === '/admin/assinatura'
  const recado = String(acesso.travado_recado ?? '').trim()

  return (
    <>
      <Portal><div className="trava-faixa" role="alert" data-teste="trava-faixa">
        <span className="trava-faixa-icone"><Lock size={22} /></span>
        <div className="trava-faixa-texto">
          <strong>Acesso bloqueado</strong>
          <span>{dona ? 'Você pode ver tudo, mas não pode alterar nada até regularizar a mensalidade.' : 'Dá para ver tudo, mas nada pode ser alterado. Fale com a responsável pelo salão.'}</span>
        </div>
        {dona && !naAssinatura && <Link to="/admin/assinatura" className="trava-faixa-botao" data-teste="trava-regularizar"><CreditCard size={16} /> Regularizar</Link>}
        <button type="button" className="trava-faixa-saber" onClick={() => { setTentou(false); setAberto(true) }}>O que isso muda?</button>
      </div></Portal>
      {/* a faixa fica presa embaixo da tela: este espaço evita que ela cubra o fim da página */}
      <style>{'.miolo { padding-bottom: 150px; }'}</style>

      {aberto && <Portal><div className="trava-fundo" onMouseDown={(e) => { if (e.target === e.currentTarget) fechar() }}>
        <div className="trava-aviso" role="alertdialog" aria-modal="true" aria-labelledby="trava-t" data-teste="trava-aviso">
          <button type="button" className="trava-x" onClick={fechar} aria-label="Fechar"><X size={20} /></button>
          <span className="trava-cadeado"><Lock size={34} /></span>
          <h2 id="trava-t">{tentou ? 'Não dá para alterar agora' : 'Acesso bloqueado'}</h2>
          <p className="trava-sub">{tentou
            ? 'Essa alteração não foi salva: o acesso de ' + (salao?.name || 'o salão') + ' está bloqueado.'
            : dona ? 'O acesso de ' + (salao?.name || 'o salão') + ' à MIMO foi bloqueado por falta de pagamento.' : 'O acesso de ' + (salao?.name || 'o salão') + ' à MIMO está bloqueado.'}</p>
          {recado && dona && <blockquote className="trava-recado"><small>Recado da MIMO</small>{recado}</blockquote>}
          <ul className="trava-lista">
            <li className="sim"><Eye size={18} /><span><b>Você continua vendo tudo:</b> a agenda, as clientes, os serviços, o caixa. Nada foi apagado.</span></li>
            <li className="nao"><Lock size={18} /><span><b>Não dá para alterar nada:</b> marcar, remarcar, cadastrar, editar ou apagar.</span></li>
            <li className="nao"><Lock size={18} /><span><b>O link do salão não recebe agendamento novo.</b> Os horários já marcados continuam valendo.</span></li>
          </ul>
          <div className="trava-botoes">
            {dona ? <Link to="/admin/assinatura" className="btn btn-primary trava-pagar" onClick={fechar} data-teste="trava-pagar"><CreditCard size={18} /> Regularizar a mensalidade</Link>
              : <p className="trava-equipe">Só a responsável pelo salão consegue regularizar. Assim que ela resolver, tudo volta sozinho.</p>}
            <button type="button" className="btn btn-ghost" onClick={fechar} data-teste="trava-so-olhar">Entendi, só olhar</button>
          </div>
          {dona && <small className="trava-nota">Assim que o pagamento cair, o acesso volta sozinho, na hora.</small>}
          <button type="button" className="trava-sair" onClick={signOut}>Sair da conta</button>
        </div>
      </div></Portal>}
    </>
  )
}
