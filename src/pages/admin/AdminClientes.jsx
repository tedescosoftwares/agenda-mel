import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import EncaixeModal from '../../components/EncaixeModal'
import AdminShell from '../../components/AdminShell'
import { supabase } from '../../lib/supabase'
import { SearchIcon } from '../../components/icons'
import { useAuth } from '../../context/AuthContext'
import { useDialogo } from '../../context/DialogoContext'
import FichaCliente from '../../components/FichaCliente'
import FichaDoSalao from '../../components/FichaDoSalao'
import { formatarFone } from '../../lib/fone'
import { Pencil, BellOff, UserPlus, Trash2 } from 'lucide-react'

// A carteira do salão (053): quem está vinculada, quem trouxe, por qual
// serviço entrou e com quem faz hoje. A carteira é da casa — a
// profissional que sai não leva ninguém, e isto é o que mostra isso.
// por onde ela entrou na agenda do salão (vinculos.como)
const COMO = { qr: 'pelo QR do salão', link: 'pelo link', codigo: 'pelo código', cadastro: 'no cadastro', vitrine: 'pela página', agendamento: 'ao agendar', encaixe: 'por encaixe', whatsapp: 'pelo WhatsApp' }

export default function AdminClientes() {
  const { salao } = useAuth()
  const { confirmar, avisar } = useDialogo()
  const [clientes, setClientes] = useState([])
  const [busca, setBusca] = useState('')
  const [qr, setQr] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // 5.0 (migração 302): as clientes que o salão cadastrou (encaixe) e ainda não têm conta, e a ficha de cada uma neste salão
  const [semConta, setSemConta] = useState([])
  const [ficha, setFicha] = useState(null)   // { ficha_id } ou { client_id }
  const [recarga, setRecarga] = useState(0)
  // 5.6: "Nova cliente": o botão do meio da barra de baixo chega aqui como ?nova=1
  const [nova, setNova] = useState(false)
  const [params, setParams] = useSearchParams()
  const pediuNova = Boolean(params.get('nova'))
  useEffect(() => { if (pediuNova) { setParams({}, { replace: true }); setNova(true) } }, [pediuNova]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!salao?.id) return
    supabase.rpc('salao_clientes_sem_conta', { salao: salao.id }).then(({ data, error: e }) => setSemConta(e ? [] : data ?? []), () => setSemConta([]))
  }, [salao?.id, recarga])

  useEffect(() => {
    if (!salao?.id) return
    supabase.rpc('qr_do_salao', { salao: salao.id }).then(({ data }) => setQr(data ?? null), () => {})   // 4.69: a origem de cada uma
    supabase.rpc('clientes_do_salao', { salao: salao.id }).then(({ data, error: e }) => {
      if (e) setError('Erro ao carregar clientes: ' + e.message)
      else setClientes(data ?? [])
      setLoading(false)
    })
  }, [salao?.id, recarga])

  async function desvincular(c) {
    const ok = await confirmar({ titulo: `Desvincular ${c.nome.split(' ')[0]}?`, texto: 'Ela deixa de ver a agenda do salão. O histórico de atendimentos fica.', ok: 'Desvincular', perigo: true })
    if (!ok) return
    const { error: e } = await supabase.rpc('desvincular_cliente', { salao: salao.id, cliente: c.client_id })
    if (e) setError(e.message)
    else setClientes((l) => l.filter((x) => x.client_id !== c.client_id))
  }

  // 5.127.1 (migração 435): apagar a ficha da cliente sem conta direto da lista (o mesmo botão que há dentro da Ficha)
  async function apagarFicha(c) {
    const ok = await confirmar({ titulo: `Apagar ${c.nome}?`, texto: 'A ficha some da sua lista de clientes: nome, WhatsApp, endereço e observações. Os atendimentos que ela já fez continuam na agenda e nos seus números. Não dá para desfazer.', ok: 'Apagar cliente', perigo: true })
    if (!ok) return
    const { data, error: e } = await supabase.rpc('salao_cliente_apagar', { salao: salao.id, ficha: c.ficha_id })
    // o motivo aparece numa janela, na frente: a lista pode estar rolada e o aviso do alto da tela ficaria escondido
    if (e) { await avisar({ titulo: 'Não deu para apagar', texto: /salao_cliente_apagar|schema cache|could not find/i.test(e.message) ? 'Falta aplicar a migração 435 no banco para apagar a ficha.' : e.message }); return }
    if (data?.ok === false) { await avisar({ titulo: `Não deu para apagar ${c.nome}`, texto: data.motivo }); return }
    setRecarga((n) => n + 1)
  }

  const filtradas = useMemo(() => {
    const q = busca.trim().toLowerCase()
    if (!q) return clientes
    return clientes.filter((c) =>
      (c.nome || '').toLowerCase().includes(q) || (c.trazida_por || '').toLowerCase().includes(q),
    )
  }, [clientes, busca])
  const semContaFiltradas = useMemo(() => {
    const q = busca.trim().toLowerCase(); const d = busca.replace(/\D/g, '')
    if (!q) return semConta
    return semConta.filter((c) => (c.nome || '').toLowerCase().includes(q) || (d.length >= 3 && String(c.telefone ?? '').includes(d)))
  }, [semConta, busca])
  const foneBonito = (t) => (t ? formatarFone(String(t).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')) : '')

  return (
    <AdminShell>
      <div className="page-head">
        <div>
          <h2>Clientes</h2>
          <p className="muted">
            {clientes.length}{' '}
            {clientes.length === 1 ? 'cliente na agenda' : 'clientes na agenda'}
            {semConta.length > 0 ? ` · ${semConta.length} ${semConta.length === 1 ? 'cadastrada pelo salão, ainda sem conta' : 'cadastradas pelo salão, ainda sem conta'}` : ''}
          </p>
        </div>
        <button type="button" className="btn btn-primary cli-nova" onClick={() => setNova(true)} data-teste="cli-nova"><UserPlus size={17} /> Nova cliente</button>
      </div>

      <div className="search-box">
        <SearchIcon />
        <input
          type="search"
          placeholder="Buscar cliente…"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {loading ? (
        <p className="muted">Carregando…</p>
      ) : filtradas.length === 0 && semContaFiltradas.length === 0 ? (
        <div className="card empty-state">
          <p>{busca ? 'Nenhuma cliente encontrada.' : 'Nenhuma cliente ainda.'}</p>
          <p className="muted">
            {busca
              ? 'Tente outro nome.'
              : 'Quem entrar pelo QR, pelo link ou agendar aparece aqui.'}
          </p>
        </div>
      ) : (
        <div className="cliente-list">
          {filtradas.map((c) => (
            <div key={c.client_id} className="card cliente-row cliente-row-vinculo">
              <div className="avatar-iniciais">{iniciais(c.nome)}</div>
              <div className="cliente-info">
                <span className="cliente-nome"><span className="nome-txt">{c.nome}</span></span>
                <span className="muted cliente-meta">
                  {c.telefone || 'sem telefone'}
                  {' · '}
                  {c.ultima_visita ? `última visita ${formatData(c.ultima_visita)}` : 'nunca veio'}
                  {c.atendimentos ? ` · ${c.atendimentos} ${c.atendimentos === 1 ? 'atendimento' : 'atendimentos'}` : ''}
                </span>
                <FichaCliente atendimentos={c.atendimentos} faltas={c.faltas} cancelamentos={c.cancelamentos} tardios={c.cancelamentos_tardios} remarcacoes={c.remarcacoes} compacta />
                <span className="muted cliente-meta cliente-origem">
                  entrou {formatData(String(c.entrou_em).slice(0, 10))}
                  {c.trazida_por ? ` pela ${c.trazida_por.split(' ')[0]}${c.trazida_por_ativa ? '' : ' (ex-equipe)'}` : ' pelo salão'}
                  {COMO[qr?.origens?.[c.client_id]] ? ` · ${COMO[qr.origens[c.client_id]]}` : ''}
                  {qr?.ultima_leitura?.[c.client_id] ? ` · leu o QR em ${formatData(qr.ultima_leitura[c.client_id])}` : ''}
                  {c.servico_de_entrada ? ` · ${c.servico_de_entrada}` : ''}
                  {c.com_quem ? ` · faz com ${c.com_quem.split(' ')[0]}` : ''}
                </span>
              </div>
              <span className="cliente-acoes">
                <button className="btn-mini" onClick={() => setFicha({ client_id: c.client_id })} aria-label={`Ficha de ${c.nome}`} data-teste="cli-ficha"><Pencil size={13} /> Ficha</button>
                <button className="btn-mini btn-mini-nao" onClick={() => desvincular(c)} aria-label={`Desvincular ${c.nome}`}>Desvincular</button>
              </span>
            </div>
          ))}
          {semContaFiltradas.length > 0 && <h3 className="cliente-secao">Cadastradas pelo salão, ainda sem conta na MIMO</h3>}
          {semContaFiltradas.map((c) => (
            <div key={c.ficha_id} className="card cliente-row cliente-row-vinculo" data-teste="cli-sem-conta">
              <div className="avatar-iniciais">{iniciais(c.nome)}</div>
              <div className="cliente-info">
                <span className="cliente-nome"><span className="nome-txt">{c.nome}</span></span>
                <span className="muted cliente-meta">
                  {c.telefone ? foneBonito(c.telefone) : <><BellOff size={12} aria-hidden="true" /> sem WhatsApp: não recebe avisos</>}
                  {' · '}
                  {c.ultima_visita ? `última visita ${formatData(c.ultima_visita)}` : c.proximo ? `próximo horário ${formatData(c.proximo)}` : 'nunca veio'}
                  {c.atendimentos ? ` · ${c.atendimentos} ${c.atendimentos === 1 ? 'atendimento' : 'atendimentos'}` : ''}
                </span>
                <span className="muted cliente-meta cliente-origem">cadastrada em {formatData(String(c.cadastrada_em).slice(0, 10))} por encaixe{c.telefone ? ' · convidada a entrar na MIMO pelo WhatsApp' : ''}</span>
              </div>
              <span className="cliente-acoes">
                <button className="btn-mini" onClick={() => setFicha({ ficha_id: c.ficha_id })} aria-label={`Ficha de ${c.nome}`} data-teste="cli-ficha"><Pencil size={13} /> Ficha</button>
                <button className="btn-mini btn-mini-nao" onClick={() => apagarFicha(c)} aria-label={`Apagar ${c.nome}`} data-teste="cli-apagar"><Trash2 size={13} /> Apagar</button>
              </span>
            </div>
          ))}
        </div>
      )}
      {ficha && <FichaDoSalao salaoId={salao.id} salaoNome={salao.name} alvo={ficha} onFechar={() => setFicha(null)} onSalva={() => { setFicha(null); setRecarga((x) => x + 1) }} />}
      {nova && <EncaixeModal soCadastro soCliente salaoId={salao?.id} onFechar={() => setNova(false)} onCliente={() => { setNova(false); setRecarga((n) => n + 1) }} />}
    </AdminShell>
  )
}

function iniciais(nome) {
  if (!nome) return '?'
  const partes = nome.trim().split(/\s+/)
  const primeira = partes[0]?.charAt(0) ?? ''
  const ultima = partes.length > 1 ? partes[partes.length - 1].charAt(0) : ''
  return (primeira + ultima).toUpperCase()
}

function formatData(iso) {
  const [, m, d] = iso.split('-')
  return `${d}/${m}`
}
