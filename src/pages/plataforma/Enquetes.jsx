import { useEffect, useState, useCallback } from 'react'
import { MessagesSquare, Send, Plus, X, CircleStop, ChevronDown, ChevronUp, LoaderCircle } from 'lucide-react'
import Shell from '../../components/plataforma/Shell'
import { Cabecalho, Painel, Vazio, Pilula } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { JanelaDaEnquete, LIMITES_DA_ENQUETE as L } from '../../components/EnqueteDoSalao'
import '../../novidades.css'
import '../../enquetes.css'

// 5.101.0 (migração 413): a equipe MIMO pergunta aos salões antes de construir. Escreve a pergunta e as opções, vê ao
// lado como a dona vai ver, e publica. No painel do salão abre uma janela que volta até a pessoa responder (ela pode
// adiar). Aqui fica o resultado: quantos viram, quantos responderam, cada opção, os comentários e quem ainda falta.
const VAZIA = { pergunta: '', texto: '', opcoes: ['', ''], comentario: true, publico: 'donas' }
const PUBLICOS = [['donas', 'Só a titular de cada salão (um voto por dona)'], ['salao', 'Todo o painel do salão (inclui admins e recepção)']]
const dia = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '')
const pct = (n, total) => (total > 0 ? Math.round(n * 100 / total) : 0)

