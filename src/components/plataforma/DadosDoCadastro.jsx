import { useState } from 'react'
import AdminShell from '../AdminShell'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import { buscarCnpj, cnpjValido, cpfValido, formatarCnpj, formatarCpf, soDigitos } from '../../lib/cnpj'
import { buscarCep, formatarCep, limparCep } from '../../lib/geo'
import { formatarFone } from '../../../packages/core/fone.js'
import { Store, MapPin, Phone, UserRound, LoaderCircle, Search, Info, Check } from 'lucide-react'
import '../../guia-plataforma.css'

// 4.62: os dados do cadastro de um salão, para a Plataforma voltar e corrigir depois de criado (a primeira parte da
// montagem). Grava pelo mesmo caminho do cadastro da cliente (onboarding_salvar), com a licença da montagem (286).
// O e-mail e o WhatsApp de ENTRADA da dona não mudam aqui: são da conta dela.

const limpar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e ?? '').trim())

export default function DadosDoCadastro() {
  const { salao: s, recarregarPerfil } = useAuth()
  const autonoma = s.tipo === 'autonoma'
  const [f, setF] = useState(() => ({
    doc: s.documento_tipo === 'cpf' || (!s.cnpj && s.responsavel_cpf) ? 'cpf' : 'cnpj',
    cnpj: soDigitos(s.cnpj), cpf: soDigitos(s.responsavel_cpf), nascimento: s.responsavel_nascimento ?? '',
    razao_social: s.razao_social ?? '', nome_fantasia: s.nome_fantasia ?? '', nome: s.name ?? '',
    responsavel: s.responsavel_nome ?? '', email: s.email ?? '', whatsapp: soDigitos(s.whatsapp ?? s.phone).replace(/^55(?=\d{10,11}$)/, ''),
    instagram: s.instagram ?? '', cep: formatarCep(s.cep ?? ''), endereco: s.address ?? '', bairro: s.bairro ?? '', cidade: s.city ?? '', uf: s.uf ?? '',
    equipe: String(s.equipe_prevista ?? 1),
  }))
  const [cnpj, setCnpj] = useState({ indo: false, msg: '', ruim: false })
  const [cep, setCep] = useState({ indo: false, msg: '', ruim: false })
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const [salvo, setSalvo] = useState(false)
  const campo = (k, v) => { setSalvo(false); setF((x) => ({ ...x, [k]: v })) }
  const comCnpj = f.doc === 'cnpj'

  async function puxarCnpj() {
    setCnpj({ indo: true, msg: '', ruim: false })
    try {
      const r = await buscarCnpj(f.cnpj)
      setSalvo(false)
      setF((x) => ({ ...x, razao_social: r.razao_social || x.razao_social, nome_fantasia: r.nome_fantasia || x.nome_fantasia,
        cep: x.cep || (r.cep ? formatarCep(r.cep) : ''), endereco: x.endereco || r.address, bairro: x.bairro || r.bairro, cidade: x.cidade || r.city, uf: x.uf || r.uf }))
      const ativa = !r.situacao || r.situacao === 'ATIVA'
      setCnpj({ indo: false, ruim: !ativa, msg: ativa ? `Receita: ${r.razao_social}${r.city ? ` · ${r.city}-${r.uf}` : ''}. O endereço só foi preenchido onde estava vazio.` : `Esse CNPJ está ${String(r.situacao).toLowerCase()} na Receita.` })
    } catch (e) { setCnpj({ indo: false, ruim: true, msg: e?.message ?? 'Não deu para consultar o CNPJ.' }) }
  }
  async function puxarCep() {
    setCep({ indo: true, msg: '', ruim: false })
    try {
      const r = await buscarCep(f.cep)
      setSalvo(false)
      setF((x) => ({ ...x, cep: formatarCep(r.cep), endereco: r.rua ? r.rua : x.endereco, bairro: r.bairro || x.bairro, cidade: r.cidade || x.cidade, uf: r.uf || x.uf }))
      setCep({ indo: false, ruim: false, msg: `${r.rua || 'rua não informada'} · ${r.cidade}-${r.uf}. Acrescente o número e o complemento na rua.` })
    } catch (e) { setCep({ indo: false, ruim: true, msg: e?.message ?? 'Não deu para consultar o CEP.' }) }
  }

  async function salvar(e) {
    e.preventDefault()
    const falta = comCnpj && !cnpjValido(f.cnpj) ? 'Confere o CNPJ: os dígitos não batem.'
      : !comCnpj && !cpfValido(f.cpf) ? 'Confere o CPF: os dígitos não batem.'
      : !limpar(f.nome) ? 'Diga o nome do salão.'
      : !limpar(f.responsavel) ? 'Diga o nome da responsável.'
      : f.email && !emailOk(f.email) ? 'Confere o e-mail do negócio.'
      : f.whatsapp && soDigitos(f.whatsapp).length < 10 ? 'Confere o WhatsApp do salão: faltam dígitos.'
      : ''
    if (falta) { setErro(falta); return }
    setErro(''); setSalvando(true)
    const endereco = { address: limpar(f.endereco), bairro: limpar(f.bairro), city: limpar(f.cidade), uf: limpar(f.uf).toUpperCase(), cep: limparCep(f.cep) }
    const dados = {
      name: limpar(f.nome), documento_tipo: f.doc,
      cnpj: comCnpj ? soDigitos(f.cnpj) : '', razao_social: comCnpj ? limpar(f.razao_social) : '', nome_fantasia: limpar(f.nome_fantasia),
      responsavel_cpf: comCnpj ? '' : soDigitos(f.cpf), responsavel_nascimento: comCnpj ? '' : f.nascimento,
      responsavel_nome: limpar(f.responsavel), email: f.email.trim().toLowerCase(), whatsapp: soDigitos(f.whatsapp),
      ...endereco, endereco_fiscal: endereco, endereco_igual: true,
      instagram: limpar(f.instagram).replace(/^@/, ''),
      ...(autonoma ? {} : { equipe_prevista: Math.max(1, Math.min(60, Number(f.equipe) || 1)) }),
    }
    const { error } = await supabase.rpc('onboarding_salvar', { salao: s.id, dados })
    setSalvando(false)
    if (error) { setErro(error.message); return }
    setSalvo(true)
    await recarregarPerfil?.()
  }

  const girando = <LoaderCircle size={15} className="pg-gira" />
  return (
    <AdminShell>
      <form className="card plat-dados-cadastro" onSubmit={salvar} data-teste="dados-cadastro">
        <div><h2>Dados do cadastro</h2><p className="muted">O que foi preenchido no Novo cadastro. Corrija aqui o que a cliente pedir.</p></div>
        <div className="pg-novo-grupos">
          <section className="pg-novo-grupo">
            <h4><Store size={14} aria-hidden="true" /> O negócio</h4>
            <div className="plat-chips" role="group" aria-label="Documento">
              <button type="button" className={'plat-chip' + (comCnpj ? ' ativo' : '')} onClick={() => campo('doc', 'cnpj')}>Tem CNPJ</button>
              <button type="button" className={'plat-chip' + (!comCnpj ? ' ativo' : '')} onClick={() => campo('doc', 'cpf')}>Só CPF</button>
            </div>
            {comCnpj ? (
              <>
                <div className="pg-novo-cep">
                  <label className="pg-campo">CNPJ<input value={formatarCnpj(f.cnpj)} onChange={(e) => campo('cnpj', soDigitos(e.target.value).slice(0, 14))} inputMode="numeric" placeholder="00.000.000/0000-00" /></label>
                  <button type="button" className="btn btn-ghost" onClick={puxarCnpj} disabled={cnpj.indo || !cnpjValido(f.cnpj)}>{cnpj.indo ? girando : <Search size={15} />} Puxar da Receita</button>
                </div>
                {cnpj.msg && <p className={'pg-novo-msg' + (cnpj.ruim ? ' ruim' : '')}>{cnpj.msg}</p>}
                <div className="pg-dupla">
                  <label className="pg-campo">Razão social<input value={f.razao_social} onChange={(e) => campo('razao_social', e.target.value)} maxLength={160} /></label>
                  <label className="pg-campo">Nome fantasia<input value={f.nome_fantasia} onChange={(e) => campo('nome_fantasia', e.target.value)} maxLength={120} /></label>
                </div>
              </>
            ) : (
              <div className="pg-dupla">
                <label className="pg-campo">CPF da responsável<input value={formatarCpf(f.cpf)} onChange={(e) => campo('cpf', soDigitos(e.target.value).slice(0, 11))} inputMode="numeric" placeholder="000.000.000-00" /></label>
                <label className="pg-campo">Data de nascimento<input type="date" value={f.nascimento} onChange={(e) => campo('nascimento', e.target.value)} /></label>
              </div>
            )}
            <div className="pg-dupla">
              <label className="pg-campo">Nome do salão (como as clientes conhecem)<input value={f.nome} onChange={(e) => campo('nome', e.target.value)} maxLength={120} data-teste="dados-nome" /></label>
              {!autonoma && <label className="pg-campo">Quantas profissionais atendem<input value={f.equipe} onChange={(e) => campo('equipe', soDigitos(e.target.value).slice(0, 2))} inputMode="numeric" /></label>}
            </div>
          </section>

          <section className="pg-novo-grupo">
            <h4><UserRound size={14} aria-hidden="true" /> A responsável</h4>
            <label className="pg-campo">Nome completo<input value={f.responsavel} onChange={(e) => campo('responsavel', e.target.value)} maxLength={120} /></label>
            <p className="pg-nota"><Info size={13} aria-hidden="true" /> O e-mail e o WhatsApp com que ela entra são da conta dela e não mudam por aqui.</p>
          </section>

          <section className="pg-novo-grupo">
            <h4><MapPin size={14} aria-hidden="true" /> Endereço</h4>
            <div className="pg-novo-cep">
              <label className="pg-campo">CEP<input value={f.cep} onChange={(e) => campo('cep', formatarCep(e.target.value))} inputMode="numeric" placeholder="00000-000" /></label>
              <button type="button" className="btn btn-ghost" onClick={puxarCep} disabled={cep.indo || limparCep(f.cep).length !== 8}>{cep.indo ? girando : <Search size={15} />} Buscar CEP</button>
            </div>
            {cep.msg && <p className={'pg-novo-msg' + (cep.ruim ? ' ruim' : '')}>{cep.msg}</p>}
            <label className="pg-campo">Rua, número e complemento<input value={f.endereco} onChange={(e) => campo('endereco', e.target.value)} maxLength={180} placeholder="Av. Ana Costa, 400, sala 12" /></label>
            <div className="pg-dupla">
              <label className="pg-campo">Bairro<input value={f.bairro} onChange={(e) => campo('bairro', e.target.value)} maxLength={80} /></label>
              <div className="pg-dupla pg-dupla-cidade">
                <label className="pg-campo">Cidade<input value={f.cidade} onChange={(e) => campo('cidade', e.target.value)} maxLength={80} /></label>
                <label className="pg-campo">UF<input value={f.uf} onChange={(e) => campo('uf', e.target.value.toUpperCase().slice(0, 2))} maxLength={2} /></label>
              </div>
            </div>
          </section>

          <section className="pg-novo-grupo">
            <h4><Phone size={14} aria-hidden="true" /> Contato do salão</h4>
            <div className="pg-dupla">
              <label className="pg-campo">WhatsApp do salão<input value={formatarFone(f.whatsapp)} onChange={(e) => campo('whatsapp', soDigitos(e.target.value).slice(0, 11))} inputMode="tel" /></label>
              <label className="pg-campo">E-mail do negócio<input type="email" value={f.email} onChange={(e) => campo('email', e.target.value)} maxLength={160} /></label>
            </div>
            <label className="pg-campo">Instagram<input value={f.instagram} onChange={(e) => campo('instagram', e.target.value)} placeholder="@perfil" maxLength={60} /></label>
          </section>
        </div>
        {erro && <div className="alert alert-error">{erro}</div>}
        <div className="pg-novo-rodape">
          {salvo && <span className="plat-cadastro-feito" data-teste="dados-salvo"><Check size={14} aria-hidden="true" /> Salvo</span>}
          <button type="submit" className="btn btn-primary" disabled={salvando} data-teste="dados-salvar">{salvando ? <>{girando} Salvando…</> : 'Salvar os dados'}</button>
        </div>
      </form>
    </AdminShell>
  )
}
