import { TELEFONE_LD } from '../lib/contato.js'
// O SEO da home, num lugar só: a Landing usa no navegador e o build usa
// para gerar o HTML estático de "/" (dist/_home.html). Sem tela aqui.
export const SITE = 'https://mimo.com.vc'
export const TITULO = 'MIMO | Sistema para Salão de Beleza e Agenda Online'
export const DESCRICAO = 'Organize agenda, clientes, equipe, WhatsApp, retorno e pagamentos com a MIMO. Sistema para salão de beleza, estúdio e clínica de estética. 7 dias grátis, sem cartão.'

export const FAQ = [
  ['A MIMO serve para salão com várias profissionais?', 'Sim. O salão cadastra as profissionais, define serviços, horários e agendas individuais, e enxerga tudo numa tela só. Cada profissional tem o app dela para ver os próprios horários.'],
  ['Quanto custa?', 'MIMO Pro: R$ 49,90 por mês com até 3 profissionais, e R$ 9,90 por cada uma a mais, até 10. MIMO Pro+: R$ 149,90 por mês com 11 inclusas. Você testa 7 dias grátis, sem cartão.'],
  ['Quem configura a agenda da profissional que trabalha no salão?', 'O próprio salão. Ele define vínculo, serviços, horários e permissões. A profissional entra pelo link da equipe e já encontra tudo pronto.'],
  ['A cliente precisa procurar meu salão num marketplace?', 'Não. A cliente chega pelo seu QR, código, link ou convite, e passa a ver só a agenda de quem a chamou. O guia de salões é uma porta a mais: quem acha você por lá marca na sua página.'],
  ['A assistente de WhatsApp responde sozinha?', 'Responde, no número do próprio salão. Ela consulta a agenda e pode marcar, remarcar e cancelar. Você escolhe o que ela faz sozinha e quando ela entra: sempre, só fora do horário ou quando a equipe demora a responder.'],
  ['Dá para cobrar sinal no agendamento?', 'Ainda não. O sinal por Pix está sendo preparado e chega em breve; hoje o pagamento fecha na comanda, no atendimento.'],
  ['Precisa baixar aplicativo na loja?', 'Não. A MIMO funciona pelo navegador e pode ser adicionada à tela inicial do celular, com aviso e tudo, como um aplicativo instalado.'],
]

export const JSON_LD = {
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'Organization', '@id': `${SITE}/#organization`, name: 'MIMO', url: `${SITE}/`, logo: `${SITE}/mimo-logo.svg`, description: 'Plataforma de agenda, operação e relacionamento para negócios de beleza.', contactPoint: [{ '@type': 'ContactPoint', telephone: TELEFONE_LD, contactType: 'customer service', availableLanguage: 'pt-BR' }] },
    { '@type': 'WebSite', '@id': `${SITE}/#website`, url: `${SITE}/`, name: 'MIMO', publisher: { '@id': `${SITE}/#organization` }, inLanguage: 'pt-BR' },
    {
      '@type': 'SoftwareApplication', '@id': `${SITE}/#software`, name: 'MIMO', url: `${SITE}/`,
      applicationCategory: 'BusinessApplication', operatingSystem: 'Web, iOS, Android', inLanguage: 'pt-BR', description: DESCRICAO,
      offers: [
        { '@type': 'Offer', name: 'MIMO Pro', price: '49.90', priceCurrency: 'BRL', description: 'Salão com até 10 agendas: até 3 profissionais inclusas, mais R$ 9,90 por profissional adicional.' },
        { '@type': 'Offer', name: 'MIMO Pro+', price: '149.90', priceCurrency: 'BRL', description: 'Salão com 11 ou mais agendas: até 11 profissionais inclusas, mais R$ 7,90 por profissional a partir da 12ª, sem limite.' },
      ],
      publisher: { '@id': `${SITE}/#organization` },
    },
    { '@type': 'FAQPage', '@id': `${SITE}/#faq`, mainEntity: FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ],
}

// o miolo editável da home (Plataforma > SEO > Páginas > /): herói e perguntas
export const CONTEUDO = {
  kicker: 'Feita para quem vive da beleza',
  h1: ['Sua rotina no lugar.', 'Seus clientes mais perto.'],
  lead: 'A MIMO junta agenda, equipe e clientes num lugar só, com uma assistente que atende o WhatsApp do salão e marca horário sozinha.',
  lead2: 'Menos conversa perdida. Menos horário vazio. Mais clareza para trabalhar.',
  provas: ['7 dias grátis, sem cartão', 'Salões com múltiplas agendas', 'Funciona no celular'],
  faq: FAQ,
}

// os dados estruturados da home com as perguntas que valem (do banco ou do código)
export function jsonLdDaHome(faq = FAQ) {
  const lista = Array.isArray(faq) ? faq.filter((p) => Array.isArray(p) && p[0] && p[1]) : FAQ
  return { ...JSON_LD, '@graph': JSON_LD['@graph'].map((g) => (g['@type'] === 'FAQPage' ? { ...g, mainEntity: lista.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) } : g)) }
}
