import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Bot, CalendarCheck, BellRing, MessageCircle, PlugZap, CheckCheck } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { chamar } from '../lib/pagamento'

// 5.6: o WhatsApp do salão é o maior diferencial da MIMO, e o Início passa a dizer isso enquanto ele não está no ar.
// Três situações, da mais grave para a mais leve:
//   sem número     o salão nunca conectou o WhatsApp: o cartão grande, que explica o que ele ganha
//   desconectado   o número caiu (a Evolution não responde "open"): reconectar
//   desligada      o número está conectado, mas a assistente está desligada
//   ok             5.6.1: tudo no ar: uma linha calma lembrando que o WhatsApp está conectado e a assistente atendendo
export default function ConviteWhatsapp({ salaoId }) {
  const [estado, setEstado] = useState(null)   // 'sem' | 'caiu' | 'desligada' | 'ok' | null
  const [numero, setNumero] = useState('')

  useEffect(() => {
    if (!salaoId) return
    let vivo = true
    ;(async () => {
      try {
        const { data, error } = await supabase.rpc('assistente_do_salao', { salao: salaoId })
        if (!vivo || error || !data) return
        if (!data.canal?.numero_proprio) { setEstado('sem'); return }
        setNumero(data.canal?.numero ?? '')
        let conferido = null
        try { const e = await chamar('assistente', { acao: 'estado', salao: salaoId }); conferido = e?.estado ?? null } catch { /* sem conferir */ }
        if (!vivo) return
        setEstado(conferido && conferido !== 'open' ? 'caiu' : data.ligada ? 'ok' : 'desligada')
      } catch { /* sem o cartão */ }
    })()
    return () => { vivo = false }
  }, [salaoId])

  if (!estado) return null

  if (estado === 'sem') return (
    <section className="cw cw-grande" data-teste="convite-whatsapp" aria-label="Conecte o WhatsApp do salão">
      <span className="cw-selo"><MessageCircle size={14} aria-hidden="true" /> O maior diferencial da MIMO</span>
      <h2>Conecte o WhatsApp do salão</h2>
      <p className="cw-texto">Sem ele, a MIMO é só uma agenda. Com ele, o seu WhatsApp passa a atender e marcar sozinho, a qualquer hora.</p>
      <ul className="cw-lista">
        <li><span><Bot size={18} /></span><div><strong>Responde na hora</strong><small>A assistente conversa com a cliente pelo número do salão: serviços, preços, horários livres.</small></div></li>
        <li><span><CalendarCheck size={18} /></span><div><strong>Marca, remarca e cancela</strong><small>A cliente resolve na conversa e o horário cai direto na sua agenda.</small></div></li>
        <li><span><BellRing size={18} /></span><div><strong>Confirma e lembra</strong><small>Confirmação e lembrete saem do número do salão, e a resposta dela já vale na agenda.</small></div></li>
      </ul>
      <Link to="/admin/whatsapp" className="btn btn-primary btn-block cw-botao">Conectar o WhatsApp agora <ArrowRight size={16} /></Link>
      <small className="cw-nota">Leva uns 2 minutos. Você continua vendo e respondendo tudo pelo celular.</small>
    </section>
  )

  if (estado === 'ok') return (
    <Link to="/admin/whatsapp" className="cw cw-linha cw-ok" data-teste="convite-whatsapp">
      <span className="cw-linha-icone"><CheckCheck size={20} /></span>
      <span className="cw-linha-txt">
        <strong>WhatsApp do salão conectado</strong>
        <small>{numero ? `${numero} · a` : 'A'} assistente está atendendo as clientes. Mantenha o celular do salão com internet para ele não desconectar.</small>
      </span>
      <span className="cw-linha-acao">Ver <ArrowRight size={14} /></span>
    </Link>
  )

  const caiu = estado === 'caiu'
  return (
    <Link to="/admin/whatsapp" className={'cw cw-linha' + (caiu ? ' cw-alerta' : '')} data-teste="convite-whatsapp">
      <span className="cw-linha-icone">{caiu ? <PlugZap size={20} /> : <Bot size={20} />}</span>
      <span className="cw-linha-txt">
        <strong>{caiu ? 'O WhatsApp do salão desconectou' : 'A assistente está desligada'}</strong>
        <small>{caiu
          ? `${numero || 'O número'} parou de responder: as clientes ficam sem resposta, sem confirmação e sem lembrete até você reconectar.`
          : 'O WhatsApp está conectado, mas ninguém está respondendo as clientes por ele. Ligue a assistente para ela atender e marcar.'}</small>
      </span>
      <span className="cw-linha-acao">{caiu ? 'Reconectar' : 'Ligar'} <ArrowRight size={14} /></span>
    </Link>
  )
}