export default function Enquetes() {
  const { confirmar, avisar } = useDialogo()
  const [e, setE] = useState(VAZIA)
  const [lista, setLista] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [aberta, setAberta] = useState(null)      // id da enquete com as respostas à mostra
  const [detalhe, setDetalhe] = useState(null)    // { id, respostas, faltam } | 'lendo'
  const ler = useCallback(() => supabase.rpc('plataforma_enquetes').then(({ data, error }) => setLista(error || !Array.isArray(data) ? [] : data)), [])
  useEffect(() => { ler() }, [ler])

  const opcoesLimpas = e.opcoes.map((o) => o.trim()).filter(Boolean)
  const pronta = e.pergunta.trim().length >= 8 && new Set(opcoesLimpas.map((o) => o.toLowerCase())).size >= L.opcoesMin
  const mudarOpcao = (i, v) => setE((x) => ({ ...x, opcoes: x.opcoes.map((o, k) => (k === i ? v : o)) }))

  async function publicar() {
    setErro('')
    if (!pronta) { setErro('Escreva a pergunta (pelo menos 8 letras) e ao menos duas opções diferentes.'); return }
    const ok = await confirmar({ titulo: 'Publicar esta enquete?', texto: `Ela abre numa janela para ${e.publico === 'salao' ? 'todo mundo do painel dos salões' : 'a titular de cada salão'} na próxima vez que abrirem o painel, e volta até responderem. Depois de publicada não dá para editar: dá para encerrar e publicar outra.`, ok: 'Publicar' })
    if (!ok) return
    setEnviando(true)
    const { data, error } = await supabase.rpc('plataforma_enquete_publicar', { e: { ...e, opcoes: opcoesLimpas } })
    setEnviando(false)
    if (error) { setErro(error.message); return }
    setE(VAZIA); ler()
    avisar?.({ titulo: 'Publicada', texto: `Vai aparecer para ${data?.alcance ?? 'as'} ${Number(data?.alcance) === 1 ? 'pessoa' : 'pessoas'}.` })
  }
  async function encerrar(x) {
    const ok = await confirmar({ titulo: 'Encerrar a enquete?', texto: `"${x.pergunta}" para de aparecer para quem ainda não respondeu. As respostas ficam guardadas.`, ok: 'Encerrar' })
    if (!ok) return
    await supabase.rpc('plataforma_enquete_encerrar', { id_: x.id })
    ler()
  }
  async function verRespostas(x) {
    if (aberta === x.id) { setAberta(null); return }
    setAberta(x.id); setDetalhe('lendo')
    const { data, error } = await supabase.rpc('plataforma_enquete', { id_: x.id })
    setDetalhe(error ? { id: x.id, respostas: [], faltam: [], erro: error.message } : data)
  }

  return (
    <Shell>
      <Cabecalho titulo="Enquetes" sub="Pergunte aos salões antes de construir. A pergunta abre numa janela dentro do painel e volta até a pessoa responder." direita={<span />} />
      <Painel Icon={MessagesSquare} titulo="Nova enquete">
        <div className="nvp-grade">
          <div className="nvp-form">
            <label>Pergunta
              <input type="text" value={e.pergunta} onChange={(ev) => setE((x) => ({ ...x, pergunta: ev.target.value }))} maxLength={L.pergunta} placeholder="Ex.: Você usaria comanda digital para fechar a conta da cliente?" data-teste="enquete-pergunta" />
              <small>{e.pergunta.length}/{L.pergunta}. Uma pergunta só, que dê para responder com um toque.</small>
            </label>
            <label><span>Explicação <span className="muted">(opcional)</span></span>
              <textarea value={e.texto} onChange={(ev) => setE((x) => ({ ...x, texto: ev.target.value }))} maxLength={L.texto} placeholder={'Conte em uma ou duas frases o que seria a função.\n\n- Linha começando com traço vira item de lista'} />
              <small>{e.texto.length}/{L.texto}. Quem lê precisa entender a ideia sem conhecer o nome técnico.</small>
            </label>
            <label>Opções de resposta
              <div className="eqp-opcoes" data-teste="enquete-opcoes">
                {e.opcoes.map((o, i) => (
                  <div key={i}>
                    <input type="text" value={o} onChange={(ev) => mudarOpcao(i, ev.target.value)} maxLength={L.opcao} placeholder={['Ex.: Usaria com certeza', 'Ex.: Talvez', 'Ex.: Não preciso', 'Outra opção', 'Outra opção'][i]} aria-label={`Opção ${i + 1}`} />
                    {e.opcoes.length > L.opcoesMin && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setE((x) => ({ ...x, opcoes: x.opcoes.filter((_, k) => k !== i) }))} aria-label={`Tirar a opção ${i + 1}`}><X size={15} /></button>}
                  </div>
                ))}
                {e.opcoes.length < L.opcoesMax && <div><button type="button" className="btn btn-ghost btn-sm" onClick={() => setE((x) => ({ ...x, opcoes: [...x.opcoes, ''] }))} data-teste="enquete-mais-opcao"><Plus size={15} /> Outra opção</button></div>}
              </div>
              <small>De {L.opcoesMin} a {L.opcoesMax} opções, até {L.opcao} letras cada. A ordem daqui é a ordem na janela.</small>
            </label>
            <label className="eqp-check"><input type="checkbox" checked={e.comentario} onChange={(ev) => setE((x) => ({ ...x, comentario: ev.target.checked }))} /> <span>Deixar um campo para comentário (opcional para quem responde)</span></label>
            <label>Quem responde
              <select value={e.publico} onChange={(ev) => setE((x) => ({ ...x, publico: ev.target.value }))}>{PUBLICOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
            </label>
            {erro && <p className="erro" role="alert">{erro}</p>}
            <div className="nvp-acoes">
              <button type="button" className="btn btn-primary" onClick={publicar} disabled={enviando || !pronta} data-teste="enquete-publicar"><Send size={16} /> {enviando ? 'Publicando…' : 'Publicar para os salões'}</button>
              <span className="muted">Aparece uma enquete por vez para cada pessoa, a mais antiga primeiro.</span>
            </div>
          </div>
          <div className="nvp-previa">
            <small>Como a dona do salão vai ver</small>
            <JanelaDaEnquete previa enquete={{ ...e, opcoes: opcoesLimpas }} />
          </div>
        </div>
      </Painel>

      <Painel Icon={MessagesSquare} titulo="Publicadas" sub="As mais recentes primeiro. O resultado atualiza quando você abre esta tela.">
        {lista === null ? <Vazio>Carregando…</Vazio> : lista.length === 0 ? <Vazio>Nenhuma enquete publicada ainda.</Vazio> : (
          <div className="eqp-lista" data-teste="enquetes">
            {lista.map((x) => { const total = Number(x.respostas ?? 0); const maior = Math.max(0, ...(x.por_opcao ?? [])); return (
              <article className="eqp-item" key={x.id} data-teste="enquete-item">
                <header>
                  <div><strong>{x.pergunta}</strong><small>publicada em {dia(x.publicada_em)} · {x.publico === 'salao' ? 'todo o painel' : 'só as titulares'}{x.encerrada_em ? ` · encerrada em ${dia(x.encerrada_em)}` : ''}</small></div>
                  {x.encerrada_em ? <Pilula tom="cinza">encerrada</Pilula> : <Pilula tom="ok">no ar</Pilula>}
                </header>
                <div className="eqp-numeros">
                  <span><b>{total}</b>de {x.alcance ?? 0} responderam ({pct(total, x.alcance)}%)</span>
                  <span><b>{x.viram ?? 0}</b>viram a janela</span>
                  {x.comentario && <span><b>{x.comentarios ?? 0}</b>{Number(x.comentarios) === 1 ? 'comentário' : 'comentários'}</span>}
                </div>
                <ul className="eqp-barras">
                  {(x.opcoes ?? []).map((o, i) => { const n = Number(x.por_opcao?.[i] ?? 0); return (
                    <li key={i} className={total > 0 && n === maior ? 'lider' : ''}>
                      <div><span>{o}</span><b>{n} · {pct(n, total)}%</b></div>
                      <div className="eqp-barra"><i style={{ width: `${pct(n, total)}%` }}></i></div>
                    </li>
                  ) })}
                </ul>
                <div className="eqp-acoes">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => verRespostas(x)} data-teste="enquete-ver">{aberta === x.id ? <ChevronUp size={15} /> : <ChevronDown size={15} />} {aberta === x.id ? 'Esconder as respostas' : 'Ver quem respondeu e quem falta'}</button>
                  {!x.encerrada_em && <button type="button" className="btn btn-ghost btn-sm" onClick={() => encerrar(x)} data-teste="enquete-encerrar"><CircleStop size={15} /> Encerrar</button>}
                </div>
                {aberta === x.id && (detalhe === 'lendo' || detalhe?.id !== x.id ? <p className="muted"><LoaderCircle size={14} className="girando" /> Lendo as respostas…</p> : (
                  <div className="eqp-detalhe" data-teste="enquete-detalhe">
                    {detalhe.erro && <p className="erro">{detalhe.erro}</p>}
                    <div>
                      <h4>Quem respondeu ({detalhe.respostas.length})</h4>
                      {detalhe.respostas.length === 0 ? <p className="muted">Ninguém respondeu ainda.</p> : (
                        <ul>{detalhe.respostas.map((r, i) => (
                          <li key={i}><div><b>{r.salao || 'Salão não informado'}</b><span className="muted">{r.pessoa}</span><Pilula tom="rosa">{x.opcoes?.[r.opcao] ?? `opção ${r.opcao + 1}`}</Pilula><span className="muted">{dia(r.respondida_em)}</span></div>
                            {r.comentario && <q>{r.comentario}</q>}</li>
                        ))}</ul>
                      )}
                    </div>
                    <div>
                      <h4>Quem ainda falta ({detalhe.faltam.length})</h4>
                      {detalhe.faltam.length === 0 ? <p className="muted">Todo mundo respondeu.</p> : (
                        <ul className="eqp-faltam">{detalhe.faltam.map((f, i) => (
                          <li key={i}><div><b>{f.salao || 'Salão não informado'}</b><span className="muted">{f.pessoa}</span>{f.viu ? <Pilula tom="ambar">viu {f.vezes}× e adiou</Pilula> : <Pilula tom="cinza">ainda não viu</Pilula>}</div></li>
                        ))}</ul>
                      )}
                    </div>
                  </div>
                ))}
              </article>
            ) })}
          </div>
        )}
      </Painel>
    </Shell>
  )
}
