import { useCallback, useEffect, useRef, useState } from 'react'
import { Plus, Pencil, Camera, Check, CalendarHeart } from 'lucide-react'
import Portal from '../../../components/Portal'
import Avatar from '../../../components/Avatar'
import ProfissionalDrawer from '../../../components/ProfissionalDrawer'
import { supabase } from '../../../lib/supabase'
import { reduzirFoto } from '../../../lib/imagem'
import { formatarFone } from '../../../lib/fone'
import { FUNCOES, PERMISSOES_RECOMENDADAS, cargosDe, alternarCargo } from '../../../lib/equipe'
import { useAuth } from '../../../context/AuthContext'

// Etapa 3 da configuração inicial (2.94): "Quem atende por aí?" — a
// equipe em cartões. Cadastro rápido (nome, WhatsApp, cargo, foto) pela
// mesma RPC da gaveta; editar abre a gaveta completa. Autônoma vê "Você".
export default function EtapaProfissionais({ s, autonoma, setErro, onEstado }) {
  const { profile, recarregarPerfil, mestre } = useAuth()
  // 5.12.3 (migração 310): no modo master o cartão "Você também atende?" é o da DONA do salão (não o de quem está
  // logado pela MIMO), e o botão cria a agenda dela
  const [donaDoSalao, setDonaDoSalao] = useState(null)
  useEffect(() => {
    if (!mestre || !s?.id) return
    supabase.rpc('salao_dona', { salao: s.id }).then(({ data }) => setDonaDoSalao(data ?? null), () => {})
  }, [mestre, s?.id])
  const eu = mestre ? { nome: donaDoSalao?.nome ?? 'Dona do salão', foto: donaDoSalao?.foto ?? null } : { nome: profile?.full_name ?? 'Você', foto: profile?.avatar_url }
  const [mudandoDona, setMudandoDona] = useState(false)
  const [equipe, setEquipe] = useState(null)
  const [servicos, setServicos] = useState([])
  const [cats, setCats] = useState([])
  const [novo, setNovo] = useState(false)
  const [gaveta, setGaveta] = useState(null)
  const carregar = useCallback(async () => {
    const [eq, sv, ct] = await Promise.all([
      supabase.rpc('equipe_da_casa', { salao: s.id }),
      supabase.from('services').select('id, name, price, duration_minutes, categoria_id').eq('salon_id', s.id).eq('active', true).order('name'),
      supabase.from('categorias_de_servico').select('id, salon_id, nome, ordem, slug, ativa').or(`salon_id.eq.${s.id},salon_id.is.null`).order('ordem'),
    ])
    const lista = Array.isArray(eq.data) ? eq.data : []
    setEquipe(lista); setServicos(sv.data ?? []); setCats(ct.data ?? [])
    return lista
  }, [s.id])
  useEffect(() => { carregar() }, [carregar])
  const ativas = (equipe ?? []).filter((p) => p.situacao !== 'inativa')
  const dona = ativas.find((p) => p.dona) ?? null
  const vagas = Math.max(3, Number(s.equipe_prevista) || 0)   // as agendas do plano: um teto, não uma meta
  // a dona que também atende (2.99): liga ou desliga a própria agenda aqui mesmo
  async function donaAtender(atende) {
    setMudandoDona(true)
    const { error } = await supabase.rpc('dona_atender', { salao: s.id, atende })
    setMudandoDona(false)
    if (error) { setErro(mestre && /Só a dona do salão/i.test(error.message) ? 'Falta aplicar a migração 310 no banco para criar a agenda da dona pelo modo master.' : error.message); return }
    await carregar(); recarregarPerfil?.()
  }

  // autônoma: tudo é dela; ao continuar, os serviços sem vínculo entram na agenda dela
  useEffect(() => {
    onEstado({
      podeContinuar: autonoma || ativas.length > 0,
      rodape: autonoma ? 'Sua agenda é só sua' : ativas.length === 0 ? 'Cadastre ao menos uma profissional para seguir' : `${ativas.length} ${ativas.length === 1 ? 'profissional' : 'profissionais'}${vagas > ativas.length ? ` · ${vagas - ativas.length} ${vagas - ativas.length === 1 ? 'agenda do plano fica' : 'agendas do plano ficam'} para depois` : ''}`,
      motivo: { titulo: 'Cadastre ao menos uma profissional', texto: 'Só uma já basta para seguir: quem já está pronta para receber horário. Nome e WhatsApp bastam. As outras agendas do seu plano ficam guardadas e você completa quando quiser, em Profissionais.' },
      aoContinuar: autonoma && dona ? async () => {
        const ligados = new Set((dona.servicos ?? []).map((x) => x.service_id))
        const faltam = servicos.filter((sv) => !ligados.has(sv.id)).map((sv) => ({ professional_id: dona.id, service_id: sv.id }))
        if (faltam.length) await supabase.from('professional_services').insert(faltam)
      } : null,
    })
  }, [autonoma, ativas.length, dona?.id, servicos.length]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="cfg-etapa cfg-etapa-equipe">
      <header className="cfg-etapa-topo">
        <h2>{autonoma ? 'Sua agenda' : 'Quem atende por aí?'}</h2>
        <p>{autonoma ? 'Você é a profissional da sua agenda. Todos os serviços entram nela.' : 'Comece com pelo menos uma: quem já está pronta para receber horário. As outras você adiciona quando quiser, sem pressa. Depois ligamos cada pessoa aos serviços.'}</p>
        {!autonoma && vagas > 0 && <span className={'cfg-vagas' + (ativas.length >= vagas ? ' cheias' : '')}>{ativas.length > vagas ? `${ativas.length} profissionais com agenda · o plano previa ${vagas}; o valor acompanha as agendas ativas (veja em Assinatura)` : ativas.length === vagas ? `${ativas.length} de ${vagas} agendas do plano em uso. Precisa de mais? Dá para ampliar em Assinatura.` : `${ativas.length} de ${vagas} agendas do plano em uso · as demais ficam guardadas para quando precisar`}</span>}
      </header>
      {equipe === null ? <p className="muted">Carregando…</p> : (
        <div className="cfg-equipe-grade">
          {autonoma && (
            <div className="cfg-prof voce">
              <Avatar nome={dona?.name ?? profile?.full_name ?? 'Você'} foto={dona?.photo_url ?? profile?.avatar_url} grande />
              <strong>{dona?.name ?? profile?.full_name ?? 'Você'}</strong>
              <small>Você</small>
              <span className="cfg-prof-ok"><Check size={13} /> Já adicionada</span>
            </div>
          )}
          {!autonoma && !dona && (
            <div className="cfg-prof voce cfg-prof-dona">
              <Avatar nome={eu.nome} foto={eu.foto} grande />
              <strong>{eu.nome}</strong>
              <small>{mestre ? 'A dona também atende?' : 'Você também atende?'}</small>
              <span className="muted cfg-prof-dona-txt">{mestre ? 'Modo master: você cria a agenda dela, com o login dela. Conta como uma agenda do plano.' : 'Ganha a sua própria agenda, com o mesmo login. Conta como uma agenda do plano.'}</span>
              <button type="button" className="btn btn-primary btn-mini" onClick={() => donaAtender(true)} disabled={mudandoDona}><CalendarHeart size={13} /> {mudandoDona ? 'Criando…' : mestre ? 'Sim, criar a agenda dela' : 'Sim, criar minha agenda'}</button>
            </div>
          )}
          {!autonoma && [...ativas].sort((a, b) => Number(Boolean(b.dona)) - Number(Boolean(a.dona))).map((p) => (
            <div key={p.id} className={'cfg-prof' + (p.dona ? ' voce' : '')}>
              <Avatar nome={p.name} foto={p.photo_url} grande />
              <strong>{p.name}</strong>
              <small>{p.dona ? (mestre ? 'Dona · agenda dela' : 'Você · sua agenda') : (p.especialidade || 'Profissional')}</small>
              <span className="muted">{(p.servicos ?? []).length} {(p.servicos ?? []).length === 1 ? 'serviço' : 'serviços'}</span>
              {p.dona
                ? <><button type="button" className="btn btn-ghost btn-mini" onClick={() => setGaveta({ prof: p, aba: servicos.length ? 3 : 4 })}><Pencil size={13} /> {mestre ? 'Serviços dela' : 'Meus serviços'}</button><button type="button" className="plat-link cfg-prof-dona-sair" onClick={() => donaAtender(false)} disabled={mudandoDona}>{mestre ? 'Ela não atende mais' : 'Não atendo mais'}</button></>
                : <button type="button" className="btn btn-ghost btn-mini" onClick={() => setGaveta({ prof: p })}><Pencil size={13} /> Editar</button>}
            </div>
          ))}
          {!autonoma && (
            <button type="button" className="cfg-prof cfg-prof-mais" onClick={() => setNovo(true)}>
              <span className="cfg-prof-mais-icone"><Plus size={22} /></span>
              <strong>{ativas.length ? 'Adicionar outra' : 'Adicionar a primeira'}</strong>
              <small>{ativas.length ? 'Só se já estiver pronta para atender' : 'Quem já atende com você?'}</small>
            </button>
          )}
        </div>
      )}
      {novo && <ProfissionalQuickForm salao={s} onFechar={() => setNovo(false)} onSalvo={async (id, dados) => { setNovo(false); const lista = await carregar(); const nova = id && (lista.find((x) => x.id === id) ?? { ...dados, id, situacao: 'configurada', servicos: [], usa_horario_salao: true }); if (nova && servicos.length) setGaveta({ prof: nova, aba: 3 }) }} setErro={setErro} />}
      {gaveta && <ProfissionalDrawer salao={s} profissional={gaveta.prof} abaInicial={gaveta.aba ?? 1} servicos={servicos} cats={cats} onFechar={() => { setGaveta(null); carregar() }} onSalvo={() => carregar()} />}
    </section>
  )
}

