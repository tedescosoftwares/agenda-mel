// 5.30: os blocos novos da ficha do salão no Comercial: os números que justificam a abordagem, os dados do salão e a
// conversa do WhatsApp à vista (as últimas mensagens), sem precisar abrir o Copiloto para saber em que pé está.
import { useEffect, useState } from 'react'
import { MessageCircle, Star, Phone, AtSign, Globe, Store, Check, CheckCheck, Inbox } from 'lucide-react'
import { supabase, isDemo } from '../../../lib/supabase'
import { haQuanto, Pilula } from '../Pecas'

const n0 = (v) => Number(v) || 0
const nf = (v) => n0(v).toLocaleString('pt-BR')

export function SinaisDoSalao({ it, dias }) {
  const pedidos = n0(it.mel?.pedidos) + n0(it.pendentes?.quero_marcar)
  const sinais = [
    [nf(it.contatos), 'contatos', `toques no WhatsApp, no telefone e em “quero marcar” ${dias === 1 ? 'hoje' : `em ${dias} dias`}`],
    [nf(it.visitas), 'visitas na página', it.visitantes ? `${nf(it.visitantes)} pessoas diferentes` : dias === 1 ? 'hoje' : `em ${dias} dias`],
    [nf(pedidos), pedidos === 1 ? 'cliente pediu horário' : 'clientes pediram horário', 'pelo guia e pela Mel'],
    [nf(it.tentativas), it.tentativas === 1 ? 'contato da MIMO' : 'contatos da MIMO', it.ultimo_contato_em ? `último ${haQuanto(it.ultimo_contato_em)}` : 'nenhum ainda'],
  ]
  return (
    <div className="pa-sinais" data-teste="ficha-sinais">
      {sinais.map(([n, r, sub]) => <div key={r} className="pa-sinal"><b>{n}</b><span>{r}</span><small>{sub}</small></div>)}
    </div>
  )
}

