import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Shell from '../../components/plataforma/Shell'
import { Cabecalho, Kpi, Painel, Pilula, Vazio, Iniciais } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { linkDaCliente, dia, FILTROS_DA_LISTA, csvDasClientes } from '../../lib/clientesNaPlataforma'
import { useDialogo } from '../../context/DialogoContext'
import { UsersIcon, SearchIcon } from '../../components/icons'
import { Smartphone, NotebookPen, Store, CalendarClock, X, Star, Download } from 'lucide-react'
import '../../plataforma-clientes.css'

const POR_PAGINA = 25

// Clientes (5.128.0, migração 436): todas as clientes de todos os salões numa lista só. Quem tem conta no app
// e quem o salão cadastrou só com nome e telefone. A busca, o filtro e a paginação são do banco.
export default function Clientes() {
  const [q, setQ] = useSearchParams()
  const salao = q.get('salao') || null
  const [busca, setBusca] = useState(q.get('q') || '')
  const [tipo, setTipo] = useState('todas')
  const [filtro, setFiltro] = useState(null)   // 5.130.0 (439): nota baixa, com falta, sumida, com horário
  const [exportando, setExportando] = useState(false)
  const { confirmar, avisar } = useDialogo()
  const [pagina, setPagina] = useState(1)
  const [r, setR] = useState(null)
  const [erro, setErro] = useState('')
  const [saloes, setSaloes] = useState([])

  useEffect(() => { supabase.rpc('plataforma_saloes').then(({ data }) => setSaloes(data ?? []), () => {}) }, [])
  useEffect(() => {
    let vivo = true
    const t = setTimeout(() => {
      supabase.rpc('plataforma_clientes', { busca: busca.trim() || null, tipo_: tipo, salao_: salao, pagina, por_pagina: POR_PAGINA, ...(filtro ? { filtro_: filtro } : {}) })
        .then(({ data, error }) => { if (!vivo) return; setErro(error ? 'Não foi possível carregar as clientes. Se as migrações 436 a 439 ainda não foram aplicadas, rode a opção B.' : ''); setR(error ? { linhas: [], total: 0, contas: 0, fichas: 0 } : data) })
    }, 250)
    return () => { vivo = false; clearTimeout(t) }
  }, [busca, tipo, salao, pagina, filtro])

  const mudar = (f) => { f(); setPagina(1) }
  const trocarSalao = (id) => mudar(() => { const n = new URLSearchParams(q); if (id) n.set('salao', id); else n.delete('salao'); setQ(n, { replace: true }) })
  const nomeDoSalao = saloes.find((s) => s.id === salao)?.nome
  const linhas = r?.linhas ?? []
  const paginas = Math.max(1, Math.ceil((r?.total ?? 0) / POR_PAGINA))
  const de = (r?.total ?? 0) === 0 ? 0 : (pagina - 1) * POR_PAGINA + 1

  // a planilha sai do navegador; o banco só guarda quem exportou, quantas linhas e com que filtro
  async function exportar() {
    const total = r?.total ?? 0
    if (!total) return
    const sim = await confirmar({ titulo: `Exportar ${total.toLocaleString('pt-BR')} ${total === 1 ? 'cliente' : 'clientes'}?`, ok: 'Exportar planilha',
      texto: `A planilha leva nome, telefone e e-mail de cada uma, do jeito que a lista está filtrada agora${total > 5000 ? ' (as 5.000 mais recentes)' : ''}. A exportação fica registrada com o seu nome. Guarde o arquivo com cuidado.` })
    if (!sim) return
    setExportando(true)
    try {
      const todas = []
      for (let p = 1; p <= 10; p++) {
        const { data, error } = await supabase.rpc('plataforma_clientes', { busca: busca.trim() || null, tipo_: tipo, salao_: salao, pagina: p, por_pagina: 500, ...(filtro ? { filtro_: filtro } : {}) })
        if (error) throw error
        todas.push(...(data?.linhas ?? []))
        if ((data?.linhas ?? []).length < 500) break
      }
      const url = URL.createObjectURL(new Blob([csvDasClientes(todas)], { type: 'text/csv;charset=utf-8' }))
      const a = document.createElement('a'); a.href = url; a.download = `clientes-mimo-${new Date().toISOString().slice(0, 10)}.csv`; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 2000)
      const { error } = await supabase.rpc('plataforma_clientes_exportou', { quantas: todas.length, filtros: { busca: busca.trim() || null, tipo, salao: nomeDoSalao || null, filtro } })
      if (error) throw error
    } catch { await avisar({ titulo: 'Não deu para exportar', texto: 'Se as migrações 438 e 439 ainda não foram aplicadas, rode a opção B e tente de novo.' }) }
    setExportando(false)
  }

  return (
    <Shell>
      <Cabecalho titulo="Clientes" sub="Todas as clientes de todos os salões: quem tem conta no app e quem o salão cadastrou." direita={<span />} />
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="plat-cli-kpis">
        <Kpi Icon={UsersIcon} cor="rosa" n={r ? (r.contas + r.fichas).toLocaleString('pt-BR') : '…'} rotulo="clientes" sub={busca.trim() || salao ? 'neste filtro' : 'em toda a MIMO'} />
        <Kpi Icon={Smartphone} cor="menta" n={r ? r.contas.toLocaleString('pt-BR') : '…'} rotulo="com conta no app" sub="entram e marcam sozinhas" />
        <Kpi Icon={NotebookPen} cor="roxo" n={r ? r.fichas.toLocaleString('pt-BR') : '…'} rotulo="sem conta" sub="cadastradas pelo salão" />
      </div>

      <Painel titulo="" className="sem-cabecalho">
        <div className="plat-cli-filtros">
          <div className="plat-busca-local"><SearchIcon /><input value={busca} onChange={(e) => mudar(() => setBusca(e.target.value))} placeholder="Buscar por nome, telefone ou e-mail…" data-teste="cli-plat-busca" /></div>
          <label className="plat-cli-salao"><Store size={15} aria-hidden="true" />
            <select value={salao || ''} onChange={(e) => trocarSalao(e.target.value)} aria-label="Filtrar por salão">
              <option value="">Todos os salões</option>
              {saloes.map((s) => <option key={s.id} value={s.id}>{s.nome}</option>)}
            </select>
          </label>
          <button type="button" className="btn btn-ghost plat-cli-exportar" onClick={exportar} disabled={exportando || !(r?.total > 0)} data-teste="cli-plat-exportar"><Download size={15} /> {exportando ? 'Exportando…' : 'Exportar'}</button>
        </div>
        <div className="plat-chips plat-cli-chips">
          {[['todas', `Todas ${r ? r.contas + r.fichas : ''}`], ['conta', `Com conta ${r?.contas ?? ''}`], ['ficha', `Sem conta ${r?.fichas ?? ''}`]].map(([k, rot]) => (
            <button key={k} className={'plat-chip' + (tipo === k ? ' ativo' : '')} onClick={() => mudar(() => setTipo(k))}>{rot}</button>
          ))}
          {salao && <button className="plat-chip plat-cli-tira" onClick={() => trocarSalao('')}><X size={13} /> {nomeDoSalao || 'Salão'}</button>}
        </div>
        {r?.por_filtro && <div className="plat-chips plat-cli-chips plat-cli-atencao">
          <span className="muted">Quem precisa de atenção:</span>
          {FILTROS_DA_LISTA.map(([k, rot]) => <button key={k} className={'plat-chip' + (filtro === k ? ' ativo' : '')} onClick={() => mudar(() => setFiltro(filtro === k ? null : k))} data-teste={'cli-plat-filtro-' + k}>{rot} {r.por_filtro[k] ?? 0}</button>)}
          {filtro && <button className="plat-link" onClick={() => mudar(() => setFiltro(null))}>Limpar</button>}
        </div>}

        <div className="plat-tabela-wrap">
          <table className="plat-tabela plat-cli-tabela">
            <thead><tr><th>Cliente</th><th>Contato</th><th>Salões</th><th>Atendimentos</th><th>Avaliações</th><th>Último</th><th>Próximo</th><th aria-label="Abrir" /></tr></thead>
            <tbody>
              {!r ? <tr><td colSpan={8}><Vazio>Carregando…</Vazio></td></tr>
                : linhas.length === 0 ? <tr><td colSpan={8}><Vazio>{busca.trim() ? `Nenhuma cliente com “${busca.trim()}”.` : 'Nenhuma cliente por aqui ainda.'}</Vazio></td></tr>
                : linhas.map((c) => (
                  <tr key={c.tipo + c.id}>
                    <td><div className="plat-pessoa"><Iniciais nome={c.nome} /><div>
                      <Link className="plat-link" to={linkDaCliente(c.tipo, c.id)}><strong>{c.nome}</strong></Link>
                      <small className="plat-cli-tipo">{c.tipo === 'conta' ? <Pilula tom="menta">com conta</Pilula> : <Pilula tom="roxo">sem conta</Pilula>}{c.de_teste && <Pilula tom="ambar">teste</Pilula>}<span className="muted">desde {dia(c.desde)}</span></small>
                    </div></div></td>
                    <td><div className="plat-contato"><span>{c.telefone || <span className="muted">sem telefone</span>}</span>{c.email && <small className="muted">{c.email}</small>}</div></td>
                    <td>{c.saloes ? <span className="plat-vinculo"><Store size={13} /> {c.saloes}</span> : <span className="muted">nenhum</span>}</td>
                    <td>{c.atendimentos > 0 ? <strong>{c.atendimentos}</strong> : <span className="muted">nenhum</span>}{c.faltas > 0 && <small className="plat-cli-faltas">{c.faltas} {c.faltas === 1 ? 'falta' : 'faltas'}</small>}</td>
                    <td>{c.avaliacoes > 0 ? <span className={'plat-cli-nota-lista' + (c.nota_media < 3 ? ' baixa' : '')}><Star size={13} className="cheia" /> <strong>{Number(c.nota_media).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</strong><small className="muted">{c.avaliacoes === 1 ? '1 avaliação' : `${c.avaliacoes} avaliações`}</small></span> : <span className="muted">—</span>}</td>
                    <td className="muted">{c.ultimo ? dia(c.ultimo) : '—'}</td>
                    <td>{c.proximo ? <span className="plat-cli-proximo"><CalendarClock size={13} /> {dia(c.proximo)}</span> : <span className="muted">—</span>}</td>
                    <td><Link className="plat-link" to={linkDaCliente(c.tipo, c.id)}>Abrir</Link></td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <div className="plat-paginacao">
          <span className="muted">{(r?.total ?? 0) === 0 ? 'Nenhuma cliente' : `${de} a ${de + linhas.length - 1} de ${r.total.toLocaleString('pt-BR')}`}</span>
          <div>
            <button disabled={pagina === 1} onClick={() => setPagina((p) => p - 1)} aria-label="Página anterior">‹</button>
            <button className="ativo" aria-current="page">{pagina}</button>
            <button disabled={pagina >= paginas} onClick={() => setPagina((p) => p + 1)} aria-label="Próxima página">›</button>
          </div>
        </div>
      </Painel>
    </Shell>
  )
}
