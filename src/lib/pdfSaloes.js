// 4.92: exportar em PDF de verdade (arquivo .pdf baixado), com uma ficha por salão para ligar. Usa a pdf-lib, que só é
// carregada quando alguém pede o PDF. As fontes padrão do PDF cobrem os acentos do português; o que elas não têm
// (emoji, símbolos) sai do texto antes de desenhar, senão a biblioteca recusa a linha.
const A4 = [595.28, 841.89]
const MARGEM = 40
const ROSA = [0.878, 0.125, 0.424], TINTA = [0.114, 0.075, 0.137], CINZA = [0.463, 0.42, 0.486], FIO = [0.886, 0.859, 0.902], VERDE = [0.102, 0.561, 0.361]

// só o que a fonte padrão sabe desenhar (Latin-1 mais alguns sinais comuns)
const limpo = (v) => String(v ?? '').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF]/g, '').replace(/\s+/g, ' ').trim()

export async function baixarPdfDeSaloes({ nomeDoArquivo, titulo, sub, saloes, dias, paginaDe }) {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const forte = await doc.embedFont(StandardFonts.HelveticaBold)
  const cor = (c) => rgb(c[0], c[1], c[2])
  const largura = A4[0] - MARGEM * 2
  let pg, y
  const quebrar = (texto, fonte, tam, max) => {
    const linhas = []; let atual = ''
    for (const p of limpo(texto).split(' ')) {
      const tenta = atual ? atual + ' ' + p : p
      if (fonte.widthOfTextAtSize(tenta, tam) <= max || !atual) atual = tenta
      else { linhas.push(atual); atual = p }
    }
    if (atual) linhas.push(atual)
    return linhas
  }
  const novaPagina = (primeira) => {
    pg = doc.addPage(A4); y = A4[1] - MARGEM
    if (primeira) {
      pg.drawText(limpo(titulo), { x: MARGEM, y: y - 16, size: 18, font: forte, color: cor(TINTA) })
      pg.drawText('MIMO', { x: A4[0] - MARGEM - forte.widthOfTextAtSize('MIMO', 13), y: y - 14, size: 13, font: forte, color: cor(ROSA) })
      pg.drawText(limpo(sub), { x: MARGEM, y: y - 32, size: 9.5, font: normal, color: cor(CINZA) })
      pg.drawLine({ start: { x: MARGEM, y: y - 42 }, end: { x: A4[0] - MARGEM, y: y - 42 }, thickness: 1.5, color: cor(ROSA) })
      y -= 58
    }
  }
  novaPagina(true)

  saloes.forEach((s, i) => {
    const insta = s.instagram ? '@' + String(s.instagram).replace(/^@/, '') : ''
    const onde = [s.categoria, s.bairro, [s.cidade, s.uf].filter(Boolean).join(' / ')].filter(Boolean).join(' · ').replace(/·/g, '-')
    const campos = [['Telefone', s.telefone], ['WhatsApp', s.whatsapp], ['Instagram', insta], ['Site', s.site]].filter(([, v]) => v)
    const longos = [['Endereço', s.endereco], ['Página', paginaDe?.(s)]].filter(([, v]) => v).map(([r, v]) => [r, quebrar(v, forte, 9.5, largura - 24 - 62)])
    const mov = quebrar(`Últimos ${dias} dias: ${s.visitas} visitas - ${s.contatos} toques de contato - ${s.aparicoes} aparições e ${s.cliques} cliques no Google${Number(s.pedidos) > 0 ? ` - ${s.pedidos} pedido(s) de agenda` : ''}`, normal, 8.5, largura - 24)
    const linhasDeCampos = Math.max(1, Math.ceil(campos.length / 2))
    const altura = 14 + 16 + 13 + linhasDeCampos * 14 + longos.reduce((a, [, l]) => a + l.length * 12 + 2, 0) + 6 + mov.length * 11 + 6 + 14 + 16 + 10
    if (y - altura < MARGEM) novaPagina(false)
    const topo = y
    pg.drawRectangle({ x: MARGEM, y: topo - altura, width: largura, height: altura, borderColor: cor(FIO), borderWidth: 1, color: rgb(1, 1, 1) })
    let cy = topo - 22
    const nome = quebrar(s.nome, forte, 12.5, largura - 24 - 110)[0] ?? ''
    pg.drawText(nome, { x: MARGEM + 12, y: cy, size: 12.5, font: forte, color: cor(TINTA) })
    if (s.na_mimo) pg.drawText('já na MIMO', { x: MARGEM + 18 + forte.widthOfTextAtSize(nome, 12.5), y: cy + 1, size: 8.5, font: forte, color: cor(VERDE) })
    const num = String(i + 1)
    pg.drawText(num, { x: A4[0] - MARGEM - 12 - normal.widthOfTextAtSize(num, 9), y: cy + 1, size: 9, font: normal, color: cor(CINZA) })
    cy -= 14
    if (onde) pg.drawText(quebrar(onde, normal, 9, largura - 24)[0] ?? '', { x: MARGEM + 12, y: cy, size: 9, font: normal, color: cor(CINZA) })
    cy -= 16
    const par = (rotulo, valor, x, yy) => {
      pg.drawText(rotulo, { x, y: yy, size: 9.5, font: normal, color: cor(CINZA) })
      pg.drawText(limpo(valor), { x: x + 62, y: yy, size: 9.5, font: forte, color: cor(TINTA) })
    }
    if (campos.length === 0) { pg.drawText('sem contato cadastrado', { x: MARGEM + 12, y: cy, size: 9.5, font: normal, color: cor(CINZA) }); cy -= 14 }
    else for (let k = 0; k < campos.length; k += 2) {
      par(campos[k][0], quebrar(campos[k][1], forte, 9.5, largura / 2 - 80)[0] ?? '', MARGEM + 12, cy)
      if (campos[k + 1]) par(campos[k + 1][0], quebrar(campos[k + 1][1], forte, 9.5, largura / 2 - 80)[0] ?? '', MARGEM + 12 + largura / 2, cy)
      cy -= 14
    }
    for (const [rotulo, linhas] of longos) {
      pg.drawText(rotulo, { x: MARGEM + 12, y: cy, size: 9.5, font: normal, color: cor(CINZA) })
      for (const l of linhas) { pg.drawText(l, { x: MARGEM + 12 + 62, y: cy, size: 9.5, font: forte, color: cor(TINTA) }); cy -= 12 }
      cy -= 2
    }
    cy -= 2
    pg.drawLine({ start: { x: MARGEM + 12, y: cy + 6 }, end: { x: A4[0] - MARGEM - 12, y: cy + 6 }, thickness: 0.6, color: cor(FIO), dashArray: [3, 3] })
    cy -= 6
    for (const l of mov) { pg.drawText(l, { x: MARGEM + 12, y: cy, size: 8.5, font: normal, color: cor(CINZA) }); cy -= 11 }
    cy -= 8
    let cx = MARGEM + 12
    for (const t of ['Liguei', 'Atendeu', 'Tem interesse', 'Ligar de novo', 'Sem interesse']) {
      pg.drawRectangle({ x: cx, y: cy - 1, width: 8, height: 8, borderColor: cor(CINZA), borderWidth: 0.8 })
      pg.drawText(t, { x: cx + 12, y: cy, size: 8.5, font: normal, color: cor(CINZA) })
      cx += 12 + normal.widthOfTextAtSize(t, 8.5) + 16
    }
    cy -= 16
    pg.drawLine({ start: { x: MARGEM + 12, y: cy }, end: { x: A4[0] - MARGEM - 12, y: cy }, thickness: 0.6, color: cor(FIO) })
    y = topo - altura - 9
  })
  const paginas = doc.getPages()
  paginas.forEach((p, i) => { const t = `${i + 1} de ${paginas.length}`; p.drawText(t, { x: A4[0] - MARGEM - normal.widthOfTextAtSize(t, 8), y: 22, size: 8, font: normal, color: cor(CINZA) }) })

  const bytes = await doc.save()
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url; a.download = `${nomeDoArquivo}.pdf`
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
  return { fichas: saloes.length, paginas: paginas.length }
}
