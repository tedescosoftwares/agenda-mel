import { useEffect, useMemo, useRef, useState } from 'react'
import Shell from '../../components/plataforma/Shell'
import { useSearchParams } from 'react-router-dom'
import CentralPushPro from '../../components/plataforma/CentralPushPro'
import HistoricoPushPro from '../../components/plataforma/HistoricoPushPro'
import { Cabecalho, Painel, Pilula, Vazio } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { formatarFone } from '../../lib/fone'
import { MessageSquareText, Bot, Sparkles, Send, RotateCcw, Check, Plus, X, BellRing, Smartphone, KeyRound } from 'lucide-react'
import CodigoDeEntrada from '../../components/plataforma/CodigoDeEntrada'
import CodigosEnviados from '../../components/plataforma/CodigosEnviados'

// Plataforma › Mensagens (068, 072): tudo que o MIMO escreve, editável
// aqui. Quatro abas: Textos (WhatsApp), Bot (respostas e palavras), Push
// (avisos no celular) e IA (por salão). O texto de hoje é o "padrão";
// editar cria uma versão sua, restaurar volta.
const GRUPO = { cliente: 'Para a cliente', profissional: 'Para a profissional', resposta: 'Respostas do bot', bot: 'Quando o bot ficaria quieto' }
// push: a ordem diz para quem é (700 cliente, 800 profissional, 900 outros)
const PUBLICO_PUSH = { cliente: 'Para a cliente', profissional: 'Para a profissional', outros: 'Indicações' }
const publicoDoPush = (m) => (m.ordem < 800 ? 'cliente' : m.ordem < 900 ? 'profissional' : 'outros')
const INTENCAO = { confirma: 'Confirmar', cancela: 'Cancelar / remarcar', sair: 'Sair dos avisos' }

