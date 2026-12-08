// Comercial › Configurar (5.34, enxuto na 5.35): só o que é configuração. Para cada assistente, testar a conversa e
// mudar as regras. As conversas ficam na aba Conversas e a conexão dos chips na aba Números.
import { useState } from 'react'
import { Briefcase, UserPlus, Sparkles } from 'lucide-react'
import ComercialGuia from './ComercialGuia'
import OnboardingGuia from './OnboardingGuia'
import WhatsAppGuia from './WhatsAppGuia'

const CHAVE = 'mimo-comercial-configurar'
const PARTES = [
  ['assistente', 'Assistente comercial', Briefcase, 'Quem atende os salões que chamam o comercial.'],
  ['onboarding', 'Onboarding', UserPlus, 'O agente que cria a conta de quem chega pelo WhatsApp.'],
  ['mel', 'Mel do guia', Sparkles, 'Quem atende as clientes do guia e repassa os pedidos aos salões: regras, teste, disparo e quem não recebe mensagem.'],
]
const lerParte = () => { try { const v = localStorage.getItem(CHAVE); return PARTES.some(([id]) => id === v) ? v : 'assistente' } catch { return 'assistente' } }

export default function ConfigurarComercial({ g }) {
  const [parte, setParteJa] = useState(lerParte)
  const setParte = (v) => { setParteJa(v); try { localStorage.setItem(CHAVE, v) } catch { /* sem armazenamento: só não lembra */ } }
  const atual = PARTES.find(([id]) => id === parte)
  return (
    <div className="pc-config" data-teste="comercial-configurar">
      <div className="pc-config-topo">
        <div className="pa-seg" role="radiogroup" aria-label="O que configurar">
          {PARTES.map(([id, rotulo, Icone]) => <button key={id} type="button" role="radio" aria-checked={parte === id} className={parte === id ? 'ativo' : ''} onClick={() => setParte(id)}><Icone size={14} /> {rotulo}</button>)}
        </div>
        <small>{atual[3]}</small>
      </div>
      {parte === 'assistente' && <ComercialGuia g={g} modo="config" />}
      {parte === 'onboarding' && <OnboardingGuia modo="config" />}
      {parte === 'mel' && <WhatsAppGuia g={g} modo="config" />}
    </div>
  )
}
