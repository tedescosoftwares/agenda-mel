// Pedidos do guia (5.41): a lista redesenhada. Antes cada pedido era um cartão com etiqueta, linha do tempo e avisos,
// cada um com uma cor, repetindo a mesma informação. Agora:
//   · uma linha por pedido: a situação (uma só, em palavras simples), quem pediu e onde, o que pediu, há quanto tempo
//     e, quando existe, o próximo passo num botão;
//   · três cores com significado: âmbar = precisa de alguém da equipe; cinza = esperando o salão; verde = resolvido;
//   · as abas separam por isso (Precisa de você, Aguardando o salão, Resolvidos, Todos);
//   · o detalhe (o que aconteceu, a linha do tempo, o que o salão escreveu e as outras ações) só aparece ao abrir a linha.
import { useMemo, useState } from 'react'
import { ChevronDown, Search, X, Send, MessageCircle, Phone, Bot, Store, Check, Circle, CircleCheck, TriangleAlert } from 'lucide-react'
import { Vazio, haQuanto } from '../Pecas'
import { tel, quando, normal } from '../../../lib/guiaWa'

const VOTO = { sim: 'vou atender', nao: 'não vou conseguir' }
const MOTIVO_RESGATE = { demora: 'o salão não deu sinal', sem_contato: 'o salão não tem WhatsApp', falhou: 'o pedido não chegou ao salão', nao: 'o salão disse não' }

// a situação do pedido: um grupo (acao | espera | ok), um rótulo curto, a explicação e o próximo passo (se houver)
export function situacaoDoPedido(p) {
  const outros = p.resgate_em ? (p.resgate_opcoes?.length ? ` A Mel já ofereceu ${p.resgate_opcoes.length} ${p.resgate_opcoes.length === 1 ? 'outro salão' : 'outros salões'} à cliente.` : ' A Mel já avisou a cliente e pediu que ela escolha outro salão.') : ''
  if (p.atendido) return { grupo: 'ok', rotulo: 'Atendido pela equipe', explica: 'Alguém da equipe marcou este pedido como atendido.' }
  if (p.voto === 'sim' || p.status === 'salao_vai_atender') return { grupo: 'ok', rotulo: 'Salão vai atender', explica: 'O salão confirmou que vai atender a cliente.' }
  if (p.status === 'salao_quer_conhecer') return { grupo: 'acao', rotulo: 'Salão quer conhecer a MIMO', explica: 'O salão respondeu que quer conhecer a MIMO. Vale chamar o salão agora.', passo: 'salao' }
  if (p.voto === 'nao' || p.status === 'salao_nao_atende') return p.resgate_em
    ? { grupo: 'ok', rotulo: 'Cliente encaminhada', explica: 'O salão disse que não vai atender.' + outros }
    : { grupo: 'acao', rotulo: 'Salão não vai atender', explica: 'O salão disse que não vai atender e a cliente ainda não recebeu outra opção. Fale com a cliente.', passo: 'cliente' }
  if (p.status === 'sem_contato') return p.resgate_em
    ? { grupo: 'ok', rotulo: 'Cliente encaminhada', explica: 'O salão não tem WhatsApp no cadastro, então o pedido não chegou a ele.' + outros + ' Corrigir o número do salão evita que isso se repita.', passo: 'salao', passoRotulo: 'Corrigir o salão' }
    : { grupo: 'acao', rotulo: 'Salão sem WhatsApp', explica: 'O salão não tem WhatsApp no cadastro, então o pedido não chegou a ele e a cliente está sem resposta. Corrija o número do salão ou fale com a cliente.', passo: 'salao', passoRotulo: 'Corrigir o salão' }
  if (p.status === 'falhou') return { grupo: 'acao', rotulo: 'Pedido não saiu', explica: 'O envio ao salão falhou.' + outros + ' Dá para reenviar.', passo: 'reenviar' }
  if (p.status === 'fora_do_limite') return { grupo: 'acao', rotulo: 'Passou do teto do dia', explica: 'O pedido ficou de fora porque o teto de envios do dia foi atingido.' + outros + ' Dá para reenviar.', passo: 'reenviar' }
  if (p.status === 'salao_saiu') return p.resgate_em
    ? { grupo: 'ok', rotulo: 'Cliente encaminhada', explica: 'Este salão pediu para não receber pedidos.' + outros }
    : { grupo: 'acao', rotulo: 'Salão não recebe pedidos', explica: 'Este salão pediu para não receber pedidos, então nada foi enviado. Fale com a cliente.', passo: 'cliente' }
  if (p.status === 'pendente') return { grupo: 'espera', rotulo: 'Saindo', explica: 'O pedido está na fila para sair ao salão.' }
  if (p.resgate_em) return { grupo: 'ok', rotulo: 'Cliente encaminhada', explica: `O salão não respondeu a tempo (${MOTIVO_RESGATE[p.resgate_motivo] ?? 'sem sinal'}).` + outros }
  if (p.aviso_demora_em) return { grupo: 'acao', rotulo: 'Salão demorando', explica: 'O salão recebeu o pedido e não respondeu no tempo esperado. Fale com o salão ou com a cliente.', passo: 'falar_salao' }
  if (p.salao_respondeu_em) return { grupo: 'espera', rotulo: 'Salão respondeu', explica: 'O salão escreveu de volta, mas não disse se vai atender. Leia a mensagem abaixo.' }
  if (p.clicou_em) return { grupo: 'espera', rotulo: 'Salão abriu o pedido', explica: 'O salão abriu a conversa com a cliente. Ainda não confirmou se vai atender.' }
  return { grupo: 'espera', rotulo: 'Aguardando o salão', explica: 'O pedido chegou ao salão. Ele ainda não abriu nem respondeu.' }
}

