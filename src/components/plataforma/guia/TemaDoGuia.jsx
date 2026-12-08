// Plataforma › Guia de salões: ligar e desligar o tema de época das páginas do guia (5.46, migração 359).
// Um clique liga o Natal (até 6 de janeiro, quando desliga sozinho) ou desliga na hora. "Ver prévia" abre o guia com
// o tema só para quem clicou, sem ligar para ninguém.
import { useEffect, useRef, useState } from 'react'
import { TreePine, ExternalLink, LoaderCircle } from 'lucide-react'
import { supabase, isDemo } from '../../../lib/supabase'
import { urlDoAmbiente } from '../../../lib/ambiente'
import { esquecerTema } from '../../../lib/temaDoSite'

// desliga sozinho no Dia de Reis seguinte
function ateReis() { const h = new Date(); const ano = h.getMonth() === 0 && h.getDate() <= 6 ? h.getFullYear() : h.getFullYear() + 1; return `${ano}-01-06` }
const dataBonita = (iso) => (iso ? new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '')

export default function TemaDoGuia({ avisar }) {
  const [estado, setEstado] = useState(null)   // { tema, ate } | null (lendo) | false (sem a 359)
  const [aberto, setAberto] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const caixa = useRef(null)
  useEffect(() => {
    if (isDemo) { setEstado({ tema: null, ate: null }); return }
    supabase.rpc('site_tema_plataforma').then(({ data, error }) => setEstado(error ? false : (data ?? { tema: null })))
  }, [])
  useEffect(() => {
    if (!aberto) return
    const fora = (e) => { if (caixa.current && !caixa.current.contains(e.target)) setAberto(false) }
    document.addEventListener('mousedown', fora)
    return () => document.removeEventListener('mousedown', fora)
  }, [aberto])
  if (estado === null) return null
  const ligado = estado && estado.tema === 'natal'
  async function mudar(ligar) {
    setOcupado(true)
    const ate = ligar ? ateReis() : null
    if (isDemo) { setEstado({ tema: ligar ? 'natal' : null, ate }); setOcupado(false); return }
    const { data, error } = await supabase.rpc('site_tema_salvar', { tema_: ligar ? 'natal' : null, ate_: ate })
    setOcupado(false)
    if (error) { avisar?.(`Não deu para mudar o tema: ${error.message}`); return }
    setEstado(data); esquecerTema()
    avisar?.(ligar ? `Tema de Natal ligado nas páginas do guia até ${dataBonita(ate)}. Quem já estava com o guia aberto vê em até 30 minutos.` : 'Tema de Natal desligado. Quem já estava com o guia aberto deixa de ver em até 30 minutos.')
  }
  return (
    <div className="tg" ref={caixa} data-teste="tema-do-guia">
      <button type="button" className={'btn btn-ghost tg-botao' + (ligado ? ' ligado' : '')} onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <TreePine size={16} aria-hidden="true" /> Tema{ligado ? ': Natal' : ''}
      </button>
      {aberto && (
        <div className="tg-caixa" role="dialog" aria-label="Tema das páginas do guia">
          <b>Tema de Natal</b>
          <p>Uma guirlanda de bolinhas no topo, uma arvorezinha ao lado da marca e uma neve leve, em todas as páginas do guia. É só enfeite: nada muda no conteúdo.</p>
          {estado === false ? <p className="tg-nota">Falta a migração 359 no banco: rode o bat B.</p> : (
            <>
              <label className="tg-chave">
                <input type="checkbox" checked={!!ligado} disabled={ocupado} onChange={(e) => mudar(e.target.checked)} data-teste="tema-natal-chave" />
                <span>{ocupado ? <LoaderCircle size={14} className="pg-gira" /> : null} {ligado ? `Ligado${estado.ate ? ` até ${dataBonita(estado.ate)}` : ''}` : 'Desligado'}</span>
              </label>
              {ligado && <p className="tg-nota">Desliga sozinho depois de {dataBonita(estado.ate)}. Para tirar antes, é só desmarcar.</p>}
            </>
          )}
          <a className="plat-link" href={urlDoAmbiente('cliente', '/saloes?tema=natal')} target="_blank" rel="noopener noreferrer"><ExternalLink size={13} /> Ver prévia (só para você)</a>
        </div>
      )}
    </div>
  )
}
