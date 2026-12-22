import { useEffect, useState } from 'react'
import Portal from './Portal'
import { supabase } from '../lib/supabase'
import { formatarFone } from '../lib/fone'
import { X, Trash2 } from 'lucide-react'
import { useDialogo } from '../context/DialogoContext'

// 5.0 (migração 302): a ficha que o SALÃO mantém de uma cliente. Vale só para este salão: a mesma pessoa em outro salão
// tem outra ficha, que este não vê. Nome, sobrenome, WhatsApp (só de quem ainda não tem conta; o de quem tem é o da
// conta dela), e-mail, aniversário, endereço e observações. A cliente não vê nada disto.
const VAZIA = { nome: '', sobrenome: '', telefone: '', email: '', nascimento: '', cep: '', endereco: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '', observacoes: '' }

export default function FichaDoSalao({ salaoId, salaoNome, alvo, onFechar, onSalva }) {
  const [f, setF] = useState(null)
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState(false)
  const [temConta, setTemConta] = useState(false)
  const { confirmar } = useDialogo()
  // 5.127.0 (migração 435): a ficha que o salão cadastrou, de quem não tem conta na MIMO, pode ser apagada (cadastro
  // errado ou em dobro). Quem tem conta sai da lista por "Desvincular".
  const podeApagar = Boolean(alvo.ficha_id) && !alvo.client_id && !temConta && f !== null
  async function apagar() {
    const nome = [f?.nome, f?.sobrenome].filter(Boolean).join(' ') || 'esta cliente'
    const ok = await confirmar({ titulo: `Apagar ${nome}?`, texto: 'A ficha some da sua lista de clientes: nome, WhatsApp, endereço e observações. Os atendimentos que ela já fez continuam na agenda e nos seus números. Não dá para desfazer.', ok: 'Apagar cliente', perigo: true })
    if (!ok) return
    setErro(''); setIndo(true)
    const { data, error } = await supabase.rpc('salao_cliente_apagar', { salao: salaoId, ficha: alvo.ficha_id })
    setIndo(false)
    if (error) { setErro(/salao_cliente_apagar|schema cache|could not find/i.test(error.message) ? 'Falta aplicar a migração 435 no banco para apagar a ficha.' : error.message); return }
    if (data?.ok === false) { setErro(data.motivo); return }
    onSalva?.()
  }
  useEffect(() => {
    let vivo = true
    supabase.rpc('salao_cliente_ficha', { salao: salaoId, ficha: alvo.ficha_id ?? null, cliente: alvo.client_id ?? null }).then(({ data, error }) => {
      if (!vivo) return
      if (error) { setErro(/salao_cliente_ficha|schema cache|could not find/i.test(error.message) ? 'Falta aplicar a migração 302 no banco para abrir a ficha.' : error.message); setF({ ...VAZIA }); return }
      setTemConta(Boolean(data?.tem_conta))
      setF({ ...VAZIA, ...Object.fromEntries(Object.keys(VAZIA).map((k) => [k, data?.[k] ?? ''])), telefone: data?.telefone ? formatarFone(String(data.telefone).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')) : '' })
    })
    return () => { vivo = false }
  }, [salaoId, alvo.ficha_id, alvo.client_id])
  const campo = (k, extra = {}) => ({ value: f?.[k] ?? '', onChange: (e) => setF((x) => ({ ...x, [k]: e.target.value })), ...extra })

  async function salvar(e) {
    e.preventDefault()
    setErro(''); setIndo(true)
    const { data, error } = await supabase.rpc('salao_cliente_salvar', { salao: salaoId, dados: f, ficha: alvo.ficha_id ?? null, cliente: alvo.client_id ?? null })
    setIndo(false)
    if (error) { setErro(error.message); return }
    if (data?.ok === false) { setErro(data.motivo); return }
    onSalva?.()
  }

  return (
    <Portal>
      <div className="modal-fundo" onClick={onFechar}>
        <form className="card modal-caixa ficha-salao" onSubmit={salvar} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="ficha-salao-titulo" data-teste="ficha-salao">
          <button type="button" className="ncat-fechar" onClick={onFechar} aria-label="Fechar"><X size={18} /></button>
          <h3 id="ficha-salao-titulo">Ficha da cliente</h3>
          <p className="muted ficha-salao-sub">Estas informações são só do {salaoNome || 'seu salão'}. Se ela for cliente de outro salão, o outro não vê o que você anota aqui, e a cliente também não.</p>
          {f === null ? <p className="muted">Carregando…</p> : (
            <>
              <div className="ficha-salao-dois">
                <label>Nome<input {...campo('nome')} autoComplete="off" data-teste="ficha-nome" /></label>
                <label>Sobrenome<input {...campo('sobrenome')} autoComplete="off" /></label>
              </div>
              <div className="ficha-salao-dois">
                <label>WhatsApp<input {...campo('telefone')} onChange={(e) => setF((x) => ({ ...x, telefone: formatarFone(e.target.value) }))} inputMode="numeric" placeholder="(13) 99999-9999" disabled={temConta} autoComplete="off" />{temConta && <small className="muted">É o da conta dela na MIMO; só ela muda.</small>}</label>
                <label>E-mail<input {...campo('email')} type="email" placeholder="opcional" autoComplete="off" /></label>
              </div>
              <div className="ficha-salao-dois">
                <label>Aniversário<input {...campo('nascimento')} type="date" /></label>
                <label>CEP<input {...campo('cep')} inputMode="numeric" placeholder="00000-000" autoComplete="off" /></label>
              </div>
              <div className="ficha-salao-rua">
                <label>Endereço<input {...campo('endereco')} placeholder="Rua, avenida…" autoComplete="off" /></label>
                <label>Número<input {...campo('numero')} autoComplete="off" /></label>
              </div>
              <div className="ficha-salao-dois">
                <label>Complemento<input {...campo('complemento')} autoComplete="off" /></label>
                <label>Bairro<input {...campo('bairro')} autoComplete="off" /></label>
              </div>
              <div className="ficha-salao-rua ficha-salao-cidade">
                <label>Cidade<input {...campo('cidade')} autoComplete="off" /></label>
                <label>UF<input {...campo('uf')} maxLength={2} autoComplete="off" /></label>
              </div>
              <label>Observações do salão<textarea {...campo('observacoes')} rows={3} maxLength={2000} placeholder="Alergias, preferências, como ela gosta do atendimento…" data-teste="ficha-obs" /></label>
            </>
          )}
          {erro && <div className="alert alert-error" data-teste="ficha-erro">{erro}</div>}
          <div className="form-actions">
            {podeApagar && <button type="button" className="btn btn-ghost ficha-apagar" onClick={apagar} disabled={indo} data-teste="ficha-apagar"><Trash2 size={15} /> Apagar cliente</button>}
            <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
            <button type="submit" className="btn btn-primary" disabled={indo || f === null} data-teste="ficha-salvar">{indo ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </form>
      </div>
    </Portal>
  )
}
