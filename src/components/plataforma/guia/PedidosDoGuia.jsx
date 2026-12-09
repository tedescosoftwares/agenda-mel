// Pedidos do guia (5.41): a lista redesenhada. Antes cada pedido era um cartão com etiqueta, linha do tempo e avisos,
// cada um com uma cor, repetindo a mesma informação. Agora:
//   · uma linha por pedido: a situação (uma só, em palavras simples), quem pediu e onde, o que pediu, há quanto tempo
//     e, quando existe, o próximo passo num botão;
//   · a cor é a resposta do salão: verde = vai atender; vermelho = não vai; rosa = quer a MIMO; cinza = sem resposta;
//     âmbar = sem WhatsApp ou pedido que não saiu. As abas separam por isso;
//   · o detalhe (o que aconteceu, a linha do tempo, o que o salão escreveu e as outras ações) só aparece ao abrir a linha.
import { useMemo, useState } from 'react'
import { ChevronDown, Search, X, Send, MessageCircle, Phone, Bot, Check, Circle, CircleCheck, TriangleAlert, Handshake, Ban, ListPlus, ListX, LoaderCircle, ExternalLink } from 'lucide-react'
import { rotaDoLugar } from '../../../lib/guia'
import { urlDoAmbiente } from '../../../lib/ambiente'
import { Vazio, haQuanto } from '../Pecas'
import { tel, quando, normal } from '../../../lib/guiaWa'

const VOTO = { sim: 'vou atender', nao: 'não vou conseguir' }

// A resposta do salão é o que organiza a lista (5.42): quem disse que vai ou que não vai atender é um contato comercial
// quente; quem está sem WhatsApp é candidato a sair do guia. O que houve com a cliente (encaminhada a outro salão,
// atendida pela equipe) aparece ao lado, sem trocar a situação do salão.
const como = (p) => (p.voto_origem === 'texto' ? 'por texto' : 'pela enquete')
export function situacaoDoPedido(p) {
  const outros = p.resgate_em ? (p.resgate_opcoes?.length ? ` A Mel já ofereceu ${p.resgate_opcoes.length} ${p.resgate_opcoes.length === 1 ? 'outro salão' : 'outros salões'} à cliente.` : ' A Mel já avisou a cliente e pediu que ela escolha outro salão.') : ''
  const cliente = p.atendido ? 'atendida pela equipe' : p.resgate_em ? 'cliente encaminhada a outro salão' : null
  const base = { cliente }
  if (p.status === 'salao_quer_conhecer') return { ...base, grupo: 'quer', rotulo: 'Quer conhecer a MIMO', sub: p.salao_respondeu_em ? `respondeu ${haQuanto(p.salao_respondeu_em)}` : null, explica: 'O salão respondeu que quer conhecer a MIMO. É o melhor momento para chamar.', passo: 'abordar' }
  if (p.voto === 'sim' || p.status === 'salao_vai_atender') return { ...base, grupo: 'sim', rotulo: 'Vai atender', sub: p.voto ? `${como(p)}${p.votou_em ? ` · ${haQuanto(p.votou_em)}` : ''}` : p.salao_respondeu_em ? `respondeu ${haQuanto(p.salao_respondeu_em)}` : null,
    explica: `O salão disse que vai atender${p.voto ? `, ${como(p)}` : ''}. Ele já viu a MIMO trazer uma cliente: bom momento para um contato comercial.`, passo: 'abordar' }
  if (p.voto === 'nao' || p.status === 'salao_nao_atende') return { ...base, grupo: 'nao', rotulo: 'Não vai atender', sub: p.voto ? `${como(p)}${p.votou_em ? ` · ${haQuanto(p.votou_em)}` : ''}` : p.salao_respondeu_em ? `respondeu ${haQuanto(p.salao_respondeu_em)}` : null,
    explica: `O salão disse que não vai conseguir atender${p.voto ? `, ${como(p)}` : ''}.${outros} Ele respondeu ao pedido, então vale um contato comercial.`, passo: 'abordar' }
  if (p.status === 'sem_contato') return { ...base, grupo: 'semzap', rotulo: 'Sem WhatsApp', sub: 'o pedido não chegou', explica: 'O salão não tem WhatsApp no cadastro, então o pedido não chegou a ele.' + outros + ' Dá para corrigir o número ou tirar o salão do guia.', passo: 'tirar' }
  if (p.status === 'falhou') return { ...base, grupo: 'problema', rotulo: 'Pedido não saiu', sub: 'o envio falhou', explica: 'O envio ao salão falhou.' + outros + ' Dá para reenviar.', passo: 'reenviar' }
  if (p.status === 'fora_do_limite') return { ...base, grupo: 'problema', rotulo: 'Passou do teto do dia', sub: 'não foi enviado', explica: 'O pedido ficou de fora porque o teto de envios do dia foi atingido.' + outros + ' Dá para reenviar.', passo: 'reenviar' }
  if (p.status === 'salao_saiu') return { ...base, grupo: 'problema', rotulo: 'Salão não recebe pedidos', sub: 'pediu para não receber', explica: 'Este salão pediu para não receber pedidos, então nada foi enviado.' + outros }
  if (p.status === 'pendente') return { ...base, grupo: 'espera', rotulo: 'Saindo', sub: 'na fila de envio', explica: 'O pedido está na fila para sair ao salão.' }
  if (p.salao_respondeu_em) return { ...base, grupo: 'espera', rotulo: 'Respondeu sem dizer se atende', sub: haQuanto(p.salao_respondeu_em), explica: 'O salão escreveu de volta, mas não disse se vai atender. Leia a mensagem abaixo.' + outros, passo: 'abordar' }
  if (p.clicou_em) return { ...base, grupo: 'espera', rotulo: 'Abriu, não respondeu', sub: `abriu ${haQuanto(p.clicou_em)}`, explica: 'O salão abriu a conversa com a cliente, mas não disse se vai atender.' + outros }
  return { ...base, grupo: 'espera', rotulo: 'Sem resposta', sub: p.enviado_em ? `enviado ${haQuanto(p.enviado_em)}` : null, explica: 'O pedido chegou ao salão. Ele ainda não abriu nem respondeu.' + outros }
}

