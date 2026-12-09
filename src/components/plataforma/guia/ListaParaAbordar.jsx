// Comercial › Salões › Lista para abordar (5.54, migração 366): os salões que alguém da equipe marcou para abordar,
// de todas as cidades, num lugar só. Quem põe na lista é o botão "Pôr na lista" (Pedidos do guia) ou um lembrete
// marcado na ficha do salão. Daqui dá para abordar na hora (abre o salão na cidade dele, com a mensagem aberta) ou
// tirar da lista.
import { useMemo, useState } from 'react'
import { Handshake, ListX, LoaderCircle, RefreshCw, ExternalLink, Search, X, Sparkles, Clock } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { Vazio, haQuanto } from '../Pecas'
import { tel, normal } from '../../../lib/guiaWa'
import { rotaDoLugar } from '../../../lib/guia'
import { urlDoAmbiente } from '../../../lib/ambiente'
import { ListaPd, LinhaPd } from './PecasLista'

const ROTULO = { a_abordar: 'A abordar', abordado: 'Já abordado', respondeu: 'Respondeu', negociando: 'Negociando' }
const dia = (iso) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')
// 5.56: "recente" é o que entrou na lista nos últimos dois dias
const RECENTE_MS = 48 * 3600e3
const ORIGENS = [['todos', 'Todos'], ['pedido', 'Vieram dos pedidos do guia'], ['ficha', 'Lembretes da ficha']]
const origemDe = (s) => (s.origem === 'pedido_do_guia' ? 'pedido' : 'ficha')

