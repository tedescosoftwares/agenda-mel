import { useEffect, useState, useCallback } from 'react'
import { Sparkles, Send, EyeOff } from 'lucide-react'
import Shell from '../../components/plataforma/Shell'
import { Cabecalho, Painel, Vazio, Pilula } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { JanelaDeNovidades } from '../../components/NovidadesDoSalao'
import { ICONES, DESTINOS, PUBLICOS, LIMITES, iconeDe, destinoValido } from '../../lib/novidades'
import '../../novidades.css'

// 5.82: a equipe MIMO anuncia uma novidade para os salões. Escreve aqui, vê ao lado como a dona vai ver, e publica.
// Quem administra o salão recebe uma janela ao abrir o painel, uma vez. Não manda WhatsApp nem e-mail: é só dentro
// do painel (para avisar por fora, existe Recados).
const VAZIA = { titulo: '', texto: '', icone: 'brilho', publico: 'donas', botao_rotulo: '', botao_destino: '' }
const dia = (iso) => (iso ? new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }) : '')

export default function Novidades() {
  const { confirmar, avisar } = useDialogo()
  const [n, setN] = useState(VAZIA)
  const [lista, setLista] = useState(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const ler = useCallback(() => supabase.rpc('plataforma_novidades').then(({ data }) => setLista(Array.isArray(data) ? data : [])), [])
  useEffect(() => { ler() }, [ler])
  const campo = (k) => (e) => setN((v) => ({ ...v, [k]: e.target.value }))
  const pronta = n.titulo.trim().length >= 4 && n.texto.trim().length >= 10
  const botaoOk = !n.botao_destino || (destinoValido(n.botao_destino) && n.botao_rotulo.trim())

  async function publicar() {
    setErro('')
    if (!pronta) { setErro('Escreva o título e o texto.'); return }
    if (!botaoOk) { setErro('Para ter botão, escolha a tela e escreva o texto dele.'); return }
    const ok = await confirmar({ titulo: 'Publicar esta novidade?', texto: `Ela aparece para ${n.publico === 'salao' ? 'todo mundo do painel dos salões' : 'quem administra os salões'}, uma vez, na próxima vez que abrirem o painel. Depois de publicada, dá para tirar do ar, mas não para editar.`, ok: 'Publicar' })
    if (!ok) return
    setEnviando(true)
    const { data, error } = await supabase.rpc('plataforma_novidade_publicar', { n })
    setEnviando(false)
    if (error) { setErro(error.message); return }
    setN(VAZIA); ler()
    avisar?.({ titulo: 'Publicada', texto: `Vai aparecer para ${data?.alcance ?? 'as'} pessoas.` })
  }
  async function retirar(x) {
    const ok = await confirmar({ titulo: 'Tirar do ar?', texto: `"${x.titulo}" deixa de aparecer para quem ainda não viu. Quem já viu não é avisado.`, ok: 'Tirar do ar' })
    if (!ok) return
    await supabase.rpc('plataforma_novidade_retirar', { id_: x.id })
    ler()
  }

  return (
    <Shell>
      <Cabecalho titulo="Novidades" sub="Avise os salões quando sair uma função nova. Aparece numa janela dentro do painel, uma vez por pessoa." direita={<span />} />
      <Painel Icon={Sparkles} titulo="Nova novidade">
        <div className="nvp-grade">
          <div className="nvp-form">
            <label>Título
              <input type="text" value={n.titulo} onChange={campo('titulo')} maxLength={LIMITES.titulo} placeholder="Ex.: Agora dá para fechar um horário direto na agenda" />
              <small>{n.titulo.length}/{LIMITES.titulo}. Diga o que mudou para ela, não o nome técnico.</small>
            </label>
            <label>Texto
              <textarea value={n.texto} onChange={campo('texto')} maxLength={LIMITES.texto} placeholder={'Uma ou duas frases dizendo para que serve.\n\n- Linha começando com traço vira item de lista\n- Use no máximo três'} />
              <small>{n.texto.length}/{LIMITES.texto}. Linha em branco separa parágrafos; linha com "-" na frente vira item.</small>
            </label>
            <label>Ícone
              <div className="nvp-icones" role="radiogroup" aria-label="Ícone">
                {ICONES.map(([chave, rotulo, Ic]) => <button key={chave} type="button" role="radio" aria-checked={n.icone === chave} title={rotulo} className={n.icone === chave ? 'ativo' : ''} onClick={() => setN((v) => ({ ...v, icone: chave }))}><Ic size={19} /></button>)}
              </div>
            </label>
            <div className="nvp-duas">
              <label>O botão leva para
                <select value={n.botao_destino} onChange={campo('botao_destino')}>{DESTINOS.map(([rota, rotulo]) => <option key={rota} value={rota}>{rotulo}</option>)}</select>
              </label>
              <label>Texto do botão
                <input type="text" value={n.botao_rotulo} onChange={campo('botao_rotulo')} maxLength={LIMITES.botao} placeholder="Ex.: Ver na agenda" disabled={!n.botao_destino} />
              </label>
            </div>
            <label>Quem vê
              <select value={n.publico} onChange={campo('publico')}>{PUBLICOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
            </label>
            {erro && <p className="erro" role="alert">{erro}</p>}
            <div className="nvp-acoes">
              <button type="button" className="btn btn-primary" onClick={publicar} disabled={enviando || !pronta}><Send size={16} /> {enviando ? 'Publicando…' : 'Publicar para os salões'}</button>
              <span className="muted">Salão criado depois da publicação não recebe.</span>
            </div>
          </div>
          <div className="nvp-previa">
            <small>Como a dona do salão vai ver</small>
            <JanelaDeNovidades previa lista={[{ ...n, id: 'previa', publicada_em: new Date().toISOString() }]} onFechar={() => {}} />
          </div>
        </div>
      </Painel>

      <Painel Icon={Sparkles} titulo="Publicadas" sub="As mais recentes primeiro">
        {lista === null ? <Vazio>Carregando…</Vazio> : lista.length === 0 ? <Vazio>Nenhuma novidade publicada ainda.</Vazio> : (
          <div className="nvp-lista">
            {lista.map((x) => { const Ic = iconeDe(x.icone); return (
              <article className="nvp-item" key={x.id}>
                <span className="nv-icone"><Ic size={19} /></span>
                <div><strong>{x.titulo}</strong><small>{dia(x.publicada_em)} · vista por {x.vistas ?? 0} de {x.alcance ?? 0}{x.botao_destino ? ` · botão: ${x.botao_rotulo}` : ''}</small></div>
                <div className="nvp-item-acoes">{x.retirada_em ? <Pilula>fora do ar</Pilula> : <><Pilula tom="ok">no ar</Pilula><button type="button" className="btn btn-ghost btn-sm" onClick={() => retirar(x)}><EyeOff size={15} /> Tirar do ar</button></>}</div>
              </article>
            ) })}
          </div>
        )}
      </Painel>
    </Shell>
  )
}
