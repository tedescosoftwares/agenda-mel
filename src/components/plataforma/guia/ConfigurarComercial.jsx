// Comercial › Configurar (5.34): as duas telas de configuração que ficavam soltas no Guia de salões (a assistente
// comercial e o onboarding pelo WhatsApp), agora dentro do Comercial. São as mesmas telas, sem nada tirado; as abas
// antigas continuam no Guia de salões até a equipe aprovar a troca.
import { useState } from 'react'
import { Briefcase, UserPlus } from 'lucide-react'
import ComercialGuia from './ComercialGuia'
import OnboardingGuia from './OnboardingGuia'

const CHAVE = 'mimo-comercial-configurar'
const PARTES = [
  ['assistente', 'Assistente comercial', Briefcase, 'Quem atende os salões que chamam o comercial: conversas, teste e regras.'],
  ['onboarding', 'Onboarding', UserPlus, 'O agente que cria a conta de quem chega pelo WhatsApp: quem entrou, teste e regras.'],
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
      {parte === 'assistente' ? <ComercialGuia g={g} /> : <OnboardingGuia />}
    </div>
  )
}
