import { useState } from 'react'
import Portal from '../Portal'
import { supabase } from '../../lib/supabase'
import { CampoEndereco, useChecagemEndereco } from '../EnderecoProprio'
import { enderecoEscrito } from '../../lib/endereco'

// 5.115: a troca do endereço do salão (nome.mimo.com.vc) saiu do painel da dona na 4.67, porque
// link e QR impressos morreriam sem ela perceber. Quando precisa mesmo (o salão mudou de nome),
// quem troca é a MIMO, por aqui. O endereço antigo continua abrindo e leva para o novo.
export default function TrocarEndereco({ salao, onFechar, onTrocou }) {
  const atual = salao.subdominio ?? null
  const [nome, setNome] = useState(atual ?? '')
  const { limpo, chk } = useChecagemEndereco(nome, salao.id, atual)
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const pode = chk?.ok && !chk.mesmo && !salvando

  async function trocar() {
    if (!pode) return
    setSalvando(true); setErro('')
    const { data, error } = await supabase.rpc('subdominio_definir', { salao: salao.id, nome: limpo })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    onTrocou?.(data?.subdominio ?? limpo)
  }

  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <div className="modal-caixa plat-modal plat-trocar-endereco" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" data-teste="trocar-endereco">
        <h3>{atual ? 'Trocar o endereço do salão' : 'Dar um endereço ao salão'}</h3>
        <p className="muted">
          {atual
            ? <>Hoje é <b>{enderecoEscrito(atual)}</b>. O antigo continua abrindo e leva para o novo, então link já enviado e QR já impresso seguem funcionando.</>
            : 'É o link que o salão fala, imprime e coloca na bio. Só letras, números e hífen.'}
        </p>
        <CampoEndereco nome={nome} onNome={setNome} limpo={limpo} chk={chk} autoFocus />
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="modal-acoes">
          <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
          <button type="button" className="btn btn-primary" disabled={!pode} onClick={trocar} data-teste="trocar-endereco-ok">{salvando ? 'Trocando…' : atual ? 'Trocar' : 'Usar este endereço'}</button>
        </div>
      </div>
    </div></Portal>
  )
}
