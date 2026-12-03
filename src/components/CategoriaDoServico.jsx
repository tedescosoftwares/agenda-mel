import { useMemo, useState } from 'react'
import { Check, Clock, FolderPlus, Plus, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { ImagemCategoria, tonsDaCategoria } from './EscolhaDeCategorias'
import { buscar, duracaoDe } from '../lib/catalogoBusca'
import { formatDuracao } from '../lib/format'

// 5.13: o cadastro de serviço mais direto. Em vez do catálogo de sugestões (categoria › família › serviço), a pessoa:
//   1. escolhe a categoria entre as que o salão já tem, ou cria uma nova      (EscolherCategoriaDoServico)
//   2. no formulário, escolhe ou cria uma subcategoria, se quiser              (CamposDeCategoria)
//   3. digita o nome; as sugestões do catálogo aparecem embaixo do campo       (NomeComSugestoes)
// As sugestões só completam nome e duração: quem não tocar nelas segue com o nome que escreveu.

// 1. a categoria: um cartão por categoria principal do salão, mais "Criar nova categoria"
export function EscolherCategoriaDoServico({ categorias, contagens = {}, titulo = 'Cadastrar serviço', sub = 'Em qual categoria ele entra?', onEscolher, onNova, onFechar }) {
  return (
    <div className="cs-escolher" data-teste="cs-escolher">
      <header className="cardapio-topo">
        <div><h3>{titulo}</h3><p className="muted">{sub}</p></div>
        <button type="button" className="modal-fechar" onClick={onFechar} aria-label="Fechar">×</button>
      </header>
      <div className="cardapio-corpo">
        <div className="cs-cats">
          {categorias.map((c, i) => {
            const [a, b] = tonsDaCategoria(i)
            const n = contagens[c.id] ?? 0
            return (
              <button key={c.id} type="button" className="cs-cat" onClick={() => onEscolher(c)} style={{ '--cat-a': a, '--cat-b': b }} data-teste="cs-cat">
                <ImagemCategoria cat={c} className="cs-cat-img" />
                <span className="cs-cat-txt"><strong>{c.nome}</strong><small>{n ? `${n} ${n === 1 ? 'serviço' : 'serviços'}` : 'sem serviço ainda'}</small></span>
              </button>
            )
          })}
          <button type="button" className="cs-cat cs-cat-nova" onClick={onNova} data-teste="cs-nova-categoria">
            <span className="cs-cat-mais"><FolderPlus size={22} /></span>
            <span className="cs-cat-txt"><strong>Criar nova categoria</strong><small>com nome e foto de capa</small></span>
          </button>
        </div>
      </div>
    </div>
  )
}

// 2. no formulário: a categoria escolhida (com "Trocar") e as subcategorias dela em chips, com "Nova subcategoria" ali mesmo
export function CamposDeCategoria({ cats, valor, onMudar, salaoId, comSub = true, onTrocar, onSubCriada }) {
  const atual = cats.find((c) => c.id === valor) ?? null
  const mae = atual?.pai_id ? cats.find((c) => c.id === atual.pai_id) ?? atual : atual
  const subs = mae ? cats.filter((c) => c.pai_id === mae.id) : []
  const [criando, setCriando] = useState(false)
  const [nome, setNome] = useState('')
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')

  async function criar() {
    const n = nome.trim()
    if (n.length < 2) { setErro('Dê um nome à subcategoria.'); return }
    if (subs.some((c) => c.nome.toLowerCase() === n.toLowerCase())) { setErro('Essa subcategoria já existe.'); return }
    setIndo(true); setErro('')
    const { data, error } = await supabase.from('categorias_de_servico').insert({ salon_id: salaoId, nome: n, ordem: 500, pai_id: mae.id }).select('id, salon_id, nome, ordem').maybeSingle()
    setIndo(false)
    if (error) { setErro(error.message.includes('duplicate') ? 'Já existe uma categoria com esse nome.' : /pai_id/.test(error.message) ? 'Falta aplicar a migração 301 no banco para criar subcategorias.' : 'Não deu para criar: ' + error.message); return }
    const veio = data && String(data.nome ?? '').toLowerCase() === n.toLowerCase() ? data : null
    const criada = { ...(veio ?? { id: crypto.randomUUID(), salon_id: salaoId, nome: n, ordem: 500 }), pai_id: mae.id }
    onSubCriada?.(criada)
    setNome(''); setCriando(false)
  }

  return (
    <div className="cs-campos" data-teste="cs-campos">
      <div className="cs-linha-cat">
        <span className="cs-rotulo">Categoria</span>
        {mae
          ? <span className="cs-cat-atual"><strong>{mae.nome}</strong><button type="button" className="plat-link" onClick={onTrocar} data-teste="cs-trocar">Trocar</button></span>
          : <button type="button" className="btn btn-ghost btn-mini" onClick={onTrocar} data-teste="cs-trocar">Escolher categoria</button>}
      </div>
      {mae && comSub && (
        <div className="cs-subs">
          <span className="cs-rotulo">Subcategoria <small>opcional: organiza os serviços dentro de {mae.nome}</small></span>
          <div className="filtro-chips">
            <button type="button" className={valor === mae.id ? 'chip active' : 'chip'} onClick={() => onMudar(mae.id)}>Nenhuma</button>
            {subs.map((c) => <button key={c.id} type="button" className={valor === c.id ? 'chip active' : 'chip'} onClick={() => onMudar(c.id)} data-teste="cs-sub">{c.nome}</button>)}
            {!criando && <button type="button" className="chip cs-chip-nova" onClick={() => { setCriando(true); setErro('') }} data-teste="cs-nova-sub"><Plus size={13} /> Nova subcategoria</button>}
          </div>
          {criando && (
            <div className="cs-nova-sub">
              <input value={nome} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); criar() } }} placeholder={`Ex.: Hidratação`} maxLength={40} autoFocus aria-label="Nome da subcategoria" data-teste="cs-nova-sub-nome" />
              <button type="button" className="btn btn-primary btn-mini" onClick={criar} disabled={indo} data-teste="cs-nova-sub-criar"><Check size={14} /> {indo ? 'Criando…' : 'Criar'}</button>
              <button type="button" className="btn btn-ghost btn-mini" onClick={() => { setCriando(false); setNome(''); setErro('') }} aria-label="Cancelar"><X size={14} /></button>
            </div>
          )}
          {erro && <small className="cs-erro" role="alert">{erro}</small>}
        </div>
      )}
    </div>
  )
}

