import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Painel, Pilula } from './Pecas'
import { formatarFone } from '../../lib/fone'
import { KeyRound, Trash2 } from 'lucide-react'

// 4.79 (migração 293): a entrada da cliente pelo código do WhatsApp. A chave geral e os números da MIMO que mandam o
// código (instâncias da Evolution já conectadas). O envio sorteia entre os ativos e, se um falhar, tenta o próximo;
// sem nenhum cadastrado, sai pelo número da casa.
export default function CodigoDeEntrada() {
  const [d, setD] = useState(null)
  const [erro, setErro] = useState('')
  const [novo, setNovo] = useState({ instancia: '', numero: '', rotulo: '' })
  const carregar = () => supabase.rpc('codigo_canais_listar').then(({ data, error }) => { if (error) setErro(/codigo_canais_listar|schema cache/.test(error.message) ? 'Falta aplicar a migração 293 no banco (opção B).' : error.message); else { setErro(''); setD(data) } })
  useEffect(() => { carregar() }, [])

  async function ligar(v) {
    const { error } = await supabase.rpc('definir_config_publica', { chave_: 'entrar_por_codigo', valor_: v ? 'ligado' : 'desligado' })
    if (error) setErro(error.message); else carregar()
  }
  async function salvar(c, mudanca = {}) {
    const x = { ...c, ...mudanca }
    const { error } = await supabase.rpc('codigo_canal_salvar', { instancia_: x.instancia, numero_: x.numero || null, rotulo_: x.rotulo || null, ativo_: x.ativo ?? true })
    if (error) setErro(error.message); else carregar()
  }
  async function adicionar(e) {
    e.preventDefault()
    if (!novo.instancia.trim()) { setErro('Diga o nome da instância, igual está na Evolution.'); return }
    await salvar({ ...novo, ativo: true })
    setNovo({ instancia: '', numero: '', rotulo: '' })
  }
  async function apagar(c) {
    const { error } = await supabase.rpc('codigo_canal_apagar', { instancia_: c.instancia })
    if (error) setErro(error.message); else carregar()
  }

  const canais = d?.canais ?? []
  return (
    <Painel Icon={KeyRound} titulo="Entrada pelo código do WhatsApp" sub="A cliente sem conta confirma o número com um código de 6 dígitos antes de entrar.">
      {erro && <div className="alert alert-error">{erro}</div>}
      {d && (
        <div className="plat-codigo" data-teste="plat-codigo">
          <label className="cfg-chave"><input type="checkbox" checked={Boolean(d.ligado)} onChange={(e) => ligar(e.target.checked)} /> <span>{d.ligado ? 'Ligado: sem código ninguém novo entra' : 'Desligado: vale o cadastro de antes (nome e WhatsApp, sem confirmar)'}</span></label>
          <p className="muted">Códigos pedidos nas últimas 24 horas: <b>{d.codigos_24h}</b>. {canais.length === 0 ? `Nenhum número cadastrado: o código sai pelo número da casa${d.casa ? ` (${d.casa})` : ', que não está definido'}.` : 'O envio sorteia entre os números ativos.'}</p>
          {canais.length > 0 && (
            <table className="plat-tabela"><thead><tr><th>Número</th><th>Instância</th><th>Enviados</th><th>Situação</th><th /></tr></thead><tbody>
              {canais.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.rotulo || (c.numero ? formatarFone(String(c.numero).replace(/^55/, '')) : 'sem número')}</strong>{c.rotulo && c.numero ? <small className="muted"> · {formatarFone(String(c.numero).replace(/^55/, ''))}</small> : null}</td>
                  <td className="mono">{c.instancia}</td>
                  <td>{c.enviados}</td>
                  <td>{!c.ativo ? <Pilula tom="cinza">Pausado</Pilula> : c.falhas_seguidas >= 3 ? <Pilula tom="carmim">Falhando</Pilula> : <Pilula tom="menta">Ativo</Pilula>}{c.ultimo_erro ? <small className="muted plat-codigo-erro"> {c.ultimo_erro}</small> : null}</td>
                  <td className="plat-codigo-acoes">
                    <button type="button" className="plat-link" onClick={() => salvar(c, { ativo: !c.ativo })}>{c.ativo ? 'Pausar' : 'Ativar'}</button>
                    <button type="button" className="icon-btn" onClick={() => apagar(c)} aria-label={`Tirar ${c.instancia}`} title="Tirar da lista"><Trash2 size={15} /></button>
                  </td>
                </tr>
              ))}
            </tbody></table>
          )}
          <form className="plat-codigo-novo" onSubmit={adicionar}>
            <label>Instância na Evolution<input value={novo.instancia} onChange={(e) => setNovo({ ...novo, instancia: e.target.value })} placeholder="mimo-codigo-2" data-teste="plat-codigo-instancia" /></label>
            <label>Número do chip<input value={formatarFone(novo.numero)} onChange={(e) => setNovo({ ...novo, numero: e.target.value.replace(/\D/g, '').slice(0, 11) })} inputMode="tel" placeholder="(13) 99999-0000" /></label>
            <label>Apelido (opcional)<input value={novo.rotulo} onChange={(e) => setNovo({ ...novo, rotulo: e.target.value })} placeholder="Chip 2" maxLength={30} /></label>
            <button type="submit" className="btn btn-primary">Adicionar número</button>
          </form>
          <small className="muted">A instância precisa já estar criada e conectada na Evolution. O número do chip serve para o plano B: se o código não chegar, a cliente chama esse número e recebe o código na resposta.</small>
        </div>
      )}
    </Painel>
  )
}