export default function Mensagens() {
  const { confirmar, avisar } = useDialogo()
  const [q] = useSearchParams()
  const [aba, setAba] = useState(q.get('aba') === 'push' ? 'push' : 'textos')
  const [modelos, setModelos] = useState(null)
  const [chave, setChave] = useState(null)
  const [erro, setErro] = useState('')

  const carregar = () => supabase.rpc('plataforma_modelos').then(({ data, error }) => { if (error) setErro(error.message); setModelos(data ?? []) })
  useEffect(() => { carregar() }, [])

  const doGrupo = (grupos) => (modelos ?? []).filter((m) => grupos.includes(m.grupo))
  const atual = (modelos ?? []).find((m) => m.chave === chave) ?? null

  return (
    <Shell>
      <Cabecalho titulo="Mensagens" sub="O que o MIMO escreve no WhatsApp e nos avisos do celular. Edite, veja a prévia, mande um teste." />
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="abas plat-abas-linha" style={{ marginBottom: '1rem' }}>
        {[['textos', 'Textos', MessageSquareText], ['bot', 'Bot', Bot], ['push', 'Push', BellRing], ['ia', 'IA', Sparkles], ['codigo', 'Código de entrada', KeyRound]].map(([k, r, I]) => (
          <button key={k} className={aba === k ? 'ativo' : ''} onClick={() => { setAba(k); setChave(null) }}><I size={16} /> {r}</button>
        ))}
      </div>

      {aba === 'push' && <CentralPushPro pessoa={q.get('pessoa')} />}
      {aba === 'push' && <HistoricoPushPro />}
      {aba === 'push' && (
        <div className="msg-duas">
          <Painel titulo="Avisos no celular" sub="Um por acontecimento. O código escreve o título e o texto de sempre; aqui você reescreve por cima.">
            {modelos == null ? <p className="muted">Carregando…</p> : (
              ['cliente', 'profissional', 'outros'].map((g) => (
                <div key={g} className="msg-grupo">
                  <h4>{PUBLICO_PUSH[g]}</h4>
                  {doGrupo(['push']).filter((m) => publicoDoPush(m) === g).map((m) => (
                    <button key={m.chave} className={'msg-item' + (chave === m.chave ? ' ativo' : '')} onClick={() => setChave(m.chave)}>
                      <span className="msg-item-tit">{m.titulo}</span>
                      <span className="msg-item-meta">
                        {m.texto ? <Pilula tom="menta">editado</Pilula> : <Pilula tom="cinza">padrão</Pilula>}
                        {m.envia === false && <Pilula tom="carmim">não envia</Pilula>}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
          </Painel>
          <Painel titulo={atual ? atual.titulo : 'Escolha um aviso'} sub={atual?.descricao}>
            {atual ? <EditorPush key={atual.chave} modelo={atual} aoSalvar={carregar} confirmar={confirmar} avisar={avisar} /> : <Vazio>Toque num aviso à esquerda para editar.</Vazio>}
          </Painel>
        </div>
      )}

      {(aba === 'textos' || aba === 'bot') && (
        <div className="msg-duas">
          <Painel titulo={aba === 'textos' ? 'Avisos' : 'Respostas'} sub={aba === 'textos' ? 'Um por acontecimento. Verde = editado.' : 'O que o bot diz, e o que ele entende.'}>
            {modelos == null ? <p className="muted">Carregando…</p> : (
              (aba === 'textos' ? ['cliente', 'profissional'] : ['resposta', 'bot']).map((g) => (
                <div key={g} className="msg-grupo">
                  <h4>{GRUPO[g]}</h4>
                  {doGrupo([g]).map((m) => (
                    <button key={m.chave} className={'msg-item' + (chave === m.chave ? ' ativo' : '')} onClick={() => setChave(m.chave)}>
                      <span className="msg-item-tit">{m.titulo}</span>
                      <span className="msg-item-meta">
                        {m.texto ? <Pilula tom="menta">editado</Pilula> : <Pilula tom="cinza">padrão</Pilula>}
                        {m.envia === false && <Pilula tom="carmim">não envia</Pilula>}
                        {m.grupo === 'bot' && !m.texto && <Pilula tom="cinza">quieto</Pilula>}
                      </span>
                    </button>
                  ))}
                </div>
              ))
            )}
            {aba === 'bot' && <Palavras />}
          </Painel>

          <Painel titulo={atual ? atual.titulo : 'Escolha um item'} sub={atual?.descricao}>
            {atual ? <Editor key={atual.chave} modelo={atual} aoSalvar={carregar} confirmar={confirmar} avisar={avisar} /> : <Vazio>Toque num aviso ou resposta à esquerda para editar.</Vazio>}
          </Painel>
        </div>
      )}

      {aba === 'codigo' && <CodigoDeEntrada />}
      {aba === 'codigo' && <CodigosEnviados />}
      {aba === 'ia' && <IA modelos={modelos} aoSalvar={carregar} confirmar={confirmar} avisar={avisar} />}
    </Shell>
  )
}

function Editor({ modelo, aoSalvar, confirmar, avisar }) {
  const [texto, setTexto] = useState(modelo.texto ?? modelo.padrao)
  const [previa, setPrevia] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [envia, setEnvia] = useState(modelo.envia !== false)
  const [sufixo, setSufixo] = useState(modelo.sufixo ?? '')
  const ref = useRef(null)
  const temRegra = modelo.grupo === 'cliente' || modelo.grupo === 'profissional'
  const mudou = (texto ?? '') !== (modelo.texto ?? modelo.padrao)

  useEffect(() => {
    const t = setTimeout(() => { supabase.rpc('plataforma_previa', { texto_: texto }).then(({ data }) => setPrevia(data ?? '')) }, 300)
    return () => clearTimeout(t)
  }, [texto])

  function inserir(v) {
    const el = ref.current; const tag = `{${v}}`
    if (!el) { setTexto((t) => t + tag); return }
    const a = el.selectionStart ?? texto.length, b = el.selectionEnd ?? texto.length
    const novo = texto.slice(0, a) + tag + texto.slice(b)
    setTexto(novo)
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tag.length, a + tag.length) })
  }

  async function salvar() {
    setSalvando(true); setErro('')
    const { error } = await supabase.rpc('plataforma_salvar_modelo', { chave_: modelo.chave, texto_: texto })
    if (!error && temRegra) await supabase.rpc('plataforma_regra_whatsapp', { kind_: modelo.chave, envia_: envia, sufixo_: sufixo || null })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    aoSalvar?.()
  }
  async function restaurar() {
    if (!(await confirmar({ titulo: 'Voltar ao padrão?', texto: 'O texto que você escreveu some. O padrão continua o de sempre.', ok: 'Restaurar' }))) return
    setTexto(modelo.padrao)
    const { error } = await supabase.rpc('plataforma_salvar_modelo', { chave_: modelo.chave, texto_: null })
    if (error) setErro(error.message); else aoSalvar?.()
  }
  async function testar() {
    setErro('')
    const { data, error } = await supabase.rpc('plataforma_testar_modelo', { texto_: texto, para_: null })
    if (error) { setErro(error.message); return }
    const para = (data?.para ?? []).map(bonito).join(', ')
    await avisar({ titulo: data?.quantos > 1 ? `Teste na fila para ${data.quantos} números` : 'Teste na fila', texto: `Vai para ${para}. Chega em segundos pelo canal ligado.` })
  }

  return (
    <div className="msg-editor">
      {modelo.grupo === 'bot' && <p className="muted msg-nota">Deixe em branco para o bot ficar quieto nesse caso.</p>}
      <div className="msg-vars">
        {(modelo.variaveis ?? []).map((v) => <button key={v} type="button" className="plat-chip" onClick={() => inserir(v)}>{`{${v}}`}</button>)}
        {(modelo.variaveis ?? []).length === 0 && <span className="muted">Sem variáveis neste texto.</span>}
      </div>
      <textarea ref={ref} value={texto} onChange={(e) => setTexto(e.target.value)} rows={9} className="msg-textarea" placeholder={modelo.grupo === 'bot' ? 'Vazio = fica quieto' : ''} />
      <p className="muted msg-nota">*negrito* e _itálico_ como no WhatsApp. Linha com variável vazia some sozinha (sem link, some a linha do link).</p>
      {temRegra && (
        <div className="msg-regra">
          <label className="chave-linha"><button type="button" className={'switch' + (envia ? ' on' : '')} onClick={() => setEnvia(!envia)} role="switch" aria-checked={envia} /><span>Manda por WhatsApp</span></label>
          <label className="msg-sufixo">Frase colada no fim (só no WhatsApp)<input value={sufixo} onChange={(e) => setSufixo(e.target.value)} placeholder="Ex.: Responda 1 para confirmar ou 2 para remarcar." /></label>
        </div>
      )}
      <div className="msg-previa">
        <span className="msg-previa-tit">Prévia com dados de exemplo</span>
        <div className="msg-balao">{previa ? previa.split('\n').map((l, i) => <span key={i}>{formatar(l)}<br /></span>) : <span className="muted">(vazio: o bot fica quieto)</span>}</div>
      </div>
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="plat-botoes msg-acoes">
        <button className="btn btn-primary" onClick={salvar} disabled={salvando || (!mudou && !temRegra)}><Check size={16} /> {salvando ? 'Salvando…' : 'Salvar'}</button>
        <button className="btn btn-ghost" onClick={restaurar} disabled={!modelo.texto && texto === modelo.padrao}><RotateCcw size={16} /> Restaurar padrão</button>
      </div>
      <NumerosDeTeste aoTestar={testar} />
    </div>
  )
}

// 5513999990000 -> (13) 99999-0000
function bonito(f) {
  const d = String(f ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  return d.length >= 10 ? formatarFone(d) : String(f ?? '')
}

// Para quem vai o teste (070): a conta da plataforma não tem telefone,
// então a lista mora no banco e vale para todos os textos. Cada número
// pode ter um apelido ("Bruno: 13 99999-0000").
function NumerosDeTeste({ aoTestar }) {
  const [lista, setLista] = useState(null)
  const [novo, setNovo] = useState('')
  const [erro, setErro] = useState('')
  const [enviando, setEnviando] = useState(false)
  useEffect(() => { supabase.rpc('plataforma_telefones_teste').then(({ data }) => setLista(data ?? [])) }, [])

  async function salvar(itens) {
    setErro('')
    const { data, error } = await supabase.rpc('plataforma_salvar_telefones_teste', { fones_: itens })
    if (error) { setErro(error.message); return false }
    setLista(data ?? []); return true
  }
  const comoItem = (t) => (t.apelido ? `${t.apelido}: ${t.telefone}` : t.telefone)
  async function adicionar(e) {
    e?.preventDefault()
    if (!novo.trim()) return
    if (await salvar([...(lista ?? []).map(comoItem), novo.trim()])) setNovo('')
  }
  const tirar = (tel) => salvar((lista ?? []).filter((t) => t.telefone !== tel).map(comoItem))
  async function testar() { setEnviando(true); try { await aoTestar() } finally { setEnviando(false) } }

  return (
    <div className="msg-regra msg-teste">
      <div className="msg-teste-topo">
        <span className="msg-previa-tit">Testar no WhatsApp</span>
        <button className="btn btn-ghost btn-mini" onClick={testar} disabled={enviando || lista === null || lista.length === 0}><Send size={14} /> {enviando ? 'Enviando…' : lista?.length > 1 ? `Enviar teste para ${lista.length} números` : 'Enviar teste'}</button>
      </div>
      <div className="msg-chips">
        {lista === null && <span className="muted">Carregando…</span>}
        {lista?.length === 0 && <span className="muted">Nenhum número ainda. Coloque o seu abaixo.</span>}
        {(lista ?? []).map((t) => (
          <span key={t.telefone} className="msg-chip" title={t.telefone}>{t.apelido ? `${t.apelido} · ` : ''}{bonito(t.telefone)}<button type="button" onClick={() => tirar(t.telefone)} aria-label="Tirar"><X size={13} /></button></span>
        ))}
      </div>
      <form className="msg-teste-novo" onSubmit={adicionar}>
        <input value={novo} onChange={(e) => setNovo(e.target.value)} placeholder="Apelido: (13) 99999-0000  ou só o número" />
        <button type="submit" className="btn btn-ghost btn-mini" disabled={!novo.trim()}><Plus size={14} /> Adicionar</button>
      </form>
      {erro && <div className="alert alert-error">{erro}</div>}
      <p className="muted msg-nota">O teste usa os dados de exemplo da prévia e sai pelo canal ligado. A lista vale para todos os textos.</p>
    </div>
  )
}

// O editor do push (072): título numa linha, texto embaixo. O modelo
// guardado é "título\ntexto". A prévia imita a notificação do celular.
function EditorPush({ modelo, aoSalvar, confirmar, avisar }) {
  const inicial = modelo.texto ?? modelo.padrao
  const quebra = inicial.indexOf('\n')
  const [tit, setTit] = useState(quebra < 0 ? inicial : inicial.slice(0, quebra))
  const [txt, setTxt] = useState(quebra < 0 ? '' : inicial.slice(quebra + 1))
  const [previa, setPrevia] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [envia, setEnvia] = useState(modelo.envia !== false)
  const [email, setEmail] = useState('')
  const [celulares, setCelulares] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const foco = useRef('tit')
  const refTit = useRef(null), refTxt = useRef(null)
  const texto = txt.trim() ? `${tit}\n${txt}` : tit
  const mudou = texto !== (modelo.texto ?? modelo.padrao) || envia !== (modelo.envia !== false)

  useEffect(() => {
    const t = setTimeout(() => { supabase.rpc('plataforma_previa', { texto_: texto, chave_: modelo.chave }).then(({ data }) => setPrevia(data ?? '')) }, 300)
    return () => clearTimeout(t)
  }, [texto, modelo.chave])
  useEffect(() => { supabase.rpc('plataforma_celulares_push', { email_: null }).then(({ data }) => setCelulares(data?.celulares ?? 0)) }, [])

  function inserir(v) {
    const tag = `{${v}}`
    const el = foco.current === 'txt' ? refTxt.current : refTit.current
    const set = foco.current === 'txt' ? setTxt : setTit
    const val = foco.current === 'txt' ? txt : tit
    const a = el?.selectionStart ?? val.length, b = el?.selectionEnd ?? val.length
    set(val.slice(0, a) + tag + val.slice(b))
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(a + tag.length, a + tag.length) })
  }
  async function salvar() {
    setSalvando(true); setErro('')
    const { error } = await supabase.rpc('plataforma_salvar_modelo', { chave_: modelo.chave, texto_: texto })
    if (!error) await supabase.rpc('plataforma_regra_push', { kind_: modelo.chave.slice(5), envia_: envia })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    aoSalvar?.()
  }
  async function restaurar() {
    if (!(await confirmar({ titulo: 'Voltar ao padrão?', texto: 'O texto que você escreveu some. Volta a sair o que o código escreve.', ok: 'Restaurar' }))) return
    const q = modelo.padrao.indexOf('\n')
    setTit(q < 0 ? modelo.padrao : modelo.padrao.slice(0, q)); setTxt(q < 0 ? '' : modelo.padrao.slice(q + 1))
    const { error } = await supabase.rpc('plataforma_salvar_modelo', { chave_: modelo.chave, texto_: null })
    if (error) setErro(error.message); else aoSalvar?.()
  }
  async function testar() {
    setEnviando(true); setErro('')
    const { data, error } = await supabase.rpc('plataforma_testar_push', { chave_: modelo.chave, texto_: texto, email_: email.trim() || null })
    setEnviando(false)
    if (error) { setErro(error.message); return }
    await avisar({ titulo: 'Teste enviado', texto: `Foi para ${data?.celulares} ${data?.celulares === 1 ? 'aparelho' : 'aparelhos'} de ${data?.nome || 'você'}. Chega em segundos.` })
  }
  const [pTit, ...pResto] = (previa || '').split('\n')
  const pTxt = pResto.join('\n').trim()

  return (
    <div className="msg-editor">
      <div className="msg-vars">
        {(modelo.variaveis ?? []).map((v) => <button key={v} type="button" className="plat-chip" onClick={() => inserir(v)}>{`{${v}}`}</button>)}
      </div>
      <label className="msg-campo">Título<input ref={refTit} value={tit} onChange={(e) => setTit(e.target.value)} onFocus={() => { foco.current = 'tit' }} maxLength={80} /></label>
      <label className="msg-campo">Texto<textarea ref={refTxt} value={txt} onChange={(e) => setTxt(e.target.value)} onFocus={() => { foco.current = 'txt' }} rows={3} className="msg-textarea msg-textarea-curta" placeholder="Vazio = só o título" /></label>
      <p className="muted msg-nota">{'{titulo}'} e {'{texto}'} são o que o código escreve hoje. O celular corta o texto em duas linhas: seja curto. Linha com variável vazia some sozinha.</p>
      <div className="msg-regra">
        <label className="chave-linha"><button type="button" className={'switch' + (envia ? ' on' : '')} onClick={() => setEnvia(!envia)} role="switch" aria-checked={envia} /><span>Manda push para o celular</span></label>
        <span className="muted msg-nota">Desligado, o aviso continua aparecendo no sininho do app. WhatsApp e e-mail têm as regras deles na aba Textos.</span>
      </div>
      <div className="msg-previa">
        <span className="msg-previa-tit">Prévia no celular</span>
        <div className="msg-notif">
          <img src="/pwa-192.png" alt="" />
          <div className="msg-notif-corpo">
            <div className="msg-notif-topo"><span>MIMO</span><span>agora</span></div>
            <strong>{pTit || <span className="muted">(sem título)</span>}</strong>
            {pTxt && <span>{pTxt}</span>}
          </div>
        </div>
      </div>
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="plat-botoes msg-acoes">
        <button className="btn btn-primary" onClick={salvar} disabled={salvando || !mudou}><Check size={16} /> {salvando ? 'Salvando…' : 'Salvar'}</button>
        <button className="btn btn-ghost" onClick={restaurar} disabled={!modelo.texto && texto === modelo.padrao}><RotateCcw size={16} /> Restaurar padrão</button>
      </div>
      <div className="msg-regra msg-teste">
        <div className="msg-teste-topo">
          <span className="msg-previa-tit">Testar no celular</span>
          <button className="btn btn-ghost btn-mini" onClick={testar} disabled={enviando}><Send size={14} /> {enviando ? 'Enviando…' : email.trim() ? 'Enviar teste para esse e-mail' : 'Enviar teste para meus aparelhos'}</button>
        </div>
        <div className="msg-chips"><Smartphone size={14} /> <span className="muted">{celulares === null ? 'Contando seus aparelhos…' : celulares === 0 ? 'Nenhum aparelho seu com avisos ligados. Instale o app, entre com esta conta e permita os avisos.' : `${celulares} ${celulares === 1 ? 'aparelho seu' : 'aparelhos seus'} com avisos ligados.`}</span></div>
        <form className="msg-teste-novo" onSubmit={(e) => { e.preventDefault(); testar() }}>
          <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="ou o e-mail de outra pessoa com o app instalado" type="email" />
        </form>
        <p className="muted msg-nota">O teste usa os dados de exemplo da prévia. Só chega em aparelho que já permitiu os avisos.</p>
      </div>
    </div>
  )
}

// *negrito* e _itálico_ do WhatsApp na prévia
function formatar(linha) {
  const partes = linha.split(/(\*[^*]+\*|_[^_]+_)/g)
  return partes.map((p, i) => p.startsWith('*') && p.endsWith('*') && p.length > 2 ? <strong key={i}>{p.slice(1, -1)}</strong>
    : p.startsWith('_') && p.endsWith('_') && p.length > 2 ? <em key={i}>{p.slice(1, -1)}</em> : p)
}

function Palavras() {
  const [lista, setLista] = useState(null)
  const [nova, setNova] = useState({})
  const [erro, setErro] = useState('')
  const carregar = () => supabase.rpc('plataforma_palavras').then(({ data }) => setLista(data ?? []))
  useEffect(() => { carregar() }, [])

  async function salvar(intencao, palavras) {
    const { error } = await supabase.rpc('plataforma_salvar_palavras', { intencao_: intencao, palavras_: palavras })
    if (error) setErro(error.message); else carregar()
  }

  return (
    <div className="msg-grupo">
      <h4>O que o bot entende</h4>
      <p className="muted msg-nota">Além de "1" e "2". Sem acento e sem pontuação; ele compara a frase inteira.</p>
      {erro && <div className="alert alert-error">{erro}</div>}
      {(lista ?? []).map((l) => (
        <div key={l.intencao} className="msg-palavras">
          <strong>{INTENCAO[l.intencao] ?? l.intencao}</strong>
          <div className="msg-chips">
            {(l.palavras ?? []).map((p) => <span key={p} className="msg-chip">{p}<button type="button" aria-label={`Tirar ${p}`} onClick={() => salvar(l.intencao, l.palavras.filter((x) => x !== p))}><X size={12} /></button></span>)}
            <form className="msg-chip-nova" onSubmit={(e) => { e.preventDefault(); const v = (nova[l.intencao] || '').trim(); if (!v) return; salvar(l.intencao, [...(l.palavras ?? []), v]); setNova((n) => ({ ...n, [l.intencao]: '' })) }}>
              <input value={nova[l.intencao] || ''} onChange={(e) => setNova((n) => ({ ...n, [l.intencao]: e.target.value }))} placeholder="nova palavra" />
              <button type="submit" aria-label="Adicionar"><Plus size={14} /></button>
            </form>
          </div>
        </div>
      ))}
    </div>
  )
}

function IA({ modelos, aoSalvar, confirmar, avisar }) {
  const [lista, setLista] = useState(null)
  const [cfg, setCfg] = useState({})
  const [erro, setErro] = useState('')
  const [editandoSalao, setEditandoSalao] = useState(null)
  const orientacao = (modelos ?? []).find((m) => m.chave === 'ia.orientacao')
  const carregar = () => {
    supabase.rpc('plataforma_ia').then(({ data, error }) => { if (error) setErro(error.message); setLista(data ?? []) })
    supabase.rpc('config_publica').then(({ data }) => setCfg(data ?? {}))
  }
  useEffect(() => { carregar() }, [])
  async function ligar(s, bot, ia) {
    const { error } = await supabase.rpc('plataforma_ligar_ia', { salao: s.salon_id, bot, ia })
    if (error) setErro(error.message); else carregar()
  }
  async function config(chave, valor) {
    const { error } = await supabase.rpc('definir_config_publica', { chave_: chave, valor_: valor })
    if (error) setErro(error.message); else carregar()
  }
  async function salvarOrientacaoSalao(s, texto) {
    const { error } = await supabase.rpc('plataforma_orientacao_salao', { salao: s.salon_id, texto_: texto })
    if (error) setErro(error.message); else { setEditandoSalao(null); carregar() }
  }
  const agente = (cfg.ia_agente ?? 'ligado') === 'ligado'
  return (
    <>
      <div className="plat-grade-4" style={{ marginBottom: '1rem' }}>
        <div className="plat-painel"><span className="msg-previa-tit">Agente</span>
          <label className="chave-linha"><button type="button" className={'switch' + (agente ? ' on' : '')} onClick={() => config('ia_agente', agente ? 'desligado' : 'ligado')} role="switch" aria-checked={agente} /><span>{agente ? 'Conversando com ferramentas' : 'Desligado (só regras e menu antigo)'}</span></label>
        </div>
        <div className="plat-painel"><span className="msg-previa-tit">Quem responde primeiro</span>
          <select value={cfg.ia_provedor ?? 'claude'} onChange={(e) => config('ia_provedor', e.target.value)} className="msg-select">
            <option value="claude">Claude (o outro fica de reserva)</option>
            <option value="groq">Groq (o outro fica de reserva)</option>
          </select>
          <span className="muted msg-nota">Se o primeiro falhar antes de mexer na agenda, o outro responde. Precisa da chave de cada um nos segredos.</span>
        </div>
        <div className="plat-painel"><span className="msg-previa-tit">Modelo (Claude)</span>
          <select value={cfg.ia_modelo_claude ?? 'claude-haiku-5-5'} onChange={(e) => config('ia_modelo_claude', e.target.value)} className="msg-select">
            {[['claude-haiku-5-5', 'Haiku 5.5 · o mais barato (US$ 0,10 e 0,50 por milhão)'], ['claude-sonnet-5-5', 'Sonnet 5.5 · meio-termo (US$ 2 e 10)'], ['claude-opus-5-5', 'Opus 5.5 · o mais caro (US$ 4 e 20)']].map(([m, n]) => <option key={m} value={m}>{n}</option>)}
          </select>
          <span className="muted msg-nota">Para atendimento, o Haiku basta: a parte fixa vai em cache e cada conversa sai por centavos.</span>
        </div>
        <div className="plat-painel"><span className="msg-previa-tit">Modelo (Groq)</span>
          <select value={cfg.ia_modelo ?? 'openai/gpt-oss-120b'} onChange={(e) => config('ia_modelo', e.target.value)} className="msg-select">
            {['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.6-27b', 'meta-llama/llama-4-scout-17b-16e-instruct'].map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <span className="muted msg-nota">Precisa aceitar ferramentas (tool use). Trocou e parou de responder? Volte para o primeiro.</span>
        </div>
      </div>
      {lista?.length > 0 && (
        <p className="muted msg-nota" style={{ margin: '-0.4rem 0 1rem' }}>
          Últimos 30 dias, todos os salões: {lista.reduce((t, s) => t + Number(s.conversas_30d ?? 0), 0)} conversas · {lista.reduce((t, s) => t + Number(s.chamadas_30d ?? 0), 0)} chamadas · US$ {lista.reduce((t, s) => t + Number(s.custo_30d ?? 0), 0).toFixed(2)} no Claude (o Groq não entra na conta).
        </p>
      )}

      <div className="msg-duas">
        <Painel Icon={Sparkles} titulo="Orientação do agente" sub="Quem ele é, como fala, o que nunca faz. Vale para todos os salões; cada salão acrescenta a parte dele na tabela abaixo.">
          {orientacao ? <Editor key="ia.orientacao" modelo={{ ...orientacao, grupo: 'ia' }} aoSalvar={aoSalvar} confirmar={confirmar} avisar={avisar} /> : <p className="muted">Rode a atualização 069.</p>}
        </Painel>
        <Painel titulo="Por salão" sub="Bot por regra (1, 2, palavras) e o agente com IA. A IA tem teto por dia e por número.">
          {erro && <div className="alert alert-error">{erro}</div>}
          {lista == null ? <p className="muted">Carregando…</p> : lista.length === 0 ? <Vazio>Nenhum canal de WhatsApp cadastrado ainda.</Vazio> : (
            <div className="plat-tabela-wrap"><table className="plat-tabela">
              <thead><tr><th>Salão</th><th>Canal</th><th>Bot</th><th>IA</th><th>Hoje</th><th>Teto</th><th>30 dias</th><th></th></tr></thead>
              <tbody>
                {lista.map((s) => (
                  <>
                    <tr key={s.salon_id}>
                      <td><strong>{s.salao}</strong>{s.orientacao_ia && <Pilula tom="roxo">orientação própria</Pilula>}</td>
                      <td><Pilula tom={s.ativo && s.canal !== 'manual' ? 'menta' : 'cinza'}>{s.numero_proprio ? 'número próprio' : s.canal === 'evolution' ? 'número da casa' : s.canal}{s.ativo ? '' : ' · desligado'}</Pilula></td>
                      <td><button type="button" className={'switch' + (s.usa_bot ? ' on' : '')} onClick={() => ligar(s, !s.usa_bot, s.usa_ia)} role="switch" aria-checked={Boolean(s.usa_bot)} /></td>
                      <td><button type="button" className={'switch' + (s.usa_ia ? ' on' : '')} onClick={() => ligar(s, s.usa_bot, !s.usa_ia)} role="switch" aria-checked={Boolean(s.usa_ia)} /></td>
                      <td>{s.gastas_hoje}</td><td>{s.teto_ia_diario}/dia · {s.teto_ia_por_numero}/nº</td>
                      <td>{Number(s.conversas_30d ?? 0)} conv. · US$ {Number(s.custo_30d ?? 0).toFixed(2)}</td>
                      <td><button className="btn btn-ghost" style={{ padding: '0.3rem 0.6rem', fontSize: '0.8rem' }} onClick={() => setEditandoSalao(editandoSalao === s.salon_id ? null : s.salon_id)}>Orientação</button></td>
                    </tr>
                    {editandoSalao === s.salon_id && (
                      <tr key={s.salon_id + '-o'}><td colSpan={8}>
                        <OrientacaoSalao salao={s} onSalvar={(t) => salvarOrientacaoSalao(s, t)} onCancelar={() => setEditandoSalao(null)} />
                      </td></tr>
                    )}
                  </>
                ))}
              </tbody>
            </table></div>
          )}
        </Painel>
      </div>
    </>
  )
}

function OrientacaoSalao({ salao, onSalvar, onCancelar }) {
  const [t, setT] = useState(salao.orientacao_ia ?? '')
  return (
    <div className="msg-editor" style={{ padding: '0.4rem 0 0.6rem' }}>
      <p className="muted msg-nota">Nas palavras da dona: como a casa atende, políticas de atraso e cancelamento, o que não faz, tom. Entra depois da orientação geral.</p>
      <textarea className="msg-textarea" rows={5} value={t} onChange={(e) => setT(e.target.value)} placeholder={`Ex.: Atendemos de terça a sábado, 9h às 19h. Atraso acima de 15 min perde o horário. Não fazemos unha de fibra. Tom: alegre e acolhedor, pode usar "amiga".`} />
      <div className="plat-botoes"><button className="btn btn-primary" onClick={() => onSalvar(t)}><Check size={16} /> Salvar</button><button className="btn btn-ghost" onClick={onCancelar}>Cancelar</button></div>
    </div>
  )
}
