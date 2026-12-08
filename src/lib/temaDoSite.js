// O tema do guia (5.46, migração 359): uma "skin" de época que a equipe liga e desliga na Plataforma.
// O site pergunta uma vez por visita qual tema está ligado (site_tema_publico) e guarda a resposta no navegador por
// 30 minutos, para o enfeite aparecer sem piscar na página seguinte. Com ?tema=natal no endereço dá para ver a
// prévia sem ligar para ninguém; ?tema=nenhum mostra a página sem tema. Qualquer falha = sem tema.
import { useEffect, useState } from 'react'
import { supabase } from './supabase'

const CHAVE = 'mimo-tema-do-site'
const VALE = 30 * 60 * 1000
export const TEMAS = ['natal']

function daUrl() {
  try { const t = new URLSearchParams(window.location.search).get('tema'); return t === 'nenhum' ? '' : TEMAS.includes(t) ? t : null } catch { return null }
}
function guardado() {
  try { const g = JSON.parse(localStorage.getItem(CHAVE) || 'null'); return g && Date.now() - g.em < VALE ? { tema: TEMAS.includes(g.tema) ? g.tema : '' } : null } catch { return null }
}
let promessa = null
export function esquecerTema() { promessa = null; try { localStorage.removeItem(CHAVE) } catch { /* sem armazenamento */ } }
function perguntar() {
  if (!promessa) {
    promessa = supabase.rpc('site_tema_publico')
      .then(({ data, error }) => { const tema = !error && TEMAS.includes(data?.tema) ? data.tema : ''; try { localStorage.setItem(CHAVE, JSON.stringify({ tema, em: Date.now() })) } catch { /* sem armazenamento */ } return tema })
      .catch(() => '')
  }
  return promessa
}

// devolve 'natal' ou '' (sem tema)
export function useTemaDoSite() {
  const forcado = daUrl()
  const [tema, setTema] = useState(() => forcado ?? guardado()?.tema ?? '')
  useEffect(() => {
    if (forcado !== null) return
    let vivo = true
    if (!guardado()) perguntar().then((t) => { if (vivo) setTema(t) })
    return () => { vivo = false }
  }, [forcado])
  return forcado ?? tema
}