const ABAS = [['todos', 'Todos'], ['sim', 'Vão atender'], ['nao', 'Não vão atender'], ['quer', 'Querem a MIMO'], ['espera', 'Sem resposta'], ['semzap', 'Sem WhatsApp'], ['problema', 'Não saiu']]

export default function PedidosDoGuia({ pedidos, buscaInicial = '', ocupado, onAtendido, onReenviar, onConversa, onAbordagem, onAbordarAgora, onPorNaLista, onTirarDaLista, listando, naLista, onVerLista, onFalarCliente, onTirar, tirados }) {
  const [busca, setBusca] = useState(buscaInicial)
  const [aberto, setAberto] = useState(null)
  // 5.50: os outros salões em que a mesma cliente pediu (pelo telefone), para ligar cliente e pedidos
  const comSituacao = useMemo(() => {
    const porCliente = new Map()
    for (const p of pedidos) { const k = String(p.cliente_tel ?? ''); if (!porCliente.has(k)) porCliente.set(k, []); porCliente.get(k).push(p) }
    return pedidos.map((p) => ({ p, s: situacaoDoPedido(p), outros: (porCliente.get(String(p.cliente_tel ?? '')) ?? []).filter((o) => o.id !== p.id && o.salao_nome !== p.salao_nome).map((o) => o.salao_nome).filter((v, i, a) => a.indexOf(v) === i) }))
  }, [pedidos])
  const contagem = useMemo(() => { const c = { todos: comSituacao.length }; for (const x of comSituacao) c[x.s.grupo] = (c[x.s.grupo] ?? 0) + 1; return c }, [comSituacao])
  const [aba, setAba] = useState('todos')
  const q = normal(busca).trim()
  const lista = comSituacao.filter((x) => (aba === 'todos' || x.s.grupo === aba) && (!q || normal(`${x.p.cliente_nome} ${x.p.cliente_tel} ${x.p.salao_nome} ${x.p.servico} ${x.p.cidade}`).includes(q)))

  if (pedidos.length === 0) return <Vazio>Nenhum pedido no período. Quando uma cliente confirmar um pedido com a Mel, ele aparece aqui.</Vazio>
  return (
    <div className="pd" data-teste="wa-pedidos">
      <div className="pd-topo">
        <div className="pd-abas" role="tablist" aria-label="Resposta do salão" data-teste="wa-filtros">
          {ABAS.filter(([id]) => id === 'todos' || contagem[id] > 0 || id === aba || ['sim', 'nao', 'espera', 'semzap'].includes(id)).map(([id, rotulo]) => (
            <button key={id} type="button" role="tab" aria-selected={aba === id} className={'pd-aba ' + id + (aba === id ? ' ativa' : '')} onClick={() => setAba(id)}>
              {id !== 'todos' && <i aria-hidden="true" />}{rotulo} <b>{contagem[id] ?? 0}</b>
            </button>
          ))}
        </div>
        <label className="pd-busca"><Search size={14} /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Cliente, salão, serviço ou telefone" aria-label="Buscar pedidos" data-teste="wa-busca" />{busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar"><X size={13} /></button>}</label>
      </div>

      {lista.length === 0 ? <Vazio>Nenhum pedido aqui.</Vazio> : (
        <ul className="pd-lista pd-ped">
          <li className="pd-cab" aria-hidden="true"><span>Resposta do salão</span><span>Salão</span><span>Cliente</span><span>O que pediu</span><span>Recebido</span></li>
          {lista.map(({ p, s, outros }) => <Linha key={p.id} p={p} s={s} outros={outros} onAbordarAgora={onAbordarAgora} onPorNaLista={onPorNaLista} onTirarDaLista={onTirarDaLista} listando={listando === p.lugar_id} onVerLista={onVerLista} listado={!!naLista?.has(p.lugar_id)} aberto={aberto === p.id} onAbrir={() => setAberto((a) => (a === p.id ? null : p.id))} ocupado={ocupado} onAtendido={onAtendido} onReenviar={onReenviar} onConversa={onConversa} onAbordagem={onAbordagem} onFalarCliente={onFalarCliente} onTirar={onTirar} tirado={!!tirados?.has(p.lugar_id)} />)}
        </ul>
      )}
    </div>
  )
}

