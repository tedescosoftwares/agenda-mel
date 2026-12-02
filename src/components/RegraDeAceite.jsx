import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Zap, Store, Users, Check } from 'lucide-react'

// 3.95.6: "Pedidos de horário" (quem confirma o horário que a cliente marca pelo app ou pelo WhatsApp) num bloco só,
// usado em Ajustes e na tela Assistente do WhatsApp. A regra é uma só (salons.aceite_modo, salao_aceite); mudar em
// um lugar muda no outro. Sem `inicial`, lê do banco.
const MODOS_DE_ACEITE = [
  { id: 'automatico', Icone: Zap, titulo: 'Entra confirmado na hora', texto: 'A vaga estava livre, ela pegou. Ninguém precisa responder.' },
  { id: 'casa', Icone: Store, titulo: 'A casa confirma', texto: 'Vira um pedido só para a casa; você confirma pelo quadro ou pelo alerta, dentro do prazo.' },
  { id: 'profissional', Icone: Users, titulo: 'Cada profissional decide', texto: 'Cada uma tem o seu prazo e a sua regra. Você vê e ajusta aqui embaixo.' },
]

function textoDoPrazo(m) {
  return m < 60 ? `${m} min` : m < 1440 ? `${m / 60} h` : '1 dia'
}

// 5.9: no "cada profissional decide", o salão vê e ajusta o que vale para cada uma (antes isso só existia no app da
// profissional autônoma, e o salão não via prazo nenhum). Grava direto na linha da profissional, que o salão já pode editar.
const PRAZOS_DA_PROFISSIONAL = [15, 30, 60, 120, 240, 480, 1440]
function AceiteDeCadaUma({ salaoId }) {
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  useEffect(() => {
    let vivo = true
    supabase.from('professionals').select('id, name, user_id, active, aceite_manual, minutos_para_aceitar, ao_expirar').eq('salon_id', salaoId).order('name')
      .then(({ data, error }) => { if (!vivo) return; if (error) setErro(error.message); setLista((data ?? []).filter((p) => p.active !== false)) })
    return () => { vivo = false }
  }, [salaoId])
  async function mudar(p, mudanca) {
    setErro('')
    const antes = lista
    setLista((l) => l.map((x) => (x.id === p.id ? { ...x, ...mudanca } : x)))
    const { error } = await supabase.from('professionals').update(mudanca).eq('id', p.id)
    if (error) { setLista(antes); setErro(error.message) }
  }
  if (lista === null) return <div className="card aj-aceite-prazo"><p className="muted">Carregando a equipe…</p></div>
  return (
    <div className="card aj-aceite-prazo aj-cada" data-teste="aceite-de-cada">
      <strong className="aj-cada-titulo">O que vale para cada profissional</strong>
      <p className="muted">Ela também muda isso no app dela, em Pedidos. Vale igual para pedido feito pelo app e pela assistente no WhatsApp.</p>
      {erro && <div className="alert alert-error">{erro}</div>}
      {lista.length === 0 && <p className="muted">Nenhuma profissional ativa na equipe.</p>}
      {lista.map((p) => {
        const prazo = Number(p.minutos_para_aceitar ?? 120)
        const prazos = PRAZOS_DA_PROFISSIONAL.includes(prazo) ? PRAZOS_DA_PROFISSIONAL : [...PRAZOS_DA_PROFISSIONAL, prazo].sort((a, b) => a - b)
        return (
          <div key={p.id} className="aj-cada-linha" data-teste="aceite-linha">
            <div className="aj-cada-topo">
              <span><strong>{p.name}</strong><small>{p.aceite_manual ? `confirma em até ${textoDoPrazo(prazo)}; no silêncio, ${p.ao_expirar === 'cancela' ? 'cancela' : 'confirma sozinho'}` : 'tudo entra confirmado na hora'}</small></span>
              <button type="button" className={'switch' + (p.aceite_manual ? ' on' : '')} role="switch" aria-checked={Boolean(p.aceite_manual)} onClick={() => mudar(p, { aceite_manual: !p.aceite_manual })} aria-label={`Pedir a confirmação de ${p.name}`} data-teste="aceite-chave" />
            </div>
            {p.aceite_manual && (
              <div className="aj-cada-campos">
                <label>Prazo para responder
                  <select value={prazo} onChange={(e) => mudar(p, { minutos_para_aceitar: Number(e.target.value) })} data-teste="aceite-prazo">
                    {prazos.map((m) => <option key={m} value={m}>{textoDoPrazo(m)}</option>)}
                  </select>
                </label>
                <label>Se ela não responder
                  <select value={p.ao_expirar === 'cancela' ? 'cancela' : 'confirma'} onChange={(e) => mudar(p, { ao_expirar: e.target.value })}>
                    <option value="confirma">confirma sozinho</option>
                    <option value="cancela">cancela e avisa a cliente</option>
                  </select>
                </label>
              </div>
            )}
            {p.aceite_manual && !p.user_id && <small className="aj-cada-nota">Ela ainda não tem acesso ao app: enquanto isso, o pedido dela chega para o salão responder.</small>}
          </div>
        )
      })}
    </div>
  )
}

