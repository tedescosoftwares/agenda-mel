import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Painel, Vazio } from './Pecas'
import { FlaskConical } from 'lucide-react'

// 4.83 (migração 296): Plataforma › Pessoas › Números de teste. O WhatsApp é único no cadastro inteiro; os números
// desta lista ficam fora da regra e podem ter várias contas, para a equipe testar o cadastro de cliente com o
// próprio celular. A lista mora no banco (nenhum número fica no código).
const bonito = (t) => {
  const d = String(t ?? '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '')
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : t
}

export default function NumerosDeTeste() {
  const [lista, setLista] = useState(null)
  const [erro, setErro] = useState('')
  const [numero, setNumero] = useState('')
  const [rotulo, setRotulo] = useState('')
  const [salvando, setSalvando] = useState(false)

  const carregar = () => supabase.rpc('telefones_de_teste_listar').then(({ data, error }) => {
    if (error) { setLista([]); setErro(/telefones_de_teste_listar|schema cache/.test(error.message) ? 'Falta aplicar a migração 296 no banco (opção B).' : error.message) } else { setLista(data ?? []) }
  })
  useEffect(() => { carregar() }, [])

  async function salvar(e) {
    e.preventDefault()
    setSalvando(true); setErro('')
    const { data, error } = await supabase.rpc('telefone_de_teste_salvar', { telefone_: numero, rotulo_: rotulo || null })
    setSalvando(false)
    if (error) return setErro(error.message)
    if (data?.ok === false) return setErro(data.motivo)
    setNumero(''); setRotulo(''); carregar()
  }
  async function tirar(t) {
    setErro('')
    const { data, error } = await supabase.rpc('telefone_de_teste_apagar', { chave_: t.chave })
    if (error) return setErro(error.message)
    if (data?.ok === false) return setErro(data.motivo)
    carregar()
  }

  return (
    <Painel Icon={FlaskConical} titulo="Números de teste" sub="Estes WhatsApp podem ter mais de uma conta. Todos os outros continuam valendo para uma conta só.">
      <div className="plat-codigo" data-teste="plat-teste">
        {erro && <div className="alert alert-error">{erro}</div>}
        {lista === null ? <Vazio>Carregando…</Vazio> : lista.length === 0 ? <Vazio>Nenhum número de teste ainda.</Vazio> : (
          <ul className="plat-teste-lista">
            {lista.map((t) => (
              <li key={t.chave} data-teste="plat-teste-numero">
                <span><strong>{bonito(t.telefone)}</strong>{t.rotulo ? <small className="muted"> · {t.rotulo}</small> : null}<small className="muted plat-codigo-erro">{t.contas} {t.contas === 1 ? 'conta' : 'contas'}</small></span>
                <button type="button" className="plat-link" onClick={() => tirar(t)}>tirar</button>
              </li>
            ))}
          </ul>
        )}
        <form className="plat-teste-novo" onSubmit={salvar}>
          <input value={numero} onChange={(e) => setNumero(e.target.value)} placeholder="WhatsApp com DDD" inputMode="tel" aria-label="WhatsApp de teste" data-teste="plat-teste-campo" />
          <input value={rotulo} onChange={(e) => setRotulo(e.target.value)} placeholder="De quem é (opcional)" maxLength={40} aria-label="De quem é o número" />
          <button className="btn btn-mini" disabled={salvando || numero.replace(/\D/g, '').length < 10}>{salvando ? 'Salvando…' : 'Adicionar'}</button>
        </form>
        <small className="muted">Com um número daqui, o cadastro de cliente pelo site sempre cria uma conta nova. Entrar com WhatsApp e senha abre a conta mais antiga do número. Para tirar um número da lista, antes apague as contas de teste até sobrar uma.</small>
      </div>
    </Painel>
  )
}