const ABAS = [['acao', 'Precisa de você'], ['espera', 'Aguardando o salão'], ['ok', 'Resolvidos'], ['todos', 'Todos']]

export default function PedidosDoGuia({ pedidos, buscaInicial = '', ocupado, onAtendido, onReenviar, onConversa, onAbordagem }) {
  const [busca, setBusca] = useState(buscaInicial)
  const [aberto, setAberto] = useState(null)
  const comSituacao = useMemo(() => pedidos.map((p) => ({ p, s: situacaoDoPedido(p) })), [pedidos])
  const contagem = useMemo(() => { const c = { acao: 0, espera: 0, ok: 0, todos: comSituacao.length }; for (const x of comSituacao) c[x.s.grupo]++; return c }, [comSituacao])
  const [aba, setAba] = useState(null)
  const abaVista = aba ?? (buscaInicial ? 'todos' : contagem.acao > 0 ? 'acao' : 'todos')
  const q = normal(busca).trim()
  const lista = comSituacao.filter((x) => (abaVista === 'todos' || x.s.grupo === abaVista) && (!q || normal(`${x.p.cliente_nome} ${x.p.cliente_tel} ${x.p.salao_nome} ${x.p.servico} ${x.p.cidade}`).includes(q)))

  if (pedidos.length === 0) return <Vazio>Nenhum pedido no período. Quando uma cliente confirmar um pedido com a Mel, ele aparece aqui.</Vazio>
  return (
    <div className="pd" data-teste="wa-pedidos">
      <div className="pd-topo">
        <div className="pd-abas" role="tablist" aria-label="Situação dos pedidos" data-teste="wa-filtros">
          {ABAS.map(([id, rotulo]) => (
            <button key={id} type="button" role="tab" aria-selected={abaVista === id} className={'pd-aba ' + id + (abaVista === id ? ' ativa' : '')} onClick={() => setAba(id)}>
              {id !== 'todos' && <i aria-hidden="true" />}{rotulo} <b>{contagem[id]}</b>
            </button>
          ))}
        </div>
        <label className="pd-busca"><Search size={14} /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente, salão, serviço ou telefone" aria-label="Buscar pedidos" data-teste="wa-busca" />{busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar"><X size={13} /></button>}</label>
      </div>

      {lista.length === 0 ? <Vazio>{abaVista === 'acao' ? 'Nada esperando por você agora.' : 'Nenhum pedido aqui.'}</Vazio> : (
        <ul className="pd-lista">
          <li className="pd-cab" aria-hidden="true"><span>Situação</span><span>Cliente e salão</span><span>O que pediu</span><span>Quando</span><span /></li>
          {lista.map(({ p, s }) => <Linha key={p.id} p={p} s={s} aberto={aberto === p.id} onAbrir={() => setAberto((a) => (a === p.id ? null : p.id))} ocupado={ocupado} onAtendido={onAtendido} onReenviar={onReenviar} onConversa={onConversa} onAbordagem={onAbordagem} />)}
        </ul>
      )}
    </div>
  )
}

