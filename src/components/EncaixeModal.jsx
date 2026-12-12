import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { formatDuracao, formatPreco } from '../lib/format'
import { formatDataLonga } from '../lib/booking'
import { useCategorias, agruparPorCategoria } from '../lib/categorias'
import Portal from './Portal'
import { useDialogo } from '../context/DialogoContext'
import { formatarFone, foneValido } from '../lib/fone'
import { UserCheck, UserPlus, Search, ArrowLeft, MessageCircle, BellOff, Check, Lock } from 'lucide-react'

// Encaixe manual: a cliente ligou, apareceu na porta, ou simplesmente
// não usa o app. O horário entra na agenda do mesmo jeito.
// 4.0: horaInicial: o horário livre que a pessoa tocou na Agenda ("Livre até 12:00 · Encaixar")
// 5.0 (migração 302): todo encaixe é para uma cliente do salão. Primeiro a pergunta: cliente já cadastrada (busca nas
// clientes do salão) ou nova cliente (nome, sobrenome e WhatsApp; dá para marcar "sem WhatsApp", com o aviso de que ela
// não recebe comunicação nenhuma). Depois o serviço e o horário, como antes. A cliente nova sem conta recebe uma
// mensagem com o horário e o convite para entrar na MIMO. Num banco sem a 302, vale o formulário antigo (nome solto).
// 5.0: `soCliente` (com `salaoId`): só a etapa "para quem é", antes de a agenda do salão perguntar com qual profissional;
// devolve a cliente em onCliente. `clienteInicial`: a cliente já escolhida nessa etapa (o modal abre direto no horário).
export default function EncaixeModal({ professionalId, data, horaInicial = '', onFechar, onPronto, salaoId: salaoDado = null, soCliente = false, soCadastro = false, onCliente, clienteInicial = null, onTrocarCliente, onFecharHorario = null }) {
  const [services, setServices] = useState(null) // null: carregando
  const { confirmar } = useDialogo()
  const cats = useCategorias()
  const [servicoId, setServicoId] = useState('')
  const [hora, setHora] = useState(horaInicial || '')
  const [nome, setNome] = useState('')
  const [telefone, setTelefone] = useState('')
  const [salvando, setSalvando] = useState(false)
  const [error, setError] = useState('')
  // 5.0: para quem é. passo: 'quem' | 'buscar' | 'nova' | 'cadastrada' | 'horario'. legado: o banco não tem a 302
  const { avisar } = useDialogo()
  const [salaoId, setSalaoId] = useState(salaoDado)
  const [legado, setLegado] = useState(false)   // clienteInicial nulo vindo da etapa só da cliente também cai aqui
  const [passo, setPassoCru] = useState(clienteInicial ? 'horario' : soCadastro ? 'nova' : 'quem')
  const [cliente, setCliente] = useState(clienteInicial)
  // na etapa só da cliente, "seguir para o horário" entrega a cliente a quem abriu
  const setPasso = (p, c) => { if (p === 'horario' && soCliente) { onCliente?.(c ?? cliente); return } setPassoCru(p) }   // { ficha_id, client_id, nome, telefone, tem_conta, sem_whatsapp, nova }
  const [busca, setBusca] = useState('')
  const [achadas, setAchadas] = useState(null)
  const [sobrenome, setSobrenome] = useState('')
  const [semZap, setSemZap] = useState(false)
  useEffect(() => {
    if (salaoDado || !professionalId) return
    supabase.from('professionals').select('salon_id').eq('id', professionalId).maybeSingle().then(({ data }) => setSalaoId(data?.salon_id ?? null), () => {})
  }, [professionalId, salaoDado])
  // a busca das clientes do salão (com um respiro entre as teclas)
  useEffect(() => {
    if (passo !== 'buscar' || !salaoId) return
    let vivo = true
    const t = setTimeout(() => {
      supabase.rpc('salao_clientes_buscar', { salao: salaoId, busca }).then(({ data, error: e }) => {
        if (!vivo) return
        if (e) { if (/salao_clientes_buscar|schema cache|could not find/i.test(e.message)) { if (soCliente) { onCliente?.(null); return } setLegado(true); setPassoCru('horario') } else setError(e.message); return }
        setAchadas(data ?? [])
      })
    }, busca ? 250 : 0)
    return () => { vivo = false; clearTimeout(t) }
  }, [passo, salaoId, busca])

  async function cadastrarNova(e) {
    e.preventDefault()
    setError('')
    if (nome.trim().length < 2 || sobrenome.trim().length < 2) { setError('Digite o nome e o sobrenome da cliente.'); return }
    if (!semZap && !foneValido(telefone)) { setError('Confira o WhatsApp: DDD e número. Se ela não tem ou não quis informar, marque a opção de baixo.'); return }
    setSalvando(true)
    const { data, error: er } = await supabase.rpc('salao_cliente_cadastrar', { salao: salaoId, nome_: nome.trim(), sobrenome_: sobrenome.trim(), telefone_: semZap ? null : telefone, sem_whatsapp_: semZap })
    setSalvando(false)
    if (er) { if (/salao_cliente_cadastrar|schema cache|could not find/i.test(er.message)) { if (soCadastro) { setError('Falta aplicar a migração 302 no banco para cadastrar clientes por aqui.'); return } if (soCliente) { onCliente?.(null); return } setLegado(true); setPassoCru('horario') } else setError(er.message); return }
    if (data?.ok === false) { setError(data.motivo); return }
    setCliente({ ...data, nova: !data.ja_existia })
    setPasso('cadastrada')
  }

  useEffect(() => {
    if (!professionalId) return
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

    if (!legado) return salvarParaCliente()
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

  // 5.0: o encaixe para a cliente escolhida, e o recado de como ela fica sabendo
  async function salvarParaCliente() {
    if (!servicoId || !hora || !cliente) { setError('Escolha o serviço e o horário.'); return }
    setSalvando(true)
    if (cliente.telefone) {
      const { data: outro } = await supabase.rpc('encaixe_cruza', { prof: professionalId, servico: servicoId, dia: data, inicio: hora, telefone: cliente.telefone }).then((r) => r, () => ({ data: null }))
      if (outro?.inicio) {
        const ok = await confirmar({ titulo: 'Ela já tem horário nesse intervalo', texto: `${cliente.nome} já tem ${outro.servico || 'um atendimento'} das ${outro.inicio} às ${outro.fim}${outro.profissional ? ` com ${outro.profissional.split(' ')[0]}` : ''}. Encaixar assim mesmo?`, ok: 'Encaixar assim mesmo', cancelar: 'Voltar' })
        if (!ok) { setSalvando(false); return }
      }
    }
    const { data: r, error: er } = await supabase.rpc('encaixar_cliente', { prof: professionalId, servico: servicoId, dia: data, inicio: hora, ficha: cliente.ficha_id ?? null, cliente: cliente.ficha_id ? null : cliente.client_id })
    setSalvando(false)
    if (er) { setError(er.message); return }
    const primeiro = String(cliente.nome).split(' ')[0]
    const recado = {
      // 5.74.0 (385): o aviso espera 1 minuto; os horários marcados em seguida para a mesma cliente vão juntos
      salao: `Horário marcado. ${primeiro} vai receber no WhatsApp, pelo número do salão, o horário e o convite para entrar na MIMO. A mensagem sai em cerca de 1 minuto: se você marcar outro horário para ela agora, vai tudo numa mensagem só.`,
      mimo: `Horário marcado. ${primeiro} vai receber no WhatsApp, pelo número da MIMO, o horário e o convite para entrar na MIMO. A mensagem sai em cerca de 1 minuto: se você marcar outro horário para ela agora, vai tudo numa mensagem só.`,
      tem_conta: `Horário marcado. ${primeiro} já usa a MIMO: recebe o aviso deste horário e vê no app dela.`,
      sem_numero: `Horário marcado. ${primeiro} está sem WhatsApp no cadastro: ela não recebe nenhum aviso deste horário.`,
      sem_canal: `Horário marcado, mas a mensagem para ${primeiro} não saiu: o WhatsApp do salão está desligado. Avise você mesma.`,
    }[r?.aviso]
    onPronto?.()
    if (recado) avisar({ titulo: r.aviso === 'sem_canal' ? 'A mensagem não saiu' : 'Encaixe feito', texto: recado.replace(/^Horário marcado[.,] ?(mas )?/, '').replace(/^./, (c) => c.toUpperCase()) })
  }
  const primeiroNome = cliente ? String(cliente.nome).split(' ')[0] : ''

  // ---- 5.0: os passos de "para quem é" (antes do serviço e do horário) ----
  if (!legado && passo !== 'horario') {
    return (
      <Portal><div className="modal-fundo" onClick={onFechar}>
        <div className="card modal-caixa enc-quem" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" data-teste="enc-quem">
          <button className="modal-fechar" onClick={onFechar} aria-label="Fechar">×</button>
          <h3>{soCadastro ? 'Nova cliente' : 'Encaixar atendimento'}</h3>
          {soCadastro ? <p className="muted modal-resumo">Ela entra na lista de clientes do salão.</p> : <p className="muted modal-resumo">{formatDataLonga(data)}{horaInicial ? ` · ${horaInicial}` : ''}</p>}

          {passo === 'quem' && (
            <div className="enc-escolha">
              <strong className="enc-pergunta">Para quem é o encaixe?</strong>
              <button type="button" className="enc-opcao" onClick={() => { setError(''); setPasso('buscar') }} data-teste="enc-ja">
                <span className="enc-opcao-icone"><UserCheck size={22} /></span>
                <span><strong>Cliente já cadastrada</strong><small>Procure pelo nome ou pelo WhatsApp entre as clientes do salão.</small></span>
              </button>
              <button type="button" className="enc-opcao" onClick={() => { setError(''); setNome(''); setTelefone(''); setPasso('nova') }} data-teste="enc-nova">
                <span className="enc-opcao-icone"><UserPlus size={22} /></span>
                <span><strong>Nova cliente</strong><small>Nome, sobrenome e WhatsApp. Ela entra na lista de clientes do salão.</small></span>
              </button>
              {/* 5.77.0: o mesmo clique no horário vazio também serve para fechar o horário */}
              {onFecharHorario && !soCadastro && (<>
                <span className="enc-ou">ou</span>
                <button type="button" className="enc-opcao enc-opcao-fechar" onClick={onFecharHorario} data-teste="enc-fechar-horario">
                  <span className="enc-opcao-icone"><Lock size={22} /></span>
                  <span><strong>Fechar este horário</strong><small>Ninguém agenda aqui. Dá para reabrir depois.</small></span>
                </button>
              </>)}
            </div>
          )}

          {passo === 'buscar' && (
            <div className="enc-buscar" data-teste="enc-buscar">
              <button type="button" className="enc-voltar" onClick={() => setPasso('quem')}><ArrowLeft size={15} /> Voltar</button>
              <label className="enc-busca"><Search size={16} aria-hidden="true" /><input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou WhatsApp da cliente" autoFocus data-teste="enc-busca" /></label>
              {error && <div className="alert alert-error">{error}</div>}
              {achadas === null ? <p className="muted">Procurando…</p> : achadas.length === 0 ? (
                <div className="enc-vazio"><p className="muted">{busca ? 'Nenhuma cliente com esse nome ou número.' : 'O salão ainda não tem clientes cadastradas.'}</p><button type="button" className="btn btn-primary btn-mini" onClick={() => { setNome(/\d/.test(busca) ? '' : busca); setTelefone(/\d{8}/.test(busca) ? formatarFone(busca) : ''); setPasso('nova') }}><UserPlus size={15} /> Cadastrar nova cliente</button></div>
              ) : (
                <ul className="enc-lista">
                  {achadas.map((c) => (
                    <li key={c.ficha_id ?? c.client_id}>
                      <button type="button" onClick={() => { const escolhida = { ...c, nova: false }; setCliente(escolhida); setError(''); setPasso('horario', escolhida) }} data-teste="enc-cliente">
                        <span><strong>{c.nome}</strong><small>{c.telefone ? formatarFone(String(c.telefone).replace(/^55(?=\d{10,11}$)/, '')) : 'sem WhatsApp'}{c.tem_conta ? ' · tem conta na MIMO' : ''}</small></span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {passo === 'nova' && (
            <form className="form enc-nova" onSubmit={cadastrarNova} noValidate data-teste="enc-form-nova">
              {!soCadastro && <button type="button" className="enc-voltar" onClick={() => setPasso('quem')}><ArrowLeft size={15} /> Voltar</button>}
              <div className="enc-dois">
                <label>Nome<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Carla" autoFocus autoComplete="off" data-teste="enc-nome" /></label>
                <label>Sobrenome<input value={sobrenome} onChange={(e) => setSobrenome(e.target.value)} placeholder="Ex.: Souza" autoComplete="off" data-teste="enc-sobrenome" /></label>
              </div>
              {!semZap && <label>WhatsApp<input type="tel" value={telefone} inputMode="numeric" onChange={(e) => setTelefone(formatarFone(e.target.value))} placeholder="(13) 99999-9999" autoComplete="off" data-teste="enc-fone" /></label>}
              <label className="enc-sem-zap"><input type="checkbox" checked={semZap} onChange={(e) => setSemZap(e.target.checked)} data-teste="enc-sem-zap" /> <span>Ela não tem WhatsApp ou não quis informar</span></label>
              {semZap
                ? <div className="alert alert-error enc-aviso-zap" data-teste="enc-aviso-sem-zap"><BellOff size={16} aria-hidden="true" /><span><strong>Sem o WhatsApp, essa cliente não vai receber nenhuma comunicação do salão:</strong> nem confirmação de horário, nem lembrete, nem aviso de mudança. Dá para acrescentar o número depois, em Clientes.</span></div>
                : <p className="muted campo-dica"><MessageCircle size={13} aria-hidden="true" /> {soCadastro ? 'Nada é enviado agora. Quando você marcar um horário para ela, o aviso chega neste WhatsApp.' : 'Ela vai receber uma mensagem no WhatsApp com o horário e o convite para entrar na MIMO.'}</p>}
              {error && <div className="alert alert-error" data-teste="enc-erro">{error}</div>}
              <div className="form-actions">
                <button type="button" className="btn btn-ghost" onClick={onFechar}>Cancelar</button>
                <button type="submit" className="btn btn-primary" disabled={salvando || !salaoId} data-teste="enc-cadastrar">{salvando ? 'Cadastrando…' : soCadastro ? 'Cadastrar cliente' : 'Cadastrar e continuar'}</button>
              </div>
            </form>
          )}

          {passo === 'cadastrada' && cliente && (
            <div className="enc-cadastrada" data-teste="enc-cadastrada">
              <span className="enc-ok"><Check size={22} strokeWidth={3} /></span>
              <strong>{cliente.nova ? `${cliente.nome} foi cadastrada` : `${cliente.nome} já era cliente do salão`}</strong>
              <p>
                {cliente.sem_whatsapp || !cliente.telefone
                  ? 'Ela está sem WhatsApp no cadastro, então não vai receber nenhuma comunicação do salão.'
                  : soCadastro
                  ? (cliente.client_id || cliente.usa_mimo ? 'Ela já usa a MIMO. Nada muda no acesso dela e nada foi enviado agora: ela é avisada quando você marcar um horário.' : 'Nada foi enviado agora. Quando você marcar um horário para ela, ela recebe o aviso no WhatsApp com o convite para entrar na MIMO.')
                  : cliente.client_id || cliente.usa_mimo
                  ? 'Ela já usa a MIMO. Vai receber só o aviso deste horário, sem convite de cadastro, e nada muda no acesso dela.'
                  : 'Assim que você marcar o horário, ela recebe uma mensagem no WhatsApp com o horário e o convite para entrar na MIMO.'}
              </p>
              <p className="muted">{soCadastro ? 'Endereço, aniversário, e-mail e observações dela ficam na Ficha, aqui em Clientes.' : 'Endereço, aniversário, e-mail e observações dela podem ser preenchidos e vistos na aba Clientes.'}</p>
              {soCadastro
                ? <button type="button" className="btn btn-primary btn-block" onClick={() => onCliente?.(cliente)} data-teste="enc-concluir">Concluir</button>
                : <button type="button" className="btn btn-primary btn-block" onClick={() => { setError(''); setPasso('horario') }} data-teste="enc-seguir">Continuar para o horário</button>}
            </div>
          )}
        </div>
      </div></Portal>
    )
  }

  return (
    <Portal><div className="modal-fundo" onClick={onFechar}>
      <div className="card modal-caixa" onClick={(e) => e.stopPropagation()} role="dialog">
        <button className="modal-fechar" onClick={onFechar} aria-label="Fechar">
          ×
        </button>

        <h3>Encaixar atendimento</h3>
        <p className="muted modal-resumo">{formatDataLonga(data)}</p>

        {!legado && cliente && (
          <div className="enc-para" data-teste="enc-para">
            <span><small>Para</small><strong>{cliente.nome}</strong></span>
            <button type="button" className="plat-link" onClick={() => { setError(''); if (onTrocarCliente) onTrocarCliente(); else setPasso('quem') }}>Trocar</button>
          </div>
        )}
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

          {legado && <label>
            Nome da cliente
            <input
              type="text"
              value={nome}
              onChange={(e) => setNome(e.target.value)}
              placeholder="Como você anota na agenda"
              required
            />
          </label>}

          {legado && <label>
            WhatsApp (opcional)
            <input
              type="tel"
              value={telefone}
              inputMode="numeric"
              onChange={(e) => setTelefone(formatarFone(e.target.value))}
              placeholder="(13) 99999-9999"
            />
          </label>}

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
              {salvando ? 'Encaixando…' : primeiroNome ? `Encaixar ${primeiroNome}` : 'Encaixar'}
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
