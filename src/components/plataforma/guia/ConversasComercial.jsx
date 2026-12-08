// Comercial › Conversas (5.32; três caixas na 5.35): todas as conversas de WhatsApp do comercial num lugar só.
// "Abordagem" é o Copiloto (a equipe falando com os salões); "Chamaram o comercial" são as conversas da assistente
// comercial; "Criando a conta" são as do onboarding. Cada caixa mostra só as conversas, sem conexão nem configuração.
import { useState } from 'react'
import { Handshake, Briefcase, UserPlus } from 'lucide-react'
import CopilotoAbordagem from './CopilotoAbordagem'
import ComercialGuia from './ComercialGuia'
import OnboardingGuia from './OnboardingGuia'
import { useCopilotoAvisos } from './useCopilotoAvisos'
import { pegarRecado } from '../../../lib/guiaPontes'

const CHAVE = 'mimo-comercial-conversas'
const CAIXAS = [
  ['abordagem', 'Abordagem', Handshake, 'A equipe falando com os salões, com a ajuda do Copiloto.'],
  ['comercial', 'Chamaram o comercial', Briefcase, 'Salões que escreveram para o número comercial; a assistente atende.'],
  ['onboarding', 'Criando a conta', UserPlus, 'Quem chegou pelo WhatsApp para criar a conta.'],
]
const lerCaixa = () => { try { const v = localStorage.getItem(CHAVE); return CAIXAS.some(([id]) => id === v) ? v : 'abordagem' } catch { return 'abordagem' } }

export default function ConversasComercial({ g, periodo }) {
  const avisos = useCopilotoAvisos()
  // 5.39: quem vem de uma solicitação respondida chega com a conversa certa já aberta no Copiloto
  const [recado] = useState(() => pegarRecado('conversas'))
  const [caixa, setCaixaJa] = useState(() => (recado?.conversa || recado?.novo ? 'abordagem' : lerCaixa()))
  const setCaixa = (v) => { setCaixaJa(v); try { localStorage.setItem(CHAVE, v) } catch { /* sem armazenamento: só não lembra */ } }
  const atual = CAIXAS.find(([id]) => id === caixa)
  return (
    <div className="pc-config" data-teste="comercial-conversas">
      <div className="pc-config-topo">
        <div className="pa-seg" role="radiogroup" aria-label="Quais conversas">
          {CAIXAS.map(([id, rotulo, Icone]) => <button key={id} type="button" role="radio" aria-checked={caixa === id} className={caixa === id ? 'ativo' : ''} onClick={() => setCaixa(id)}><Icone size={14} /> {rotulo}</button>)}
        </div>
        <small>{atual[3]}</small>
      </div>
      {caixa === 'abordagem' && <CopilotoAbordagem pagina avisos={avisos} inicial={recado?.conversa ?? null} novaInicial={recado?.novo ?? null} dias={periodo ?? 30} onFechar={() => {}} />}
      {caixa === 'comercial' && <ComercialGuia g={g} modo="conversas" periodo={periodo} />}
      {caixa === 'onboarding' && <OnboardingGuia modo="conversas" periodo={periodo} />}
    </div>
  )
}
