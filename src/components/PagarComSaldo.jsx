import { useEffect, useState } from 'react'
import { Check, LoaderCircle, Sparkles, Wallet, X } from 'lucide-react'
import Portal from './Portal'
import { supabase } from '../lib/supabase'
import { formatCents } from '../lib/pagamento'
import '../sinal-pix.css'

// 5.108 (migração 419): a mensalidade da MIMO paga com o saldo do Pix pelo app. Sem Pix e sem tarifa: o valor sai do
// saldo na hora e o período anda. `dados` é a resposta de assinatura_pelo_saldo (o saldo, os planos, se cada um cabe
// no saldo e até quando deixa em dia). Usada na tela do Pix pelo app e em Plano e mensalidade.
export const dataCheia = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '')

export default function PagarComSaldo({ salaoId, dados, mesesInicial = 1, onFechar, onPagou }) {
  const planos = dados?.planos ?? []
  const cabe = (m) => planos.find((p) => p.meses === m)?.cobre
  const [meses, setMeses] = useState(cabe(mesesInicial) ? mesesInicial : (planos.find((p) => p.cobre)?.meses ?? mesesInicial))
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(null)   // a resposta do pagamento
  useEffect(() => { const esc = (e) => { if (e.key === 'Escape' && !indo) onFechar() }; window.addEventListener('keydown', esc); return () => window.removeEventListener('keydown', esc) }, [onFechar, indo])

  const p = planos.find((x) => x.meses === meses) ?? planos[0]
  const saldo = Number(dados?.saldo_cents ?? 0)

  async function pagar() {
    if (!p?.cobre || indo) return
    setIndo(true); setErro('')
    const { data, error } = await supabase.rpc('assinatura_pagar_com_saldo', { salao: salaoId, meses_: p.meses })
    setIndo(false)
    if (error) { setErro(error.message); return }
    setFeito({ ...data, nome: p.nome })
    onPagou?.(data)
  }

  return (
    <Portal><div className="modal-fundo" onClick={() => { if (!indo) onFechar() }}>
      <div className="modal-caixa px-pagar" role="dialog" aria-modal="true" aria-labelledby="px-pagar-t" onClick={(e) => e.stopPropagation()} data-teste="pagar-com-saldo">
        <button type="button" className="px-pagar-x" onClick={onFechar} disabled={indo} aria-label="Fechar"><X size={18} /></button>
        {feito ? (
          <div className="px-pagar-feito" data-teste="pagar-com-saldo-feito">
            <span className="px-pagar-selo"><Check size={30} strokeWidth={3} /></span>
            <h3 id="px-pagar-t">Mensalidade paga</h3>
            <p>Seu plano está em dia até <b>{dataCheia(feito.ate)}</b>.</p>
            <ul className="px-conta">
              <li><span>Saiu do saldo <small>{feito.nome}</small></span><b className="menos">− {formatCents(feito.total_cents)}</b></li>
              <li className="total"><span>Saldo agora</span><b>{formatCents(feito.saldo_cents)}</b></li>
            </ul>
            <button type="button" className="btn btn-primary btn-block" onClick={onFechar}>Fechar</button>
          </div>
        ) : (
          <>
            <div className="px-pagar-topo">
              <span className="px-pagar-icone"><Sparkles size={20} /></span>
              <div>
                <h3 id="px-pagar-t">Pagar a mensalidade com o saldo</h3>
                <p>Sem Pix e sem tarifa. O valor sai do seu saldo na hora.</p>
              </div>
            </div>

            <div className="px-pagar-planos" role="radiogroup" aria-label="Escolha o plano">
              {planos.map((x) => (
                <button key={x.meses} type="button" role="radio" aria-checked={x.meses === meses} disabled={!x.cobre || indo}
                  className={(x.meses === meses ? 'on' : '') + (x.cobre ? '' : ' falta')} onClick={() => setMeses(x.meses)} data-teste={'pagar-plano-' + x.meses}>
                  <span className="px-pagar-nome">{x.nome}{x.desconto_pct > 0 && <em>{x.desconto_pct}% OFF</em>}</span>
                  <strong>{formatCents(x.total_cents)}</strong>
                  <small>{x.cobre ? `em dia até ${dataCheia(x.ate)}` : `faltam ${formatCents(x.falta_cents)} no saldo`}</small>
                </button>
              ))}
            </div>

            {p && (
              <ul className="px-conta px-pagar-conta">
                <li><span><Wallet size={15} /> Saldo hoje</span><b>{formatCents(saldo)}</b></li>
                <li><span>Mensalidade <small>{p.nome}{p.meses > 1 ? `, ${p.meses} meses de uma vez` : ''}</small></span><b className="menos">− {formatCents(p.total_cents)}</b></li>
                <li className={'total' + (p.cobre ? '' : ' ruim')}><span>Fica no saldo</span><b data-teste="pagar-fica">{p.cobre ? formatCents(saldo - p.total_cents) : 'não cobre'}</b></li>
              </ul>
            )}

            {erro && <div className="alert alert-error" role="alert">{erro}</div>}
            <button type="button" className="btn btn-primary btn-block" disabled={!p?.cobre || indo} onClick={pagar} data-teste="pagar-com-saldo-ok">
              {indo ? <LoaderCircle size={16} className="girando" /> : null} {p?.cobre ? `Pagar ${formatCents(p.total_cents)} com o saldo` : 'O saldo não cobre este plano'}
            </button>
            <p className="px-pagar-nota">{dados?.em_dia_ate ? `O período novo começa em ${dataCheia(dados.em_dia_ate)}, quando o atual acaba: pagando antes, nada se perde.` : 'O período começa hoje.'} A MIMO nunca debita sozinha.</p>
          </>
        )}
      </div>
    </div></Portal>
  )
}
