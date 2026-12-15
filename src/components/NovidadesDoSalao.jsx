// 5.82: as novidades da MIMO dentro do painel do salão.
//
// A equipe escreve na Plataforma > Novidades. Quem administra o salão vê uma janela, uma vez, ao abrir o painel: o
// título, um texto curto e, se fizer sentido, um botão que leva para a tela da novidade. Fechar (ou tocar no botão)
// marca como vista para aquela pessoa. O que já foi visto fica em "Novidades", no menu, para reler.
//
// Regras de boa vizinhança: não aparece durante a configuração inicial nem por cima de outra janela; só entra o que
// foi publicado depois que a pessoa chegou (salão novo não recebe "novidade" de coisa que para ele sempre existiu).
import { useEffect, useState, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { X, ArrowRight, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { iconeDe, blocosDoTexto, destinoValido } from '../lib/novidades'
import '../novidades.css'

const quando = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' }) : '')

export function CorpoDaNovidade({ n }) {
  const Icone = iconeDe(n?.icone)
  return (
    <>
      <span className="nv-icone" aria-hidden="true"><Icone size={26} /></span>
      <h3 id="nv-t">{n?.titulo || 'Título da novidade'}</h3>
      <div className="nv-texto">
        {blocosDoTexto(n?.texto).map((b, i) => (b.tipo === 'lista'
          ? <ul key={i}>{b.itens.map((it, k) => <li key={k}>{it}</li>)}</ul>
          : <p key={i}>{b.texto}</p>))}
      </div>
    </>
  )
}

// a janela: uma novidade por vez, com as setas quando há mais de uma
export function JanelaDeNovidades({ lista, onFechar, onVista, previa = false }) {
  const navigate = useNavigate()
  const [i, setI] = useState(0)
  const n = lista[Math.min(i, lista.length - 1)]
  useEffect(() => { if (n && !previa) onVista?.(n.id) }, [n, previa, onVista])
  if (!n) return null
  const temBotao = destinoValido(n.botao_destino) && n.botao_rotulo
  const ir = () => { onFechar?.(); if (!previa) navigate(n.botao_destino) }
  const ultima = i >= lista.length - 1
  return (
    <div className={'modal-fundo nv-fundo' + (previa ? ' nv-previa' : '')} onClick={previa ? undefined : onFechar}>
      <div className="modal-caixa nv" role="dialog" aria-modal="true" aria-labelledby="nv-t" onClick={(e) => e.stopPropagation()} data-teste="novidade">
        <button type="button" className="modal-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
        <span className="nv-selo"><Sparkles size={13} /> Novidade{n.publicada_em ? ` · ${quando(n.publicada_em)}` : ''}</span>
        <CorpoDaNovidade n={n} />
        <div className="nv-acoes">
          {temBotao && <button type="button" className="btn btn-primary" onClick={ir}>{n.botao_rotulo} <ArrowRight size={16} /></button>}
          {ultima
            ? <button type="button" className={'btn ' + (temBotao ? 'btn-ghost' : 'btn-primary')} onClick={onFechar}>Entendi</button>
            : <button type="button" className={'btn ' + (temBotao ? 'btn-ghost' : 'btn-primary')} onClick={() => setI(i + 1)}>Próxima <ChevronRight size={16} /></button>}
        </div>
        {lista.length > 1 && (
          <div className="nv-passos" aria-label={`Novidade ${i + 1} de ${lista.length}`}>
            <button type="button" onClick={() => setI(Math.max(0, i - 1))} disabled={i === 0} aria-label="Anterior"><ChevronLeft size={16} /></button>
            <span>{i + 1} de {lista.length}</span>
            <button type="button" onClick={() => setI(Math.min(lista.length - 1, i + 1))} disabled={ultima} aria-label="Próxima"><ChevronRight size={16} /></button>
          </div>
        )}
      </div>
    </div>
  )
}

// o que o painel usa: as não vistas abrem sozinhas; `abrir()` mostra todas de novo (o botão "Novidades" do menu)
// O painel monta de novo a cada tela, então o pedido e o "já abri sozinha" ficam guardados fora do componente: a
// janela abre sozinha uma vez por visita (não volta a cada clique no menu) e o banco é consultado uma vez por pessoa.
const MEMORIA = { quem: null, pedido: null, vistas: new Set(), abriu: false }
function pendentesDe(quem) {
  if (MEMORIA.quem !== quem || !MEMORIA.pedido) {
    MEMORIA.quem = quem; MEMORIA.vistas = new Set(); MEMORIA.abriu = false
    MEMORIA.pedido = supabase.rpc('novidades_para_mim').then(({ data, error }) => (error || !Array.isArray(data) ? [] : data), () => [])
  }
  return MEMORIA.pedido.then((lista) => lista.filter((n) => !MEMORIA.vistas.has(n.id)))
}

export function useNovidades({ ativo = true, quem = null } = {}) {
  const [novas, setNovas] = useState([])
  const [todas, setTodas] = useState(null)   // null = fechada; lista = reaberta pelo menu
  const [aberta, setAberta] = useState(false)
  useEffect(() => {
    if (!ativo || !quem) return undefined
    let vivo = true
    let relogio = null
    pendentesDe(quem).then((lista) => {
      if (!vivo || !lista.length) return
      setNovas(lista)
      if (MEMORIA.abriu) return
      // espera a tela assentar e não entra por cima de outra janela, do tour, do aviso de cookies ou do convite de
      // instalar: olha de novo a cada 1,5 s (até 12 vezes) e abre quando a tela estiver livre
      let vezes = 0
      relogio = setInterval(() => {
        vezes += 1
        const ocupada = document.querySelector('.modal-fundo, [role="dialog"], .tour-fundo, .convite-instalar')
        if (!ocupada && !MEMORIA.abriu) { MEMORIA.abriu = true; setAberta(true) }
        if (!ocupada || vezes >= 12) clearInterval(relogio)
      }, 1500)
    })
    return () => { vivo = false; clearInterval(relogio) }
  }, [ativo, quem])
  const vista = useCallback((id) => {
    if (MEMORIA.vistas.has(id)) return
    MEMORIA.vistas.add(id)
    supabase.rpc('novidade_vista', { id_: id }).then(() => {}, () => {})
  }, [])
  // ao fechar, o número do menu passa a contar só as que ela ainda não chegou a ver
  const fechar = useCallback(() => { setAberta(false); setTodas(null); setNovas((l) => l.filter((n) => !MEMORIA.vistas.has(n.id))) }, [])
  const abrir = useCallback(async () => {
    const { data } = await supabase.rpc('novidades_publicadas', { quantas: 12 })
    setTodas(Array.isArray(data) ? data : [])
  }, [])
  return { pendentes: novas.length, lista: todas ?? (aberta ? novas : []), reaberta: todas !== null, vista, fechar, abrir }
}

export default function NovidadesDoSalao({ estado }) {
  if (estado.reaberta && !estado.lista.length) {
    return (
      <div className="modal-fundo nv-fundo" onClick={estado.fechar}>
        <div className="modal-caixa nv" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
          <button type="button" className="modal-fechar" onClick={estado.fechar} aria-label="Fechar"><X size={18} /></button>
          <span className="nv-selo"><Sparkles size={13} /> Novidades</span>
          <h3>Nada por aqui ainda</h3>
          <div className="nv-texto"><p>Quando a MIMO lançar alguma coisa nova para o seu salão, ela aparece aqui.</p></div>
          <div className="nv-acoes"><button type="button" className="btn btn-primary" onClick={estado.fechar}>Entendi</button></div>
        </div>
      </div>
    )
  }
  if (!estado.lista.length) return null
  return <JanelaDeNovidades lista={estado.lista} onFechar={estado.fechar} onVista={estado.vista} />
}
