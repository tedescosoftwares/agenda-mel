// O seletor de cidade do Comercial (5.40): no lugar da caixa do navegador, um botão com a cidade e o total, e uma
// lista com busca, agrupada por região, com o número de salões alinhado à direita.
import { useEffect, useMemo, useRef, useState } from 'react'
import { MapPin, ChevronDown, Search, Check, ListChecks } from 'lucide-react'

const normal = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const nf = (n) => Number(n ?? 0).toLocaleString('pt-BR')

// `semTodas`: no Comercial a fila de salões é sempre de uma cidade (todas de uma vez travava a tela)
export default function SeletorCidade({ grupos, valor, onEscolher, lendo = false, semTodas = false }) {
  const [aberto, setAberto] = useState(false)
  const [busca, setBusca] = useState('')
  const caixa = useRef(null)
  const campo = useRef(null)
  const todas = useMemo(() => grupos.flatMap((g) => g.cidades), [grupos])
  const atual = todas.find((c) => c.slug === valor)
  const total = todas.reduce((n, c) => n + Number(c.total ?? 0), 0)
  const q = normal(busca).trim()
  const vistos = useMemo(() => grupos.map((g) => ({ ...g, cidades: g.cidades.filter((c) => !q || normal(c.nome).includes(q)) })).filter((g) => g.cidades.length), [grupos, q])

  useEffect(() => {
    if (!aberto) return
    const fora = (e) => { if (caixa.current && !caixa.current.contains(e.target)) setAberto(false) }
    const tecla = (e) => { if (e.key === 'Escape') setAberto(false) }
    document.addEventListener('mousedown', fora); document.addEventListener('keydown', tecla)
    const t = setTimeout(() => campo.current?.focus(), 30)
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', tecla); clearTimeout(t) }
  }, [aberto])

  const escolher = (slug) => { setAberto(false); setBusca(''); if (slug !== valor) onEscolher(slug) }
  const primeira = vistos[0]?.cidades[0]

  return (
    <div className="sc" ref={caixa} data-teste="seletor-cidade">
      <button type="button" className={'sc-botao' + (aberto ? ' aberto' : '')} onClick={() => setAberto((v) => !v)} aria-haspopup="listbox" aria-expanded={aberto}>
        <MapPin size={16} aria-hidden="true" />
        <span className="sc-nome">{valor === '' ? (semTodas ? 'Escolher cidade' : 'Todas as cidades') : atual?.nome ?? 'Escolher cidade'}</span>
        {(valor !== '' || !semTodas) && <span className="sc-total">{nf(valor === '' ? total : atual?.total)} {Number(valor === '' ? total : atual?.total) === 1 ? 'salão' : 'salões'}</span>}
        <ChevronDown size={16} className={'sc-seta' + (lendo ? ' sc-lendo' : '')} aria-hidden="true" />
      </button>
      {aberto && (
        <div className="sc-lista" role="listbox" aria-label="Cidade">
          <label className="sc-busca"><Search size={14} aria-hidden="true" /><input ref={campo} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar cidade" onKeyDown={(e) => { if (e.key === 'Enter' && primeira) escolher(primeira.slug) }} /></label>
          <div className="sc-rolagem">
            {vistos.length === 0 && <p className="sc-vazio">Nenhuma cidade com esse nome.</p>}
            {vistos.map((g) => (
              <div key={g.regiao.slug} className="sc-grupo">
                <h5>{g.regiao.slug === 'outras' ? 'Sem região' : g.regiao.nome}</h5>
                {g.cidades.map((c) => (
                  <button key={c.slug} type="button" role="option" aria-selected={c.slug === valor} className={'sc-item' + (c.slug === valor ? ' ativo' : '')} onClick={() => escolher(c.slug)}>
                    <span>{c.nome}</span>
                    {c.slug === valor && <Check size={14} aria-hidden="true" />}
                    <b>{nf(c.total)}</b>
                  </button>
                ))}
              </div>
            ))}
            {!q && !semTodas && (
              <button type="button" role="option" aria-selected={valor === ''} className={'sc-item sc-todas' + (valor === '' ? ' ativo' : '')} onClick={() => escolher('')}>
                <span>Todas as cidades</span><b>{nf(total)}</b>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// A aba Salões sem cidade escolhida (5.42): em vez de tentar ler todas as cidades de uma vez, pede a cidade.
export function EscolherCidade({ grupos, onEscolher }) {
  return (
    <div className="sc-escolha" data-teste="escolher-cidade">
      <h3><MapPin size={18} aria-hidden="true" /> Em qual cidade você quer abordar?</h3>
      <p>A fila de salões é sempre de uma cidade. Escolha uma para começar; dá para trocar no topo da página a qualquer momento.</p>
      {grupos.map((g) => (
        <div key={g.regiao.slug} className="sc-escolha-grupo">
          <h5>{g.regiao.slug === 'outras' ? 'Sem região' : g.regiao.nome}</h5>
          <div>
            {g.cidades.map((c) => <button key={c.slug} type="button" onClick={() => onEscolher(c.slug)}><span>{c.nome}</span><b>{nf(c.total)}</b></button>)}
          </div>
        </div>
      ))}
    </div>
  )
}

// A barra de regiões e cidades da aba Salões (5.49): as regiões como botões e, embaixo, as cidades da região escolhida.
// A fila de salões só abre com uma cidade escolhida aqui; nada é lido de todas as cidades de uma vez.
export function BarraDeCidades({ grupos, valor, regiaoSel = null, onEscolher, onRegiao, lista = null }) {
  const daCidade = grupos.find((g) => g.cidades.some((c) => c.slug === valor))?.regiao.slug ?? null
  const [regiao, setRegiao] = useState(regiaoSel ?? daCidade ?? grupos[0]?.regiao.slug ?? null)
  const [vista, setVista] = useState(daCidade)
  // trocou de cidade por fora (ex.: veio de uma solicitação): a barra acompanha
  if (daCidade && daCidade !== vista) { setVista(daCidade); setRegiao(daCidade) }
  const grupo = grupos.find((g) => g.regiao.slug === regiao) ?? grupos[0]
  if (!grupo) return null
  const totalDe = (g) => g.cidades.reduce((n, c) => n + Number(c.total ?? 0), 0)
  const nomeDe = (g) => (g.regiao.slug === 'outras' ? 'Sem região' : g.regiao.nome)
  return (
    <div className="bc" data-teste="barra-de-cidades">
      <div className="bc-regioes" role="tablist" aria-label="Região">
        {lista && (
          <button type="button" role="tab" aria-selected={lista.aberta} className={'bc-lista' + (lista.aberta ? ' ativa' : '')} onClick={lista.onAbrir} data-teste="abrir-lista-para-abordar" title="Os salões marcados para abordar, de todas as cidades">
            <ListChecks size={14} aria-hidden="true" /> Lista para abordar <b>{lista.n ?? '…'}</b>
          </button>
        )}
        {grupos.map((g) => (
          <button key={g.regiao.slug} type="button" role="tab" aria-selected={!lista?.aberta && g.regiao.slug === grupo.regiao.slug} className={!lista?.aberta && g.regiao.slug === grupo.regiao.slug ? 'ativa' : ''}
            title={onRegiao ? `Carregar os salões de toda a região ${nomeDe(g)}` : undefined} onClick={() => { setRegiao(g.regiao.slug); onRegiao?.(g.regiao.slug) }}>
            {nomeDe(g)} <b>{nf(totalDe(g))}</b>
          </button>
        ))}
      </div>
      {!lista?.aberta && <div className="bc-cidades" role="group" aria-label="Cidade">
        <span className="bc-rotulo"><MapPin size={14} aria-hidden="true" /> {valor || regiaoSel ? 'Mostrando' : 'Escolha'}</span>
        {onRegiao && grupo.cidades.length > 1 && (
          <button type="button" className={'bc-cidade bc-toda' + (regiaoSel === grupo.regiao.slug ? ' ativa' : '')} aria-pressed={regiaoSel === grupo.regiao.slug} onClick={() => onRegiao(grupo.regiao.slug)}>
            Toda a região <b>{nf(totalDe(grupo))}</b>
          </button>
        )}
        {grupo.cidades.map((c) => (
          <button key={c.slug} type="button" className={'bc-cidade' + (!regiaoSel && c.slug === valor ? ' ativa' : '')} aria-pressed={!regiaoSel && c.slug === valor} onClick={() => { if (regiaoSel || c.slug !== valor) onEscolher(c.slug) }}>
            {c.nome} <b>{nf(c.total)}</b>
          </button>
        ))}
      </div>}
    </div>
  )
}
