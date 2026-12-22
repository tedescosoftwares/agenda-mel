import { Link, Navigate, useParams } from 'react-router-dom'
import Shell from '../../components/plataforma/Shell'
import { Cabecalho, Painel, Vazio } from '../../components/plataforma/Pecas'
import { useDetalhesPessoas, AppDaPessoa, DestinosPessoa } from '../../components/plataforma/DetalhesPessoas'
import { CLIENTES_NA_PLATAFORMA, linkDaCliente } from '../../lib/clientesNaPlataforma'

export default function Pessoa() {
  const { id } = useParams()
  const { dados, erro } = useDetalhesPessoas([id])
  const p = dados[id]
  // 5.128.0: a cliente tem a ficha completa (agendamentos, mensagens, salões) em Clientes
  if (CLIENTES_NA_PLATAFORMA && p?.papel === 'cliente') return <Navigate to={linkDaCliente('conta', id)} replace />
  return <Shell>
    <Cabecalho titulo={p?.nome || 'Ficha da pessoa'} sub="Cadastro, instalação e vínculos com salões." direita={<Link className="plat-link" to="/plataforma/pessoas">← Todas as pessoas</Link>} />
    {!p ? <Vazio>{erro ? 'Não foi possível consultar a ficha.' : 'Ficha ainda não disponível.'}</Vazio> : <>
      <Painel titulo="Cadastro">
        <dl className="plat-ficha">{[['Nome',p.nome],['E-mail',p.email],['Telefone',p.telefone],['Papel',p.papel]].map(([k,v]) => <div key={k}><dt>{k}</dt><dd>{v || '—'}</dd></div>)}<div><dt>{p.papel === 'cliente' ? 'App da cliente' : 'MIMO Pro'}</dt><dd><AppDaPessoa detalhe={p} /></dd></div></dl>
      </Painel>
      <Painel titulo="Salões e agendas vinculadas"><DestinosPessoa destinos={p.destinos} /></Painel>
    </>}
  </Shell>
}
