// Comercial › Salões › Lista para abordar (5.54, migração 366): os salões que alguém da equipe marcou para abordar,
// de todas as cidades, num lugar só. Quem põe na lista é o botão "Pôr na lista" (Pedidos do guia) ou um lembrete
// marcado na ficha do salão. Daqui dá para abordar na hora (abre o salão na cidade dele, com a mensagem aberta) ou
// tirar da lista.
import { useState } from 'react'
import { Handshake, ListX, LoaderCircle, RefreshCw, ExternalLink } from 'lucide-react'
import { supabase, isDemo } from '../../../lib/supabase'
import { Vazio, haQuanto } from '../Pecas'
import { tel } from '../../../lib/guiaWa'
import { rotaDoLugar } from '../../../lib/guia'
import { urlDoAmbiente } from '../../../lib/ambiente'
import { ListaPd, LinhaPd } from './PecasLista'

const ROTULO = { a_abordar: 'A abordar', abordado: 'Já abordado', respondeu: 'Respondeu', negociando: 'Negociando' }
const dia = (iso) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')

export default function ListaParaAbordar({ lista, erro, onReler, onAbordar, avisar }) {
  const [ocupado, setOcupado] = useState('')
  async function tirar(s) {
    if (isDemo) { avisar?.('Demonstração: nada muda.'); return }
    setOcupado(s.lugar_id)
    const { error } = await supabase.rpc('guia_abordagem_registrar', { lugar_: s.lugar_id, acao_: 'lembrete', status_: null, texto_: null, proximo_contato_: null, dados_: { origem: 'lista_para_abordar' }, dias_: 30 })
    setOcupado('')
    if (error) { avisar?.(`Não deu para tirar da lista: ${error.message}`); return }
    avisar?.(`${s.nome} saiu da lista.`); onReler?.()
  }
  if (lista === null) return <div className="pg-carregando">{erro ? <>{erro} <button type="button" className="plat-link" onClick={onReler}><RefreshCw size={13} /> Tentar de novo</button></> : <><LoaderCircle className="pg-gira" size={18} /> Abrindo a lista…</>}</div>
  const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
  return (
    <div className="pd" data-teste="lista-para-abordar">
      <p className="pd-explica">Os salões que a equipe marcou para abordar, de todas as cidades. Entram aqui pelo botão <b>Pôr na lista</b> (em Pedidos do guia) ou por um lembrete marcado na ficha do salão. Saem quando viram cliente, quando alguém marca "sem interesse" ou "não abordar", ou em <b>Tirar da lista</b>.</p>
      {lista.length === 0 ? <Vazio>A lista está vazia. Em Pedidos do guia, use “Pôr na lista” nos salões que valem um contato.</Vazio> : (
        <ListaPd cab={['Situação', 'Salão', 'Por que está na lista', 'Para']}>
          {lista.map((s) => {
            const vencido = s.proximo_contato < hoje
            const pagina = s.status_pagina === 'publicado' && s.slug ? urlDoAmbiente('cliente', rotaDoLugar(s.cidade_slug, s.slug)) : null
            return (
              <LinhaPd key={s.lugar_id} teste="lista-item" grupo={s.status === 'a_abordar' ? 'quer' : 'espera'} rotulo={ROTULO[s.status] ?? s.status} sub={s.ultimo_contato_em ? `último contato ${haQuanto(s.ultimo_contato_em)}` : 'ainda sem contato'}
                titulo={s.nome} subtitulo={[s.cidade, s.bairro, s.telefone ? tel(s.telefone) : 'sem telefone'].filter(Boolean).join(' · ')}
                texto={s.motivo || (s.nota ? `Nota: ${s.nota}` : 'Lembrete marcado na ficha do salão')} textoSub={s.marcado_em ? `posto na lista ${haQuanto(s.marcado_em)}` : null}
                quando={s.proximo_contato === hoje ? 'hoje' : `${dia(s.proximo_contato)}${vencido ? ' (passou)' : ''}`}
                passo={<>
                  <button type="button" className="pd-passo venda" onClick={() => onAbordar(s)} disabled={!!ocupado}><Handshake size={13} /> Abordar agora</button>
                  <button type="button" className="pd-passo neutro" onClick={() => tirar(s)} disabled={!!ocupado} title="Tirar da lista">{ocupado === s.lugar_id ? <LoaderCircle size={13} className="pg-gira" /> : <ListX size={13} />} <span>Tirar</span></button>
                  {pagina && <a className="pd-passo neutro" href={pagina} target="_blank" rel="noopener noreferrer" title="Ver a página do salão"><ExternalLink size={13} /></a>}
                </>} />
            )
          })}
        </ListaPd>
      )}
    </div>
  )
}
