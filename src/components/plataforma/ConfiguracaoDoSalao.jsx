import { Check, Minus, Store, CalendarClock, Scissors, Users, UserCheck, WalletCards, MessageCircle, Compass } from 'lucide-react'
import { useState } from 'react'
import { resumoDias } from '../../lib/equipe'
import { supabase, isDemo } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { SO_SALAO_MARCA_LIGADO } from '../../lib/soSalaoMarca'
import { etapaDe } from './EquipeDoSalao'
import '../../plataforma-salao.css'

// 5.119 (migração 426): o que o salão já configurou, num quadro só. A ficha cadastral diz quem ele é; aqui é o
// que ele marcou no painel: página, horário, serviços, equipe, como aceita pedidos, regras da cliente, pagamento
// e a assistente. Cada linha diz se está feito (verde) ou ainda no padrão/em branco (cinza). Só leitura.
const ACEITE = { automatico: 'entram confirmados', casa: 'a casa confirma', profissional: 'cada profissional confirma' }
const CLIENTE_NOVA = { igual: 'igual às outras', casa_confirma: 'a casa confirma o primeiro horário', so_equipe: 'só a equipe marca o primeiro horário' }
const POLITICA = { flexivel: 'flexível', moderada: 'moderada', rigorosa: 'rigorosa' }
const QUANDO = { sempre: 'o tempo todo', fora: 'fora do horário do salão', nunca: 'desligada' }
const reais = (c) => (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const antecedencia = (m) => (!m ? 'sem antecedência mínima' : m % 1440 === 0 ? `${m / 1440} ${m === 1440 ? 'dia' : 'dias'} antes` : m % 60 === 0 ? `${m / 60} h antes` : `${m} min antes`)

function Item({ ok, rotulo, children }) {
  return (
    <li className={ok == null ? '' : ok ? 'ok' : 'falta'}>
      <i aria-hidden="true">{ok == null ? null : ok ? <Check size={12} strokeWidth={3} /> : <Minus size={12} strokeWidth={3} />}</i>
      <span><b>{rotulo}</b>{children}</span>
    </li>
  )
}
function Bloco({ Icon, titulo, children }) {
  return <section className="psc-bloco"><h4><span><Icon size={16} /></span>{titulo}</h4><ul className="pse-fatos">{children}</ul></section>
}

export default function ConfiguracaoDoSalao({ s, d, apps }) {
  const pf = d.preferencias
  // 5.125.0 (432): só o salão marca. A Plataforma vê e também liga/desliga (a dona pediu pelo WhatsApp, por exemplo)
  const { confirmar } = useDialogo()
  const [soSalao, setSoSalao] = useState(typeof s.so_salao_marca === 'boolean' ? s.so_salao_marca : null)
  const [erroQuem, setErroQuem] = useState('')
  async function mudarQuemMarca() {
    const ligar = !soSalao
    const ok = await confirmar(ligar
      ? { titulo: `As clientes de ${s.name} vão parar de agendar sozinhas`, texto: 'Com esta opção ligada, NENHUMA cliente consegue marcar horário: nem pelo link do salão, nem pelo app, nem pela assistente do WhatsApp. Só a dona e a equipe marcam, pelo painel.', ok: 'Ligar: só o salão marca', perigo: true }
      : { titulo: 'Voltar a deixar as clientes agendarem?', texto: 'O botão de agendar volta para o link do salão e para o app, e a assistente volta a marcar.', ok: 'Deixar as clientes agendarem' })
    if (!ok) return
    setErroQuem('')
    const { data, error } = await supabase.rpc('salao_quem_marca', { salao: s.id, so_salao: ligar })
    if (error) { setErroQuem(error.message); return }
    setSoSalao(data?.so_salao_marca === true)
  }
  if (!pf) return <p className="muted pse-nota">Para ver o que o salão já configurou, o banco precisa da atualização 426 (opção B do .bat).</p>
  const equipe = (d.equipe ?? []).filter((p) => !p.excluida_em && p.situacao !== 'inativa')
  const tem = (p) => { const x = apps?.equipe?.[p.id]; return Array.isArray(x) && x.length > 0 }
  const etapas = equipe.map((p) => etapaDe(p, tem(p)).k)
  const quantas = (...ks) => etapas.filter((k) => ks.includes(k)).length
  const fotos = Array.isArray(s.fotos) ? s.fotos.length : 0
  const dias = pf.dias ?? []
  const horas = [...new Set(dias.map((x) => `${x.inicio}–${x.fim}`))]
  const sinal = s.pagamento_modo && s.pagamento_modo !== 'nao'
  const a = pf.assistente
  const autonoma = s.tipo === 'autonoma'
  return (
    <div className="psc" data-teste="plat-configuracao">
      <Bloco Icon={Store} titulo="Página do salão">
        <Item ok={Boolean(s.logo_url)} rotulo="Logo">{s.logo_url ? 'tem' : 'sem logo'}</Item>
        <Item ok={fotos > 0} rotulo="Fotos de capa">{fotos > 0 ? `${fotos} ${fotos === 1 ? 'foto' : 'fotos'}` : 'nenhuma (usa a capa com o nome)'}</Item>
        <Item ok={Boolean(String(s.descricao ?? '').trim())} rotulo="Apresentação">{String(s.descricao ?? '').trim() ? 'escrita' : 'em branco'}</Item>
        {!autonoma && <Item ok={Boolean(s.subdominio)} rotulo="Endereço próprio">{s.subdominio ? `${s.subdominio}.mimo.com.vc` : 'não escolhido'}</Item>}
        <Item ok={Boolean(s.lat && s.lng)} rotulo="Local no mapa">{s.lat && s.lng ? (s.pino_ajustado_em ? 'marcado e conferido' : 'marcado pelo endereço') : 'sem ponto no mapa'}</Item>
        <Item ok={Boolean(s.aberto_no_guia)} rotulo="No guia de salões">{s.aberto_no_guia ? 'aparece' : 'não aparece'}</Item>
      </Bloco>

      <Bloco Icon={CalendarClock} titulo="Funcionamento">
        <Item ok={dias.length > 0} rotulo="Dias abertos">{dias.length ? resumoDias(dias.map((x) => ({ weekday: x.weekday, open: true }))) : 'nenhum dia marcado'}</Item>
        {dias.length > 0 && <Item rotulo="Horário">{horas.length === 1 ? horas[0] : `varia por dia (${horas.slice(0, 3).join(', ')}${horas.length > 3 ? '…' : ''})`}</Item>}
        {soSalao !== null && <Item ok={soSalao ? false : null} rotulo="Quem marca">{soSalao ? 'só o salão (as clientes NÃO agendam sozinhas)' : 'as clientes e o salão'}{(SO_SALAO_MARCA_LIGADO || isDemo) && <> · <button type="button" className="psc-mudar" onClick={mudarQuemMarca} data-teste="plat-quem-marca">{soSalao ? 'deixar as clientes agendarem' : 'ligar "só o salão marca"'}</button></>}{erroQuem && <small className="psc-erro"> {erroQuem}</small>}</Item>}
        {'politica_agendamento' in s && <Item ok={Boolean(String(s.politica_agendamento ?? '').trim())} rotulo="Política de agendamento">{String(s.politica_agendamento ?? '').trim() ? 'escrita (vai junto com a confirmação)' : 'em branco'}</Item>}
        <Item rotulo="Marcar com">{antecedencia(Number(s.antecedencia_min_minutos ?? 0))}</Item>
        <Item rotulo="Remarcar pelo app">{s.permite_remarcar === false ? 'não deixa' : 'deixa'}</Item>
      </Bloco>

      <Bloco Icon={Scissors} titulo="Serviços">
        <Item ok={Number(pf.servicos) > 0} rotulo="Serviços ativos">{Number(pf.servicos) > 0 ? String(pf.servicos) : 'nenhum cadastrado'}</Item>
        {Number(pf.servicos) > 0 && <Item ok={Number(pf.servicos_sem_profissional) === 0} rotulo="Sem profissional">{Number(pf.servicos_sem_profissional) === 0 ? 'nenhum: todos têm quem faça' : `${pf.servicos_sem_profissional} (não aparecem para a cliente)`}</Item>}
        <Item rotulo="Categorias escolhidas">{Array.isArray(s.categorias_escolhidas) && s.categorias_escolhidas.length ? String(s.categorias_escolhidas.length) : 'nenhuma'}</Item>
        {'servicos_juntos_ok' in s && <Item rotulo="Dois serviços no mesmo horário">{s.servicos_juntos_ok ? 'deixa' : 'não deixa'}</Item>}
      </Bloco>

      <Bloco Icon={Users} titulo="Equipe">
        <Item ok={equipe.length > 0} rotulo="Na agenda">{equipe.length ? `${equipe.length}${s.equipe_prevista ? ` (no cadastro ela previu ${s.equipe_prevista})` : ''}` : 'ninguém ainda'}</Item>
        <Item ok={quantas('app', 'entrou') > 0} rotulo="Já entraram">{quantas('app', 'entrou')}{quantas('app') ? ` (${quantas('app')} com o app)` : ''}</Item>
        <Item ok={quantas('convidada') === 0} rotulo="Convite sem resposta">{quantas('convidada')}</Item>
        <Item ok={quantas('configurada', 'rascunho') === 0} rotulo="Sem convite">{quantas('configurada', 'rascunho')}</Item>
        {quantas('semapp') > 0 && <Item rotulo="Sem app, por escolha do salão">{quantas('semapp')}</Item>}
        <Item rotulo="A dona atende">{s.dona_atende ? 'sim' : 'não'}</Item>
      </Bloco>

      <Bloco Icon={UserCheck} titulo="Pedidos e regras da cliente">
        <Item rotulo="Pedidos de horário">{ACEITE[s.aceite_modo] ?? s.aceite_modo ?? 'padrão'}{s.aceite_modo && s.aceite_modo !== 'automatico' ? ` em até ${s.minutos_para_aceitar ?? 120} min; sem resposta, ${s.ao_expirar === 'cancela' ? 'cancela' : 'confirma'}` : ''}</Item>
        <Item rotulo="Cliente nova">{CLIENTE_NOVA[s.cliente_nova ?? 'igual'] ?? s.cliente_nova}</Item>
        <Item rotulo="Horários futuros por cliente">{s.limite_futuros ? `até ${s.limite_futuros}` : 'sem limite'}</Item>
        <Item rotulo="Faltas antes de travar">{s.limite_faltas ? String(s.limite_faltas) : 'sem limite'}</Item>
        {'casa_avisa_profissional' in s && <Item rotulo="Avisar a profissional do pedido">{s.casa_avisa_profissional ? 'sim' : 'não'}</Item>}
      </Bloco>

      <Bloco Icon={WalletCards} titulo="Pagamento pelo app">
        <Item ok={Boolean(sinal)} rotulo="Cobrança ao marcar">{sinal ? (s.pagamento_modo === 'obrigatorio' ? 'obrigatória' : 'a cliente escolhe') : 'desligada'}</Item>
        {sinal && <Item rotulo="Quanto">{s.sinal_modo === 'fixo' && Number(s.sinal_fixo_cents) > 0 ? `sinal fixo de ${reais(s.sinal_fixo_cents)}` : Number(s.sinal_pct) >= 100 ? 'o serviço inteiro' : `sinal de ${s.sinal_pct ?? 0}%`}</Item>}
        {sinal && <Item rotulo="Política de cancelamento">{POLITICA[s.politica_cancelamento] ?? s.politica_cancelamento ?? 'padrão'}</Item>}
      </Bloco>

      <Bloco Icon={MessageCircle} titulo="Assistente do WhatsApp">
        <Item ok={Boolean(a) && a.quando !== 'nunca'} rotulo="Atendimento">{a ? (QUANDO[a.quando] ?? a.quando ?? 'configurada') : 'nunca configurada'}</Item>
        {a && <Item rotulo="Nome">{a.nome || 'sem nome'}</Item>}
        {a && <Item rotulo="Pode">{[a.pode_marcar && 'marcar', a.pode_remarcar && 'remarcar', a.pode_cancelar && 'cancelar'].filter(Boolean).join(', ') || 'só responder'}</Item>}
      </Bloco>

      <Bloco Icon={Compass} titulo="Primeiros passos">
        <Item ok={Boolean(s.onboarding_concluido_em)} rotulo="Cadastro inicial">{s.onboarding_concluido_em ? 'concluído' : `parou no passo ${s.onboarding_passo ?? 1}`}</Item>
        <Item ok={Boolean(s.ativado_em)} rotulo="Ativação">{s.ativado_em ? 'ativado' : 'ainda não ativou'}</Item>
        <Item rotulo="Plano">{{ autonoma: 'Autônoma', pro: 'Pro', promais: 'Pro+' }[s.plano] ?? s.plano ?? 'sem plano'}</Item>
      </Bloco>
    </div>
  )
}
