import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import AdminShell from '../../components/AdminShell'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { linkDoSalao, linkDeConvite, linkDaProfissional } from '../../lib/endereco'
import { Copy, Check, Share2, ExternalLink, Download, QrCode, ChevronRight, Store, MailOpen, Globe } from 'lucide-react'

// Link e QR (4.67): o que o salão mostra e manda para a cliente entrar na agenda. Em cima o QR do salão, para mostrar
// na tela ou imprimir, e o link com as três saídas (compartilhar, abrir, copiar); embaixo o link de cada profissional.
// O QR leva o mesmo endereço do link com ?via=qr: é a marca de que a cliente estava no salão, lendo o código.
// Fotos, descrição e contatos (a "página do salão") ficam em Ajustes.

const semProtocolo = (u) => String(u ?? '').replace(/^https?:\/\//, '').replace(/\/$/, '')
const comMarca = (u) => (u ? u + (u.includes('?') ? '&' : '?') + 'via=qr' : '')

function Qr({ valor, tamanho = 240, aoPronto }) {
  const canvas = useRef(null)
  useEffect(() => {
    if (!canvas.current || !valor) return
    QRCode.toCanvas(canvas.current, valor, { width: tamanho, margin: 1, color: { dark: '#1d1323', light: '#ffffff' } }).then(() => aoPronto?.(canvas.current)).catch(() => {})
  }, [valor, tamanho, aoPronto])
  return <canvas ref={canvas} className="lq-qr" aria-label="QR Code" />
}

// as três saídas de um link: compartilhar (a folha do celular, ou o WhatsApp), abrir e copiar
function Saidas({ url, mensagem, titulo, compacto = false }) {
  const [copiado, setCopiado] = useState(false)
  async function copiar() {
    try { await navigator.clipboard.writeText(url); setCopiado(true); setTimeout(() => setCopiado(false), 1800) } catch { window.prompt('Copie o link:', url) }
  }
  function compartilhar() {
    if (navigator.share) navigator.share({ title: titulo, text: mensagem }).catch(() => {})
    else window.open(`https://wa.me/?text=${encodeURIComponent(mensagem)}`, '_blank', 'noopener')
  }
  return (
    <div className={'lq-saidas' + (compacto ? ' compacto' : '')}>
      <button type="button" className={compacto ? 'icon-btn' : 'btn btn-primary'} onClick={compartilhar} aria-label={compacto ? `Compartilhar o link de ${titulo}` : undefined} title="Compartilhar"><Share2 size={compacto ? 17 : 16} aria-hidden="true" />{!compacto && ' Compartilhar'}</button>
      <button type="button" className={compacto ? 'icon-btn' : 'btn btn-ghost'} onClick={copiar} aria-label={compacto ? `Copiar o link de ${titulo}` : undefined} title="Copiar o link">{copiado ? <Check size={compacto ? 17 : 16} aria-hidden="true" /> : <Copy size={compacto ? 17 : 16} aria-hidden="true" />}{!compacto && (copiado ? ' Copiado' : ' Copiar link')}</button>
      <a className={compacto ? 'icon-btn' : 'btn btn-ghost'} href={url} target="_blank" rel="noreferrer" aria-label={compacto ? `Abrir o link de ${titulo}` : undefined} title="Abrir no navegador"><ExternalLink size={compacto ? 17 : 16} aria-hidden="true" />{!compacto && ' Abrir'}</a>
    </div>
  )
}

export default function AdminLink() {
  const { salao } = useAuth()
  const [equipe, setEquipe] = useState(null)
  const [qrDe, setQrDe] = useState(null)   // a profissional com o QR aberto
  const telaQr = useRef(null)
  const [qr, setQr] = useState(null)   // 4.69: as leituras do QR neste mês
  useEffect(() => { if (salao?.id) supabase.rpc('qr_do_salao', { salao: salao.id }).then(({ data }) => setQr(data ?? null), () => {}) }, [salao?.id])

  useEffect(() => {
    if (!salao?.id) return
    let vivo = true
    supabase.from('professionals').select('id, name, slug, photo_url, especialidade, active, situacao').eq('salon_id', salao.id).order('name')
      .then(({ data }) => { if (vivo) setEquipe((data ?? []).filter((p) => p.slug && p.active !== false && p.situacao !== 'inativa' && p.situacao !== 'rascunho')) })
    return () => { vivo = false }
  }, [salao?.id])

  const url = linkDoSalao(salao)
  const convite = linkDeConvite(salao)   // 5.85: o que ela manda para a cliente; abre já com o convite
  const autonoma = salao?.tipo === 'autonoma'
  function baixar() {
    const c = telaQr.current
    if (!c) return
    const a = document.createElement('a')
    a.href = c.toDataURL('image/png'); a.download = `qr-${salao?.slug || 'salao'}.png`; a.click()
  }

  return (
    <AdminShell>
      <div className="lq" data-teste="link-e-qr">
        <header className="lq-cab">
          <h1>Link e QR</h1>
          <p className="muted">Mostre o QR para a cliente que está com você ou mande o link. Ela abre {autonoma ? 'a sua agenda' : 'o salão'}, escolhe o serviço e marca, sem instalar nada.</p>
        </header>

        {!url ? <div className="card lq-vazio">O endereço {autonoma ? 'da sua agenda' : 'do salão'} ainda não está pronto. Termine a configuração para ele aparecer aqui.</div> : (
          <section className="card lq-salao" aria-label={autonoma ? 'QR e link da agenda' : 'QR e link do salão'}>
            <div className="lq-qr-caixa">
              <Qr valor={comMarca(url)} tamanho={260} aoPronto={(c) => { telaQr.current = c }} />
              <button type="button" className="lq-baixar" onClick={baixar}><Download size={14} aria-hidden="true" /> Baixar para imprimir</button>
            </div>
            <div className="lq-salao-lado">
              <span className="lq-rotulo">{autonoma ? 'Sua agenda' : 'Salão'}</span>
              <strong className="lq-nome">{salao?.name}</strong>
              <div className="lq-link" data-teste="lq-convite">
                <span className="lq-link-titulo"><MailOpen size={15} aria-hidden="true" /> Link de convite <em>para mandar às clientes</em></span>
                <a className="lq-url" href={convite} target="_blank" rel="noreferrer" data-teste="lq-url-convite">{semProtocolo(convite)}</a>
                <Saidas url={convite} titulo={salao?.name} mensagem={`Oi! Você pode marcar ${autonoma ? 'comigo' : `no ${salao?.name}`} pelo app, sem precisar ligar. Entre por aqui e garanta o seu horário: ${convite}`} />
                <small className="muted">Abre a página já com o convite para ela criar o acesso, igual ao QR. É o link para o WhatsApp.</small>
              </div>
              <div className="lq-link lq-link-pagina">
                <span className="lq-link-titulo"><Globe size={15} aria-hidden="true" /> Link da página <em>para a bio do Instagram</em></span>
                <div className="lq-link-linha">
                  <a className="lq-url" href={url} target="_blank" rel="noreferrer" data-teste="lq-url">{semProtocolo(url)}</a>
                  <Saidas compacto url={url} titulo={salao?.name} mensagem={`Oi! Agende ${autonoma ? 'comigo' : `no ${salao?.name}`} por aqui: ${url}`} />
                </div>
                <small className="muted">Abre só a página, para quem quer olhar antes. O convite aparece quando ela toca em marcar.</small>
              </div>
              <small className="muted">O QR é para quem está com você: deixe no balcão, no espelho ou mostre na tela do celular.</small>
              {qr && <small className="lq-contagem" data-teste="lq-contagem"><b>{qr.leituras_mes}</b> {Number(qr.leituras_mes) === 1 ? 'leitura' : 'leituras'} neste mês · <b>{qr.novas_mes}</b> {Number(qr.novas_mes) === 1 ? 'cliente nova' : 'clientes novas'} pelo QR</small>}
            </div>
          </section>
        )}

        {!autonoma && (
          <section className="lq-equipe" aria-label="Link de cada profissional">
            <h2>Link de cada profissional</h2>
            <p className="muted">Abre direto na agenda dela. Bom para a bio do Instagram de cada uma.</p>
            {equipe === null ? <p className="muted">Carregando a equipe…</p>
              : equipe.length === 0 ? <div className="card lq-vazio">Nenhuma profissional com agenda ativa ainda. <Link to="/admin/equipe">Cadastrar a equipe</Link></div>
              : equipe.map((p) => {
                const link = linkDaProfissional(p, salao)
                return (
                  <div key={p.id} className="card lq-prof" data-teste="lq-prof">
                    <div className="lq-prof-linha">
                      {p.photo_url ? <img className="lq-foto" src={p.photo_url} alt="" /> : <span className="lq-foto lq-foto-vazia" aria-hidden="true">{p.name.slice(0, 1)}</span>}
                      <div className="lq-prof-texto"><strong>{p.name}</strong><a href={link} target="_blank" rel="noreferrer">{semProtocolo(link)}</a></div>
                      <div className="lq-prof-acoes">
                        <Saidas compacto url={link} titulo={p.name} mensagem={`Oi! Agende com ${p.name.split(' ')[0]} por aqui: ${link}`} />
                        <button type="button" className={'icon-btn' + (qrDe === p.id ? ' on' : '')} onClick={() => setQrDe(qrDe === p.id ? null : p.id)} aria-expanded={qrDe === p.id} aria-label={`QR de ${p.name}`} title="Ver o QR"><QrCode size={17} aria-hidden="true" /></button>
                      </div>
                    </div>
                    {qrDe === p.id && <div className="lq-prof-qr"><Qr valor={comMarca(link)} tamanho={200} /><small className="muted">QR da agenda de {p.name.split(' ')[0]}.</small></div>}
                  </div>
                )
              })}
          </section>
        )}

        <Link to="/admin/salao" className="card lq-para-ajustes">
          <span className="lq-para-icone"><Store size={18} aria-hidden="true" /></span>
          <span><strong>Página do salão</strong><small className="muted">Fotos, descrição e contatos que a cliente vê ao abrir o link.</small></span>
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </AdminShell>
  )
}
