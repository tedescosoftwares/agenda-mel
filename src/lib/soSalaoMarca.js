import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// 5.125.0 (migração 432): "só o salão marca". Com a opção ligada no salão, a cliente não agenda sozinha por nenhum
// caminho; quem barra de verdade é o banco (gatilho limites_da_cliente, erro MI003). Aqui é a tela.
// Aprovado em 5.125.0: a opção aparece no painel (Ajustes) e na ficha do salão, na Plataforma. No banco nasce desligada.
export const SO_SALAO_MARCA_LIGADO = true

export const TEXTO_SO_SALAO = 'Neste salão os horários são marcados pela equipe. Fale com o salão para agendar.'

// Pergunta ao banco se neste salão só a equipe marca: pelo salão ou pela profissional. null = ainda não sabe (ou o
// banco ainda não tem a 432): a tela segue como sempre foi.
export function useQuemMarca({ salao = null, prof = null } = {}) {
  const [r, setR] = useState(null)
  useEffect(() => {
    if (!salao && !prof) { setR(null); return }
    let vivo = true
    supabase.rpc('quem_marca', { salao, profissional: prof }).then(({ data, error }) => { if (vivo) setR(error ? null : data ?? null) }, () => { if (vivo) setR(null) })
    return () => { vivo = false }
  }, [salao, prof])
  return r
}
