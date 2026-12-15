import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// só a base: o CSS do app (app.css + polish.css) entra por rota, junto com as telas
import './base.css'
// 5.83: a cara das telas de entrar (todas), antes de qualquer rota
import './entrada.css'
import App from './App.jsx'
import { ligarMedidor } from './lib/medir.js'
import { ehPro } from './lib/ambiente.js'
// pega cedo o "dá para instalar" do Chrome do Android (ele avisa uma vez só, logo que a página abre)
import './lib/instalar.js'
import { confirmarAberturaPush } from './lib/rastreioPush'

confirmarAberturaPush()
// com o app já aberto no mesmo caminho, o toque na notificação só troca o fragmento: sem isto o token ficava na barra
window.addEventListener('hashchange', confirmarAberturaPush)

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

ligarMedidor()

// O Safari do iPhone ignora user-scalable=no dentro do navegador, mas
// respeita o cancelamento do gesto de pinça. Sem isto, a cliente
// belisca a agenda e a tela vira um site. (A plataforma de PC não é
// afetada: não há pinça no mouse.)
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(ev, (e) => e.preventDefault(), { passive: false })
}
// ambiente pro (pro.mimo.com.vc): outro manifesto, outro nome na tela inicial
if (ehPro) {
  const link = document.querySelector('link[rel="manifest"]')
  if (link) link.setAttribute('href', '/manifest-pro.webmanifest')
  const titulo = document.querySelector('meta[name="apple-mobile-web-app-title"]')
  if (titulo) titulo.setAttribute('content', 'MIMO Pro')
  // 3.90: barra do celular branca, igual ao topo do app (o roxo fazia uma faixa acima da barra branca)
  const cor = document.querySelector('meta[name="theme-color"]')
  if (cor) cor.setAttribute('content', '#ffffff')
  const apple = document.querySelector('link[rel="apple-touch-icon"]')
  if (apple) apple.setAttribute('href', '/pro-apple-180.png')
  const fav = document.querySelector('link[rel="icon"]')
  if (fav) fav.setAttribute('href', '/favicon-pro.svg')
  document.title = 'MIMO Pro — sua agenda'
}

// (o toque duplo é barrado por CSS: touch-action em html/body. O jeito
// antigo, cancelando o touchend, roubava o teclado no iOS 18 instalado.)

// Versão nova no ar: o service worker novo assume (skipWaiting +
// clientsClaim no sw.js) e o app aberto recarrega uma vez, para não
// ficar uma tela antiga falando com funções novas. Também pede ao
// navegador para conferir se há versão nova ao voltar para o app e a
// cada 15 minutos, em vez de só uma vez por dia.
if ('serviceWorker' in navigator) {
  let recarregou = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (recarregou || !navigator.serviceWorker.controller) return
    recarregou = true
    window.location.reload()
  })
  const conferir = () => navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {})
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') conferir() })
  setInterval(conferir, 15 * 60 * 1000)
}
