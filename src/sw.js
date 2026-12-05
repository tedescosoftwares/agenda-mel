/* eslint-env serviceworker */
// O service worker do MIMO. Duas responsabilidades:
//   1. cache do app (Workbox), para abrir rápido e funcionar sem sinal
//   2. push: mostrar o aviso que o servidor mandou e abrir a tela certa
//
// Antes o vite-plugin-pwa gerava este arquivo sozinho; passou a ser
// escrito à mão (injectManifest) porque push exige código nosso aqui.
import { precacheAndRoute, cleanupOutdatedCaches, createHandlerBoundToURL } from 'workbox-precaching'
import { registerRoute, NavigationRoute } from 'workbox-routing'
import { clientsClaim } from 'workbox-core'
import { eventoPush } from './lib/rastreioPush'

self.skipWaiting()
clientsClaim()

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// qualquer rota do app (/cliente/home, /p/ana…) abre com o index.html
// do cache; a API e as funções não passam por aqui. Nem os arquivos que
// são arquivos mesmo: sitemap.xml, robots.txt, .well-known e qualquer
// caminho com extensão. Sem isto, abrir mimo.com.vc/sitemap.xml no
// navegador com o app instalado mostrava a página 404 do app, e o
// sitemap de verdade só aparecia para o robô.
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html'), {
  denylist: [
    /^\/functions\//, /^\/rest\//, /^\/auth\//, /^\/storage\//,
    /^\/sitemap\.xml$/, /^\/robots\.txt$/, /^\/\.well-known\//, /\.(xml|txt|json|webmanifest|pdf|png|jpg|webp|svg)$/,
  ],
}))

// ---- push ---------------------------------------------------------------
// o app pro (pro.mimo.com.vc) tem o ícone roxo; o da cliente, o rosa
const EH_PRO = self.location.hostname.startsWith('pro.')
const ICONE = EH_PRO ? '/pro-192.png' : '/pwa-192.png'
// avisos que pedem resposta ficam na tela até a pessoa tocar
const INSISTENTES = new Set(['pedido_de_aceite', 'vaga_disponivel', 'agenda_adiantada', 'atendimento_humano', 'pedido_pelo_whatsapp', 'recado'])

self.addEventListener('push', (event) => {
  let dados = {}
  try { dados = event.data ? event.data.json() : {} } catch { dados = { title: 'MIMO', body: event.data?.text?.() ?? '' } }
  const titulo = dados.title || 'MIMO'
  const opcoes = {
    body: dados.body || '',
    icon: ICONE,
    badge: '/badge-96.png',
    tag: dados.tag || dados.kind || 'mimo',
    renotify: true,
    requireInteraction: INSISTENTES.has(dados.kind),
    vibrate: [90, 40, 90],
    timestamp: Date.now(),
    data: { url: dados.url || '/', kind: dados.kind, rastreio: dados.rastreio },
    lang: 'pt-BR',
  }
  event.waitUntil((async () => {
    const recebida = eventoPush(dados.rastreio, 'recebida')
    try {
      await self.registration.showNotification(titulo, opcoes)
      await Promise.all([recebida, eventoPush(dados.rastreio, 'exibida')])
    } catch (e) { await recebida; throw e }
    // número no ícone do app (Android, iOS 16.4+ instalado): quantos não lidos
    if (typeof dados.badge === 'number' && 'setAppBadge' in self.navigator) {
      try { await self.navigator.setAppBadge(dados.badge) } catch { /* sem suporte */ }
    }
  })())
})

// toque no aviso: foca o app se estiver aberto, senão abre na tela certa
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const alvo = new URL(event.notification.data?.url || '/', self.location.origin)
  const token = event.notification.data?.rastreio
  if (token && alvo.origin === self.location.origin && !alvo.hash.includes('_mimo_push_v2=')) alvo.hash += (alvo.hash ? '&' : '') + '_mimo_push_v2=' + token
  const url = alvo.href
  const clique = eventoPush(token, 'clicada')
  event.waitUntil(Promise.all([clique, (async () => {
    if (alvo.origin !== self.location.origin) {
      await self.clients.openWindow(url)
      return
    }
    const abertas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const c of abertas) {
      if ('focus' in c) {
        await c.focus()
        if (c.url === url) return
        if ('navigate' in c) {
          try { const aberta = await c.navigate(url); if (aberta) return } catch { /* tenta abrir janela */ }
        }
      }
    }
    await self.clients.openWindow(url)
  })()]))
})