// 3. o nome, com sugestões do catálogo embaixo: tocar preenche nome e duração; ignorar não muda nada
export function NomeComSugestoes({ valor, onMudar, catalogo, categoriaId, onSugestao, rotulo = 'Nome que suas clientes verão', placeholder = 'Ex.: Limpeza de pele', jaTem = [] }) {
  const [foco, setFoco] = useState(false)
  const [escolhida, setEscolhida] = useState('')
  const lista = useMemo(() => {
    const q = String(valor ?? '').trim()
    if (!catalogo || q.length < 2 || q === escolhida) return []
    const tem = new Set(jaTem.map((n) => String(n).toLowerCase()))
    return buscar(catalogo, q, { limite: 40 }).map((r) => r.item)
      .filter((i) => i.tipo === 'servico' && (!categoriaId || i.categoria_id === categoriaId) && !tem.has(i.nome.toLowerCase()) && i.nome.toLowerCase() !== q.toLowerCase())
      .slice(0, 5)
  }, [catalogo, valor, categoriaId, escolhida, jaTem])
  return (
    <label className="cs-nome">
      {rotulo}
      <input type="text" value={valor} onChange={(e) => { setEscolhida(''); onMudar(e.target.value) }} onFocus={() => setFoco(true)} onBlur={() => setTimeout(() => setFoco(false), 180)} placeholder={placeholder} required autoComplete="off" data-teste="cs-nome" />
      {foco && lista.length > 0 && (
        <span className="cs-sugestoes" role="listbox" aria-label="Sugestões de nome" data-teste="cs-sugestoes">
          <small>Sugestões (toque para preencher o nome e a duração)</small>
          {lista.map((it) => { const d = duracaoDe(catalogo, it); return (
            <button key={it.id} type="button" role="option" aria-selected="false" onMouseDown={(e) => e.preventDefault()} onClick={() => { setEscolhida(it.nome); onSugestao({ nome: it.nome, duracao: d ?? null, item: it }) }} data-teste="cs-sugestao">
              <span>{it.nome}</span>{d ? <em><Clock size={12} /> {formatDuracao(d)}</em> : null}
            </button>
          ) })}
        </span>
      )}
    </label>
  )
}
