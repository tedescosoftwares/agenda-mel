// 5.57: a foto de perfil de um número de WhatsApp da MIMO (chip de vendas, assistente comercial ou número do guia).
// Mostra a foto que o WhatsApp tem hoje e deixa escolher outra: a pessoa escolhe um arquivo, vê como fica no círculo
// e confirma. A imagem é cortada em quadrado pelo centro e reduzida a 640 px antes de ir (o tamanho que o WhatsApp usa).
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Camera, LoaderCircle, UserRound } from 'lucide-react'
import { disparo } from '../../../lib/disparo'
import { isDemo } from '../../../lib/supabase'

// as fotos dos números conectados, por instância ({ [instancia]: { foto, nome } })
export function usePerfisDosChips(instancias) {
  const chave = [...(instancias ?? [])].sort().join(',')
  const [perfis, setPerfis] = useState({})
  const ler = useCallback(async () => {
    if (isDemo || !chave) return
    try { const r = await disparo('perfis', { instancias: chave.split(',') }); setPerfis((p) => ({ ...p, ...(r?.perfis ?? {}) })) } catch { /* sem a foto: o cartão fica com o boneco */ }
  }, [chave])
  useEffect(() => { ler() }, [ler])
  // a foto recém-trocada vale na tela na hora (o WhatsApp leva um instante para devolver o endereço novo)
  const trocou = useCallback((instancia, foto) => setPerfis((p) => ({ ...p, [instancia]: { ...p[instancia], foto } })), [])
  return { perfis, trocou }
}

// corta em quadrado pelo centro, reduz a 640 px e devolve um JPEG em data URL
function prepararFoto(arquivo) {
  return new Promise((ok, falha) => {
    if (!/^image\//.test(arquivo.type)) { falha(new Error('Escolha um arquivo de imagem (JPG ou PNG).')); return }
    const url = URL.createObjectURL(arquivo)
    const img = new Image()
    img.onload = () => {
      const lado = Math.min(img.naturalWidth, img.naturalHeight)
      const fim = Math.min(640, lado)
      const tela = document.createElement('canvas'); tela.width = fim; tela.height = fim
      const c = tela.getContext('2d')
      c.fillStyle = '#fff'; c.fillRect(0, 0, fim, fim)
      c.drawImage(img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, fim, fim)
      URL.revokeObjectURL(url)
      ok(tela.toDataURL('image/jpeg', 0.9))
    }
    img.onerror = () => { URL.revokeObjectURL(url); falha(new Error('Não deu para abrir essa imagem. Tente outra (JPG ou PNG).')) }
    img.src = url
  })
}

export default function FotoDoChip({ instancia, perfil, conectado, nome, onTrocou }) {
  const entrada = useRef(null)
  const [previa, setPrevia] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [quebrou, setQuebrou] = useState(false)
  useEffect(() => { setQuebrou(false) }, [perfil?.foto])
  const foto = perfil?.foto && !quebrou ? perfil.foto : null
  async function escolher(e) {
    const arquivo = e.target.files?.[0]; e.target.value = ''
    if (!arquivo) return
    setErro('')
    try { setPrevia(await prepararFoto(arquivo)) } catch (x) { setErro(x.message) }
  }
  async function usar() {
    setOcupado(true); setErro('')
    try {
      if (!isDemo) await disparo('foto_trocar', { instancia, imagem: previa })
      onTrocou?.(instancia, previa); setPrevia(null)
    } catch (x) { setErro(x.message) } finally { setOcupado(false) }
  }
  return (
    <div className="pg-fchip" data-teste="foto-do-chip">
      <button type="button" className="pg-fchip-botao" onClick={() => entrada.current?.click()} disabled={!conectado || ocupado}
        title={conectado ? 'Trocar a foto de perfil deste WhatsApp' : 'Conecte o número para ver e trocar a foto'} aria-label={`Trocar a foto de perfil de ${nome}`}>
        {foto ? <img src={foto} alt="" referrerPolicy="no-referrer" onError={() => setQuebrou(true)} /> : <UserRound size={22} aria-hidden="true" />}
        {conectado && <i aria-hidden="true"><Camera size={11} /></i>}
      </button>
      <input ref={entrada} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={escolher} />
      {(previa || erro) && createPortal(
        <div className="pg-fchip-fundo" onClick={(e) => { if (e.target === e.currentTarget && !ocupado) { setPrevia(null); setErro('') } }}>
          <div className="pg-fchip-previa" role="dialog" aria-modal="true" aria-label="Foto nova do WhatsApp">
            {previa && <img src={previa} alt="Como a foto vai ficar" width={168} height={168} />}
            {previa && <b>Usar esta foto no WhatsApp?</b>}
            {previa && <em>{nome}</em>}
            {previa && <small>É a foto que os salões e as clientes veem neste número. A imagem é cortada em quadrado, pelo centro.</small>}
            {erro && <small className="pg-fchip-erro">{erro}</small>}
            <span>
              {previa && <button type="button" className="btn btn-primary" onClick={usar} disabled={ocupado}>{ocupado ? <LoaderCircle size={15} className="girando" /> : <Camera size={15} />} {ocupado ? 'Enviando…' : 'Usar esta foto'}</button>}
              <button type="button" className="btn btn-ghost" onClick={() => entrada.current?.click()} disabled={ocupado}>Escolher outra</button>
              <button type="button" className="btn btn-ghost" onClick={() => { setPrevia(null); setErro('') }} disabled={ocupado}>Cancelar</button>
            </span>
          </div>
        </div>, document.body)}
    </div>
  )
}
