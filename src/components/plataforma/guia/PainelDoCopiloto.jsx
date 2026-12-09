// 5.60: o painel da direita da conversa do Copiloto, na caixa de entrada do Comercial.
// Em cima, o que ajuda a decidir agora: o próximo passo e a temperatura. Embaixo, a Inteligência comercial inteira
// (os mesmos campos de sempre, só agrupados para ler de cima para baixo) e os dados do salão no guia.
import { useEffect, useState } from 'react'
import { Star, Eye, MessageCircle, MousePointerClick, ExternalLink, Handshake, MapPin, Bell, ChevronDown } from 'lucide-react'
import { supabase } from '../../../lib/supabase'
import { urlDoAmbiente } from '../../../lib/ambiente'
import { haQuanto } from '../Pecas'

const CALOR = { fria: 'Fria', morna: 'Morna', quente: 'Quente', desconhecida: 'Não identificada' }
const STATUS = { a_abordar: 'A abordar', abordado: 'Já abordado', respondeu: 'Respondeu', negociando: 'Negociando', cliente: 'Cliente', sem_interesse: 'Sem interesse', nao_abordar: 'Não abordar' }
const limpo = (v) => (v == null || v === '' ? null : String(v).replaceAll('_', ' '))
const dia = (iso) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')

function Grupo({ titulo, itens, aberto = false, vazio = 'Não identificado' }) {
  return (
    <details className="pp-grupo" open={aberto}>
      <summary>{titulo} <ChevronDown size={14} aria-hidden="true" /></summary>
      <dl>{itens.map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v ? '' : 'falta'}>{v || vazio}</dd></div>)}</dl>
    </details>
  )
}