export default function ListaParaAbordar({ lista, erro, onReler, onAbordar, avisar }) {
  const [ocupado, setOcupado] = useState('')
  const [origem, setOrigem] = useState('todos')
  const [busca, setBusca] = useState('')
  async function tirar(s) {
    setOcupado(s.lugar_id)
    const { error } = await supabase.rpc('guia_abordagem_registrar', { lugar_: s.lugar_id, acao_: 'lembrete', status_: null, texto_: null, proximo_contato_: null, dados_: { origem: 'lista_para_abordar' }, dias_: 30 })
    setOcupado('')
    if (error) { avisar?.(`Não deu para tirar da lista: ${error.message}`); return }
    avisar?.(`${s.nome} saiu da lista.`); onReler?.()
  }
  const contagem = useMemo(() => { const c = { todos: lista?.length ?? 0, pedido: 0, ficha: 0 }; for (const s of lista ?? []) c[origemDe(s)] += 1; return c }, [lista])
  // dois blocos: o que entrou agora há pouco (o mais novo em cima) e o que já estava (o lembrete mais antigo em cima)
  const { recentes, antigos } = useMemo(() => {
    const q = normal(busca).trim()
    const agora = Date.now()
    const vis = (lista ?? []).filter((s) => (origem === 'todos' || origemDe(s) === origem) && (!q || normal(`${s.nome} ${s.cidade} ${s.bairro} ${s.telefone} ${s.motivo}`).includes(q)))
    const novo = (s) => !!s.marcado_em && agora - new Date(s.marcado_em).getTime() < RECENTE_MS
    return { recentes: vis.filter(novo).sort((a, b) => String(b.marcado_em).localeCompare(String(a.marcado_em))), antigos: vis.filter((s) => !novo(s)) }
  }, [lista, origem, busca])
  if (lista === null) return <div className="pg-carregando">{erro ? <>{erro} <button type="button" className="plat-link" onClick={onReler}><RefreshCw size={13} /> Tentar de novo</button></> : <><LoaderCircle className="pg-gira" size={18} /> Abrindo a lista…</>}</div>
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  const linha = (s) => {
    const vencido = s.proximo_contato < hoje
    const pagina = s.status_pagina === 'publicado' && s.slug ? urlDoAmbiente('cliente', rotaDoLugar(s.cidade_slug, s.slug)) : null
    return (
      <LinhaPd key={s.lugar_id} teste="lista-item" grupo={s.status === 'a_abordar' ? 'quer' : 'espera'} rotulo={ROTULO[s.status] ?? s.status} sub={s.ultimo_contato_em ? `último contato ${haQuanto(s.ultimo_contato_em)}` : 'ainda sem contato'}
        titulo={s.nome} subtitulo={[s.cidade, s.bairro, s.telefone ? tel(s.telefone) : 'sem telefone'].filter(Boolean).join(' · ')}
        texto={s.motivo || (s.nota ? `Nota: ${s.nota}` : 'Lembrete marcado na ficha do salão')} textoSub={s.marcado_em ? `posto na lista ${haQuanto(s.marcado_em)}` : null}
        quando={s.proximo_contato === hoje ? 'hoje' : vencido ? `${dia(s.proximo_contato)} · atrasado` : dia(s.proximo_contato)}
        passo={<>
          <button type="button" className="pd-passo venda" onClick={() => onAbordar(s)} disabled={!!ocupado}><Handshake size={13} /> Abordar agora</button>
          <button type="button" className="pd-passo neutro" onClick={() => tirar(s)} disabled={!!ocupado} title="Tirar da lista">{ocupado === s.lugar_id ? <LoaderCircle size={13} className="pg-gira" /> : <ListX size={13} />} <span>Tirar</span></button>
          {pagina && <a className="pd-passo neutro" href={pagina} target="_blank" rel="noopener noreferrer" title="Ver a página do salão"><ExternalLink size={13} /></a>}
        </>} />
    )
  }
  const cab = ['Situação', 'Salão', 'Por que está na lista', 'Abordar em']
  return (
    <div className="pd pd-lpa" data-teste="lista-para-abordar">
      <p className="pd-explica">Os salões que a equipe marcou para abordar, de todas as cidades. Entram pelo botão <b>Pôr na lista</b> (em Pedidos do guia) ou por um lembrete na ficha do salão. Saem quando viram cliente, quando alguém marca "sem interesse" ou "não abordar", ou em <b>Tirar</b>.</p>
      {lista.length === 0 ? <Vazio>A lista está vazia. Em Pedidos do guia, use “Pôr na lista” nos salões que valem um contato.</Vazio> : (<>
        <div className="pd-topo">
          <div className="pd-abas" role="tablist" aria-label="De onde veio" data-teste="lista-origens">
            {ORIGENS.map(([id, rotulo]) => (
              <button key={id} type="button" role="tab" aria-selected={origem === id} className={'pd-aba' + (origem === id ? ' ativa' : '')} onClick={() => setOrigem(id)}>{rotulo} <b>{contagem[id]}</b></button>
            ))}
          </div>
          <label className="pd-busca"><Search size={14} /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Salão, cidade, bairro ou telefone" aria-label="Buscar na lista" />{busca && <button type="button" onClick={() => setBusca('')} aria-label="Limpar"><X size={13} /></button>}</label>
        </div>
        {recentes.length === 0 && antigos.length === 0 && <Vazio>Nenhum salão aqui.</Vazio>}
        {recentes.length > 0 && (
          <section className="pd-bloco recente" data-teste="lista-recentes">
            <h3 className="pd-bloco-t"><Sparkles size={15} aria-hidden="true" /> Adicionados recentemente <b>{recentes.length}</b><small>entraram na lista nos últimos 2 dias, o mais novo em cima</small></h3>
            <ListaPd cab={cab}>{recentes.map(linha)}</ListaPd>
          </section>
        )}
        {antigos.length > 0 && (
          <section className="pd-bloco" data-teste="lista-antigos">
            <h3 className="pd-bloco-t"><Clock size={15} aria-hidden="true" /> {recentes.length > 0 ? 'Há mais tempo na lista' : 'Na lista'} <b>{antigos.length}</b><small>o lembrete mais antigo em cima</small></h3>
            <ListaPd cab={cab}>{antigos.map(linha)}</ListaPd>
          </section>
        )}
      </>)}
    </div>
  )
}
