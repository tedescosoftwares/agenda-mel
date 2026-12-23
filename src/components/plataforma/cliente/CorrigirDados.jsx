import { useState } from 'react'
import Portal from '../../Portal'
import { supabase } from '../../../lib/supabase'

// Corrigir nome e telefone (5.130.0, migração 440). Trocar o telefone da conta volta para "não confirmado":
// é o número por onde ela recebe o código de entrada, então a equipe só troca quando ela pede.
export default function CorrigirDados({ cadastro, onFechar, onSalvo }) {
  const conta = cadastro.tipo === 'conta'
  const [nome, setNome] = useState(cadastro.nome === 'Sem nome' ? '' : cadastro.nome || '')
  const [fone, setFone] = useState(cadastro.telefone || '')
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const mudouFone = fone.replace(/\D/g, '') !== String(cadastro.telefone || '').replace(/\D/g, '')
  async function salvar(e) {
    e.preventDefault(); setErro(''); setIndo(true)
    const { data, error } = await supabase.rpc('plataforma_cliente_corrigir', { tipo_: cadastro.tipo, id_: cadastro.id, nome_: nome, telefone_: fone })
    setIndo(false)
    if (error) return setErro('Não foi possível salvar. Se a migração 440 ainda não foi aplicada, rode a opção B.')
    if (!data?.ok) return setErro(data?.motivo || 'Não foi possível salvar.')
    onSalvo()
  }
  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <form className="modal-caixa plat-modal plat-cli-corrigir" onClick={(e) => e.stopPropagation()} onSubmit={salvar} role="dialog" aria-modal="true" aria-label="Corrigir nome ou telefone">
        <h3>Corrigir nome ou telefone</h3>
        <p className="muted">{conta ? 'Muda o cadastro dela no app.' : `Muda a ficha dela em ${cadastro.salao}.`} A correção fica no registro da ficha, com o que estava antes.</p>
        <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={120} autoFocus data-teste="cli-plat-corrigir-nome" /></label>
        <label>Telefone (WhatsApp)<input value={fone} onChange={(e) => setFone(e.target.value)} inputMode="tel" placeholder="(11) 98888-1234" data-teste="cli-plat-corrigir-fone" /></label>
        {mudouFone && conta && <p className="plat-cli-corrigir-aviso">O telefone novo volta para <strong>não confirmado</strong> e passa a ser o número por onde ela recebe o código de entrada. Só troque a pedido dela.</p>}
        {mudouFone && !conta && <p className="plat-cli-corrigir-aviso">Os próximos avisos do salão vão para o telefone novo.</p>}
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="modal-acoes"><button type="button" className="btn btn-ghost" onClick={onFechar}>Voltar</button><button className="btn btn-primary" disabled={indo || !nome.trim()} data-teste="cli-plat-corrigir-salvar">{indo ? 'Salvando…' : 'Salvar'}</button></div>
      </form>
    </div></Portal>
  )
}