function Salao({ lugarId, dias, aoAbrirSalao }) {
  const [it, setIt] = useState(null)
  const [falhou, setFalhou] = useState(false)
  useEffect(() => {
    let vivo = true
    setIt(null); setFalhou(false)
    if (!lugarId) return
    supabase.rpc('guia_fila_abordagem', { dias: dias ?? 30, lugar_: lugarId }).then(({ data, error }) => { if (!vivo) return; if (error) setFalhou(true); else setIt(data?.itens?.[0] ?? null) })
    return () => { vivo = false }
  }, [lugarId, dias])
  if (!lugarId) return <section className="pp-bloco"><h4>O salão</h4><small>Conversa aberta por número: este contato não está ligado a um salão do guia.</small></section>
  if (falhou) return <section className="pp-bloco"><h4>O salão</h4><small>Não deu para ler os dados do salão agora.</small></section>
  if (!it) return <section className="pp-bloco"><h4>O salão</h4><small>Lendo os dados do salão…</small></section>
  const pagina = it.status_pagina === 'publicado' && it.pagina ? urlDoAmbiente('cliente', it.pagina) : null
  const noPeriodo = (dias ?? 30) === 1 ? 'hoje' : `em ${dias ?? 30} dias`
  return (
    <section className="pp-bloco" data-teste="pp-salao">
      <h4>O salão</h4>
      <p className="pp-linha"><MapPin size={14} aria-hidden="true" /> {[it.cidade, it.bairro].filter(Boolean).join(' · ') || 'sem endereço'}</p>
      {it.nota_google != null && <p className="pp-linha"><Star size={14} aria-hidden="true" /> <b>{Number(it.nota_google).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</b> no Google{it.avaliacoes ? ` · ${it.avaliacoes} avaliações` : ''}</p>}
      <p className="pp-linha"><Eye size={14} aria-hidden="true" /> <b>{Number(it.visitas ?? 0)}</b> {Number(it.visitas) === 1 ? 'visita' : 'visitas'} na página {noPeriodo}</p>
      <p className="pp-linha"><MousePointerClick size={14} aria-hidden="true" /> <b>{Number(it.contatos ?? 0)}</b> {Number(it.contatos) === 1 ? 'toque' : 'toques'} em WhatsApp, ligar ou rota</p>
      <p className="pp-linha"><MessageCircle size={14} aria-hidden="true" /> <b>{Number(it.mel?.pedidos ?? 0)}</b> {Number(it.mel?.pedidos) === 1 ? 'pedido' : 'pedidos'} de clientes pelo guia{Number(it.mel?.vai) ? ` · disse "vai atender" em ${it.mel.vai}` : ''}</p>
      <p className="pp-linha"><Handshake size={14} aria-hidden="true" /> {STATUS[it.status] ?? it.status}{it.ultimo_contato_em ? ` · último contato ${haQuanto(it.ultimo_contato_em)}` : ''}{it.na_mimo ? ' · já na MIMO' : ''}</p>
      {it.proximo_contato && <p className="pp-linha"><Bell size={14} aria-hidden="true" /> Lembrete para {dia(it.proximo_contato)}</p>}
      {it.nota && <p className="pp-nota">{it.nota}</p>}
      {it.status_pagina !== 'publicado' && <small>A página deste salão está fora do ar.</small>}
      <div className="pp-links">
        {pagina && <a href={pagina} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver a página do salão</a>}
        {aoAbrirSalao && <button type="button" onClick={() => aoAbrirSalao(it)}><Handshake size={13} /> Abrir a ficha em Salões</button>}
      </div>
    </section>
  )
}

export default function PainelDoCopiloto({ perfil, antigo, naoSalva, conversa, dias, aoAbrirSalao }) {
  if (!conversa) return null
  const p = perfil
  return (
    <div className="pp" data-teste="painel-do-copiloto">
      <section className={'pp-proximo' + (p?.proximo_passo ? '' : ' vazio')} data-teste="pp-proximo">
        <b>Próximo passo</b>
        {p?.proximo_passo ? <p>{p.proximo_passo}</p> : <p>Ainda sem análise. Toque em <i>Gerar resposta</i> e a IA lê a conversa, sugere o texto e monta esta ficha.</p>}
        {p && antigo && <small>Ficha anterior: chegaram mensagens depois dela. Gere de novo para atualizar.</small>}
      </section>

      <Salao lugarId={conversa.lugar_id} dias={dias} aoAbrirSalao={aoAbrirSalao} />

      <section className="pp-bloco" data-teste="pp-inteligencia">
        <h4>Inteligência comercial</h4>
        {!p ? <small>O perfil, as necessidades e a estratégia desta negociação aparecem aqui depois da primeira análise.</small> : (<>
          <div className="pp-calor">
            <span className={'pa-calor ' + p.temperatura}>{CALOR[p.temperatura] || 'Não identificada'}{p.temperatura !== 'desconhecida' ? ' · ' + p.score + '/100' : ''}</span>
            {p.status && <small>status sugerido: {limpo(p.status)}</small>}
          </div>
          {p.temperatura !== 'desconhecida' && <div className="pa-score"><span style={{ width: Math.max(0, Math.min(100, Number(p.score) || 0)) + '%' }} /></div>}
          <small className="pp-obs">Índice estimado de interesse comercial, não probabilidade de compra. A revisão é humana.</small>
          {p.estrategia && <div className="pp-texto"><span>Estratégia</span><p>{p.estrategia}</p></div>}
          {p.resumo && <div className="pp-texto"><span>Memória da negociação</span><p>{p.resumo}</p></div>}
          <Grupo titulo="Onde a conversa está" aberto itens={[['Etapa', limpo(p.etapa)], ['Intenção', limpo(p.intencao)], ['Sinal recente', limpo(p.tipo_sinal)], ['Tom observado', limpo(p.tom_observado)], ['Próxima ação', limpo(p.acao_comercial)]]} />
          <Grupo titulo="Perfil do salão" itens={[['Responsável', p.responsavel], ['Como atende', p.forma_atendimento], ['Sistema atual', p.sistema_atual], ['Necessidades', p.necessidades], ['Objeções', p.objecoes], ['O que falta descobrir', p.desconhecido]]} />
          <Grupo titulo="Avaliação" vazio="Ainda não avaliada" itens={[['Compatibilidade', limpo(p.compatibilidade)], ['Necessidade', limpo(p.necessidade_nivel)], ['Intenção de compra', limpo(p.intencao_compra)], ['Viabilidade do próximo passo', limpo(p.viabilidade)], ['Requisito indispensável', limpo(p.requisito_indispensavel)], ['Objetivo comercial', p.objetivo_comercial], ['Lacuna crítica', p.lacuna_critica], ['Risco operacional', p.risco_operacional]]} />
          <Grupo titulo="Evidências" itens={[['Sinais observados', p.evidencias], ['Argumentos já usados', p.argumentos_ja_usados], ['Mensagens de evidência', Array.isArray(p.sinais_ids) && p.sinais_ids.length ? p.sinais_ids.join(', ') : null]]} />
          {naoSalva && <small>Ficha gerada, mas não salva (atualize a conversa).</small>}
        </>)}
      </section>

    </div>
  )
}