export function DadosDoSalao({ it }) {
  const ig = String(it.instagram ?? '').replace(/^@/, '').trim()
  const site = String(it.site ?? '').trim()
  const linhas = [
    it.nota_google != null && [Star, 'Nota no Google', `${String(it.nota_google).replace('.', ',')}${it.avaliacoes ? ` · ${nf(it.avaliacoes)} avaliações` : ''}`],
    [Phone, it.tem_zap ? 'WhatsApp' : 'Telefone', (it.whatsapp || it.telefone) ? `${it.whatsapp || it.telefone}${it.tem_zap ? '' : ' (fixo, não recebe mensagem)'}` : 'sem número'],
    [AtSign, 'Instagram', ig ? '@' + ig : 'não informado'],
    site && [Globe, 'Site', site.replace(/^https?:\/\//, '').replace(/\/$/, '')],
    [Store, 'Página no guia', it.status_pagina === 'publicado' ? 'No ar' : 'Fora do ar'],
    [Check, 'Já é cliente MIMO?', it.na_mimo ? 'Sim, agenda pela MIMO' : 'Não'],
  ].filter(Boolean)
  return (
    <section className="pa-bloco" data-teste="ficha-dados">
      <h4><Store size={14} /> O salão</h4>
      <dl className="pa-dados">
        {linhas.map(([Ic, r, v]) => <div key={r}><dt><Ic size={12} /> {r}</dt><dd>{v}</dd></div>)}
      </dl>
    </section>
  )
}

const DEMO = { digitando: false, mensagens: [{ id: 1, direcao: 'equipe', texto: 'Oi! Aqui é da MIMO. Posso te explicar como funciona a agenda?', status: 'lido', em: new Date(Date.now() - 36e5).toISOString() }, { id: 2, direcao: 'cliente', texto: 'Pode sim, quanto custa?', em: new Date(Date.now() - 6e5).toISOString() }] }

// As últimas mensagens da conversa com este salão. Só leitura: responder é no Copiloto, onde a sugestão é revisada.
export function ConversaDoSalao({ conversa, nova, onAbrir, onAbordar, podeAbordar }) {
  const [c, setC] = useState(null)
  const id = conversa?.id ?? null
  useEffect(() => {
    setC(null)
    if (!id) return
    if (isDemo) { setC(DEMO); return }
    let vivo = true
    const ler = async () => { if (document.hidden) return; const r = await supabase.rpc('abordagem_conversa', { id_: id }); if (vivo && !r.error) setC(r.data) }
    ler(); const t = setInterval(ler, 5000)
    return () => { vivo = false; clearInterval(t) }
  }, [id])
  const ultimas = (c?.mensagens ?? []).slice(-4)
  const esperando = ultimas.at(-1)?.direcao === 'cliente'
  return (
    <section className="pa-bloco pa-conversa" data-teste="ficha-conversa">
      <h4><MessageCircle size={14} /> Conversa no WhatsApp {id && esperando && <span className="pa-pilula rosa">esperando resposta</span>}{nova && <span className="pa-pilula rosa">nova</span>}</h4>
      {!id ? (
        <p className="pa-conversa-vazia">Ainda não há conversa com este salão.{podeAbordar && <> <button type="button" className="pa-link" onClick={onAbordar}>Mandar a primeira mensagem</button></>}</p>
      ) : !c ? <p className="pa-conversa-vazia">Lendo a conversa…</p> : (
        <>
          <div className="pa-conversa-msgs">
            {ultimas.map((m) => (
              <div key={m.id} className={'pa-conversa-msg ' + (m.direcao === 'cliente' ? 'dela' : 'nossa')}>
                <span>{m.texto.length > 220 ? m.texto.slice(0, 220) + '…' : m.texto}</span>
                <small>{haQuanto(m.em)}{m.direcao !== 'cliente' && m.status && (m.status === 'enviado' ? <Check size={11} /> : <CheckCheck size={11} className={m.status === 'lido' ? 'lido' : ''} />)}</small>
              </div>
            ))}
            {c.digitando && <div className="pa-conversa-msg dela digitando"><span>digitando…</span></div>}
            {ultimas.length === 0 && <p className="pa-conversa-vazia">A conversa foi aberta, mas ainda não tem mensagens.</p>}
          </div>
          <button type="button" className={'btn ' + (esperando ? 'btn-primary' : 'btn-ghost') + ' pa-conversa-abrir'} onClick={onAbrir}><MessageCircle size={15} /> {esperando ? 'Responder no Copiloto' : 'Abrir a conversa'}</button>
        </>
      )}
    </section>
  )
}

// 5.31: o que chegou pelas páginas do guia sobre este salão (pedidos para marcar, reivindicação, correção, remoção)
const TIPO_SOL = { quero_marcar: ['Quero marcar', 'rosa'], sou_dono: ['Reivindicação', 'roxo'], corrigir: ['Corrigir', 'ambar'], remover: ['Pediu remoção', 'carmim'] }
export function SolicitacoesDoSalao({ lista, onVer }) {
  if (!lista?.length) return null
  const abertas = lista.filter((i) => !i.atendido_em).length
  return (
    <div className="pa-bloco" data-teste="ficha-solicitacoes">
      <h4><Inbox size={13} /> Solicitações deste salão <small className="muted">{abertas ? `${abertas} em aberto` : 'todas atendidas'}</small></h4>
      <ul className="pa-sols">
        {lista.slice(0, 5).map((i) => {
          const [rotulo, tom] = TIPO_SOL[i.tipo] ?? [i.tipo, '']
          return (
            <li key={i.id} className={i.atendido_em ? 'pa-sol-ok' : ''}>
              <Pilula tom={tom}>{rotulo}</Pilula>
              <span>{i.mensagem || i.nome || (i.tipo === 'quero_marcar' ? 'Cliente quer marcar pelo app' : 'sem mensagem')}</span>
              <small className="muted">{haQuanto(i.criado_em)}</small>
            </li>
          )
        })}
      </ul>
      {lista.length > 5 && <small className="muted">e mais {lista.length - 5}</small>}
      {onVer && <button type="button" className="plat-link pa-sols-ver" onClick={onVer}>Ver em Solicitações</button>}
    </div>
  )
}
