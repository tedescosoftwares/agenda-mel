// 5.101.0 (migração 413): as enquetes da MIMO dentro do painel do salão.
//
// A equipe pergunta na Plataforma > Enquetes ("você usaria tal função?"). Aqui abre uma janela com a pergunta e as
// opções, e ela volta a cada vez que a pessoa abre o painel, até responder. "Responder depois" fecha só daquela vez:
// a janela nunca prende o salão (se a resposta não gravar, ela segue trabalhando e a pergunta volta depois).
//
// Mesmas regras de boa vizinhança das novidades: não aparece durante a configuração inicial, nem no modo master, nem
// por cima de outra janela (espera a tela ficar livre). Uma enquete por vez.
import { useEffect, useState, useCallback } from 'react'
import { MessagesSquare, Check, LoaderCircle } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { blocosDoTexto } from '../lib/novidades'
import '../novidades.css'
import '../enquetes.css'

export const LIMITES_DA_ENQUETE = { pergunta: 120, texto: 600, opcao: 60, comentario: 400, opcoesMin: 2, opcoesMax: 5 }

// a janela. `previa` é a amostra da Plataforma: não grava nada e não fecha.
export function JanelaDaEnquete({ enquete, previa = false, onResponder, onDepois, onFechar }) {
  const [opcao, setOpcao] = useState(null)
  const [comentario, setComentario] = useState('')
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(false)
  const opcoes = (enquete?.opcoes ?? []).filter((o) => String(o ?? '').trim())
  const enviar = async () => {
    if (previa || opcao == null) return
    setIndo(true); setErro('')
    try { await onResponder?.(opcao, comentario.trim() || null); setFeito(true) } catch (e) { setErro(e?.message || 'Não deu para gravar a resposta agora.') } finally { setIndo(false) }
  }
  return (
    <div className={'modal-fundo nv-fundo' + (previa ? ' nv-previa' : '')}>
      <div className="modal-caixa nv eq" role="dialog" aria-modal="true" aria-labelledby="eq-t" data-teste="enquete">
        <span className="nv-selo"><MessagesSquare size={13} /> Enquete da MIMO</span>
        {feito ? (
          <>
            <span className="nv-icone eq-ok" aria-hidden="true"><Check size={28} /></span>
            <h3 id="eq-t">Obrigada pela resposta!</h3>
            <div className="nv-texto"><p>Ela ajuda a MIMO a decidir o que construir primeiro.</p></div>
            <div className="nv-acoes"><button type="button" className="btn btn-primary" onClick={onFechar} data-teste="enquete-fechar">Fechar</button></div>
          </>
        ) : (
          <>
            <h3 id="eq-t">{enquete?.pergunta || 'A pergunta da enquete'}</h3>
            {String(enquete?.texto ?? '').trim() && (
              <div className="nv-texto">
                {blocosDoTexto(enquete.texto).map((b, i) => (b.tipo === 'lista' ? <ul key={i}>{b.itens.map((it, k) => <li key={k}>{it}</li>)}</ul> : <p key={i}>{b.texto}</p>))}
              </div>
            )}
            <div className="eq-opcoes" role="radiogroup" aria-labelledby="eq-t">
              {(opcoes.length ? opcoes : ['Primeira opção', 'Segunda opção']).map((o, i) => (
                <button key={i} type="button" role="radio" aria-checked={opcao === i} className={opcao === i ? 'on' : ''} onClick={() => setOpcao(i)} disabled={indo} data-teste="enquete-opcao">
                  <span className="eq-bolinha" aria-hidden="true"></span><span>{o}</span>
                </button>
              ))}
            </div>
            {enquete?.comentario && (
              <label className="eq-comentario"><span>Quer contar mais? <small>(opcional)</small></span>
                <textarea value={comentario} maxLength={LIMITES_DA_ENQUETE.comentario} rows={2} placeholder="Escreva aqui, se quiser." onChange={(e) => setComentario(e.target.value)} disabled={indo} /></label>
            )}
            {erro && <p className="eq-erro" role="alert">{erro} Você pode tentar de novo ou responder depois.</p>}
            <div className="nv-acoes">
              <button type="button" className="btn btn-primary" onClick={enviar} disabled={opcao == null || indo} data-teste="enquete-enviar">{indo ? <LoaderCircle size={16} className="girando" /> : null} Enviar resposta</button>
              <button type="button" className="btn btn-ghost" onClick={onDepois} disabled={indo} data-teste="enquete-depois">Responder depois</button>
            </div>
            <small className="eq-nota">Leva 10 segundos. Enquanto você não responder, esta pergunta volta quando abrir o painel.</small>
          </>
        )}
      </div>
    </div>
  )
}

// O painel monta de novo a cada tela, então o pedido e o "já mostrei nesta visita" ficam fora do componente: a enquete
// abre uma vez por visita (adiou, volta só na próxima abertura do app) e o banco é consultado uma vez por pessoa.
const MEMORIA = { quem: null, pedido: null, mostrou: false, resolvida: false }
function pendenteDe(quem) {
  if (MEMORIA.quem !== quem || !MEMORIA.pedido) {
    MEMORIA.quem = quem; MEMORIA.mostrou = false; MEMORIA.resolvida = false
    MEMORIA.pedido = supabase.rpc('enquete_para_mim').then(({ data, error }) => (error || !data?.id ? null : data), () => null)
  }
  return MEMORIA.pedido
}

export function useEnquete({ ativo = true, quem = null } = {}) {
  const [enquete, setEnquete] = useState(null)
  useEffect(() => {
    if (!ativo || !quem) return undefined
    let vivo = true
    let relogio = null
    pendenteDe(quem).then((e) => {
      if (!vivo || !e || MEMORIA.mostrou || MEMORIA.resolvida) return
      // espera a tela assentar e não entra por cima de outra janela (inclusive a de novidades): olha a cada 1,5 s,
      // por até um minuto; se a tela não ficar livre, fica para a próxima visita
      let vezes = 0
      relogio = setInterval(() => {
        vezes += 1
        const ocupada = document.querySelector('.modal-fundo, [role="dialog"], .tour-fundo, .convite-instalar')
        if (!ocupada && !MEMORIA.mostrou) {
          MEMORIA.mostrou = true; setEnquete(e)
          supabase.rpc('enquete_vista', { id_: e.id }).then(() => {}, () => {})
        }
        if (!ocupada || vezes >= 40) clearInterval(relogio)
      }, 1500)
    })
    return () => { vivo = false; clearInterval(relogio) }
  }, [ativo, quem])
  const responder = useCallback(async (opcao, comentario) => {
    const { data, error } = await supabase.rpc('enquete_responder', { id_: enquete.id, opcao_: opcao, comentario_: comentario })
    if (error) throw new Error(error.message)
    MEMORIA.resolvida = true
    if (data?.encerrada) setEnquete(null)   // a equipe encerrou enquanto ela lia: não há o que agradecer
  }, [enquete])
  const fechar = useCallback(() => setEnquete(null), [])
  return { enquete, responder, depois: fechar, fechar }
}

export default function EnqueteDoSalao({ estado }) {
  if (!estado?.enquete) return null
  return <JanelaDaEnquete enquete={estado.enquete} onResponder={estado.responder} onDepois={estado.depois} onFechar={estado.fechar} />
}
