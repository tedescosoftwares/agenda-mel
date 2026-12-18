// 5.82: as novidades que a equipe MIMO anuncia para os salões. Um lugar só para o que a Plataforma (quem escreve) e o
// painel do salão (quem lê) precisam combinar: os ícones, os destinos do botão e como o texto vira parágrafos e itens.
import { Sparkles, CalendarDays, MessageCircle, Users, Scissors, QrCode, Megaphone, BarChart3, Settings2, Heart, Clock, Gift, RefreshCw } from 'lucide-react'

export const ICONES = [
  ['brilho', 'Novidade', Sparkles], ['agenda', 'Agenda', CalendarDays], ['whatsapp', 'WhatsApp', MessageCircle], ['clientes', 'Clientes', Users],
  ['servicos', 'Serviços', Scissors], ['retorno', 'Retornos', RefreshCw], ['link', 'Link e QR', QrCode], ['marketing', 'Marketing', Megaphone], ['numeros', 'Relatórios', BarChart3],
  ['horarios', 'Horários', Clock], ['ajustes', 'Configurações', Settings2], ['coracao', 'Recado da MIMO', Heart], ['presente', 'Presente', Gift],
]
export const iconeDe = (chave) => (ICONES.find(([k]) => k === chave) ?? ICONES[0])[2]

// para onde o botão da novidade leva (só telas que existem no painel do salão)
export const DESTINOS = [
  ['', 'Sem botão (só o "Entendi")'],
  ['/admin/agenda', 'Agenda'], ['/admin/whatsapp', 'WhatsApp e assistente'], ['/admin/clientes', 'Clientes'], ['/admin/retornos', 'Retornos'], ['/admin/servicos', 'Serviços'],
  ['/admin/equipe', 'Profissionais'], ['/admin/link', 'Link e QR'], ['/admin/salao', 'Página do salão'], ['/admin/promocoes', 'Marketing'],
  ['/admin/numeros', 'Relatórios'], ['/admin/horarios', 'Horários'], ['/admin/ajustes', 'Configurações'], ['/admin/assinatura', 'Plano e assinatura'], ['/admin/sinal', 'Pix pelo app'], ['/admin/guia', 'Ajuda'],
]
export const destinoValido = (d) => DESTINOS.some(([rota]) => rota && rota === d)

export const PUBLICOS = [['donas', 'Donas e administração'], ['salao', 'Todo o salão (inclui recepção)']]

// o texto é simples de propósito: linha em branco separa parágrafos; linha que começa com "-" vira item de lista
export function blocosDoTexto(texto) {
  const blocos = []
  for (const linha of String(texto ?? '').split('\n').map((l) => l.trim())) {
    if (!linha) continue
    if (/^[-•]\s+/.test(linha)) {
      const item = linha.replace(/^[-•]\s+/, '')
      const u = blocos[blocos.length - 1]
      if (u?.tipo === 'lista') u.itens.push(item)
      else blocos.push({ tipo: 'lista', itens: [item] })
    } else blocos.push({ tipo: 'p', texto: linha })
  }
  return blocos
}

// 5.116 (424): o texto foi de 600 para 1.200 letras (a janela rola quando o texto é comprido)
export const LIMITES = { titulo: 70, texto: 1200, botao: 28 }
