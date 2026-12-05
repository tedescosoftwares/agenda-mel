import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { Painel, Pilula, Vazio } from './Pecas'
import { KeyRound, RefreshCw } from 'lucide-react'

// 4.82 (migrações 293 a 295): Plataforma › Mensagens › Código de entrada. A chave geral e os números da MIMO que
// mandam o código de 6 dígitos. A lista vem das instâncias que já existem na Evolution (as dos salões ficam de fora):
// é só marcar quais participam. O envio sorteia entre as marcadas e, se uma falhar, tenta a próxima; sem nenhuma
// marcada, sai pelo número da casa.
// 5.19.5: o número da casa (config whatsapp_instancia_casa) passa a ser escolhido aqui. É por ele que saem o convite
// de acesso da profissional e a reserva de quem tem número próprio; vazio, o convite por WhatsApp não sai.
const soNumeros = (t) => String(t ?? '').replace(/\D/g, '')
const ESTADO = { open: ['menta', 'Conectado'], connecting: ['ambar', 'Conectando'], close: ['carmim', 'Desconectado'] }

export default function CodigoDeEntrada() {
  const [d, setD] = useState(null)
  const [inst, setInst] = useState(null)   // as instâncias da MIMO na Evolution
  const [erro, setErro] = useState('')
  const [erroEvo, setErroEvo] = useState('')
  const [mexendo, setMexendo] = useState('')

  const carregar = () => supabase.rpc('codigo_canais_listar').then(({ data, error }) => { if (error) setErro(/codigo_canais_listar|schema cache/.test(error.message) ? 'Falta aplicar a migração 293 no banco (opção B).' : error.message); else { setErro(''); setD(data) } })
  const carregarInstancias = () => chamar('assistente', { acao: 'instancias_da_mimo' })
    .then((r) => { setInst(r?.instancias ?? []); setErroEvo(r?.ok === false ? (r.erro || 'A Evolution não respondeu.') : '') })
    .catch((e) => { setInst([]); setErroEvo(/ação|acao|desconhecid|qual salão/i.test(e?.message ?? '') ? 'Falta publicar as funções (opção 9) para listar as instâncias.' : (e?.message ?? 'Não deu para listar as instâncias.')) })
  useEffect(() => { carregar(); carregarInstancias() }, [])

  async function ligar(v) {
    const { error } = await supabase.rpc('definir_config_publica', { chave_: 'entrar_por_codigo', valor_: v ? 'ligado' : 'desligado' })
    if (error) setErro(error.message); else carregar()
  }
  async function usar(i, sim) {
    setMexendo(i.nome)
    const canal = (d?.canais ?? []).find((c) => c.instancia === i.nome)
    const { error } = sim || canal
      ? await supabase.rpc('codigo_canal_salvar', { instancia_: i.nome, numero_: soNumeros(i.numero) || canal?.numero || null, rotulo_: canal?.rotulo ?? null, ativo_: sim })
      : { error: null }
    setMexendo('')
    if (error) setErro(error.message); else carregar()
  }
  async function definirCasa(i) {
    if (!window.confirm(`Usar ${i.nome}${i.numero ? ` (${i.numero})` : ''} como o número da MIMO? É por ele que saem os convites de acesso das profissionais.`)) return
    setMexendo(i.nome)
    const { error } = await supabase.rpc('definir_config_publica', { chave_: 'whatsapp_instancia_casa', valor_: i.nome })
    setMexendo('')
    if (error) setErro(error.message); else { carregar(); carregarInstancias() }
  }
  async function tirar(c) {
    const { error } = await supabase.rpc('codigo_canal_apagar', { instancia_: c.instancia })
    if (error) setErro(error.message); else carregar()
  }

  const canais = d?.canais ?? []
  const doCanal = (nome) => canais.find((c) => c.instancia === nome)
  const ativos = canais.filter((c) => c.ativo)
  // canais marcados cuja instância sumiu da Evolution
  const orfaos = inst ? canais.filter((c) => !inst.some((i) => i.nome === c.instancia)) : []

  return (
    <Painel Icon={KeyRound} titulo="Código de entrada" sub="A cliente sem conta confirma o WhatsApp com um código de 6 dígitos, que a MIMO manda por um destes números.">
      {erro && <div className="alert alert-error">{erro}</div>}
      {d && (
        <div className="plat-codigo" data-teste="plat-codigo">
          <label className="cfg-chave"><input type="checkbox" checked={Boolean(d.ligado)} onChange={(e) => ligar(e.target.checked)} data-teste="plat-codigo-chave" /> <span>{d.ligado ? 'Ligado: sem código ninguém novo entra' : 'Desligado: vale o cadastro de antes (nome e WhatsApp, sem confirmar)'}</span></label>
          <p className="muted">
            {ativos.length === 0 ? `Nenhum número marcado: o código sai pelo número da casa${d.casa ? ` (${d.casa})` : ', que não está definido'}.` : `${ativos.length} ${ativos.length === 1 ? 'número marcado' : 'números marcados'}: o envio sorteia entre eles e, se um falhar, tenta o próximo.`}
            {' '}Códigos pedidos nas últimas 24 horas: <b>{d.codigos_24h}</b>.
          </p>

          {!d.casa && (
            <div className="alert alert-error" data-teste="plat-casa-falta">O número da MIMO não está definido: o convite de acesso das profissionais não sai pelo WhatsApp (o salão vê “envio não disponível”). Escolha um número conectado na lista abaixo, na coluna “Número da MIMO”.</div>
          )}
          <div className="plat-codigo-topo">
            <strong>Números da MIMO na Evolution</strong>
            <button type="button" className="plat-link" onClick={() => { carregar(); carregarInstancias() }}><RefreshCw size={13} aria-hidden="true" /> Atualizar</button>
          </div>
          {erroEvo && <div className="alert alert-info">{erroEvo}</div>}
          {inst === null ? <Vazio>Lendo as instâncias…</Vazio> : inst.length === 0 && !erroEvo ? <Vazio>Nenhuma instância da MIMO encontrada na Evolution.</Vazio> : (
            <table className="plat-tabela"><thead><tr><th>Usar</th><th>Instância</th><th>Número</th><th>Conexão</th><th>Códigos enviados</th><th>Número da MIMO</th></tr></thead><tbody>
              {inst.map((i) => {
                const c = doCanal(i.nome)
                const [tom, rotulo] = ESTADO[i.estado] ?? ['cinza', i.estado || 'sem estado']
                return (
                  <tr key={i.nome} data-teste="plat-codigo-instancia">
                    <td><input type="checkbox" checked={Boolean(c?.ativo)} disabled={mexendo === i.nome} onChange={(e) => usar(i, e.target.checked)} aria-label={`Usar ${i.nome} para mandar códigos`} /></td>
                    <td><strong className="mono">{i.nome}</strong>{i.casa ? <small className="muted"> · número da casa</small> : null}</td>
                    <td>{i.numero || <span className="muted">sem número</span>}</td>
                    <td><Pilula tom={tom}>{rotulo}</Pilula>{c?.ativo && c.falhas_seguidas >= 3 ? <small className="muted plat-codigo-erro">falhando: {c.ultimo_erro || 'não enviou'}</small> : null}</td>
                    <td>{c ? c.enviados : <span className="muted">—</span>}</td>
                    <td>{i.casa || d.casa === i.nome ? <Pilula tom="menta">É este</Pilula> : <button type="button" className="plat-link" disabled={mexendo === i.nome} onClick={() => definirCasa(i)} data-teste="plat-casa-definir">Definir este</button>}</td>
                  </tr>
                )
              })}
            </tbody></table>
          )}
          {orfaos.length > 0 && (
            <p className="muted">Marcados que não existem mais na Evolution: {orfaos.map((c) => <span key={c.id} className="plat-codigo-orfao"><b className="mono">{c.instancia}</b> <button type="button" className="plat-link" onClick={() => tirar(c)}>tirar</button></span>)}</p>
          )}
          <small className="muted">O número da MIMO manda os convites de acesso das profissionais e serve de reserva quando o número de um salão cai. Só aparecem os números da MIMO; os números dos salões nunca mandam código. Marque só instâncias conectadas. Mandar mensagem para quem nunca falou com o número pode levar o WhatsApp a bloquear o chip: repartir entre vários reduz o volume de cada um, mas não tira o risco.</small>
        </div>
      )}
    </Painel>
  )
}
