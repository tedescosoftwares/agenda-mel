// A lista do Comercial (5.44): o mesmo desenho dos Pedidos do guia para as outras listas (clientes, conversas, salões
// sem resposta, quem chamou o comercial, quem está criando a conta). Uma linha por item: a situação com um ponto de
// cor, quem é, o resumo, quando e, se houver, um botão. O detalhe abre na própria linha; quando a linha só leva a
// outro lugar (uma conversa), o clique vai direto.
// Cores: sim = verde (deu certo); nao = vermelho; quer = rosa (interesse); espera = cinza; semzap/problema = âmbar.
import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

export function ListaPd({ cab, children, teste }) {
  return (
    <ul className="pd-lista" data-teste={teste}>
      {cab && <li className="pd-cab" aria-hidden="true">{cab.map((c) => <span key={c}>{c}</span>)}</li>}
      {children}
    </ul>
  )
}

export function LinhaPd({ grupo = 'espera', rotulo, sub, titulo, subtitulo, texto, textoSub, quando, quandoTitulo, passo, detalhe, aoClicar, apagado = false, teste }) {
  const [aberto, setAberto] = useState(false)
  const abre = !!detalhe
  const clicar = abre ? () => setAberto((a) => !a) : aoClicar
  return (
    <li className={'pd-linha ' + grupo + (aberto ? ' aberta' : '') + (apagado ? ' atendido' : '')} data-teste={teste}>
      <div className="pd-resumo">
        <button type="button" className="pd-abrir" onClick={clicar} aria-expanded={abre ? aberto : undefined}>
          <span className={'pd-sit ' + grupo}><i aria-hidden="true" /><span><b>{rotulo}</b>{sub && <small>{sub}</small>}</span></span>
          <span className="pd-quem"><b>{titulo}</b>{subtitulo && <small>{subtitulo}</small>}</span>
          <span className="pd-oque"><span>{texto}</span>{textoSub && <small>{textoSub}</small>}</span>
          <span className="pd-quando" title={quandoTitulo}>{quando}</span>
        </button>
        <span className="pd-dir">{passo}{clicar && <button type="button" className="pd-seta" onClick={clicar} aria-hidden="true" tabIndex={-1}>{abre ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button>}</span>
      </div>
      {abre && aberto && <div className="pd-detalhe">{typeof detalhe === 'function' ? detalhe() : detalhe}</div>}
    </li>
  )
}
