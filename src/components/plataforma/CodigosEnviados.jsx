import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Painel, Pilula, Vazio } from './Pecas'
import { History, RefreshCw, Copy, Check } from 'lucide-react'
import { SearchIcon } from '../icons'
import '../../cobranca-plataforma.css'

// 5.95.0 (migração 400): Plataforma › Mensagens › Código de entrada. Os códigos de 6 dígitos que saíram pelo WhatsApp:
// de que número da MIMO, para quem, por quê, e o que aconteceu. É por aqui que a equipe ajuda quem diz que não recebeu.
// O código fica visível por 24 horas (ele vale 10 minutos e só uma vez); a linha, por 30 dias.
const fone = (t) => {
  const d = String(t ?? '').replace(/\D/g, '')
  const n = d.startsWith('55') && d.length >= 12 ? d.slice(2) : d
  return n.length === 11 ? `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}` : n.length === 10 ? `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}` : t ? `+${d}` : '—'
}
const quando = (v) => new Date(v).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
const hora = (v) => new Date(v).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const MOTIVO = { entrar: ['Entrar na conta', 'já tem cadastro com este número'], cadastro: ['Cadastro novo', 'número ainda sem conta'] }
const MODO = { direto: 'a MIMO enviou', pedido: 'ela chamou a MIMO e recebeu na resposta' }
const PAPEL = { cliente: 'cliente', profissional: 'profissional', admin: 'dona', plataforma: 'equipe MIMO' }

function situacao(c) {
  if (!c.saiu) return ['O WhatsApp não saiu', 'carmim', c.erro]
  if (c.usado_em) return [`Usado às ${hora(c.usado_em)}`, 'menta', null]
  if (c.valendo) return ['Valendo (10 minutos)', 'ambar', 'ainda não foi digitado']
  return ['Não foi usado', 'cinza', 'venceu sem ser digitado']
}

export default function CodigosEnviados() {
  const [lista, setLista] = useState(null)
  const [busca, setBusca] = useState('')
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState('')
  const carregar = (b = busca) => supabase.rpc('plataforma_codigos_enviados', { busca: b.trim() || null, quantas: 100 }).then(({ data, error }) => {
    if (error) { setErro(/plataforma_codigos_enviados|schema cache/.test(error.message) ? 'Falta aplicar a migração 400 no banco (opção B).' : error.message); setLista([]); return }
    setErro(''); setLista(Array.isArray(data) ? data : [])
  })
  useEffect(() => {
    const t = setTimeout(() => carregar(busca), 250)
    const i = setInterval(() => carregar(busca), 20000)   // quem está ajudando uma cliente vê o código chegar sem recarregar
    return () => { clearTimeout(t); clearInterval(i) }
  }, [busca]) // eslint-disable-line react-hooks/exhaustive-deps
  async function copiar(c) {
    try { await navigator.clipboard.writeText(c.codigo); setCopiado(c.id); setTimeout(() => setCopiado((v) => (v === c.id ? '' : v)), 2000) } catch { /* sem área de transferência: o código está na tela */ }
  }

  return (
    <Painel Icon={History} titulo="Códigos enviados" sub="De que número saiu, para quem, por quê e o que aconteceu. O código aparece por 24 horas; a linha, por 30 dias.">
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="pc-cod-topo">
        <div className="plat-busca-local"><SearchIcon /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar pelo telefone…" inputMode="numeric" data-teste="codigos-busca" /></div>
        <button type="button" className="plat-link" onClick={() => carregar()}><RefreshCw size={13} aria-hidden="true" /> Atualizar</button>
      </div>
      {!lista ? <Vazio>Carregando…</Vazio> : lista.length === 0 ? <Vazio>{busca.trim() ? 'Nenhum código para esse telefone.' : 'Nenhum código enviado ainda (o registro começa a partir desta versão).'}</Vazio> : (
        <div className="plat-tabela-rolagem">
          <table className="plat-tabela pc-cod" data-teste="codigos-enviados"><thead><tr><th>Quando</th><th>Para quem</th><th>Saiu de</th><th>Por quê</th><th>Código</th><th>O que deu</th></tr></thead><tbody>
            {lista.map((c) => {
              const [rot, tom, detalhe] = situacao(c)
              const [porque, porqueDetalhe] = MOTIVO[c.motivo] ?? [c.motivo, '']
              return (
                <tr key={c.id} data-teste="codigo-linha">
                  <td className="muted">{quando(c.em)}</td>
                  <td><strong>{fone(c.telefone)}</strong><small className="muted pc-cod-sub">{c.para_nome ? `${c.para_nome}${c.para_papel ? ` · ${PAPEL[c.para_papel] ?? c.para_papel}` : ''}` : 'sem conta ainda'}</small></td>
                  <td>{c.de_nome || <span className="muted">nenhum número</span>}<small className="muted pc-cod-sub">{c.de_numero ? fone(c.de_numero) : c.instancia || ''}{c.modo ? `${c.de_numero || c.instancia ? ' · ' : ''}${MODO[c.modo] ?? c.modo}` : ''}</small></td>
                  <td>{porque}<small className="muted pc-cod-sub">{porqueDetalhe}</small></td>
                  <td>{c.codigo
                    ? <span className="pc-cod-valor"><code data-teste="codigo-valor">{c.codigo}</code><button type="button" className="plat-btn-ico" title="Copiar o código" aria-label={`Copiar o código ${c.codigo}`} onClick={() => copiar(c)}>{copiado === c.id ? <Check size={14} /> : <Copy size={14} />}</button></span>
                    : <span className="muted">apagado</span>}</td>
                  <td><Pilula tom={tom}>{rot}</Pilula>{detalhe && <small className="muted pc-cod-sub">{detalhe}</small>}</td>
                </tr>
              )
            })}
          </tbody></table>
        </div>
      )}
      <small className="muted">Quem tem acesso à Plataforma consegue entrar na conta da pessoa enquanto o código está valendo. Use só para ajudar quem pediu.</small>
    </Painel>
  )
}
