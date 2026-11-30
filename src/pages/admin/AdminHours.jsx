import { useEffect, useState } from 'react'
import AdminShell from '../../components/AdminShell'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'

const DIAS = [
  'Domingo',
  'Segunda',
  'Terça',
  'Quarta',
  'Quinta',
  'Sexta',
  'Sábado',
]

export default function AdminHours() {
  const { salao } = useAuth()
  const [hours, setHours] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
  }, [salao])

  useEffect(() => {
    if (!salao?.id) return
    supabase
      .from('business_hours')
      .select('*')
      .eq('salon_id', salao.id)
      .order('weekday')
      .then(({ data, error }) => {
        if (error) {
          setError('Erro ao carregar horários: ' + error.message)
        } else {
          // 4.64: o salão que ainda não definiu horário (cadastro feito pela Plataforma, antes do passo de horários)
          // abre com uma semana padrão para ajustar e salvar, em vez de um erro
          const tem = new Map(data.map((h) => [h.weekday, h]))
          if (data.length === 0) setInfo('Este salão ainda não tem horário definido. Ajuste a semana abaixo e salve.')
          setHours(
            [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
              const h = tem.get(weekday)
              return h
                ? { ...h, start_time: h.start_time.slice(0, 5), end_time: h.end_time.slice(0, 5) }
                : { weekday, open: weekday !== 0, start_time: '09:00', end_time: '18:00' }
            }),
          )
        }
        setLoading(false)
      })
  }, [salao])

  function updateDay(weekday, patch) {
    setHours((prev) =>
      prev.map((h) => (h.weekday === weekday ? { ...h, ...patch } : h)),
    )
    setInfo('')
  }

  async function handleSave() {
    setError('')
    setInfo('')

    for (const h of hours) {
      if (h.open && h.start_time >= h.end_time) {
        setError(`${DIAS[h.weekday]}: o horário final precisa ser depois do inicial.`)
        return
      }
    }

    setSaving(true)
    // grava a semana inteira de uma vez (cria os dias que ainda não existem)
    const { error } = await supabase.rpc('onboarding_horarios', {
      salao: salao.id,
      horarios: hours.map((h) => ({ weekday: h.weekday, open: h.open, start_time: h.start_time, end_time: h.end_time })),
    })
    if (error) {
      setError('Erro ao salvar: ' + error.message)
      setSaving(false)
      return
    }
    setSaving(false)
    setInfo('Horários salvos.')
  }

  return (
    <AdminShell>
      <div className="page-head">
        <div>
          <h2>Horário padrão do salão</h2>
          <p className="muted">
            Vale para toda profissional que usa o horário do salão. O horário
            de cada uma fica em Equipe, na ficha dela.
          </p>
        </div>
      </div>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-info">{info}</div>}

      {loading ? (
        <p className="muted">Carregando…</p>
      ) : (
        hours.length > 0 && (
          <>
            <div className="hours-list">
              {hours.map((h) => (
                <div
                  key={h.weekday}
                  className={h.open ? 'card hours-row' : 'card hours-row closed'}
                >
                  <label className="switch">
                    <input
                      type="checkbox"
                      checked={h.open}
                      onChange={(e) =>
                        updateDay(h.weekday, { open: e.target.checked })
                      }
                    />
                    <span></span>
                  </label>

                  <span className="hours-dia">{DIAS[h.weekday]}</span>

                  {h.open ? (
                    <div className="hours-times">
                      <input
                        type="time"
                        value={h.start_time}
                        onChange={(e) =>
                          updateDay(h.weekday, { start_time: e.target.value })
                        }
                      />
                      <span className="muted">até</span>
                      <input
                        type="time"
                        value={h.end_time}
                        onChange={(e) =>
                          updateDay(h.weekday, { end_time: e.target.value })
                        }
                      />
                    </div>
                  ) : (
                    <span className="muted">Fechado</span>
                  )}
                </div>
              ))}
            </div>

            <div className="form-actions hours-save">
              <button
                className="btn btn-primary btn-block"
                onClick={handleSave}
                disabled={saving}
              >
                {saving ? 'Salvando…' : 'Salvar horários'}
              </button>
            </div>
          </>
        )
      )}
    </AdminShell>
  )
}