// o que a equipe já fez com o salão: só o que conta como "já falamos com ele"
const JA_ABORDADO = { abordado: 'Abordado', respondeu: 'Respondeu à MIMO', negociando: 'Negociando', cliente: 'Já é cliente', sem_interesse: 'Sem interesse' }

function Linha({ p, s, outros = [], aberto, onAbrir, ocupado, onAtendido, onReenviar, onConversa, onAbordagem, onAbordarAgora, onPorNaLista, onTirarDaLista, listando, onVerLista, listado, onFalarCliente, onTirar, tirado }) {
  const pagina = p.lugar_slug && p.cidade_slug && p.lugar_status === 'publicado' ? urlDoAmbiente('cliente', rotaDoLugar(p.cidade_slug, p.lugar_slug)) : null
  const podeAbordar = !!p.lugar_id && !!p.salao_tel && !tirado
  const msgs = p.salao_mensagens?.length > 0 ? p.salao_mensagens : p.resposta_salao ? [{ texto: p.resposta_salao }] : []
  const zapCliente = `https://wa.me/${String(p.cliente_tel).replace(/\D/g, '')}`
  const podeReenviar = ['falhou', 'fora_do_limite', 'pendente'].includes(p.status) && p.salao_tel
  // a situação do salão na abordagem (vem do banco a partir da 372)
  const ja = JA_ABORDADO[p.abordagem_status] ?? null
  // o próximo passo, num botão só
  const passo = tirado ? <span className="pd-tirado">fora do guia</span>
    : s.passo === 'reenviar' && podeReenviar ? <button type="button" className="pd-passo" onClick={() => onReenviar(p)} disabled={!!ocupado}><Send size={13} /> Reenviar</button>
      : s.passo === 'abordar' && p.lugar_id ? <>
        {/* 5.61.2 (372): quem a equipe já abordou aparece marcado, no lugar do "Abordar agora" (não se aborda duas vezes sem querer) */}
        {ja ? <button type="button" className="pd-passo pd-ja-abordado" onClick={() => onAbordagem?.(p)} title={`A equipe já falou com este salão${p.abordado_em ? ` (último contato ${haQuanto(p.abordado_em)})` : ''}. Clique para ver a ficha dele na aba Salões.`} data-teste="wa-ja-abordado"><Check size={13} /> {ja}</button>
          : podeAbordar && onAbordarAgora && <button type="button" className="pd-passo venda" onClick={() => onAbordarAgora(p)} title="Abre já a mensagem para este salão, pelo chip de vendas"><Handshake size={13} /> Abordar agora</button>}
        {onPorNaLista && (listado
          ? (onTirarDaLista
            ? <button type="button" className="pd-passo neutro pd-na-lista" onClick={() => onTirarDaLista(p)} disabled={!!ocupado || listando} aria-pressed="true" title="Este salão está na Lista para abordar. Clique para tirar." data-teste="wa-na-lista">{listando ? <LoaderCircle size={13} className="pg-gira" /> : <><Check size={13} className="pd-na-lista-sim" /><ListX size={13} className="pd-na-lista-tirar" /></>} <span><i className="pd-na-lista-sim">Na lista</i><i className="pd-na-lista-tirar">Tirar da lista</i></span></button>
            : <span className="pd-tirado pd-listado"><Check size={12} /> na lista</span>)
          : <button type="button" className="pd-passo neutro" onClick={() => onPorNaLista(p, s)} disabled={!!ocupado || listando} title="Guarda este salão na Lista para abordar (aba Salões), para abordar depois" data-teste="wa-por-na-lista">{listando ? <LoaderCircle size={13} className="pg-gira" /> : <ListPlus size={13} />} <span>Pôr na lista</span></button>)}
      </>
        : s.passo === 'tirar' && p.lugar_id && onTirar ? <button type="button" className="pd-passo" onClick={() => onTirar(p)}><Ban size={13} /> Tirar do guia</button>
          : null
  // a linha do tempo, em frases: feito (✓) ou ainda não (○)
  const passos = [
    [!!p.enviado_em, p.enviado_em ? `Pedido enviado ao salão · ${haQuanto(p.enviado_em)}` : 'Pedido não chegou ao salão'],
    p.enviado_em ? [!!p.clicou_em, p.clicou_em ? `Salão abriu a conversa com a cliente${p.cliques > 1 ? ` (${p.cliques} vezes)` : ''} · ${haQuanto(p.clicou_em)}` : 'Salão ainda não abriu'] : null,
    p.voto ? [true, `Salão marcou “${VOTO[p.voto]}” ${como(p)}${p.votou_em ? ` · ${haQuanto(p.votou_em)} (${quando(p.votou_em)})` : ''}${p.voto_atual && p.voto_atual !== p.voto ? `; depois mudou para “${VOTO[p.voto_atual]}”${p.voto_mudou_em ? ` · ${haQuanto(p.voto_mudou_em)}` : ''}` : ''}`]
      : p.salao_respondeu_em ? [true, `Salão respondeu · ${haQuanto(p.salao_respondeu_em)}`]
        : p.enviado_em ? [false, p.com_enquete ? 'Salão ainda não votou na enquete' : 'Salão ainda não respondeu'] : null,
    p.cutucado_em ? [true, `A Mel lembrou o salão · ${haQuanto(p.cutucado_em)}`] : null,
    p.aviso_demora_em ? [true, `Equipe avisada da demora · ${haQuanto(p.aviso_demora_em)}`] : null,
    p.resgate_em ? [true, `A Mel ofereceu ${p.resgate_opcoes?.length ? p.resgate_opcoes.map((o) => o.nome).join(', ') : 'outro salão'} à cliente · ${haQuanto(p.resgate_em)}`] : null,
  ].filter(Boolean)
  return (
    <li className={'pd-linha ' + s.grupo + (aberto ? ' aberta' : '') + (p.atendido ? ' atendido' : '')} data-teste="wa-pedido">
      <div className="pd-resumo">
        <button type="button" className="pd-abrir" onClick={onAbrir} aria-expanded={aberto} aria-label={`${aberto ? 'Fechar' : 'Abrir'} o pedido de ${p.cliente_nome || 'cliente'}`}>
          <span className={'pd-sit ' + s.grupo} data-teste={p.voto ? 'wa-voto' : undefined}><i aria-hidden="true" /><span><b>{s.rotulo}</b>{s.sub && <small>{s.sub}</small>}</span></span>
          <span className="pd-quem"><em>Salão</em><b>{p.salao_nome}</b><small>{[p.cidade, p.salao_tel ? tel(p.salao_tel) : 'sem WhatsApp no cadastro'].filter(Boolean).join(' · ')}</small></span>
          <span className="pd-cli"><em>Cliente</em><b>{p.cliente_nome || 'Sem nome'}</b><small>{tel(p.cliente_tel)}</small>{outros.length > 0 && <small className="pd-tambem">também pediu em {outros.join(', ')}</small>}</span>
          <span className="pd-oque"><span>{[p.servico, p.preferencia].filter(Boolean).join(' · ') || 'Sem detalhes'}</span>{p.observacao && <small>{p.observacao}</small>}{s.cliente && <small className="pd-desfecho">{s.cliente}</small>}</span>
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
                <div><dt>Salão</dt><dd>{p.salao_nome}{p.salao_tel ? ` · ${tel(p.salao_tel)}` : ' · sem WhatsApp no cadastro'}</dd></div>
                <div><dt>Cliente</dt><dd>{p.cliente_nome || 'Sem nome'} · {tel(p.cliente_tel)}{outros.length > 0 ? ` · também pediu em ${outros.join(', ')}` : ''}</dd></div>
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
            {ja ? <span className="pd-ja-texto" data-teste="wa-ja-abordado-texto"><Check size={13} /> {ja}{p.abordado_em ? ` · último contato ${haQuanto(p.abordado_em)}` : ''}</span>
              : podeAbordar && onAbordarAgora && <button type="button" className="plat-link" onClick={() => onAbordarAgora(p)}><Handshake size={13} /> Abordar agora</button>}
            {p.lugar_id && onPorNaLista && !listado && <button type="button" className="plat-link" onClick={() => onPorNaLista(p, s)} disabled={!!ocupado || listando}><ListPlus size={13} /> Pôr na lista para abordar</button>}
            {p.lugar_id && listado && onVerLista && <button type="button" className="plat-link" onClick={onVerLista}><Check size={13} /> Está na lista para abordar · ver a lista</button>}
            {p.lugar_id && listado && onTirarDaLista && <button type="button" className="plat-link" onClick={() => onTirarDaLista(p)} disabled={!!ocupado || listando}><ListX size={13} /> Tirar da lista</button>}
            {p.lugar_id && !tirado && <button type="button" className="plat-link" onClick={() => onAbordagem(p)}><Handshake size={13} /> Abrir a ficha do salão</button>}
            {pagina && <a className="plat-link" href={pagina} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver a página do salão</a>}
            {onFalarCliente
              ? <button type="button" className="plat-link" onClick={() => onFalarCliente(p)} title="Abre uma conversa com a cliente pelo chip de vendas, no Copiloto"><MessageCircle size={13} /> Falar com a cliente</button>
              : <a className="plat-link" href={zapCliente} target="_blank" rel="noopener noreferrer"><MessageCircle size={13} /> Falar com a cliente</a>}
            {podeReenviar && <button type="button" className="plat-link" onClick={() => onReenviar(p)} disabled={!!ocupado}><Send size={13} /> Reenviar ao salão</button>}
            {p.salao_tel && !/^55[1-9][0-9]9/.test(p.salao_tel) && <a className="plat-link" href={`tel:+${p.salao_tel}`}><Phone size={13} /> Ligar para o salão</a>}
            {p.conversa_id && <button type="button" className="plat-link" onClick={() => onConversa(p.conversa_id)}><Bot size={13} /> Ver a conversa com a Mel</button>}
            {s.grupo === 'semzap' && p.lugar_id && onTirar && !tirado && <button type="button" className="plat-link pg-perigo" onClick={() => onTirar(p)}><Ban size={13} /> Tirar do guia</button>}
          </div>
        </div>
      )}
    </li>
  )
}
