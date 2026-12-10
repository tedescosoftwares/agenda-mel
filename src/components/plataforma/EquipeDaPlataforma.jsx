import { useCallback, useEffect, useState } from 'react'
import { Copy, UserPlus, UserMinus } from 'lucide-react'
import { Painel, Pilula, Vazio, Iniciais, haQuanto } from './Pecas'
import { UsersIcon } from '../icons'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { useDialogo } from '../../context/DialogoContext'

// 5.67.0 e 5.67.1 (migrações 378 e 379): quem cuida da Plataforma, com um usuário para cada pessoa.
// O usuário da Plataforma é uma conta própria, sem ligação com salão: a tela cria (nome e e-mail), manda o link de
// criar a senha e tira o acesso. E-mail de conta de salão é recusado; e-mail de conta só de cliente pede confirmação.
// Antes só dava para promover uma conta já criada, e tirar era pelo SQL Editor.
export default function EquipeDaPlataforma() {
  const { confirmar } = useDialogo()
  const [lista, setLista] = useState(null)
  const [email, setEmail] = useState('')
  const [nome, setNome] = useState('')
  const [jaTem, setJaTem] = useState(null)   // o e-mail já é de uma conta de cliente: { motivo, nome }
  const [indo, setIndo] = useState(false)
  const [erro, setErro] = useState('')
  const [feito, setFeito] = useState(null)
  const [copiado, setCopiado] = useState(false)

  const ler = useCallback(() => supabase.rpc('plataforma_equipe').then(({ data, error }) => { if (error) setErro(error.message); setLista(Array.isArray(data) ? data : []) }), [])
  useEffect(() => { ler() }, [ler])

  async function criar(confirma = false) {
    const alvo = email.trim().toLowerCase(), quem = nome.trim()
    if (!alvo || indo) return
    setErro(''); setFeito(null); setCopiado(false)
    if (!confirma && !(await confirmar({ titulo: 'Criar o usuário?', texto: `${quem || alvo} passa a ver e mexer em tudo na Plataforma: salões, conversas, números e configurações. O link de criar a senha vai para ${alvo}.`, ok: 'Criar usuário' }))) return
    setIndo(true)
    try {
      const x = await chamar('plataforma-cadastrar', { acao: 'equipe_incluir', email: alvo, nome: quem, confirma, base: window.location.origin })
      if (x?.confirmar && !x?.ok) { setJaTem({ motivo: x.motivo, nome: x.nome }); return }
      if (!x?.ok) { setJaTem(null); setErro(x?.motivo ?? 'Não deu para criar o usuário.'); return }
      setFeito(x); setEmail(''); setNome(''); setJaTem(null); ler()
    } catch (e) { setErro(e?.message ?? 'Não deu para criar o usuário.') } finally { setIndo(false) }
  }
  async function tirar(p) {
    if (!(await confirmar({ titulo: 'Tirar o acesso?', texto: `${p.nome || p.email} deixa de entrar na Plataforma na hora. A conta dela continua existindo e o que ela já fez fica registrado.`, ok: 'Tirar o acesso', perigo: true }))) return
    setErro(''); setFeito(null)
    const { data, error } = await supabase.rpc('plataforma_equipe_tirar', { pessoa: p.id })
    if (error || !data?.ok) setErro(error?.message ?? data?.motivo ?? 'Não deu para tirar o acesso.')
    ler()
  }
  async function copiar(link) {
    try { await navigator.clipboard.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 1800) } catch { setErro('Não deu para copiar. Selecione o link e copie à mão.') }
  }

  return (
    <Painel Icon={UsersIcon} titulo="Quem cuida da plataforma" sub="Um usuário para cada pessoa: assim cada ação fica com o nome de quem fez." className="plat-equipe">
      {lista === null ? <Vazio>Lendo a equipe…</Vazio> : lista.length === 0 ? <Vazio>Sem resposta. A migração 378 já rodou?</Vazio> : (
        <ul className="plat-equipe-lista" data-teste="equipe-lista">
          {lista.map((p) => (
            <li key={p.id}>
              <Iniciais nome={p.nome || p.email || '?'} />
              <div className="plat-equipe-quem">
                <strong>{p.nome || 'Sem nome'} {p.eu && <Pilula>você</Pilula>}</strong>
                <small className="muted">{p.email}</small>
                <small className="muted">{p.entrou ? `Entrou ${haQuanto(p.ultimo_acesso)}` : 'Ainda não entrou'}</small>
              </div>
              {!p.eu && <button type="button" className="btn btn-ghost btn-mini" onClick={() => tirar(p)} title="Tira o acesso desta pessoa à Plataforma" data-teste="equipe-tirar"><UserMinus size={14} aria-hidden="true" /> Tirar</button>}
            </li>
          ))}
        </ul>
      )}
      <div className="form plat-equipe-form">
        <strong className="plat-equipe-novo">Novo usuário</strong>
        <label>Nome completo<input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome e sobrenome" data-teste="equipe-nome" /></label>
        <label>E-mail<input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setJaTem(null); setErro('') }} placeholder="pessoa@email.com" data-teste="equipe-email" /></label>
        <small className="muted plat-apagar-dica">É uma conta só da Plataforma, sem salão. A pessoa recebe no e-mail o link para criar a senha.</small>
        <button className="btn btn-primary" onClick={() => criar(false)} disabled={!email.trim() || nome.trim().length < 3 || indo} data-teste="equipe-incluir"><UserPlus size={15} aria-hidden="true" /> {indo ? 'Criando…' : 'Criar usuário'}</button>
      </div>
      {jaTem && (
        <div className="plat-equipe-jatem" data-teste="equipe-jatem">
          <p>{jaTem.motivo}</p>
          <button className="btn btn-ghost" onClick={() => criar(true)} disabled={indo}>Usar essa conta</button>
        </div>
      )}
      {erro && <div className="alert alert-error" data-teste="equipe-erro">{erro}</div>}
      {feito && (
        <div className="plat-dona-email-ok" data-teste="equipe-ok">
          <p>{feito.criada
            ? <>Usuário criado para <b>{feito.nome}</b>. {feito.enviado ? <>O link de criar a senha foi para <b>{feito.email}</b>.</> : 'O e-mail não entrou na fila: mande o link pelo WhatsApp.'}</>
            : feito.ja ? <><b>{feito.nome || feito.email}</b> já tinha o acesso.</>
              : <><b>{feito.nome || feito.email}</b> agora tem o acesso. Ela entra com o e-mail e a senha que já usa na MIMO.</>}</p>
          {feito.aviso && <p className="muted">{feito.aviso}</p>}
          {feito.link && <button className="btn btn-ghost" onClick={() => copiar(feito.link)}><Copy size={14} aria-hidden="true" /> {copiado ? 'Copiado' : 'Copiar o link de criar a senha'}</button>}
        </div>
      )}
      <p className="muted plat-nota">Quem está aqui vê e mexe em tudo na Plataforma. Conta de salão não entra: o usuário da Plataforma tem um e-mail só dele.</p>
    </Painel>
  )
}
