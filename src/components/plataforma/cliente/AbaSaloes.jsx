import { Link } from 'react-router-dom'
import { Painel, Pilula, Vazio } from '../Pecas'
import { dia } from '../../../lib/clientesNaPlataforma'
import { Store, Split } from 'lucide-react'

const COMO = { qr: 'QR code', link: 'link do salão', codigo: 'código do salão', cadastro: 'cadastro', guia: 'guia de salões' }

// Salões: onde ela está, como entrou e os números em cada um. Ficha do salão ligada à conta pode ser separada.
export default function AbaSaloes({ d, acoes }) {
  const conta = d.cadastro.tipo === 'conta', pode = Array.isArray(d.acessos)
  return (
    <Painel titulo="Salões que ela frequenta" sub={d.saloes.length ? '' : 'Nenhum salão ainda.'}>
      {d.saloes.length === 0 ? <Vazio>Ela ainda não entrou na agenda de nenhum salão.</Vazio> : <ul className="plat-cli-saloes">
        {d.saloes.map((s) => (
          <li key={s.salao_id}>
            <div className="plat-cli-salao-nome"><Store size={16} /><Link className="plat-link" to={'/plataforma/saloes/' + s.salao_id}><strong>{s.nome}</strong></Link>
              {s.saiu_em ? <Pilula tom="cinza">saiu em {dia(s.saiu_em)}</Pilula> : s.vinculo_em ? <Pilula tom="menta">na agenda pelo app</Pilula> : <Pilula tom="roxo">só na ficha do salão</Pilula>}
            </div>
            <dl>
              <div><dt>Entrou</dt><dd>{s.vinculo_em ? `${dia(s.vinculo_em)}${s.como ? ` · ${COMO[s.como] ?? s.como}` : ''}` : s.ficha_id ? 'cadastrada pelo salão' : '—'}</dd></div>
              <div><dt>Atendimentos</dt><dd>{s.atendimentos}</dd></div>
              <div><dt>Último</dt><dd>{s.ultimo ? dia(s.ultimo) : '—'}</dd></div>
              <div><dt>Próximo</dt><dd>{s.proximo ? dia(s.proximo) : '—'}</dd></div>
            </dl>
            {conta && s.ficha_id && <p className="plat-cli-ligada"><span>O salão também tem uma ficha dela, ligada a esta conta.</span>{pode && <button type="button" className="btn btn-ghost btn-mini" onClick={() => acoes.separar(s)}><Split size={13} /> Separar</button>}</p>}
          </li>
        ))}
      </ul>}
    </Painel>
  )
}
