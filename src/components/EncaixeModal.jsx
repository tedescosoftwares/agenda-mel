import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDuracao, formatPreco } from '../lib/format'
import { formatDataLonga } from '../lib/booking'
import { useCategorias, agruparPorCategoria } from '../lib/categorias'
import Portal from './Portal'
import { useDialogo } from '../context/DialogoContext'
import { formatarFone } from '../lib/fone'

// Encaixe manual: a cliente ligou, apareceu na porta, ou simplesmente
// não usa o app. O horário entra na agenda do mesmo jeito.
// 4.0: horaInicial: o horário livre que a pessoa tocou na Agenda ("Livre até 12:00 · Encaixar")
export default function EncaixeModal({ professionalId, data, horaInicial = '', onFechar, onPronto }) {
  const [services, setServices] = useState(null) // null: carregando
  const { confirmar } = useDialogo()
  const cats = useCategorias()
  const [servicoId, setServicoId] = useState('')
  const [hora, setHora] = useState(horaInicial || '')
  const [nome, setNome] = useState('')
  const [telefone, setTelefone] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase
      .from('professional_services')
      .select('services (id, name, duration_minutes, price, active, categoria_id)')
      .eq('professional_id', professionalId)
      .then(({ data }) => {
        const lista = (data ?? [])
          .map((v) => v.services)
          .filter((s) => s?.active)
          .sort((a, b) => a.name.localeCompare(b.name))
        setServices(lista)
        if (lista.length) setServicoId(lista[0].id)
      })
  }, [professionalId])

  const carregando = services === null
  const lista = services ?? []
  const servico = lista.find((s) => s.id === servicoId)

  async function salvar(e) {
    e.preventDefault()
    setError('')

    if (!servicoId || !hora || !nome.trim()) {
      setError('Preencha o serviço, o horário e o nome.')
      return
    }

    setSalvando(true)
    // 4.73 (migração 292): a equipe pode marcar por cima de outro horário da mesma cliente, mas fica sabendo antes
    if (telefone.trim()) {
      const { data: outro } = await supabase.rpc('encaixe_cruza', { prof: professionalId, servico: servicoId, dia: data, inicio: hora, telefone: telefone.trim() }).then((r) => r, () => ({ data: null }))
      if (outro?.inicio) {
        const ok = await confirmar({ titulo: 'Ela já tem horário nesse intervalo', texto: `${nome.trim()} já tem ${outro.servico || 'um atendimento'} das ${outro.inicio} às ${outro.fim}${outro.profissional ? ` com ${outro.profissional.split(' ')[0]}` : ''}. Encaixar mesmo assim?`, ok: 'Encaixar mesmo assim' })
        if (!ok) { setSalvando(false); return }
      }
    }
    const { error } = await supabase.rpc('encaixar_atendimento', {
      prof: professionalId,
      servico: servicoId,
      dia: data,
      inicio: hora,
      nome_cliente: nome.trim(),
      telefone: telefone.trim() || null,
    })
    setSalvando(false)

    if (error) {
      setError(error.message)
      return
    }
    onPronto?.()
  }

  return (
    <Portal><div className="modal-fundo" onClick={onFechar}>
      <div className="card modal-caixa" onClick={(e) => e.stopPropagation()} role="dialog">
        <button className="modal-fechar" onClick={onFechar} aria-label="Fechar">
          ×
        </button>

        <h3>Encaixar atendimento</h3>
        <p className="muted modal-resumo">{formatDataLonga(data)}</p>

        <form className="form" onSubmit={salvar}>
          {!carregando && lista.length === 0 && (
            <div className="alert alert-info">Esta profissional ainda não tem serviço ligado a ela. Em Equipe, abra a ficha dela e marque os serviços que ela faz; depois o encaixe funciona.</div>
          )}
          <label>
            Serviço
            <select
              value={servicoId}
              onChange={(e) => setServicoId(e.target.value)}
              required
            >
              {lista.length === 0 && <option value="">{carregando ? 'Carregando…' : 'Nenhum serviço ativo'}</option>}
              {agruparPorCategoria(lista, cats).map((g) => (
                <optgroup key={g.id || 'outros'} label={g.nome}>
                  {g.itens.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} · {formatDuracao(s.duration_minutes)} ·{' '}
                      {formatPreco(s.price)}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>

          <label>
            Começa às
            <input
              type="time"
              value={hora}
              step={300}
              onChange={(e) => setHora(e.target.value)}
              required
            />
            {servico && hora && (
              <span className="muted campo-dica">
                Termina às {calcularFim(hora, servico.duration_minutes)}
              </span>
            )}
          </label>

          <label>
            Nome da cliente
            <input
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Como você anota na agenda"
              required
            />
          </label>

          <label>
            WhatsApp (opcional)
            <input
              type="tel"
              value={telefone}
              inputMode="numeric"
              onChange={(e) => setTelefone(formatarFone(e.target.value))}
              placeholder="(13) 99999-9999"
            />
          </label>

          {error && <div className="alert alert-error">{error}</div>}

          <p className="muted campo-dica">
            O encaixe pode cair fora da grade de horários, mas nunca por cima
            de outro atendimento.
          </p>

          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onFechar}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={salvando}>
              {salvando ? 'Encaixando…' : 'Encaixar'}
            </button>
          </div>
        </form>
      </div>
    </div></Portal>
  )
}

function calcularFim(hhmm, minutos) {
  const [h, m] = hhmm.split(':').map(Number)
  const total = h * 60 + m + minutos
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}
