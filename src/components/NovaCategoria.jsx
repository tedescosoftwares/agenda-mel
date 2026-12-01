import { useEffect, useState } from 'react'
import Portal from './Portal'
import { supabase } from '../lib/supabase'
import { ajustarCriativo } from '../lib/imagem'
import { REGIOES } from '../lib/mesmoHorario'
import { ImagePlus, X, FolderPlus, CornerDownRight } from 'lucide-react'

// 4.95 (migração 301): criar uma categoria do salão num lugar só, com tudo o que ela precisa: o nome, se ela é uma
// categoria principal ou fica dentro de outra (subcategoria), a parte do corpo (para o app saber o que dá para fazer
// ao mesmo tempo) e a foto de capa, que é a imagem larga do cartão dela na página do salão. Antes era um campo de
// texto solto no meio do formulário do serviço, e a capa ficava escondida em outra tela.
// `cats`: as categorias que o salão usa (as principais viram opção de "dentro de"). `comSub`: o banco já tem a 301.
export default function NovaCategoria({ salaoId, cats, comPartes, regiaoDaCategoria, comSub, onFechar, onCriada }) {
  const [nome, setNome] = useState('')
  const [pai, setPai] = useState('')
  const [regiao, setRegiao] = useState('')
  const [capa, setCapa] = useState(null)   // { file, preview }
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const principais = cats.filter((c) => !c.pai_id && c.slug !== 'outros')
  const mae = principais.find((c) => c.id === pai)

  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape') onFechar() }
    document.addEventListener('keydown', tecla)
    return () => document.removeEventListener('keydown', tecla)
  }, [onFechar])
  useEffect(() => () => { if (capa?.preview) URL.revokeObjectURL(capa.preview) }, [capa])
  // a subcategoria começa com a parte do corpo da mãe
  useEffect(() => { if (pai && !regiao) { const r = regiaoDaCategoria?.(pai); if (r) setRegiao(r) } }, [pai])   // eslint-disable-line react-hooks/exhaustive-deps

  function escolherCapa(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setCapa({ file, preview: URL.createObjectURL(file) })
  }

  async function criar(e) {
    e.preventDefault()
    e.stopPropagation()
    const n = nome.trim()
    if (!n) { setErro('Dê um nome para a categoria.'); return }
    if (comPartes && !regiao) { setErro('Diga em que parte do corpo os serviços dessa categoria são feitos.'); return }
    setErro(''); setIndo(true)
    try {
      const { data, error } = await supabase.from('categorias_de_servico')
        .insert({ salon_id: salaoId, nome: n, ordem: 500, ...(comPartes && regiao ? { regiao } : {}), ...(comSub && pai ? { pai_id: pai } : {}) })
        .select('id, salon_id, nome, ordem').maybeSingle()
      if (error) throw new Error(error.message.includes('duplicate') ? 'Já existe uma categoria com esse nome.' : 'Não deu para criar a categoria: ' + error.message)
      const veio = data && String(data.nome ?? '').toLowerCase() === n.toLowerCase() ? data : null
      const criada = { ...(veio ?? { id: crypto.randomUUID(), salon_id: salaoId, nome: n, ordem: 500 }), pai_id: comSub && pai ? pai : null }
      // a capa: sobe a foto (cortada no formato largo do cartão) e guarda como a capa dessa categoria neste salão
      let capas = []
      let avisoCapa = ''
      if (capa?.file) {
        try {
          const { blob } = await ajustarCriativo(capa.file, { largura: 1200, altura: 400 })
          const path = `${salaoId}/capas/${crypto.randomUUID()}.jpg`
          const { error: eu } = await supabase.storage.from('saloes').upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
          if (eu) throw new Error(eu.message)
          const url = supabase.storage.from('saloes').getPublicUrl(path).data.publicUrl
          const { error: ec } = await supabase.from('capas_de_categoria').upsert({ salon_id: salaoId, categoria_id: criada.id, imagens: [url], imagem_url: url })
          if (ec) throw new Error(ec.message)
          capas = [url]
        } catch (er) { avisoCapa = `A categoria foi criada, mas a foto de capa não subiu (${er.message}). Dá para pôr depois em "Renomear categorias e capas".` }
      }
      onCriada({ cat: criada, regiao, capas, aviso: avisoCapa })
    } catch (er) { setErro(er.message); setIndo(false) }
  }

  return (
    <Portal>
      <div className="modal-fundo ncat-fundo" onClick={onFechar}>
        <form className="card modal-caixa ncat" onSubmit={criar} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="ncat-titulo" data-teste="ncat">
          <button type="button" className="ncat-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
          <h3 id="ncat-titulo"><FolderPlus size={19} aria-hidden="true" /> Nova categoria</h3>
          <p className="muted ncat-sub">Categoria é como você organiza o seu cardápio: é por ela que a cliente encontra os serviços na página do seu salão.</p>

          <label className="ncat-campo">Nome da categoria
            <input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Noivas, Loiras, Unhas em gel" maxLength={40} autoFocus data-teste="ncat-nome" />
          </label>

          {comSub && principais.length > 0 && (
            <div className="ncat-campo">
              <span>Onde ela fica?</span>
              <div className="ncat-onde" role="radiogroup" aria-label="Onde a categoria fica">
                <button type="button" role="radio" aria-checked={!pai} className={!pai ? 'on' : ''} onClick={() => setPai('')} data-teste="ncat-principal">
                  <strong>Categoria principal</strong><small>Aparece sozinha na página do salão, com a capa dela.</small>
                </button>
                <button type="button" role="radio" aria-checked={Boolean(pai)} className={pai ? 'on' : ''} onClick={() => setPai(pai || principais[0].id)} data-teste="ncat-sub">
                  <strong><CornerDownRight size={14} aria-hidden="true" /> Dentro de outra (subcategoria)</strong><small>Os serviços aparecem dentro da categoria principal, agrupados com este nome.</small>
                </button>
              </div>
              {pai && (
                <label className="ncat-dentro">Dentro de qual categoria?
                  <select value={pai} onChange={(e) => setPai(e.target.value)} data-teste="ncat-pai">
                    {principais.map((c) => <option key={c.id} value={c.id}>{c.nome}{c.salon_id ? ' · do salão' : ''}</option>)}
                  </select>
                </label>
              )}
              {mae && nome.trim() && <small className="ncat-exemplo">Para a cliente: <strong>{mae.nome}</strong> › <strong>{nome.trim()}</strong></small>}
            </div>
          )}

          {comPartes && (
            <div className="ncat-campo">
              <span>Em que parte do corpo os serviços dela são feitos?</span>
              <div className="filtro-chips">
                {REGIOES.map((r) => <button key={r.id} type="button" className={regiao === r.id ? 'chip active' : 'chip'} onClick={() => setRegiao(r.id)}>{r.rotulo}</button>)}
              </div>
              <small className="muted">Serve para o app saber o que a cliente pode fazer ao mesmo tempo: cabelo e pés combinam, dois de cabelo não.</small>
            </div>
          )}

          <div className="ncat-campo">
            <span>Foto de capa <em>(opcional)</em></span>
            {capa ? (
              <div className="ncat-capa-previa">
                <img src={capa.preview} alt="Prévia da capa" />
                <button type="button" onClick={() => setCapa(null)} aria-label="Tirar a foto"><X size={15} /></button>
              </div>
            ) : (
              <label className="ncat-capa-subir" data-teste="ncat-capa">
                <ImagePlus size={22} aria-hidden="true" />
                <strong>Escolher uma foto</strong>
                <small>De preferência deitada (larga)</small>
                <input type="file" accept="image/*" hidden onChange={escolherCapa} />
              </label>
            )}
            <small className="muted">
              {pai
                ? 'A subcategoria usa a capa da categoria principal na página do salão. Esta foto fica guardada e passa a valer se um dia ela virar categoria principal.'
                : 'É a foto larga que aparece no cartão dessa categoria na página do seu salão. A MIMO corta no formato certo. Sem foto, aparece uma imagem padrão; dá para trocar ou pôr mais fotos depois.'}
            </small>
          </div>

          {erro && <div className="alert alert-error" data-teste="ncat-erro">{erro}</div>}
          <div className="ncat-acoes">
            <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
            <button type="submit" className="btn btn-primary" disabled={indo || !nome.trim()} data-teste="ncat-criar">{indo ? (capa ? 'Criando e subindo a foto…' : 'Criando…') : 'Criar categoria'}</button>
          </div>
        </form>
      </div>
    </Portal>
  )
}
