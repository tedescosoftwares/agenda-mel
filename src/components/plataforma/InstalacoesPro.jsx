import { useEffect, useState } from 'react'
import { supabase, isDemo } from '../../lib/supabase'
import { Pilula } from './Pecas'

export function useInstalacoesPro() {
  const [estado, setEstado] = useState({ dados: null, erro: false })
  useEffect(() => {
    // demo: a dona e a primeira profissional com o app identificado, para as telas da Plataforma terem os dois casos
    if (isDemo) { setEstado({ dados: { s1: { dona: ['android'], instaladas: 1, total: 5, equipe: { pr1: ['ios'], pr2: [], pr3: [], pr4: null, pr5: null } } }, erro: false }); return }
    let ativo = true
    async function carregar() {
      try {
        const { data, error } = await supabase.rpc('plataforma_instalacoes_pro')
        if (ativo) setEstado({ dados: error ? null : data, erro: Boolean(error || !data) })
      } catch { if (ativo) setEstado({ dados: null, erro: true }) }
    }
    carregar()
    return () => { ativo = false }
  }, [])
  return estado
}

const nomes = { ios: 'iPhone/iPad', android: 'Android', computador: 'Computador' }
export function IndicadorInstalacao({ sistemas, erro }) {
  if (erro) return <span className="muted">Indisponível</span>
  if (sistemas === undefined) return <span className="muted">—</span>
  if (sistemas === null) return <Pilula tom="cinza">Sem conta</Pilula>
  if (!sistemas.length) return <Pilula tom="cinza">Não identificada</Pilula>
  return <span title="Instalação identificada em algum momento; não comprova que ainda está instalada"><Pilula tom="menta">Instalação identificada</Pilula> <small className="muted">{sistemas.map(s => nomes[s] || s).join(', ')}</small></span>
}
