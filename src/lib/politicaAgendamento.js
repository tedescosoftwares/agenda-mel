import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// 5.126.0 (migração 433): a política de agendamento do salão. Um texto livre (atraso, remarcação, o que levar...) que
// vai junto com a confirmação de cada horário no WhatsApp e aparece no app antes de a cliente confirmar o pedido.
// Em aprovação: com a chave abaixo desligada, o editor não aparece no painel (e sem texto, nada muda para ninguém).
export const POLITICA_AGENDAMENTO_LIGADA = false
export const LIMITE_POLITICA = 600

// frases prontas para quem não sabe por onde começar: tocar acrescenta ao texto
export const SUGESTOES_DE_POLITICA = [
  ['Atraso', 'Tolerância de 10 minutos de atraso. Depois disso, o horário pode precisar ser remarcado.'],
  ['Remarcação', 'Para remarcar ou cancelar, avise com pelo menos 24 horas de antecedência.'],
  ['Falta', 'Faltas sem aviso podem exigir um sinal para o próximo agendamento.'],
  ['Acompanhantes', 'Por conta do espaço, venha sem acompanhantes, se possível.'],
]

// o texto do salão; null enquanto carrega, quando não há ou quando o banco ainda não tem a 433
export function usePoliticaDoSalao(salaoId) {
  const [texto, setTexto] = useState(null)
  useEffect(() => {
    if (!salaoId) { setTexto(null); return }
    let vivo = true
    supabase.rpc('politica_do_salao', { salao: salaoId }).then(({ data, error }) => { if (vivo) setTexto(error ? null : (typeof data === 'string' && data.trim() ? data : null)) }, () => { if (vivo) setTexto(null) })
    return () => { vivo = false }
  }, [salaoId])
  return texto
}