export default function RegraDeAceite({ salaoId, inicial = null, onMudou, pergunta = 'Quando uma cliente marca pelo app ou pelo WhatsApp, quem confirma?' }) {
  const [aceite, setAceite] = useState(inicial)
  const [msg, setMsg] = useState('')
  // 3.98.3 (migração 245): no "a casa confirma", a profissional só fica sabendo depois de confirmado, se o salão quiser.
  // null = ainda lendo, ou o banco sem a 245 (aí o seletor nem aparece)
  const [avisa, setAvisa] = useState(null)

  useEffect(() => {
    if (!salaoId) return
    let vivo = true
    supabase.rpc('salao_avisa_profissional', { salao: salaoId, avisa: null }).then(({ data, error }) => {
      if (vivo && !error && typeof data === 'boolean') setAvisa(data)
    })
    return () => { vivo = false }
  }, [salaoId])

  async function mudarAviso(valor) {
    const antes = avisa
    setAvisa(valor); setMsg('')
    const { data, error } = await supabase.rpc('salao_avisa_profissional', { salao: salaoId, avisa: valor })
    if (error) { setAvisa(antes); setMsg(error.message); return }
    setAvisa(Boolean(data))
    setMsg(data ? 'Pronto: depois que a casa confirmar, a profissional fica sabendo.' : 'Pronto: a profissional não recebe aviso; o horário aparece na agenda dela.')
  }

  useEffect(() => {
    if (inicial || !salaoId) return
    let vivo = true
    supabase.from('salons').select('aceite_modo, minutos_para_aceitar, ao_expirar').eq('id', salaoId).maybeSingle().then(({ data }) => {
      if (vivo) setAceite({ modo: data?.aceite_modo ?? 'casa', minutos: data?.minutos_para_aceitar ?? 120, no_silencio: data?.ao_expirar ?? 'confirma' })
    })
    return () => { vivo = false }
  }, [salaoId, inicial])

  async function salvar(mudanca) {
    const novo = { ...aceite, ...mudanca }
    setAceite(novo); setMsg('')
    const { data, error } = await supabase.rpc('salao_aceite', { salao: salaoId, modo: novo.modo, minutos: novo.minutos, no_silencio: novo.no_silencio })
    if (error) { setMsg(error.message); return }
    setMsg(data?.modo === 'automatico' ? 'Pronto: tudo entra confirmado na hora.' : data?.modo === 'casa' ? `Pronto: a casa confirma em até ${textoDoPrazo(data.minutos)}, ${data.profissionais_ajustadas} ${data.profissionais_ajustadas === 1 ? 'profissional segue' : 'profissionais seguem'} a regra.` : 'Pronto: cada profissional decide nas próprias configurações.')
    onMudou?.(novo)
  }

  return (
    <div className="regra-aceite">
      {pergunta && <p className="muted aj-aceite-intro">{pergunta}</p>}
      <div className="aj-aceite">
        {MODOS_DE_ACEITE.map((o) => (
          <button key={o.id} type="button" className={'card aj-aceite-opcao' + (aceite?.modo === o.id ? ' ativa' : '')} onClick={() => salvar({ modo: o.id })} disabled={!aceite} aria-pressed={aceite?.modo === o.id}>
            <span className="aj-aceite-icone"><o.Icone size={19} /></span>
            <span className="aj-aceite-txt"><strong>{o.titulo}</strong><span className="muted">{o.texto}</span></span>
            <span className="aj-aceite-marca" aria-hidden="true"><Check size={13} strokeWidth={3.2} /></span>
          </button>
        ))}
      </div>
      {aceite?.modo === 'casa' && (
        <div className="card aj-aceite-prazo">
          <label>Prazo para a casa responder
            <select value={aceite.minutos} onChange={(e) => salvar({ minutos: Number(e.target.value) })}>
              {[15, 30, 60, 120, 240, 480, 1440].map((m) => <option key={m} value={m}>{textoDoPrazo(m)}</option>)}
            </select>
          </label>
          <label>Se ninguém responder no prazo
            <select value={aceite.no_silencio} onChange={(e) => salvar({ no_silencio: e.target.value })}>
              <option value="confirma">confirma sozinho (a cliente não perde a vaga)</option>
              <option value="cancela">cancela e avisa a cliente</option>
            </select>
          </label>
          {avisa !== null && (
            <label>Depois que a casa confirmar
              <select value={avisa ? 'sim' : 'nao'} onChange={(e) => mudarAviso(e.target.value === 'sim')}>
                <option value="sim">avisar a profissional</option>
                <option value="nao">não avisar (ela vê na agenda)</option>
              </select>
            </label>
          )}
          <p className="muted">O pedido chega só para quem manda no salão (no celular e no alerta do PDV), com "Confirmar" e "Recusar". A profissional não recebe o pedido{avisa === false ? '; o horário aparece na agenda dela.' : ': fica sabendo depois de confirmado.'} No quadro, o cartão fica marcado "a confirmar" até alguém decidir.</p>
        </div>
      )}
      {aceite?.modo === 'profissional' && salaoId && <AceiteDeCadaUma salaoId={salaoId} />}
      {msg && <p className="muted aj-aceite-msg">{msg}</p>}
    </div>
  )
}
