// 5.12.1: de onde saem os vídeos do Guia.
// Hoje eles estão dentro do app, em public/videos/. Quando a distribuição do CloudFront existir, basta pôr o endereço
// dela em BASE_DOS_VIDEOS (ex.: 'https://d1234abcd.cloudfront.net') e os vídeos passam a vir de lá: '/videos/x.mp4'
// vira 'https://d1234abcd.cloudfront.net/x.mp4'. É um endereço público, não é segredo. VITE_VIDEOS_URL, se existir no
// .env da publicação, vale no lugar da constante.
const BASE_DOS_VIDEOS = ''

const base = String(import.meta.env?.VITE_VIDEOS_URL || BASE_DOS_VIDEOS || '').replace(/\/+$/, '')

export function urlDoVideo(caminho) {
  if (!caminho) return caminho
  if (!base || /^https?:\/\//.test(caminho)) return caminho
  return base + String(caminho).replace(/^\/videos(?=\/)/, '')
}
