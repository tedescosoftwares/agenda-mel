import { useState } from 'react'
import { Painel, Pilula, Vazio } from '../Pecas'
import { tipoDaMensagem, envioDaMensagem, hora } from '../../../lib/clientesNaPlataforma'
import { RotateCw } from 'lucide-react'

const diaCheio = (iso) => new Date(iso).toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })

// Mensagens: a conversa inteira no WhatsApp. O que a MIMO mandou (à direita, com a situação do envio) e o que
// ela escreveu (à esquerda). A que não saiu mostra o motivo e, se ainda fizer sentido, o botão de reenviar.
export default function AbaMensagens({ d, acoes }) {
  const [ver, setVer] = useState('tudo')
  const dela = d.recebidas ?? []
  const tudo = [...d.mensagens.map((m) => ({ ...m, lado: 'mimo' })), ...dela.map((m) => ({ ...m, lado: 'ela' }))].sort((a, b) => (a.quando < b.quando ? 1 : -1))
  const falhas = d.mensagens.filter((m) => m.status === 'falhou').length
  const vis = tudo.filter((m) => ver === 'tudo' || (ver === 'mimo' && m.lado === 'mimo') || (ver === 'ela' && m.lado === 'ela') || (ver === 'falhas' && m.status === 'falhou'))
  const dias = []
  for (const m of vis) { const k = new Date(m.quando).toLocaleDateString('pt-BR'); const u = dias[dias.length - 1]; if (u && u.k === k) u.itens.push(m); else dias.push({ k, quando: m.quando, itens: [m] }) }
  const totalDela = d.recebidas_total ?? 0
  return (
    <Painel titulo="Conversa no WhatsApp" sub={`${d.mensagens_total} da MIMO${Array.isArray(d.recebidas) ? ` · ${totalDela} dela` : ''}${falhas ? ` · ${falhas} não ${falhas === 1 ? 'saiu' : 'saíram'}` : ''}. Do mais recente para o mais antigo.`}>
      <div className="plat-chips plat-cli-chips">
        {[['tudo', `Tudo ${tudo.length}`], ['mimo', `Da MIMO ${d.mensagens.length}`], ...(Array.isArray(d.recebidas) ? [['ela', `Dela ${dela.length}`]] : []), ...(falhas ? [['falhas', `Não saíram ${falhas}`]] : [])].map(([k, r]) => <button key={k} className={'plat-chip' + (ver === k ? ' ativo' : '') + (k === 'falhas' ? ' alerta' : '')} onClick={() => setVer(k)}>{r}</button>)}
      </div>
      {vis.length === 0 ? <Vazio>{tudo.length === 0 ? 'Nenhuma mensagem trocada com ela ainda.' : ver === 'ela' ? 'Nada dela por aqui. Só aparece o que ela escreveu para o WhatsApp do salão ligado à MIMO, ou para um número da MIMO. O que ela manda para o celular pessoal de alguém do salão não passa por aqui.' : 'Nada neste filtro.'}</Vazio> : <div className="plat-cli-conversa">
        {dias.map((g) => <section key={g.k}>
          <h4><span>{diaCheio(g.quando)}</span></h4>
          {g.itens.map((m) => m.lado === 'ela' ? (
            <article key={'e' + m.id} className="ela">
              <header><strong>Ela escreveu</strong>{m.salao && <span className="muted">para {m.salao}</span>}</header>
              <p>{m.texto}</p>
              <footer><time>{hora(m.quando)}</time></footer>
            </article>
          ) : (() => { const [rot, tom] = envioDaMensagem(m.status); return (
            <article key={'m' + m.id} className={'mimo' + (m.status === 'falhou' ? ' falhou' : '')}>
              <header><strong>{tipoDaMensagem(m.tipo)}</strong><span className="muted">{m.salao || 'MIMO'}</span></header>
              <p>{m.corpo}</p>
              <footer><time>{hora(m.quando)}</time><Pilula tom={tom}>{rot}</Pilula></footer>
              {m.status === 'falhou' && <div className="plat-cli-falha"><span>{m.erro ? `Motivo: ${m.erro}` : 'Não saiu.'}</span>{acoes && <button type="button" className="btn btn-ghost btn-mini" onClick={() => acoes.reenviar(m)} data-teste="cli-plat-reenviar"><RotateCw size={13} /> Reenviar</button>}</div>}
            </article>
          ) })())}
        </section>)}
      </div>}
      {(d.mensagens_total > d.mensagens.length || totalDela > dela.length) && <p className="muted plat-cli-corte">Mostrando as 80 mais recentes de cada lado.</p>}
    </Painel>
  )
}
