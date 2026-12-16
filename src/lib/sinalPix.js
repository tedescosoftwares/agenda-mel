import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// 5.97.0 (migração 402): o Sinal por Pix está em teste. O item de menu só existe para o salão que a Plataforma
// liberou (e para quem administra esse salão). Sem a migração a chamada falha e ninguém vê nada.
const visto = new Map()   // salão → true | false (vale enquanto a página estiver aberta)

export function useSinalLiberado(salaoId) {
  const [ok, setOk] = useState(() => (salaoId ? visto.get(salaoId) === true : false))
  useEffect(() => {
    if (!salaoId) { setOk(false); return }
    if (visto.has(salaoId)) { setOk(visto.get(salaoId)); return }
    let vivo = true
    supabase.rpc('sinal_liberado', { salao: salaoId }).then(({ data, error }) => {
      const v = !error && data === true
      visto.set(salaoId, v)
      if (vivo) setOk(v)
    }, () => { if (vivo) setOk(false) })
    return () => { vivo = false }
  }, [salaoId])
  return ok
}
