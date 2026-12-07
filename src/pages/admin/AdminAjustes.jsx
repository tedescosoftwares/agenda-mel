import { useEffect, useState } from 'react'
import { MESMO_HORARIO_LIGADO, MESMO_HORARIO_NO_DEMO } from '../../lib/mesmoHorario'
import { Link } from 'react-router-dom'
import { Store, CreditCard, Wallet, Users, Sparkles, Clock, BadgePercent, Megaphone, MessageCircle, BarChart3, QrCode, ChevronRight, Monitor, HandCoins } from 'lucide-react'
import AdminShell from '../../components/AdminShell'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import { supabase } from '../../lib/supabase'
import CodigoQr from '../../components/CodigoQr'
import EnderecoProprio from '../../components/EnderecoProprio'
import { linkDoSalao } from '../../lib/endereco'
import AvisosNoCelular from '../../components/AvisosNoCelular'
import AvisosPorEmail from '../../components/AvisosPorEmail'
import RegraDeAceite from '../../components/RegraDeAceite'
import { LinhaInstalar } from '../../components/InstalarApp'
import LinkSuporte from '../../components/LinkSuporte'
import { MODOS } from '../../lib/pagamento'
import { PARCERIA_LIGADA } from '../../lib/contratoParceria'
import { PIX_LIGADO } from '../../lib/pixLigado'

// Ajustes do salão: o hub. Cada área é um cartão que diz o que faz e em
// que pé está (fotos, pino, PIX, equipe com contrato, horário…), em vez
// de uma lista de botões. O código do balcão fica compacto; o QR grande
// abre só quando vai imprimir. Sair e a conta ficam no menu do avatar.
const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb']

