import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Square, FlaskConical, History, ListChecks, Pencil, Trash2, Upload, Download, Plus, AlertTriangle, CheckCircle2, XCircle, ArrowLeft } from 'lucide-react'
import { disparo } from '../../../lib/disparo'
import { isDemo } from '../../../lib/supabase'
import { MODELOS, ESTILOS, TIPOS, CONFIG_PADRAO, executar, listarCenarios, salvarCenario, excluirCenario, guardarExecucao, listarExecucoes, lerExecucao, excluirExecucoes, roteiroDeExportacao, mediaDasNotas } from '../../../lib/lab'
import SimuladorComercial from './SimuladorComercial'

// 5.21: o laboratório da Academia, refeito. Antes era uma tela só, com um cenário de venda por vez e nada guardado.
// Agora: Executar (um ou vários cenários, de venda ou da Clara, com checagens automáticas), Histórico (o que já
// rodou, com comparação entre duas rodadas), Cenários (criar, editar, importar de uma conversa exportada) e
// Venda detalhada (o simulador antigo, com diagnóstico turno a turno e sugestões para a Base).
const ABAS = [['executar', 'Executar', Play], ['historico', 'Histórico', History], ['cenarios', 'Cenários', ListChecks], ['detalhada', 'Venda detalhada', FlaskConical]]
const hora = (iso) => { try { return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) } catch { return '' } }
const tempo = (ms) => (ms == null ? '' : ms < 60000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`)

// 5.21.2: baixar a conversa (ou a rodada inteira) num arquivo, para mandar a quem vai corrigir
const paraArquivo = (e) => ({ cenario: e.cenario_nome, tipo: e.tipo, quando: e.criado_em, fim: e.fim, erro: e.erro || null, erros: e.erros || 0, alertas: e.alertas || 0, checagens: e.checagens ?? [], notas: e.notas ?? null, config: e.config ?? null, conversa: (e.conversa ?? []).map((m, i) => ({ turno: i + 1, de: m.de === 'cliente' ? 'cliente' : e.tipo === 'clara' ? 'clara' : 'vendedora', texto: m.texto })) })
function baixar(execucoes) {
  const lista = execucoes.filter(Boolean)
  if (!lista.length) return
  const url = URL.createObjectURL(new Blob([JSON.stringify({ origem: 'laboratorio-mimo', execucoes: lista.map(paraArquivo) }, null, 2)], { type: 'application/json' }))
  const a = document.createElement('a'); a.href = url; a.download = `laboratorio-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function Selos({ e }) {
  if (e.erro) return <span className="lab-selo ruim"><XCircle size={13} aria-hidden="true" /> erro</span>
  return (
    <span className="lab-selos">
      {e.erros > 0 && <span className="lab-selo ruim"><XCircle size={13} aria-hidden="true" /> {e.erros} {e.erros === 1 ? 'erro' : 'erros'}</span>}
      {e.alertas > 0 && <span className="lab-selo medio"><AlertTriangle size={13} aria-hidden="true" /> {e.alertas} {e.alertas === 1 ? 'alerta' : 'alertas'}</span>}
      {!e.erros && !e.alertas && <span className="lab-selo bom"><CheckCircle2 size={13} aria-hidden="true" /> limpa</span>}
    </span>
  )
}

// a conversa com as checagens penduradas na fala em que aconteceram
function Conversa({ e, aoVivo }) {
  const fim = useRef(null)
  useEffect(() => { if (aoVivo) fim.current?.scrollIntoView({ block: 'end' }) }, [e?.conversa?.length, aoVivo])
  if (!e) return <div className="lab-vazio">Escolha uma execução para ver a conversa.</div>
  const porTurno = new Map()
  for (const a of e.checagens ?? []) porTurno.set(a.turno, [...(porTurno.get(a.turno) ?? []), a])
  const media = mediaDasNotas(e.notas)
  return (
    <div className="lab-conversa" data-teste="lab-conversa">
      <header>
        <div><b>{e.cenario_nome}</b><small>{TIPOS[e.tipo]} · {e.turnos ?? e.conversa?.length ?? 0} falas{e.ms ? ` · ${tempo(e.ms)}` : ''}{e.config?.comRoteiro ? ' · cliente por roteiro' : ''}</small></div>
        {!aoVivo && <span className="lab-selos"><Selos e={e} /><button type="button" className="btn btn-ghost btn-sm" onClick={() => baixar([e])} data-teste="lab-baixar"><Download size={14} aria-hidden="true" /> Baixar conversa</button></span>}
      </header>
      {e.fim && <p className={'lab-fim' + (/link de acesso\.$/.test(e.fim) || /encerrou/.test(e.fim) ? '' : ' atencao')}>{e.fim}{e.erro ? ` ${e.erro}` : ''}</p>}
      {media !== null && <p className="lab-notas">Avaliação por IA: média <b>{media}</b> · {Object.entries(e.notas).map(([k, v]) => `${k} ${v}`).join(' · ')}</p>}
      <div className="lab-falas">
        {(e.conversa ?? []).map((m, i) => {
          const achados = porTurno.get(i + 1) ?? []
          const nivel = achados.some((a) => a.nivel === 'erro') ? ' ruim' : achados.length ? ' medio' : ''
          return (
            <div key={i} className={'lab-fala ' + m.de + nivel}>
              <small>{m.de === 'cliente' ? 'Cliente' : e.tipo === 'clara' ? 'Clara' : 'Vendedora'} · {i + 1}</small>
              <p>{m.texto}</p>
              {achados.map((a) => <div key={a.id} className={'lab-achado ' + a.nivel}><b>{a.titulo}</b>{a.detalhe && <span>{a.detalhe}</span>}</div>)}
            </div>
          )
        })}
        <span ref={fim} />
      </div>
    </div>
  )
}

function Executar({ revisao, cenarios, aoGuardar }) {
  const [marcados, setMarcados] = useState(() => new Set())
  const [cfg, setCfg] = useState(CONFIG_PADRAO)
  const [opcoes, setOpcoes] = useState(false)
  const [guardar, setGuardar] = useState(true)
  const [personas, setPersonas] = useState([])
  const [rodando, setRodando] = useState(false)
  const [resultados, setResultados] = useState([])
  const [aberto, setAberto] = useState(null)
  const [vivo, setVivo] = useState(null)
  const [erro, setErro] = useState('')
  const parar = useRef(false)
  const meio = useRef(null)
  const montado = useRef(true)
  useEffect(() => { montado.current = true; if (!isDemo) disparo('copiloto_personas').then((r) => montado.current && setPersonas(r.personas || [])).catch(() => {}); return () => { montado.current = false; parar.current = true } }, [])
  // na ordem em que aparecem na lista: Clara primeiro, depois venda
  const escolhidos = ['clara', 'venda'].flatMap((tipo) => cenarios.filter((c) => c.tipo === tipo && marcados.has(c.id)))
  const temVenda = escolhidos.some((c) => c.tipo === 'venda')
  const alternar = (id) => setMarcados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const marcarTipo = (tipo) => setMarcados((s) => { const doTipo = cenarios.filter((c) => c.tipo === tipo).map((c) => c.id); const todos = doTipo.every((id) => s.has(id)); const n = new Set(s); doTipo.forEach((id) => (todos ? n.delete(id) : n.add(id))); return n })

  async function rodar() {
    if (rodando || !escolhidos.length) return
    parar.current = false; setRodando(true); setErro(''); setResultados([]); setAberto(null)
    const lote = escolhidos.length > 1 ? (globalThis.crypto?.randomUUID?.() ?? null) : null
    try {
      for (const cenario of escolhidos) {
        if (parar.current || !montado.current) break
        setVivo({ cenario_nome: cenario.nome, tipo: cenario.tipo, conversa: [], checagens: [] })
        const e = await executar({ cenario, config: cfg, revisao, lote, deveParar: () => parar.current || !montado.current, aoTurno: (conversa) => montado.current && setVivo({ cenario_nome: cenario.nome, tipo: cenario.tipo, conversa, checagens: [] }) })
        if (!montado.current) break
        setResultados((r) => [...r, e]); setAberto(e.id); setVivo(null)
        if (guardar && e.conversa.length) { try { await guardarExecucao(e); aoGuardar?.() } catch (x) { setErro(x.message) } }
      }
    } finally { if (montado.current) { setRodando(false); setVivo(null); if (meio.current) meio.current.scrollTop = 0 } }
  }
  const mostrado = vivo ?? resultados.find((r) => r.id === aberto) ?? null
  const totalErros = resultados.reduce((s, r) => s + (r.erros || 0) + (r.erro ? 1 : 0), 0)

  return (
    <div className="lab-grade">
      <aside className="lab-lateral">
        {['clara', 'venda'].map((tipo) => {
          const lista = cenarios.filter((c) => c.tipo === tipo)
          if (!lista.length) return null
          return (
            <section key={tipo}>
              <button type="button" className="lab-grupo" onClick={() => marcarTipo(tipo)} disabled={rodando}>{TIPOS[tipo]} <small>marcar todos</small></button>
              {lista.map((c) => (
                <label key={c.id} className={'lab-cenario' + (marcados.has(c.id) ? ' on' : '')} title={c.descricao}>
                  <input type="checkbox" checked={marcados.has(c.id)} disabled={rodando} onChange={() => alternar(c.id)} />
                  <span><b>{c.nome}</b><small>{c.roteiro?.length ? `roteiro de ${c.roteiro.length} falas, sem IA na cliente` : 'cliente por IA'}</small></span>
                </label>
              ))}
            </section>
          )
        })}
        {!cenarios.length && <p className="muted">Nenhum cenário. Crie um na aba Cenários.</p>}
        <button type="button" className="plat-link" onClick={() => setOpcoes((v) => !v)} aria-expanded={opcoes}>{opcoes ? 'Esconder opções' : 'Opções (modelos, limites, avaliação)'}</button>
        {opcoes && (
          <div className="lab-opcoes">
            <label>Cliente simulada<select value={cfg.modeloCliente} disabled={rodando} onChange={(e) => setCfg({ ...cfg, modeloCliente: e.target.value })}>{MODELOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            <label>Jeito da cliente<select value={cfg.estiloCliente} disabled={rodando} onChange={(e) => setCfg({ ...cfg, estiloCliente: e.target.value })}>{ESTILOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            <label>Falas no máximo (Clara)<input type="number" min="6" max="80" value={cfg.limiteClara} disabled={rodando} onChange={(e) => setCfg({ ...cfg, limiteClara: e.target.value })} /></label>
            {temVenda && <>
              <label>Vendedora<select value={cfg.modelo} disabled={rodando} onChange={(e) => setCfg({ ...cfg, modelo: e.target.value })}>{MODELOS.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
              <label>Persona<select value={cfg.persona} disabled={rodando} onChange={(e) => setCfg({ ...cfg, persona: e.target.value })}><option value="">Sem persona</option>{personas.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
              <label>Rodadas no máximo (venda)<input type="number" min="2" max="12" value={cfg.limiteVenda} disabled={rodando} onChange={(e) => setCfg({ ...cfg, limiteVenda: e.target.value })} /></label>
              <label className="lab-caixa"><input type="checkbox" checked={cfg.supervisor} disabled={rodando} onChange={(e) => setCfg({ ...cfg, supervisor: e.target.checked })} /> Usar supervisor (dobra o custo da vendedora)</label>
              <label className="lab-caixa"><input type="checkbox" checked={cfg.avaliar} disabled={rodando} onChange={(e) => setCfg({ ...cfg, avaliar: e.target.checked })} /> Avaliar com IA no fim (uma chamada grande por cenário de venda)</label>
            </>}
          </div>
        )}
        <label className="lab-caixa"><input type="checkbox" checked={guardar} disabled={rodando} onChange={(e) => setGuardar(e.target.checked)} /> Guardar no histórico</label>
        {rodando
          ? <button type="button" className="btn btn-ghost" onClick={() => { parar.current = true }} data-teste="lab-parar"><Square size={15} aria-hidden="true" /> Parar</button>
          : <button type="button" className="btn btn-primary" disabled={!escolhidos.length} onClick={rodar} data-teste="lab-rodar"><Play size={15} aria-hidden="true" /> {escolhidos.length > 1 ? `Rodar ${escolhidos.length} cenários` : 'Rodar'}</button>}
        <small className="muted">As checagens automáticas (repetição, laço, promessa proibida, insistência) rodam sempre e não usam IA.</small>
      </aside>

      <section className="lab-meio" ref={meio}>
        {erro && <div className="alert alert-error">{erro}</div>}
        {(resultados.length > 0 || rodando) && (
          <div className="lab-resumo" data-teste="lab-resumo">
            <p>{rodando ? `Rodando ${resultados.length + 1} de ${escolhidos.length}…` : `${resultados.length} ${resultados.length === 1 ? 'execução' : 'execuções'} · ${totalErros ? `${totalErros} ${totalErros === 1 ? 'erro encontrado' : 'erros encontrados'}` : 'nenhum erro encontrado'}`}{!rodando && resultados.length > 1 && <button type="button" className="plat-link" onClick={() => baixar(resultados)} data-teste="lab-baixar-tudo"><Download size={14} aria-hidden="true" /> Baixar todas</button>}</p>
            <table className="plat-tabela lab-tabela"><thead><tr><th>Cenário</th><th>Resultado</th><th>Falas</th><th>Nota</th><th>Tempo</th></tr></thead><tbody>
              {resultados.map((r) => (
                <tr key={r.id} className={aberto === r.id && !vivo ? 'on' : ''} onClick={() => setAberto(r.id)} tabIndex={0} onKeyDown={(ev) => ev.key === 'Enter' && setAberto(r.id)}>
                  <td><b>{r.cenario_nome}</b><small>{TIPOS[r.tipo]}</small></td><td><Selos e={r} /></td><td>{r.turnos}</td><td>{mediaDasNotas(r.notas) ?? '—'}</td><td>{tempo(r.ms)}</td>
                </tr>
              ))}
            </tbody></table>
          </div>
        )}
        {!resultados.length && !rodando && <div className="lab-vazio"><b>Marque um ou mais cenários e toque em Rodar.</b><span>Os da Clara simulam o cadastro do salão do começo ao link de acesso, em modo de teste: nada é enviado por WhatsApp e nenhum salão é criado.</span></div>}
        {mostrado && <Conversa e={mostrado} aoVivo={Boolean(vivo)} />}
      </section>
    </div>
  )
}

function Historico({ versao }) {
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [aberta, setAberta] = useState(null)
  const [comparar, setComparar] = useState([])
  const carregar = () => listarExecucoes().then((d) => { setLista(d); setErro('') }).catch((e) => { setErro(e.message); setLista([]) })
  useEffect(() => { carregar() }, [versao])
  // uma "rodada" é um lote; execução solta é a própria rodada
  const rodadas = useMemo(() => {
    const m = new Map()
    for (const e of lista ?? []) { const k = e.lote ?? e.id; m.set(k, [...(m.get(k) ?? []), e]) }
    return [...m.entries()].map(([id, itens]) => ({ id, itens, quando: itens[0].criado_em, erros: itens.reduce((s, x) => s + (x.erros || 0), 0), alertas: itens.reduce((s, x) => s + (x.alertas || 0), 0) }))
  }, [lista])
  async function abrir(id) { try { setAberta(await lerExecucao(id)) } catch (e) { setErro(e.message) } }
  async function apagar(r) { if (!window.confirm(`Apagar ${r.itens.length === 1 ? 'esta execução' : `as ${r.itens.length} execuções desta rodada`} do histórico?`)) return; try { await excluirExecucoes(r.itens.map((x) => x.id)); setAberta(null); setComparar((c) => c.filter((x) => x !== r.id)); carregar() } catch (e) { setErro(e.message) } }
  async function baixarRodada(r) { try { baixar(await Promise.all(r.itens.map((x) => lerExecucao(x.id)))) } catch (e) { setErro(e.message) } }
  const alternarComparar = (id) => setComparar((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id].slice(-2)))
  const [a, b] = comparar.map((id) => rodadas.find((r) => r.id === id)).filter(Boolean).sort((x, y) => new Date(x.quando) - new Date(y.quando))
  const nomes = a && b ? [...new Set([...a.itens, ...b.itens].map((x) => x.cenario_nome))] : []
  const de = (r, nome) => r.itens.find((x) => x.cenario_nome === nome)

  return (
    <div className="lab-grade">
      <aside className="lab-lateral">
        {erro && <div className="alert alert-error">{erro}</div>}
        {lista === null && <p className="muted">Carregando…</p>}
        {lista?.length === 0 && !erro && <p className="muted">Nada guardado ainda. Rode um cenário na aba Executar.</p>}
        {rodadas.length > 1 && <small className="muted">Marque duas rodadas para comparar antes e depois.</small>}
        {rodadas.map((r) => (
          <div key={r.id} className={'lab-rodada' + (comparar.includes(r.id) ? ' on' : '')}>
            <header>
              <label><input type="checkbox" checked={comparar.includes(r.id)} onChange={() => alternarComparar(r.id)} aria-label="Comparar esta rodada" /> <b>{hora(r.quando)}</b></label>
              <Selos e={r} />
              <button type="button" className="lab-icone" onClick={() => baixarRodada(r)} aria-label="Baixar esta rodada"><Download size={14} /></button>
              <button type="button" className="lab-icone" onClick={() => apagar(r)} aria-label="Apagar do histórico"><Trash2 size={14} /></button>
            </header>
            {r.itens.map((x) => <button key={x.id} type="button" className={'lab-item' + (aberta?.id === x.id ? ' on' : '')} onClick={() => abrir(x.id)}><span>{x.cenario_nome}</span><Selos e={x} /></button>)}
          </div>
        ))}
      </aside>
      <section className="lab-meio">
        {a && b && (
          <div className="lab-resumo" data-teste="lab-comparacao">
            <p>Comparação: <b>{hora(a.quando)}</b> (antes) × <b>{hora(b.quando)}</b> (depois)</p>
            <table className="plat-tabela lab-tabela"><thead><tr><th>Cenário</th><th>Antes</th><th>Depois</th><th>Mudou</th></tr></thead><tbody>
              {nomes.map((n) => {
                const x = de(a, n), y = de(b, n)
                const dif = x && y ? (y.erros || 0) - (x.erros || 0) : null
                return (
                  <tr key={n}><td><b>{n}</b></td><td>{x ? <Selos e={x} /> : '—'}</td><td>{y ? <Selos e={y} /> : '—'}</td>
                    <td>{dif === null ? '—' : dif < 0 ? <span className="lab-selo bom">{-dif} {dif === -1 ? 'erro a menos' : 'erros a menos'}</span> : dif > 0 ? <span className="lab-selo ruim">{dif} {dif === 1 ? 'erro a mais' : 'erros a mais'}</span> : 'igual'}</td></tr>
                )
              })}
            </tbody></table>
          </div>
        )}
        <Conversa e={aberta} />
      </section>
    </div>
  )
}

const VAZIO = { nome: '', tipo: 'clara', descricao: '', roteiroTexto: '' }
function Cenarios({ cenarios, recarregar }) {
  const [form, setForm] = useState(null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useState('')
  const [salvando, setSalvando] = useState(false)
  const arquivo = useRef(null)
  const editar = (c) => { setErro(''); setAviso(''); setForm(c ? { id: c.id, nome: c.nome, tipo: c.tipo, descricao: c.descricao, roteiroTexto: (c.roteiro ?? []).join('\n') } : { ...VAZIO }) }
  async function salvar() {
    setSalvando(true); setErro('')
    try { await salvarCenario({ ...form, roteiro: form.roteiroTexto.split('\n') }); setForm(null); await recarregar() } catch (e) { setErro(e.message) } finally { setSalvando(false) }
  }
  async function apagar(c) { if (!window.confirm(`Tirar o cenário "${c.nome}" da lista? O histórico das execuções dele continua guardado.`)) return; try { await excluirCenario(c.id); await recarregar() } catch (e) { setErro(e.message) } }
  async function importar(ev) {
    const f = ev.target.files?.[0]; ev.target.value = ''
    if (!f) return
    try {
      const r = roteiroDeExportacao(JSON.parse(await f.text()))
      if (!r.todas.length) throw new Error('Não achei falas de cliente nesse arquivo. Use o JSON do botão Exportar do Copiloto.')
      const falas = r.temClara ? r.daClara : r.todas
      setErro(''); setForm({ nome: '', tipo: r.temClara ? 'clara' : 'venda', descricao: r.temClara ? 'Refaz uma conversa real de implantação, com as mesmas respostas da dona, na mesma ordem.' : 'Refaz uma conversa real de venda, com as mesmas respostas da dona, na mesma ordem.', roteiroTexto: falas.join('\n') })
      setAviso(`Importei ${falas.length} falas da cliente${r.temClara ? ' (a partir da entrada da Clara)' : ''}. CPF, CNPJ, e-mail e telefone foram trocados por valores de exemplo. Confira se sobrou algum dado pessoal (nome, endereço) antes de salvar.`)
    } catch (e) { setErro(e.message.includes('JSON') ? 'Esse arquivo não é um JSON válido.' : e.message) }
  }
  return (
    <div className="lab-grade">
      <aside className="lab-lateral">
        <div className="lab-acoes">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => editar(null)} data-teste="lab-novo-cenario"><Plus size={14} aria-hidden="true" /> Novo cenário</button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => arquivo.current?.click()}><Upload size={14} aria-hidden="true" /> De uma conversa exportada</button>
          <input ref={arquivo} type="file" accept="application/json,.json" hidden onChange={importar} />
        </div>
        {['clara', 'venda'].map((tipo) => (
          <section key={tipo}>
            <p className="lab-grupo estatico">{TIPOS[tipo]}</p>
            {cenarios.filter((c) => c.tipo === tipo).map((c) => (
              <div key={c.id} className={'lab-item linha' + (form?.id === c.id ? ' on' : '')}>
                <button type="button" onClick={() => editar(c)}><span>{c.nome}</span><small>{c.roteiro?.length ? `roteiro · ${c.roteiro.length} falas` : 'cliente por IA'}</small></button>
                <button type="button" className="lab-icone" onClick={() => editar(c)} aria-label={`Editar ${c.nome}`}><Pencil size={14} /></button>
                <button type="button" className="lab-icone" onClick={() => apagar(c)} aria-label={`Tirar ${c.nome}`}><Trash2 size={14} /></button>
              </div>
            ))}
          </section>
        ))}
      </aside>
      <section className="lab-meio">
        {erro && <div className="alert alert-error">{erro}</div>}
        {!form && <div className="lab-vazio"><b>Cenários do laboratório</b><span>Um cenário descreve quem é a cliente. Com um <b>roteiro</b> (as falas dela, uma por linha), a cliente não usa IA: a execução fica barata e dá sempre o mesmo resultado, que é o que serve para conferir se um defeito foi corrigido. Sem roteiro, uma IA faz o papel a partir da descrição.</span></div>}
        {form && (
          <div className="lab-form" data-teste="lab-form-cenario">
            {aviso && <div className="alert alert-info">{aviso}</div>}
            <label>Nome<input value={form.nome} maxLength={80} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="Ex.: Sozinha, sem CNPJ, com intervalo" /></label>
            <label>O que testa<select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>{Object.entries(TIPOS).map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
            <label>Quem é a cliente<textarea rows={4} maxLength={2000} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} placeholder="Ex.: Sou Marina, cabeleireira, atendo sozinha, não tenho CNPJ e quero terminar rápido." /></label>
            <label>Roteiro da cliente <small>(opcional: uma fala por linha, na ordem; até 120)</small><textarea rows={12} value={form.roteiroTexto} onChange={(e) => setForm({ ...form, roteiroTexto: e.target.value })} placeholder={'oi\nnão tenho cnpj\n…\nlink de acesso'} /></label>
            <small className="muted">Não coloque dados reais de clientes. Use nomes, documentos e telefones de exemplo.</small>
            <div className="lab-acoes"><button type="button" className="btn btn-primary" disabled={salvando} onClick={salvar}>{salvando ? 'Salvando…' : 'Salvar cenário'}</button><button type="button" className="btn btn-ghost" disabled={salvando} onClick={() => setForm(null)}>Cancelar</button></div>
          </div>
        )}
      </section>
    </div>
  )
}

export default function Laboratorio({ revisao, onAprender, onFechar }) {
  const [aba, setAba] = useState('executar')
  const [cenarios, setCenarios] = useState(null)
  const [erro, setErro] = useState('')
  const [versao, setVersao] = useState(0)
  const recarregar = () => listarCenarios().then((d) => { setCenarios(d); setErro('') }).catch((e) => { setErro(e.message); setCenarios([]) })
  useEffect(() => { recarregar() }, [])
  if (aba === 'detalhada') return <SimuladorComercial revisao={revisao} onAprender={onAprender} onFechar={() => setAba('executar')} />
  return (
    <section className="lab" data-teste="lab">
      <header className="lab-topo">
        <div><h3>Laboratório</h3><p>Conversas fictícias para achar defeito antes da cliente de verdade. Nada é enviado por WhatsApp.</p></div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onFechar}><ArrowLeft size={14} aria-hidden="true" /> Voltar à Academia</button>
      </header>
      <nav className="lab-abas" role="tablist">
        {ABAS.map(([id, nome, Icone]) => <button key={id} type="button" role="tab" aria-selected={aba === id} className={aba === id ? 'on' : ''} onClick={() => setAba(id)}><Icone size={15} aria-hidden="true" /> {nome}</button>)}
      </nav>
      {erro && <div className="alert alert-error">{erro}</div>}
      {cenarios === null ? <p className="muted">Carregando…</p> : (
        <>
          {aba === 'executar' && <Executar revisao={revisao} cenarios={cenarios} aoGuardar={() => setVersao((v) => v + 1)} />}
          {aba === 'historico' && <Historico versao={versao} />}
          {aba === 'cenarios' && <Cenarios cenarios={cenarios} recarregar={recarregar} />}
        </>
      )}
    </section>
  )
}