// o cadastro rápido: só o que a agenda precisa agora
function ProfissionalQuickForm({ salao, onFechar, onSalvo, setErro }) {
  const [v, setV] = useState({ name: '', phone: '', email: '', especialidade: '', foto: null })
  const [salvando, setSalvando] = useState(false)
  const [erro, setErroLocal] = useState('')
  const arq = useRef(null)
  const set = (k) => (e) => setV((x) => ({ ...x, [k]: e.target.value }))
  async function trocarFoto(e) {
    const file = e.target.files?.[0]; e.target.value = ''
    if (!file) return
    try { setV((x) => ({ ...x, foto: null })); const r = await reduzirFoto(file, { max: 512, quadrado: true }); setV((x) => ({ ...x, foto: r })) } catch (err) { setErroLocal(err.message) }
  }
  async function salvar(e) {
    e.preventDefault()
    if (!v.name.trim()) { setErroLocal('Diga o nome dela.'); return }
    if (v.phone.replace(/\D/g, '').length < 10) { setErroLocal('Diga o WhatsApp: é por ele que ela recebe os avisos e o acesso.'); return }
    setSalvando(true); setErroLocal('')
    try {
      let photo_url = null
      if (v.foto?.blob) {
        const path = `equipe/${crypto.randomUUID()}.jpg`
        const { error } = await supabase.storage.from('professional-photos').upload(path, v.foto.blob, { contentType: 'image/jpeg', cacheControl: '31536000' })
        if (error) throw new Error('Não deu para subir a foto: ' + error.message)
        photo_url = supabase.storage.from('professional-photos').getPublicUrl(path).data.publicUrl
      }
      const dados = { name: v.name.trim(), phone: v.phone.trim(), email: v.email.trim() || null, especialidade: v.especialidade || null, photo_url, servicos: [], usa_horario_salao: true, permissoes: PERMISSOES_RECOMENDADAS }
      const { data, error } = await supabase.rpc('equipe_salvar_profissional', { salao: salao.id, dados })
      if (error) throw new Error(error.message)
      onSalvo(data?.id ?? null, dados)
    } catch (err) { setErroLocal(err.message); setErro?.('') } finally { setSalvando(false) }
  }
  return (
    <Portal><div className="modal-fundo cfg-drawer-fundo" onClick={onFechar}>
      <form className="cfg-drawer" onClick={(e) => e.stopPropagation()} onSubmit={salvar} role="dialog" aria-modal="true" aria-label="Adicionar profissional">
        <button type="button" className="modal-fechar" onClick={onFechar} aria-label="Fechar">×</button>
        <h3>Adicionar profissional</h3>
        <p className="muted">Só o essencial agora. Ao salvar, ela já entra na agenda e você marca os serviços que ela faz. O acesso dela chega pelo e-mail.</p>
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="cfg-quick-foto">
          <button type="button" className="cfg-foto-btn" onClick={() => arq.current?.click()}>{v.foto ? <img src={v.foto.preview} alt="" /> : <><Camera size={18} /><span>Foto</span></>}</button>
          <input ref={arq} type="file" accept="image/*" hidden onChange={trocarFoto} />
          <div className="cfg-quick-campos">
            <label>Nome<input value={v.name} onChange={set('name')} placeholder="Nome completo" autoFocus /></label>
            <label>WhatsApp<input value={v.phone} onChange={(e) => setV((x) => ({ ...x, phone: formatarFone(e.target.value) }))} inputMode="tel" placeholder="(13) 99999-0000" /></label>
          </div>
        </div>
        <label>E-mail <small className="muted">(opcional, para o acesso dela)</small><input type="email" value={v.email} onChange={set('email')} placeholder="ela@exemplo.com" /></label>
        <label>Cargo <small className="muted">(opcional, pode marcar mais de um)</small>
          <div className="chips cfg-chips">{FUNCOES.map((f) => <button key={f} type="button" aria-pressed={cargosDe(v.especialidade).includes(f)} className={'chip' + (cargosDe(v.especialidade).includes(f) ? ' active' : '')} onClick={() => setV((x) => ({ ...x, especialidade: alternarCargo(x.especialidade, f) }))}>{f}</button>)}</div>
        </label>
        <div className="modal-acoes"><button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button><button type="submit" className="btn btn-primary" disabled={salvando}>{salvando ? 'Salvando…' : 'Adicionar'}</button></div>
      </form>
    </div></Portal>
  )
}
