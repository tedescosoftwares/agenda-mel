import { MessageCircle } from 'lucide-react'
import { linkWhatsApp } from '../lib/meuSalao'
import '../so-salao-marca.css'

// 5.125.0 (432): o aviso para a cliente quando ela chega numa tela de agendar de um salão em que só a equipe marca.
//   quem     a resposta de quem_marca: { nome, whatsapp }
//   servico  o nome do serviço que ela estava vendo (entra na mensagem do WhatsApp)
export default function SoSalaoMarca({ quem, servico = null }) {
  const zap = linkWhatsApp(quem?.whatsapp, `Oi! Quero agendar${servico ? ': ' + servico : ' um horário'}.`)
  return (
    <div className="card ssm" data-teste="so-salao-marca">
      <span className="ssm-ico"><MessageCircle size={24} /></span>
      <h3>Aqui o horário é combinado com o salão</h3>
      <p>{quem?.nome ? `${quem.nome} marca` : 'O salão marca'} os horários direto com você. Chame no WhatsApp para agendar{servico ? ` ${servico}` : ''}; depois o horário aparece aqui no app, com o lembrete.</p>
      {zap ? <a className="btn btn-primary btn-block" href={zap} target="_blank" rel="noreferrer" data-teste="ssm-zap"><MessageCircle size={18} /> Chamar no WhatsApp</a>
        : <p className="muted ssm-sem">Fale com o salão pelo contato que você já tem.</p>}
    </div>
  )
}