function Linha({ p, s, aberto, onAbrir, ocupado, onAtendido, onReenviar, onConversa, onAbordagem }) {
  const msgs = p.salao_mensagens?.length > 0 ? p.salao_mensagens : p.resposta_salao ? [{ texto: p.resposta_salao }] : []
  const zapCliente = `https://wa.me/${String(p.cliente_tel).replace(/\D/g, '')}`
  const zapSalao = p.salao_tel ? `https://wa.me/${p.salao_tel}` : null
  const podeReenviar = ['falhou', 'fora_do_limite', 'pendente'].includes(p.status) && p.salao_tel
  // o próximo passo, num botão só
  const passo = s.passo === 'reenviar' && podeReenviar ? <button type="button" className="pd-passo" onClick={() => onReenviar(p)} disabled={!!ocupado}><Send size={13} /> Reenviar</button>
    : s.passo === 'salao' && p.lugar_id ? <button type="button" className="pd-passo" onClick={() => onAbordagem(p)}><Store size={13} /> {s.passoRotulo ?? 'Abrir o salão'}</button>
      : s.passo === 'cliente' ? <a className="pd-passo" href={zapCliente} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} /> Falar com a cliente</a>
        : s.passo === 'falar_salao' && zapSalao ? <a className="pd-passo" href={zapSalao} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} /> Falar com o salão</a>
          : null
  // a linha do tempo, em frases: feito (✓) ou ainda não (○)
  const passos = [
    [!!p.enviado_em, p.enviado_em ? `Pedido enviado ao salão · ${haQuanto(p.enviado_em)}` : 'Pedido não chegou ao salão'],
    p.enviado_em ? [!!p.clicou_em, p.clicou_em ? `Salão abriu a conversa com a cliente${p.cliques > 1 ? ` (${p.cliques} vezes)` : ''} · ${haQuanto(p.clicou_em)}` : 'Salão ainda não abriu'] : null,
    p.voto ? [true, `Salão disse “${VOTO[p.voto]}” ${p.voto_origem === 'texto' ? 'por texto' : 'pela enquete'}${p.votou_em ? ` · ${haQuanto(p.votou_em)}` : ''}${p.voto_atual && p.voto_atual !== p.voto ? `; depois mudou para “${VOTO[p.voto_atual]}”` : ''}`]
      : p.salao_respondeu_em ? [true, `Salão respondeu · ${haQuanto(p.salao_respondeu_em)}`]
        : p.enviado_em ? [false, p.com_enquete ? 'Salão ainda não votou na enquete' : 'Salão ainda não respondeu'] : null,
    p.cutucado_em ? [true, `A Mel lembrou o salão · ${haQuanto(p.cutucado_em)}`] : null,
    p.aviso_demora_em ? [true, `Equipe avisada da demora · ${haQuanto(p.aviso_demora_em)}`] : null,
    p.resgate_em ? [true, `A Mel ofereceu ${p.resgate_opcoes?.length ? p.resgate_opcoes.map((o) => o.nome).join(', ') : 'outro salão'} à cliente · ${haQuanto(p.resgate_em)}`] : null,
  ].filter(Boolean)
  return (
    <li className={'pd-linha ' + s.grupo + (aberto ? ' aberta' : '')} data-teste="wa-pedido">
      <div className="pd-resumo">
        <button type="button" className="pd-abrir" onClick={onAbrir} aria-expanded={aberto} aria-label={`${aberto ? 'Fechar' : 'Abrir'} o pedido de ${p.cliente_nome || 'cliente'}`}>
          <span className={'pd-sit ' + s.grupo}><i aria-hidden="true" />{s.rotulo}</span>
          <span className="pd-quem"><b>{p.cliente_nome || 'Sem nome'}</b><small>no {p.salao_nome}{p.cidade ? ` · ${p.cidade}` : ''}</small></span>
          <span className="pd-oque">{[p.servico, p.preferencia].filter(Boolean).join(' · ') || 'Sem detalhes'}</span>
          <span className="pd-quando" title={quando(p.criado_em)}>{haQuanto(p.criado_em)}</span>
        </button>
        <span className="pd-dir">{passo}<button type="button" className="pd-seta" onClick={onAbrir} aria-hidden="true" tabIndex={-1}><ChevronDown size={16} /></button></span>
      </div>
      {aberto && (
        <div className="pd-detalhe">
          <p className="pd-explica">{s.explica}{p.resgate_de ? ' Este pedido já é uma segunda tentativa: o primeiro salão não atendeu.' : ''}</p>
          {p.erro && <p className="pd-erro"><TriangleAlert size={14} /> {p.erro}</p>}
          <div className="pd-colunas">
            <div>
              <h5>O que aconteceu</h5>
              <ol className="pd-passos">
                {passos.map(([feito, texto], n) => <li key={n} className={feito ? 'feito' : ''}>{feito ? <CircleCheck size={14} /> : <Circle size={14} />}<span>{texto}</span></li>)}
              </ol>
            </div>
            <div>
              <h5>O pedido</h5>
              <dl className="pd-dados">
                <div><dt>Cliente</dt><dd>{p.cliente_nome || 'Sem nome'} · {tel(p.cliente_tel)}</dd></div>
                <div><dt>Salão</dt><dd>{p.salao_nome}{p.salao_tel ? ` · ${tel(p.salao_tel)}` : ' · sem WhatsApp no cadastro'}</dd></div>
                <div><dt>Pedido</dt><dd>{[p.servico, p.preferencia].filter(Boolean).join(' · ') || 'Sem detalhes'}</dd></div>
                {p.observacao && <div><dt>Observação</dt><dd>{p.observacao}</dd></div>}
              </dl>
            </div>
          </div>
          {msgs.length > 0 && (
            <div className="pd-msgs" data-teste="wa-thread">
              <h5>O que o salão escreveu</h5>
              {msgs.map((m, i) => <p key={i}>{m.texto}{m.em ? <small>{quando(m.em)}</small> : null}</p>)}
            </div>
          )}
          <div className="pd-acoes">
            <label className={'pd-atendido' + (p.atendido ? ' marcado' : '')}><input type="checkbox" checked={!!p.atendido} onChange={(e) => onAtendido(p.id, e.target.checked)} /> <Check size={13} /> Atendido pela equipe</label>
            {podeReenviar && <button type="button" className="plat-link" onClick={() => onReenviar(p)} disabled={!!ocupado}><Send size={13} /> Reenviar ao salão</button>}
            <a className="plat-link" href={zapCliente} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} /> Falar com a cliente</a>
            {zapSalao && <a className="plat-link" href={zapSalao} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} /> Falar com o salão</a>}
            {p.salao_tel && !/^55[1-9][0-9]9/.test(p.salao_tel) && <a className="plat-link" href={`tel:+${p.salao_tel}`}><Phone size={13} /> Ligar para o salão</a>}
            {p.conversa_id && <button type="button" className="plat-link" onClick={() => onConversa(p.conversa_id)}><Bot size={13} /> Ver a conversa com a Mel</button>}
            {p.lugar_id && <button type="button" className="plat-link" onClick={() => onAbordagem(p)}><Store size={13} /> Abrir o salão</button>}
          </div>
        </div>
      )}
    </li>
  )
}
