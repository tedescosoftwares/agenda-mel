// Comercial › Configurar (5.34, enxuto na 5.35): só o que é configuração. Para cada assistente, testar a conversa e
// mudar as regras. As conversas ficam na aba Conversas e a conexão dos chips na aba Números.
import { useState } from 'react'
import '../../../guia-conversas.css'
import { Briefcase, UserPlus, Sparkles, GraduationCap } from 'lucide-react'
import ComercialGuia from './ComercialGuia'
import OnboardingGuia from './OnboardingGuia'
import WhatsAppGuia from './WhatsAppGuia'
import TreinamentoCopiloto from './TreinamentoCopiloto'
import { ORIGENS_ANTIGAS } from '../../../lib/caixaComercial'

const CHAVE = 'mimo-comercial-configurar'
// 5.60: a assistente comercial antiga (Lia) e o cadastro antigo pelo WhatsApp saíram da tela (o código e os dados
// continuam; voltam com ORIGENS_ANTIGAS = true). Ficam o Copiloto, que é quem a equipe usa, e a Mel do guia.
const PARTES = [
  ['copiloto', 'Copiloto', GraduationCap, 'O que a IA do Copiloto sabe e como ela conduz: a Academia, a base de conhecimento e o simulador de conversas.'],
  ['mel', 'Mel do guia', Sparkles, 'Quem atende as clientes do guia e repassa os pedidos aos salões: regras, teste, disparo e quem não recebe mensagem.'],
  ...(ORIGENS_ANTIGAS ? [
    ['assistente', 'Assistente comercial', Briefcase, 'Quem atende os salões que chamam o comercial.'],
    ['onboarding', 'Onboarding', UserPlus, 'O agente que cria a conta de quem chega pelo WhatsApp.'],
  ] : []),
]
const lerParte = () => { try { const v = localStorage.getItem(CHAVE); return PARTES.some(([id]) => id === v) ? v : 'copiloto' } catch { return 'copiloto' } }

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
      {parte === 'copiloto' && <div className="pa-copiloto cx-treino" data-teste="configurar-copiloto"><TreinamentoCopiloto onFechar={() => {}} /></div>}
      {parte === 'assistente' && <ComercialGuia g={g} modo="config" />}
      {parte === 'onboarding' && <OnboardingGuia modo="config" />}
      {parte === 'mel' && <WhatsAppGuia g={g} modo="config" />}
    </div>
  )
}
