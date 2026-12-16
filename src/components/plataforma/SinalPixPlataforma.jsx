import { useEffect, useState } from 'react'
import { QrCode, LoaderCircle, Copy, Check, Send, RefreshCw, TriangleAlert } from 'lucide-react'
import Portal from '../Portal'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { useDialogo } from '../../context/DialogoContext'
import { Painel, Pilula, haQuanto } from './Pecas'
import '../../cobranca-plataforma.css'

// 5.97.0 (migração 402): Sinal por Pix recebido pela MIMO, EM TESTE. Aqui a Plataforma:
//   • libera o recurso salão por salão (quem não foi liberado não vê nada)
//   • muda a taxa da MIMO (porcentagem ou valor fixo) e a tarifa do saque quando quiser
//   • cuida dos saques pedidos: envia pelo Asaas (a aprovação é feita por você no app do Asaas), marca como pago
//     por fora ou recusa (o valor volta para o saldo do salão)
const reais = (c) => (Number(c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const paraCents = (t) => Math.round(Number(String(t ?? '').replace(/[^0-9,.]/g, '').replace(',', '.')) * 100)
const TIPO = { CPF: 'CPF', CNPJ: 'CNPJ', PHONE: 'Celular', EMAIL: 'E-mail', EVP: 'Aleatória' }
const SAQUE = { solicitado: ['Pedido: falta enviar', 'ambar'], aguardando_aprovacao: ['No Asaas: aprove no app', 'roxo'], pago: ['Pago', 'menta'], falhou: ['Falhou', 'carmim'], recusado: ['Recusado', 'cinza'] }

export default function SinalPixPlataforma() {
  const [d, setD] = useState(null)
  const [aberto, setAberto] = useState(false)
  const ler = () => supabase.rpc('plataforma_sinal').then(({ data, error }) => setD(error ? null : data), () => setD(null))
  useEffect(() => { ler() }, [])
  if (!d) return null   // sem a migração 402 o quadro não aparece
  const liberados = (d.saloes ?? []).filter((s) => s.liberado)
  const pendentes = (d.saques ?? []).filter((q) => q.status === 'solicitado' || q.status === 'aguardando_aprovacao')
  return (
    <Painel titulo="Sinal por Pix" sub="Recebido pela MIMO e repassado ao salão">
    <div className="pc-auto" data-teste="sinal-plataforma">
      <p className="pc-auto-numero"><Pilula tom="ambar">Em teste</Pilula> <small className="muted">{liberados.length === 0 ? 'nenhum salão liberado' : `${liberados.length} ${liberados.length === 1 ? 'salão liberado' : 'salões liberados'}`}</small></p>
      <p className="pc-nota">Taxa da MIMO: {d.config?.taxa_modo === 'fixo' ? `${reais(d.config.taxa_fixo_cents)} por sinal` : `${String(d.config?.taxa_pct ?? 0).replace('.', ',')}% por sinal`} · saque {reais(d.config?.saque_tarifa_cents)} · saldo dos salões {reais(d.saldo_total_cents)}</p>
      {pendentes.length > 0 && <p className="pc-nota aviso"><TriangleAlert size={13} /> {pendentes.length === 1 ? 'Um saque esperando você' : `${pendentes.length} saques esperando você`}</p>}
      <button type="button" className="btn btn-ghost btn-block plat-btn-suave pc-hist-abrir" onClick={() => setAberto(true)} data-teste="sinal-abrir"><QrCode size={14} /> Abrir o Sinal por Pix</button>
      {aberto && <Janela d={d} setD={setD} ler={ler} onFechar={() => setAberto(false)} />}
    </div>
    </Painel>
  )
}

function Janela({ d, setD, ler, onFechar }) {
  const { confirmar } = useDialogo()
  const [erro, setErro] = useState('')
  const [indo, setIndo] = useState('')
  const [copiado, setCopiado] = useState('')
  const c = d.config ?? {}
  const [cfg, setCfg] = useState({ taxa_modo: c.taxa_modo ?? 'pct', taxa_pct: String(c.taxa_pct ?? 0).replace('.', ','), fixo: String((c.taxa_fixo_cents ?? 0) / 100).replace('.', ','), saque: String((c.saque_tarifa_cents ?? 0) / 100).replace('.', ',') })
  const fazer = async (nome, f) => { setIndo(nome); setErro(''); try { await f() } catch (e) { setErro(e.message) } finally { setIndo('') } }
  const rpc = async (nome, args) => { const { data, error } = await supabase.rpc(nome, args); if (error) throw new Error(error.message); if (data?.config) setD(data); return data }

  const salvar = () => fazer('cfg', async () => {
    const pct = Number(cfg.taxa_pct.replace(',', '.'))
    if (!(pct >= 0 && pct <= 50)) throw new Error('A porcentagem vai de 0 a 50.')
    await rpc('plataforma_sinal_config_salvar', { cfg: { taxa_modo: cfg.taxa_modo, taxa_pct: pct, taxa_fixo_cents: paraCents(cfg.fixo), saque_tarifa_cents: paraCents(cfg.saque) } })
  })
  const liberar = async (s, ligar) => {
    const ok = await confirmar(ligar
      ? { titulo: `Liberar o Sinal por Pix para ${s.nome}?`, texto: 'O item "Sinal por Pix" passa a aparecer no painel desse salão. Ele ainda precisa aceitar o termo, cadastrar a chave e ligar. Os outros salões continuam sem ver nada.', ok: 'Liberar' }
      : { titulo: `Tirar o Sinal por Pix de ${s.nome}?`, texto: 'A tela some do painel dele e nenhum sinal novo é cobrado. O saldo que ele tem continua lá.', ok: 'Tirar', perigo: true })
    if (ok) fazer('lib:' + s.id, () => rpc('plataforma_sinal_liberar', { salao: s.id, ligar }))
  }
  const confirmarChave = async (s) => {
    if (await confirmar({ titulo: `Confirmar a chave de ${s.nome}?`, texto: `Use só se você conferiu por fora que a chave (${TIPO[s.chave_tipo] ?? s.chave_tipo}, titular ${s.titular_nome || 'não informado'}) é do mesmo CPF/CNPJ do cadastro do salão.`, ok: 'Confirmar a chave' })) fazer('ch:' + s.id, () => rpc('plataforma_sinal_chave_confirmar', { salao: s.id, confere: true }))
  }
  const enviar = (q) => fazer('env:' + q.id, async () => {
    if (!(await confirmar({ titulo: `Enviar ${reais(q.liquido_cents)} para ${q.salao}?`, texto: `A transferência Pix é criada no Asaas para a chave ${q.chave} (${q.titular_nome || 'titular não informado'}). Ela só sai depois que você aprovar no app do Asaas.`, ok: 'Criar a transferência' }))) return
    await chamar('sinal-pix', { acao: 'saque_enviar', saque: q.id }); await ler()
  })
  const conferir = (q) => fazer('conf:' + q.id, async () => { await chamar('sinal-pix', { acao: 'saque_conferir', saque: q.id }); await ler() })
  const pagoPorFora = async (q) => {
    if (await confirmar({ titulo: `Marcar ${reais(q.liquido_cents)} como pago?`, texto: `Use quando você já fez o Pix para ${q.salao} por fora (pelo app do Asaas ou do banco). O salão é avisado de que o saque foi enviado.`, ok: 'Já paguei' })) fazer('pago:' + q.id, async () => { await rpc('sinal_saque_resolver', { saque: q.id, novo_status: 'pago', nota_: 'pago por fora pela Plataforma' }); await ler() })
  }
  const [recusando, setRecusando] = useState(null)   // { id, motivo }: o motivo aparece para o salão
  const recusar = (q) => fazer('rec:' + q.id, async () => { await rpc('sinal_saque_resolver', { saque: q.id, novo_status: 'recusado', nota_: recusando?.motivo?.trim() || null }); setRecusando(null); await ler() })
  const copiar = async (q) => { try { await navigator.clipboard.writeText(q.chave); setCopiado(q.id); setTimeout(() => setCopiado((v) => (v === q.id ? '' : v)), 2000) } catch { /* a chave está na tela */ } }

  return (
    <Portal><div className="modal-fundo plat-modal-fundo" onClick={onFechar}>
      <div className="modal-caixa plat-modal pc-cobrar pc-hist pc-sinal" onClick={(e) => e.stopPropagation()} data-teste="sinal-janela">
        <h3>Sinal por Pix <Pilula tom="ambar">Em teste</Pilula></h3>
        <p className="muted pc-hist-sub">O Pix da cliente entra na conta da MIMO e vira saldo do salão. Só o salão liberado aqui enxerga o recurso.</p>
        {erro && <div className="alert alert-error">{erro}</div>}

        <div className="pc-sinal-rolagem">
          <section>
            <h4>Taxa da MIMO e tarifa do saque</h4>
            <div className="pc-modos" role="radiogroup" aria-label="Como a MIMO cobra">
              <button type="button" role="radio" aria-checked={cfg.taxa_modo === 'pct'} className={cfg.taxa_modo === 'pct' ? 'ativo' : ''} onClick={() => setCfg((x) => ({ ...x, taxa_modo: 'pct' }))}><span><b>Porcentagem</b><small>Uma parte de cada sinal</small></span></button>
              <button type="button" role="radio" aria-checked={cfg.taxa_modo === 'fixo'} className={cfg.taxa_modo === 'fixo' ? 'ativo' : ''} onClick={() => setCfg((x) => ({ ...x, taxa_modo: 'fixo' }))}><span><b>Valor fixo</b><small>O mesmo valor em todo sinal</small></span></button>
            </div>
            <div className="pc-sinal-campos">
              <label>Porcentagem (%)<input value={cfg.taxa_pct} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, taxa_pct: e.target.value }))} data-teste="sinal-pct" /></label>
              <label>Valor fixo (R$)<input value={cfg.fixo} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, fixo: e.target.value }))} /></label>
              <label>Tarifa do saque (R$)<input value={cfg.saque} inputMode="decimal" onChange={(e) => setCfg((x) => ({ ...x, saque: e.target.value }))} /></label>
              <button type="button" className="btn btn-primary" onClick={salvar} disabled={!!indo} data-teste="sinal-salvar-taxa">{indo === 'cfg' ? <LoaderCircle size={15} className="girando" /> : null} Salvar</button>
            </div>
            <p className="pc-nota">Vale só o campo do modo escolhido. A taxa nova vale para os sinais pagos a partir de agora; os anteriores ficam com a taxa da época. A tarifa do Pix (do Asaas) é sempre descontada do salão.</p>
          </section>

          <section>
            <h4>Saques</h4>
            {(d.saques ?? []).length === 0 ? <p className="muted">Nenhum saque pedido ainda.</p> : (
              <ul className="pc-hist-lista">{d.saques.map((q) => { const [rot, tom] = SAQUE[q.status] ?? [q.status, 'cinza']; const aberto = q.status === 'solicitado' || q.status === 'aguardando_aprovacao'; return (
                <li key={q.id} data-teste="sinal-saque">
                  <div className="pc-hist-topo"><b>{q.salao}</b><span className="muted">{reais(q.liquido_cents)} a enviar · saque de {reais(q.valor_cents)}, tarifa {reais(q.tarifa_cents)}</span><time className="muted">{haQuanto(q.solicitado_em)}</time></div>
                  <div className="pc-hist-etiquetas"><Pilula tom={tom}>{rot}</Pilula>{q.nota && <small className="muted">{q.nota}</small>}</div>
                  {q.erro && <small className="pc-hist-erro">{q.erro}</small>}
                  <div className="pc-hist-pix"><small className="muted">Chave {TIPO[q.chave_tipo] ?? q.chave_tipo} · titular {q.titular_nome || 'não informado'}</small><div><code>{q.chave}</code><button type="button" className="btn btn-ghost btn-mini" onClick={() => copiar(q)}>{copiado === q.id ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}</button></div></div>
                  {aberto && <div className="pc-sinal-acoes">
                    {q.status === 'solicitado' && <button type="button" className="btn btn-primary btn-mini" onClick={() => enviar(q)} disabled={!!indo} data-teste="saque-enviar">{indo === 'env:' + q.id ? <LoaderCircle size={13} className="girando" /> : <Send size={13} />} Enviar pelo Asaas</button>}
                    {q.status === 'aguardando_aprovacao' && <button type="button" className="btn btn-primary btn-mini" onClick={() => conferir(q)} disabled={!!indo}>{indo === 'conf:' + q.id ? <LoaderCircle size={13} className="girando" /> : <RefreshCw size={13} />} Conferir se já saiu</button>}
                    <button type="button" className="btn btn-ghost btn-mini" onClick={() => pagoPorFora(q)} disabled={!!indo} data-teste="saque-pago">Já paguei por fora</button>
                    <button type="button" className="btn btn-ghost btn-mini" onClick={() => setRecusando({ id: q.id, motivo: '' })} disabled={!!indo}>Recusar</button>
                  </div>}
                  {recusando?.id === q.id && <div className="pc-sinal-recusa">
                    <input value={recusando.motivo} maxLength={200} autoFocus placeholder="Motivo (aparece para o salão)" onChange={(e) => setRecusando((r) => ({ ...r, motivo: e.target.value }))} />
                    <button type="button" className="btn btn-perigo btn-mini" onClick={() => recusar(q)} disabled={!!indo}>Recusar: o valor volta ao saldo</button>
                    <button type="button" className="plat-link" onClick={() => setRecusando(null)}>Cancelar</button>
                  </div>}
                </li>
              ) })}</ul>
            )}
          </section>

          <section>
            <h4>Salões</h4>
            <ul className="pc-sinal-saloes">{(d.saloes ?? []).map((s) => (
              <li key={s.id} data-teste="sinal-salao">
                <div><b>{s.nome}</b>
                  <small className="muted">{!s.liberado ? 'não liberado' : s.no_ar ? 'cobrando sinal' : !s.termo_aceito_em ? 'liberado · falta aceitar o termo' : !s.chave_tipo ? 'liberado · falta a chave Pix' : !s.chave_confere ? `liberado · chave não confere (${s.titular_nome || 'titular não informado'})` : 'liberado · pronto, sem cobrar agora'}{Number(s.saldo_cents) !== 0 ? ` · saldo ${reais(s.saldo_cents)}` : ''}</small>
                </div>
                {s.liberado && s.chave_tipo && !s.chave_confere && <button type="button" className="plat-link" onClick={() => confirmarChave(s)} disabled={!!indo}>Confirmar a chave</button>}
                <label className="switch" title={s.liberado ? 'Tirar' : 'Liberar'}><input type="checkbox" checked={Boolean(s.liberado)} disabled={!!indo} onChange={(e) => liberar(s, e.target.checked)} aria-label={`Liberar o Sinal por Pix para ${s.nome}`} /><span></span></label>
              </li>
            ))}</ul>
          </section>
        </div>
        <div className="modal-acoes"><button className="btn btn-ghost" onClick={onFechar}>Fechar</button></div>
      </div>
    </div></Portal>
  )
}
