import { useState } from 'react'
import { Sparkles, Loader2 } from 'lucide-react'
import { gerarDescricao, TONS } from '../lib/descricaoIA'

// 5.15: a faixa em cima do campo de descrição do serviço. Sem ideia do que escrever? A IA faz um rascunho a partir
// do nome, da categoria e da duração; a dona lê, ajusta e salva. No máximo 5 a cada 10 minutos por salão.
export default function DescricaoComIA({ salao, nome, categoria, subcategoria, duracao, atual, onTexto }) {
  const [indo, setIndo] = useState(false)
  const [aviso, setAviso] = useState(null) // { tipo: 'ok' | 'erro', texto }
  const [tom, setTom] = useState('descontraida') // 5.15.1: elegante | descontraida | ousada
  const semNome = String(nome ?? '').trim().length < 2

  async function gerar() {
    if (indo) return
    if (semNome) { setAviso({ tipo: 'erro', texto: 'Escreva o nome do serviço primeiro, e eu faço a descrição.' }); return }
    setIndo(true); setAviso(null)
    const r = await gerarDescricao({ salao, nome, tom, categoria, subcategoria, duracao, atual })
    setIndo(false)
    if (r.erro) { setAviso({ tipo: 'erro', texto: r.erro }); return }
    onTexto(r.texto)
    setAviso({ tipo: 'ok', texto: 'Pronto. Leia e ajuste do seu jeito.' + (r.restam != null ? ` Ainda dá para gerar ${r.restam} ${r.restam === 1 ? 'vez' : 'vezes'} nos próximos 10 minutos.` : '') })
  }

  return (
    <div className="desc-ia" data-teste="desc-ia">
      <div className="desc-ia-linha">
        <span className="desc-ia-dica"><Sparkles size={14} aria-hidden="true" /> Sem ideias para a descrição? Nossa IA escreve pra você.</span>
        <button type="button" className="btn btn-mini desc-ia-botao" onClick={gerar} disabled={indo} data-teste="desc-ia-gerar">
          {indo ? <><Loader2 size={14} className="desc-ia-gira" aria-hidden="true" /> Escrevendo…</> : <><Sparkles size={14} aria-hidden="true" /> {String(atual ?? '').trim() ? 'Gerar outra' : 'Gerar com IA'}</>}
        </button>
      </div>
      <div className="desc-ia-tons" role="radiogroup" aria-label="Jeito do texto" data-teste="desc-ia-tons">
        <span className="desc-ia-tons-rotulo">Jeito do texto</span>
        {TONS.map((t) => (
          <button key={t.id} type="button" role="radio" aria-checked={tom === t.id} className={'desc-ia-tom' + (tom === t.id ? ' on' : '')} onClick={() => setTom(t.id)} title={t.dica} data-teste={'desc-ia-tom-' + t.id}>{t.nome}</button>
        ))}
      </div>
      {aviso && <p className={'desc-ia-aviso ' + aviso.tipo} role="status">{aviso.texto}</p>}
    </div>
  )
}
