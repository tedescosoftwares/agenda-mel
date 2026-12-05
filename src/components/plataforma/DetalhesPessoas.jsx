import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase, isDemo } from '../../lib/supabase'
import { IndicadorInstalacao } from './InstalacoesPro'

export function useDetalhesPessoas(ids) {
  const chave = ids.join(',')
  const [estado, setEstado] = useState({ chave: '', dados: {}, erro: false })
  useEffect(() => {
    let ativo = true
    if (!chave || isDemo) return
    supabase.rpc('plataforma_pessoas_detalhes', { contas_: chave.split(',') })
      .then(({ data, error }) => { if (ativo) setEstado({ chave, dados: data || {}, erro: Boolean(error || !data) }) })
      .catch(() => { if (ativo) setEstado({ chave, dados: {}, erro: true }) })
    return () => { ativo = false }
  }, [chave])
  return estado.chave === chave ? estado : { dados: {}, erro: false }
}
export function destinoPessoa(d) {
  const raiz = '/plataforma/saloes/' + d.salao_id
  if (d.tipo === 'profissional') return raiz + '?aba=equipe&profissional=' + encodeURIComponent(d.ficha_id)
  if (d.tipo === 'cliente') return raiz + '?aba=clientes'
  return raiz + '?aba=cadastro'
}
export function linkPessoa(id, detalhe) {
  const ds = detalhe?.destinos || []
  const donas = ds.filter(d => d.tipo === 'dona')
  if (donas.length === 1 && ds.every(d => d.salao_id === donas[0].salao_id)) return destinoPessoa(donas[0])
  if (ds.length === 1 && ds[0].tipo === 'profissional') return destinoPessoa(ds[0])
  return '/plataforma/pessoas/' + id
}
export function AppDaPessoa({ detalhe, erro }) {
  if (erro) return <span className="muted">Indisponível</span>
  if (!detalhe || detalhe.sistemas === null) return <span className="muted">—</span>
  return <div><IndicadorInstalacao sistemas={detalhe.sistemas} />{detalhe.push_aparelhos !== undefined && <small style={{display:'block'}}><Link className="plat-link" to={'/plataforma/mensagens?aba=push&pessoa='+detalhe.id}>{Number(detalhe.push_aparelhos)>0 ? (Number(detalhe.push_pro_confirmado)>0?detalhe.push_pro_confirmado+' push Pro':detalhe.push_aparelhos+' push legado') : 'Sem push'} →</Link></small>}</div>
}
const papeis = { dona: 'Dona', profissional: 'Profissional', admin: 'Administração', recepcao: 'Recepção', cliente: 'Cliente' }
export function DestinosPessoa({ destinos }) {
  return destinos?.length ? <div style={{ display: 'grid', gap: '.4rem' }}>{destinos.map(d => <Link key={[d.salao_id,d.tipo,d.ficha_id].join(':')} className="plat-link" to={destinoPessoa(d)}>{d.nome} · {papeis[d.tipo] || d.tipo} →</Link>)}</div> : <span className="muted">Sem vínculo com salão.</span>
}