export default function AdminAjustes() {
  const { salao, saloes, trocarSalao, acesso, recarregarPerfil, user } = useAuth()
  const emailTecnico = !!user?.app_metadata?.clara_lead_id && String(user?.email ?? '').endsWith('@whatsapp.mimo.com.vc')
  const [emailAcesso,setEmailAcesso]=useState('')
  const [emailAviso,setEmailAviso]=useState('')
  const [emailBusy,setEmailBusy]=useState(false)
  const [emailSenha,setEmailSenha]=useState('')
  const [emailCodigo,setEmailCodigo]=useState('')
  const [emailEnviado,setEmailEnviado]=useState(false)
  useEffect(()=>{setEmailAcesso(salao?.email ?? '')},[salao?.email])
  async function confirmarEmail(e){
    e.preventDefault();setEmailBusy(true);setEmailAviso('')
    try{
      const {data,error}=await supabase.functions.invoke('acesso',{body:{acao:emailEnviado?'clara_email_confirmar':'clara_email_enviar',email:emailAcesso,senha:emailSenha,codigo:emailCodigo}})
      if(error||!data?.ok){let detalhe=data?.erro;try{if(error?.context)detalhe=(await error.context.json())?.erro||detalhe}catch{/* sem JSON */}throw Error(detalhe||'Não foi possível confirmar o e-mail.')}
      if(emailEnviado){
        setEmailSenha('');setEmailCodigo('');setEmailAviso('E-mail confirmado! Você já pode usá-lo para entrar e recuperar a senha.')
        await supabase.auth.refreshSession();await recarregarPerfil?.()
      }else{setEmailEnviado(true);setEmailAviso('Enviamos um código de 8 dígitos para o seu e-mail. Ele vale por 15 minutos.')}
    }catch(e){setEmailAviso(e.message||'Não foi possível confirmar o e-mail.')}finally{setEmailBusy(false)}
  }
  const { confirmar } = useDialogo()
  // 4.73 (migração 292): a mesma cliente em dois serviços no mesmo horário. A chave só aparece com a coluna no banco.
  const [juntos, setJuntos] = useState(Boolean(salao?.servicos_juntos_ok))
  useEffect(() => { setJuntos(Boolean(salao?.servicos_juntos_ok)) }, [salao?.servicos_juntos_ok])
  async function trocarJuntos(ligar) {
    setJuntos(ligar)
    const { error } = await supabase.from('salons').update({ servicos_juntos_ok: ligar }).eq('id', salao.id)
    if (error) { setJuntos(!ligar); setErro(error.message); return }
    recarregarPerfil?.()
  }
  const [codigo, setCodigo] = useState(salao?.codigo ?? null)
  const [endereco, setEndereco] = useState(salao?.subdominio ?? null)   // o endereço próprio (2.80)
  const [qr, setQr] = useState(false)
  const [erro, setErro] = useState('')
  const [st, setSt] = useState(null)   // a situação de cada área
  const [pdv, setPdv] = useState(() => { try { return localStorage.getItem('mimo-pdv') === '1' } catch { return false } })
  const desktop = typeof window !== 'undefined' && window.innerWidth >= 900
  const [aceite, setAceite] = useState(null)        // { modo, minutos, no_silencio } (o bloco é o RegraDeAceite)
  function ligarPdv(v) { setPdv(v); try { localStorage.setItem('mimo-pdv', v ? '1' : '0'); sessionStorage.removeItem('mimo-pdv-pausado') } catch { /* sem armazenamento */ } }

  // 4.43: a Mel (e qualquer link) chega direto na parte dos avisos: /admin/ajustes#avisos
  useEffect(() => {
    if (window.location.hash !== '#avisos') return undefined
    const t = setTimeout(() => {
      const el = document.getElementById('avisos')
      if (!el) return
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      el.classList.add('aj-destaque')
      setTimeout(() => el.classList.remove('aj-destaque'), 3200)
    }, 350)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    if (!salao?.id) return
    let vivo = true
    ;(async () => {
      const hoje = new Date().toISOString().slice(0, 10)
      const [s, profs, servs, horas, promos, parc] = await Promise.all([
        supabase.from('salons').select('logo_url, fotos, descricao, lat, lng, pagamento_modo, sinal_pct, politica_cancelamento, city, whatsapp, aceite_modo, minutos_para_aceitar, ao_expirar').eq('id', salao.id).maybeSingle(),
        supabase.from('professionals').select('id, active').eq('salon_id', salao.id),
        supabase.from('services').select('id, active, destaque').eq('salon_id', salao.id),
        supabase.from('business_hours').select('weekday, open, start_time, end_time').eq('salon_id', salao.id),
        supabase.from('promocoes').select('id, fim').eq('salon_id', salao.id),
        PARCERIA_LIGADA ? supabase.rpc('parcerias_da_equipe', { salao: salao.id }) : Promise.resolve({ data: [] }),
      ])
      if (!vivo) return
      const abertos = (horas.data ?? []).filter((h) => h.open).map((h) => h.weekday).sort()
      const ativosP = (profs.data ?? []).filter((p) => p.active).length
      const ativosS = (servs.data ?? []).filter((x) => x.active)
      const promosAtivas = (promos.data ?? []).filter((p) => !p.fim || p.fim >= hoje).length
      const comContrato = (parc.data ?? []).filter((l) => l.status === 'vigente' || l.status === 'assinado').length
      const ex = abertos.length ? faixa(abertos) : ''
      const h0 = (horas.data ?? []).find((h) => h.open)
      setAceite({ modo: s.data?.aceite_modo ?? 'casa', minutos: s.data?.minutos_para_aceitar ?? 120, no_silencio: s.data?.ao_expirar ?? 'confirma' })
      setSt({
        salao: s.data ?? {},
        profissionais: ativosP, comContrato, semContrato: (parc.data ?? []).filter((l) => l.status === 'sem_contrato').length,
        servicos: ativosS.length, destaques: ativosS.filter((x) => x.destaque).length,
        horario: abertos.length ? `${ex}${h0 ? ` · ${h0.start_time.slice(0, 5)}–${h0.end_time.slice(0, 5)}` : ''}` : '',
        promocoes: promosAtivas,
      })
    })()
    return () => { vivo = false }
  }, [salao?.id])

  async function copiarLink() {
    try { await navigator.clipboard.writeText(linkSalao); setErro('') } catch { setErro('Não deu para copiar. Toque em "QR e link" e copie por lá.') }
  }

  const s = st?.salao ?? {}
  const cod = codigo ?? salao?.codigo
  const linkSalao = linkDoSalao({ ...salao, codigo: cod, subdominio: endereco })
  const pag = s.pagamento_modo && s.pagamento_modo !== 'nao'
  const fotos = (s.fotos ?? []).length
  const pino = Number.isFinite(Number(s.lat)) && s.lat != null

  // cada área: para onde vai, o que faz e a situação de agora (tom + texto)
  const AREAS = [
    { titulo: 'A casa', cartoes: [
      { to: '/admin/salao', Icon: Store, tom: 'rosa', titulo: 'Página do salão', texto: 'Fotos, descrição, contatos e o pino no mapa que a cliente vê.', situacao: st && (fotos ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'}` : 'sem fotos') + (st ? (pino ? ' · pino no mapa' : ' · sem pino no mapa') : ''), ok: st ? fotos > 0 && pino : null },
      { to: '/admin/horarios', Icon: Clock, tom: 'roxo', titulo: 'Horário do salão', texto: 'Os dias e as horas em que a casa abre, e o padrão da equipe.', situacao: st && (st.horario || 'sem horário definido'), ok: st ? Boolean(st.horario) : null },
      { to: '/admin/servicos', Icon: Sparkles, tom: 'ambar', titulo: 'Serviços', texto: 'O cardápio: preço, duração, foto, categoria e quem faz.', situacao: st && (st.servicos ? `${st.servicos} ativos · ${st.destaques} em destaque` : 'nenhum serviço ainda'), ok: st ? st.servicos > 0 : null },
      { to: '/admin/equipe', Icon: Users, tom: 'menta', titulo: 'Equipe', texto: PARCERIA_LIGADA ? 'Quem atende, com quais serviços, e o contrato de parceria.' : 'Quem atende, com quais serviços e horários.', situacao: st && (st.profissionais ? `${st.profissionais} ${st.profissionais === 1 ? 'ativa' : 'ativas'}${PARCERIA_LIGADA ? ` · ${st.comContrato} com contrato` : ''}` : 'ninguém cadastrada'), ok: st ? st.profissionais > 0 && (!PARCERIA_LIGADA || st.semContrato === 0) : null },
    ] },
    { titulo: 'Dinheiro', cartoes: [
      PIX_LIGADO && { to: '/admin/receber', Icon: Wallet, tom: 'rosa', titulo: 'Receber pelo app', texto: 'PIX ao marcar, política de cancelamento e o financeiro do mês.', situacao: st && (pag ? `${MODOS[s.pagamento_modo]?.curto ?? s.pagamento_modo} · sinal de ${s.sinal_pct ?? 0}%` : 'desligado'), ok: st ? pag : null },
      { to: '/admin/numeros', Icon: BarChart3, tom: 'roxo', titulo: 'O mês', texto: 'Faturamento, ocupação e atendimentos, por profissional.', situacao: null },
      { to: '/admin/repasses', Icon: HandCoins, tom: 'menta', titulo: 'Repasses', texto: PARCERIA_LIGADA ? 'O que é de cada profissional no período, já com a cota do contrato.' : 'O que é de cada profissional no período, pela cota da casa.', situacao: PARCERIA_LIGADA ? st && (st.comContrato ? `${st.comContrato} com cota no contrato` : 'sem contratos ainda') : null, ok: PARCERIA_LIGADA ? (st ? st.comContrato > 0 : null) : null },
      { to: '/admin/pdv', Icon: Monitor, tom: 'verde', titulo: 'PDV do balcão', texto: 'Quadro, comanda, caixa do dia e projeção da semana, na tela cheia do computador.', situacao: desktop ? (pdv ? 'abre direto ao entrar' : 'pronto para abrir') : 'só no computador', ok: desktop ? true : false },
    ] },
    { titulo: 'Clientes', cartoes: [
      { to: '/admin/promocoes', Icon: BadgePercent, tom: 'ambar', titulo: 'Promoções', texto: 'Um criativo na home das clientes, com desconto ou preço especial.', situacao: st && (st.promocoes ? `${st.promocoes} no ar` : 'nenhuma no ar'), ok: st ? st.promocoes > 0 : null },
      { to: '/admin/recados', Icon: Megaphone, tom: 'menta', titulo: 'Recados', texto: 'Um aviso para a carteira inteira ou para a equipe, no celular.', situacao: null },
      { to: '/admin/whatsapp', Icon: MessageCircle, tom: 'verde', titulo: 'WhatsApp', texto: 'A assistente que responde as clientes, quem confirma os horários e o que saiu e chegou.', situacao: st && (s.whatsapp ? `número ${s.whatsapp}` : 'sem número cadastrado'), ok: st ? Boolean(s.whatsapp) : null },
    ] },
  ]

  return (
    <AdminShell>
      <div className="page-head"><div><h2>Ajustes</h2><p className="muted">Tudo que se configura uma vez e se confere de vez em quando.</p></div></div>
      {erro && <div className="alert alert-error">{erro}</div>}

      {/* o salão em uso */}
      <div className="card aj-salao">
        <span className="aj-salao-logo">{s.logo_url ? <img src={s.logo_url} alt="" /> : <Store size={22} />}</span>
        <div className="aj-salao-quem">
          <strong>{salao?.name ?? 'Meu salão'}</strong>
          <span className="muted">{[s.city, st ? `${st.profissionais} na equipe` : null, st ? `${st.servicos} serviços` : null].filter(Boolean).join(' · ')}</span>
        </div>
        <Link to="/admin/salao" className="icon-btn" aria-label="Editar a página do salão"><ChevronRight size={18} /></Link>
        {saloes?.length > 1 && (
          <div className="aj-salao-troca">
            <span className="muted">Você administra {saloes.length} salões. Tudo que cadastra vai para o escolhido:</span>
            <div className="chips">{saloes.map((x) => <button key={x.id} type="button" className={x.id === salao?.id ? 'chip active' : 'chip'} onClick={() => trocarSalao(x.id)}>{x.name}</button>)}</div>
          </div>
        )}
      </div>

      {emailTecnico && user?.id===salao?.owner_id && <div className="card aj-codigo"><div className="aj-codigo-topo"><span className="aj-codigo-icone"><MessageCircle size={20}/></span><div className="aj-codigo-texto"><strong>Seu e-mail de acesso</strong><span className="muted">Opcional. Continue entrando pelo WhatsApp e senha. Confirme seu e-mail para habilitar a recuperação por e-mail.</span></div></div><form onSubmit={confirmarEmail}><label>E-mail<input type="email" autoComplete="email" required disabled={emailEnviado||emailBusy} value={emailAcesso} onChange={e=>setEmailAcesso(e.target.value)}/></label><label>Senha atual<input type="password" autoComplete="current-password" required value={emailSenha} onChange={e=>setEmailSenha(e.target.value)}/></label>{emailEnviado&&<label>Código de confirmação<input type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{8}" maxLength={8} required value={emailCodigo} onChange={e=>setEmailCodigo(e.target.value.replace(/\D/g,''))}/></label>}<div className="aj-codigo-acoes"><button className="btn btn-primary btn-mini" disabled={emailBusy}>{emailBusy?'Aguarde…':emailEnviado?'Confirmar código':'Enviar código'}</button>{emailEnviado&&<button type="button" className="btn btn-ghost btn-mini" disabled={emailBusy} onClick={()=>{setEmailEnviado(false);setEmailCodigo('');setEmailAviso('')}}>Alterar e-mail ou reenviar</button>}</div>{emailAviso&&<p role="status" className="muted">{emailAviso}</p>}</form></div>}
      {/* plano e assinatura (126) */}
      {salao?.tipo !== 'autonoma' && (
        <Link to="/admin/assinatura" className="card aj-salao aj-link">
          <span className="aj-salao-logo"><CreditCard size={22} /></span>
          <div className="aj-salao-quem">
            <strong>Plano e assinatura</strong>
            <span className="muted">{acesso?.fase === 'teste' ? (acesso.aguardando_configuracao ? 'Teste grátis: começa com a agenda pronta' : `Teste grátis: faltam ${acesso.dias} dias`) : acesso?.fase === 'leitura' ? 'Modo leitura: assine pra voltar a receber' : acesso?.fase === 'ativa' ? 'Assinatura em dia' : 'Valores, teste grátis e como funciona'}</span>
          </div>
          <span className="icon-btn" aria-hidden="true"><ChevronRight size={18} /></span>
        </Link>
      )}

      {/* o WhatsApp da MIMO (3.2) */}
      <LinkSuporte className="card aj-salao aj-link">
        <span className="aj-salao-logo"><MessageCircle size={22} /></span>
        <div className="aj-salao-quem">
          <strong>Falar com a MIMO</strong>
          <span className="muted">Dúvida, problema ou sugestão: a gente responde no WhatsApp</span>
        </div>
        <span className="icon-btn" aria-hidden="true"><ChevronRight size={18} /></span>
      </LinkSuporte>

      {/* 4.73: dois serviços da mesma cliente no mesmo horário */}
      {MESMO_HORARIO_LIGADO && salao && (MESMO_HORARIO_NO_DEMO || 'servicos_juntos_ok' in salao) && (
        <div className="card mh-chave" data-teste="mh-chave">
          <label className="switch"><input type="checkbox" checked={juntos} onChange={(e) => trocarJuntos(e.target.checked)} aria-label="Permitir dois serviços da mesma cliente no mesmo horário" /><span></span></label>
          <div>
            <strong>Dois serviços no mesmo horário</strong>
            <small>{juntos
              ? 'Ligado: se a mesma cliente marcar dois serviços que se cruzam, o app aceita quando são em partes diferentes do corpo (cabelo e pés, por exemplo). Dois de cabelo continuam sem cruzar. A cliente não recebe aviso nenhum sobre isso.'
              : 'Desligado: a mesma cliente nunca fica com dois horários que se cruzam. Ligue só se o seu salão atende, por exemplo, cabelo e pés ao mesmo tempo.'}</small>
          </div>
        </div>
      )}

      {/* o código do balcão, compacto */}
      <div className="card aj-codigo">
        <div className="aj-codigo-topo">
          <span className="aj-codigo-icone"><QrCode size={20} /></span>
          <div className="aj-codigo-texto">
            <strong>Código do balcão</strong>
            <span className="muted">A cliente entra na agenda da casa lendo o QR, abrindo o link ou digitando as letras.</span>
          </div>
          <span className="aj-codigo-letras">{cod ?? '——'}</span>
        </div>
        <div className="aj-codigo-acoes">
          <button type="button" className="btn btn-ghost btn-mini" onClick={copiarLink}>Copiar link</button>
          <button type="button" className={'btn btn-mini ' + (qr ? 'btn-ghost' : 'btn-primary')} onClick={() => setQr((v) => !v)}>{qr ? 'Fechar o QR' : 'QR e link'}</button>
        </div>
        {qr && (
          <div className="aj-codigo-qr">
            <CodigoQr codigo={cod} nome={salao?.name} link={linkSalao}
              mensagem={`Entra na agenda do ${salao?.name ?? 'salão'} pelo MIMO: ${linkSalao}\nOu digita o código ${cod} no app.`} />
            <p className="muted aj-codigo-dica">Imprima e deixe no balcão. Quem entra por aqui vê todas as profissionais da casa. Cada profissional tem o código dela em Meu link, e a cliente que entra por ele fica registrada como trazida por ela.</p>
          </div>
        )}
      </div>

      {/* o endereço próprio, studiomel.mimo.com.vc (2.80) */}
      <EnderecoProprio salao={salao} acesso={acesso} endereco={endereco} onMudou={(n) => { setEndereco(n); recarregarPerfil?.() }} />

      {AREAS.map((a) => (
        <section key={a.titulo} className="secao aj-secao">
          <h3 className="secao-titulo">{a.titulo}</h3>
          <div className="aj-grade">
            {a.cartoes.filter(Boolean).map((c) => (
              <Link key={c.to} to={c.to} className={'card aj-cartao aj-' + c.tom}>
                <span className="aj-cartao-icone"><c.Icon size={20} /></span>
                <strong>{c.titulo}</strong>
                <span className="aj-cartao-texto">{c.texto}</span>
                {c.situacao !== null && (
                  <span className={'aj-cartao-situacao' + (c.ok === true ? ' ok' : c.ok === false ? ' atencao' : '')}>
                    <i />{c.situacao ?? 'conferindo…'}
                  </span>
                )}
                <ChevronRight size={16} className="aj-cartao-seta" />
              </Link>
            ))}
          </div>
        </section>
      ))}

      <section className="secao aj-secao">
        <h3 className="secao-titulo">Pedidos de horário</h3>
        {/* 3.95.6: o mesmo bloco da tela Assistente do WhatsApp (uma regra só) */}
        {aceite ? <RegraDeAceite salaoId={salao.id} inicial={aceite} onMudou={setAceite} /> : <p className="muted">Carregando…</p>}
      </section>

      <section className="secao aj-secao">
        <h3 className="secao-titulo">Modo PDV</h3>
        <div className="card cl-ajuste avisos-celular">
          <div className="cliente-info">
            <span className="cliente-nome"><span className="nome-txt">Abrir no modo PDV pelo computador</span></span>
            <span className="muted cliente-meta">{desktop ? 'Ao entrar no painel por um computador, vai direto para o PDV do balcão. "Sair do PDV" traz o painel de volta.' : 'Você está no celular. Ligue aqui e, quando entrar pelo computador do salão, o painel abre direto no PDV.'}</span>
          </div>
          <label className="switch"><input type="checkbox" checked={pdv} onChange={(e) => ligarPdv(e.target.checked)} /><span></span></label>
        </div>
      </section>

      <section className="secao aj-secao aj-avisos" id="avisos">
        <h3 className="secao-titulo">App e avisos para você</h3>
        <LinhaInstalar para="salao" />
        <AvisosNoCelular />
        <AvisosPorEmail />
      </section>

      <p className="muted aj-rodape">Sua conta e a saída ficam no menu do avatar, lá em cima.</p>
    </AdminShell>
  )
}

// "seg a sex", "ter a sáb", "seg, qua e sex"
function faixa(dias) {
  if (!dias.length) return ''
  const seq = dias.every((d, i) => i === 0 || d === dias[i - 1] + 1)
  if (seq && dias.length > 2) return `${DIAS[dias[0]]} a ${DIAS[dias[dias.length - 1]]}`
  if (dias.length === 7) return 'todos os dias'
  const nomes = dias.map((d) => DIAS[d])
  return nomes.length > 1 ? nomes.slice(0, -1).join(', ') + ' e ' + nomes[nomes.length - 1] : nomes[0]
}
