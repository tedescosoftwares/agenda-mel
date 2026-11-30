import { useEffect, useRef, useState } from 'react'
import Portal from '../Portal'
import { supabase } from '../../lib/supabase'
import { chamar } from '../../lib/pagamento'
import { buscarCnpj, cnpjValido, cpfValido, formatarCnpj, formatarCpf, soDigitos } from '../../lib/cnpj'
import { buscarCep, formatarCep, limparCep } from '../../lib/geo'
import { formatarFone } from '../../../packages/core/fone.js'
import { X, Store, MapPin, Phone, UserRound, LoaderCircle, Search, MailCheck, Info, Check } from 'lucide-react'
import '../../guia-plataforma.css'

// O cadastro completo de um salão feito pela Plataforma, a pedido da cliente (4.61, migração 286): os mesmos dados
// que ela preencheria em /comecar. O CNPJ puxa razão social, nome fantasia e endereço da Receita; o CEP puxa a rua.
// O e-mail pode ser confirmado por código (ela recebe, dita pelo WhatsApp e a gente digita) ou pulado: aí ele só
// fica provado quando ela abrir o link de criar a senha. Senha nunca passa por aqui.

const limpar = (s) => String(s ?? '').replace(/\s+/g, ' ').trim()
const emailOk = (e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(e ?? '').trim())
const VAZIO = {
  tipo: 'salao', doc: 'cnpj', cnpj: '', cpf: '', razao_social: '', nome_fantasia: '', nome: '',
  responsavel: '', nascimento: '', email: '', whatsapp: '', whatsapp_salao: '', instagram: '',
  cep: '', rua: '', numero: '', complemento: '', bairro: '', cidade: '', uf: '', lat: null, lng: null,
  equipe: '1',
}

export default function NovoCadastro({ onFechar, onCriado }) {
  const [f, setF] = useState(VAZIO)
  const [cnpj, setCnpj] = useState({ indo: false, msg: '', ruim: false, situacao: '', socios: [] })
  const [cep, setCep] = useState({ indo: false, msg: '', ruim: false })
  const [cod, setCod] = useState({ fase: 'nada', valor: '', msg: '', ruim: false, indo: false })   // nada | enviado | conferido | pulado
  const [salvando, setSalvando] = useState(false)
  const [erro, setErro] = useState('')
  const campo = (k, v) => setF((x) => ({ ...x, [k]: v }))
  const primeiro = useRef(null)
  useEffect(() => { primeiro.current?.focus() }, [])
  useEffect(() => {
    const tecla = (e) => { if (e.key === 'Escape' && !salvando) onFechar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [onFechar, salvando])
  // trocou o e-mail depois de mandar o código: o código era do outro
  useEffect(() => { setCod((c) => (c.fase === 'nada' ? c : { fase: 'nada', valor: '', msg: '', ruim: false, indo: false })) }, [f.email])

  const comCnpj = f.doc === 'cnpj'
  const autonoma = f.tipo === 'autonoma'

  async function puxarCnpj() {
    setCnpj({ indo: true, msg: '', ruim: false, situacao: '', socios: [] })
    try {
      const r = await buscarCnpj(f.cnpj)
      setF((x) => ({
        ...x, razao_social: r.razao_social || x.razao_social, nome_fantasia: r.nome_fantasia || x.nome_fantasia,
        nome: x.nome || r.nome_fantasia || r.razao_social,
        cep: r.cep ? formatarCep(r.cep) : x.cep, rua: r.address ? r.address.split(',')[0] : x.rua,
        numero: r.address ? limpar(r.address.split(',')[1] ?? '') : x.numero, complemento: r.address ? limpar(r.address.split(',').slice(2).join(',')) : x.complemento,
        bairro: r.bairro || x.bairro, cidade: r.city || x.cidade, uf: r.uf || x.uf,
        responsavel: x.responsavel || (r.socios.length === 1 ? r.socios[0] : ''),
        whatsapp_salao: x.whatsapp_salao || r.telefone, email: x.email || r.email,
      }))
      const ativa = !r.situacao || r.situacao === 'ATIVA'
      setCnpj({ indo: false, ruim: !ativa, situacao: r.situacao, socios: r.socios,
        msg: ativa ? `Receita: ${r.razao_social}${r.city ? ` · ${r.city}-${r.uf}` : ''}. Confira com a cliente o que veio preenchido.` : `Esse CNPJ está ${String(r.situacao).toLowerCase()} na Receita. Só dá para cadastrar com CNPJ ativo; sem CNPJ, use o CPF dela.` })
    } catch (e) { setCnpj({ indo: false, ruim: true, situacao: '', socios: [], msg: e?.message ?? 'Não deu para consultar o CNPJ.' }) }
  }

  async function puxarCep() {
    setCep({ indo: true, msg: '', ruim: false })
    try {
      const r = await buscarCep(f.cep)
      setF((x) => ({ ...x, cep: formatarCep(r.cep), rua: r.rua || x.rua, bairro: r.bairro || x.bairro, cidade: r.cidade || x.cidade, uf: r.uf || x.uf, lat: r.lat, lng: r.lng }))
      setCep({ indo: false, ruim: false, msg: `${r.rua || 'rua não informada'} · ${r.bairro || 'bairro não informado'} · ${r.cidade}-${r.uf}` })
    } catch (e) { setCep({ indo: false, ruim: true, msg: e?.message ?? 'Não deu para consultar o CEP.' }) }
  }

  async function mandarCodigo() {
    if (!emailOk(f.email)) { setCod((c) => ({ ...c, msg: 'Confere o e-mail antes de mandar o código.', ruim: true })); return }
    setCod((c) => ({ ...c, indo: true, msg: '', ruim: false }))
    const { data, error } = await supabase.rpc('plataforma_codigo_enviar', { email_: f.email.trim() })
    if (error || !data?.ok) { setCod((c) => ({ ...c, indo: false, ruim: true, msg: error?.message ?? data?.motivo ?? 'Não deu para mandar o código.' })); return }
    setCod({ fase: 'enviado', valor: '', indo: false, ruim: false, msg: `Código enviado para ${f.email.trim()}. Peça para ela olhar a caixa de entrada (e o spam) e te passar os 6 números.` })
  }
  async function conferirCodigo() {
    setCod((c) => ({ ...c, indo: true, msg: '', ruim: false }))
    const { data, error } = await supabase.rpc('plataforma_codigo_conferir', { email_: f.email.trim(), codigo_: cod.valor })
    if (error || !data?.ok) { setCod((c) => ({ ...c, indo: false, ruim: true, msg: error?.message ?? data?.motivo ?? 'O código não confere.' })); return }
    setCod({ fase: 'conferido', valor: '', indo: false, ruim: false, msg: 'E-mail confirmado.' })
  }

  function conferir() {
    if (comCnpj && !cnpjValido(f.cnpj)) return f.cnpj ? 'Confere o CNPJ: os dígitos não batem.' : 'Informe o CNPJ. Se ela ainda não tem, escolha CPF.'
    if (comCnpj && cnpj.situacao && cnpj.situacao !== 'ATIVA') return 'Esse CNPJ não está ativo na Receita. Use o CPF da responsável.'
    if (comCnpj && !limpar(f.razao_social)) return 'Diga a razão social (o botão "Puxar da Receita" preenche sozinho).'
    if (!comCnpj && !cpfValido(f.cpf)) return f.cpf ? 'Confere o CPF: os dígitos não batem.' : 'Informe o CPF da responsável.'
    if (!comCnpj && !f.nascimento) return 'Diga a data de nascimento da responsável (pedida para quem cadastra com CPF).'
    if (!limpar(f.nome)) return autonoma ? 'Diga o nome da agenda (como as clientes a conhecem).' : 'Diga o nome do salão, como as clientes conhecem.'
    if (limpar(f.responsavel).split(' ').length < 2) return 'Diga o nome completo da responsável.'
    if (!emailOk(f.email)) return 'Confere o e-mail: é com ele que ela vai entrar.'
    if (soDigitos(f.whatsapp).length < 10) return 'Confere o WhatsApp da responsável.'
    if (f.whatsapp_salao && soDigitos(f.whatsapp_salao).length < 10) return 'Confere o WhatsApp do salão: faltam dígitos.'
    if (!limpar(f.rua) || !limpar(f.cidade)) return 'Preencha o endereço: pelo menos a rua e a cidade.'
    if (cod.fase !== 'conferido' && cod.fase !== 'pulado') return 'Confirme o e-mail pelo código ou escolha "Pular a confirmação".'
    return ''
  }

  async function criar(e) {
    e.preventDefault()
    const falta = conferir()
    if (falta) { setErro(falta); return }
    setErro(''); setSalvando(true)
    const address = [limpar(f.rua), limpar(f.numero), limpar(f.complemento)].filter(Boolean).join(', ')
    const endereco = { address, bairro: limpar(f.bairro), city: limpar(f.cidade), uf: limpar(f.uf).toUpperCase(), cep: limparCep(f.cep) }
    const whatsSalao = soDigitos(f.whatsapp_salao) || soDigitos(f.whatsapp)
    const salao = {
      name: limpar(f.nome), documento_tipo: f.doc,
      cnpj: comCnpj ? soDigitos(f.cnpj) : '', razao_social: comCnpj ? limpar(f.razao_social) : '', nome_fantasia: limpar(f.nome_fantasia),
      responsavel_cpf: comCnpj ? '' : soDigitos(f.cpf), responsavel_nascimento: comCnpj ? '' : f.nascimento,
      responsavel_nome: limpar(f.responsavel), email: f.email.trim().toLowerCase(), whatsapp: whatsSalao,
      ...endereco, endereco_fiscal: endereco, endereco_igual: true,
      ...(f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : {}),
      ...(limpar(f.instagram) ? { instagram: limpar(f.instagram).replace(/^@/, '') } : {}),
      equipe_prevista: autonoma ? 1 : Math.max(1, Math.min(60, Number(f.equipe) || 1)),
    }
    try {
      const r = await chamar('plataforma-cadastrar', {
        acao: 'criar', tipo: f.tipo, nome_negocio: salao.name, cidade: endereco.city, salao,
        dona: { nome: limpar(f.responsavel), email: salao.email, whatsapp: soDigitos(f.whatsapp), ...(comCnpj ? {} : { nascimento: f.nascimento }) },
      })
      if (!r?.ok) { setErro(r?.motivo ?? 'Não deu para criar o cadastro.'); return }
      onCriado(r)
    } catch (err) { setErro(err?.message ?? 'Não deu para criar o cadastro.') } finally { setSalvando(false) }
  }

  const girando = <LoaderCircle size={15} className="pg-gira" />
  return (
    <Portal>
      <div className="modal-fundo plat-modal-fundo" onClick={() => !salvando && onFechar()} role="presentation">
        <form className="modal-caixa plat-modal pg-modal-novo plat-cadastro" role="dialog" aria-modal="true" aria-labelledby="plat-cad-t" onClick={(e) => e.stopPropagation()} onSubmit={criar} data-teste="novo-cadastro">
          <div className="pg-modal-topo">
            <h3 id="plat-cad-t"><Store size={18} aria-hidden="true" /> Novo cadastro</h3>
            <button type="button" onClick={onFechar} aria-label="Fechar" disabled={salvando}><X size={16} /></button>
          </div>
          <p className="pg-novo-sub muted">Os mesmos dados que a cliente preencheria. Depois de criar, você cadastra os serviços, a equipe, os horários e as fotos por ela, e entrega a agenda com o link de criar a senha.</p>

          <div className="pg-novo-grupos">
            <section className="pg-novo-grupo">
              <h4><Store size={14} aria-hidden="true" /> O negócio</h4>
              <div className="plat-cadastro-escolhas">
                <div className="plat-chips" role="group" aria-label="Tipo">
                  <button type="button" className={'plat-chip' + (!autonoma ? ' ativo' : '')} onClick={() => campo('tipo', 'salao')}>Salão</button>
                  <button type="button" className={'plat-chip' + (autonoma ? ' ativo' : '')} onClick={() => campo('tipo', 'autonoma')}>Atende sozinha</button>
                </div>
                <div className="plat-chips" role="group" aria-label="Documento">
                  <button type="button" className={'plat-chip' + (comCnpj ? ' ativo' : '')} onClick={() => campo('doc', 'cnpj')}>Tem CNPJ</button>
                  <button type="button" className={'plat-chip' + (!comCnpj ? ' ativo' : '')} onClick={() => campo('doc', 'cpf')}>Só CPF</button>
                </div>
              </div>
              {comCnpj ? (
                <>
                  <div className="pg-novo-cep">
                    <label className="pg-campo">CNPJ<input ref={primeiro} value={formatarCnpj(f.cnpj)} onChange={(e) => campo('cnpj', soDigitos(e.target.value).slice(0, 14))} inputMode="numeric" placeholder="00.000.000/0000-00" data-teste="cad-cnpj" /></label>
                    <button type="button" className="btn btn-ghost" onClick={puxarCnpj} disabled={cnpj.indo || !cnpjValido(f.cnpj)} data-teste="cad-cnpj-puxar">{cnpj.indo ? girando : <Search size={15} />} Puxar da Receita</button>
                  </div>
                  {cnpj.msg && <p className={'pg-novo-msg' + (cnpj.ruim ? ' ruim' : '')} data-teste="cad-cnpj-msg">{cnpj.msg}</p>}
                  <div className="pg-dupla">
                    <label className="pg-campo">Razão social<input value={f.razao_social} onChange={(e) => campo('razao_social', e.target.value)} maxLength={160} data-teste="cad-razao" /></label>
                    <label className="pg-campo">Nome fantasia<input value={f.nome_fantasia} onChange={(e) => campo('nome_fantasia', e.target.value)} maxLength={120} /></label>
                  </div>
                </>
              ) : (
                <div className="pg-dupla">
                  <label className="pg-campo">CPF da responsável<input ref={primeiro} value={formatarCpf(f.cpf)} onChange={(e) => campo('cpf', soDigitos(e.target.value).slice(0, 11))} inputMode="numeric" placeholder="000.000.000-00" data-teste="cad-cpf" /></label>
                  <label className="pg-campo">Data de nascimento<input type="date" value={f.nascimento} onChange={(e) => campo('nascimento', e.target.value)} /></label>
                </div>
              )}
              <div className="pg-dupla">
                <label className="pg-campo">{autonoma ? 'Nome da agenda (como as clientes a conhecem)' : 'Nome do salão (como as clientes conhecem)'}<input value={f.nome} onChange={(e) => campo('nome', e.target.value)} maxLength={120} data-teste="cad-nome" /></label>
                {!autonoma && <label className="pg-campo">Quantas profissionais atendem<input value={f.equipe} onChange={(e) => campo('equipe', soDigitos(e.target.value).slice(0, 2))} inputMode="numeric" data-teste="cad-equipe" /></label>}
              </div>
              {!autonoma && <p className="pg-nota"><Info size={13} aria-hidden="true" /> Só conta quem tem agenda. Até 3 é o MIMO Pro (R$ 49,90); recepção e administração não pagam.</p>}
            </section>

            <section className="pg-novo-grupo">
              <h4><UserRound size={14} aria-hidden="true" /> A responsável e o acesso</h4>
              <div className="pg-dupla">
                <label className="pg-campo">Nome completo{cnpj.socios.length > 1 ? ' (sócia que responde)' : ''}<input list="plat-cad-socios" value={f.responsavel} onChange={(e) => campo('responsavel', e.target.value)} maxLength={120} data-teste="cad-responsavel" />
                  <datalist id="plat-cad-socios">{cnpj.socios.map((n) => <option key={n} value={n} />)}</datalist>
                </label>
                <label className="pg-campo">WhatsApp dela<input value={formatarFone(f.whatsapp)} onChange={(e) => campo('whatsapp', soDigitos(e.target.value).slice(0, 11))} inputMode="tel" placeholder="(11) 91234-5678" data-teste="cad-whatsapp" /></label>
              </div>
              <label className="pg-campo">E-mail (é com ele que ela entra)<input type="email" value={f.email} onChange={(e) => campo('email', e.target.value)} maxLength={160} placeholder="ela@email.com" data-teste="cad-email" /></label>

              <div className={'plat-cadastro-codigo' + (cod.fase === 'conferido' ? ' ok' : '')} data-teste="cad-codigo">
                <strong><MailCheck size={14} aria-hidden="true" /> Confirmação do e-mail</strong>
                {cod.fase === 'conferido' ? (
                  <span className="plat-cadastro-feito"><Check size={14} aria-hidden="true" /> E-mail confirmado pelo código.</span>
                ) : cod.fase === 'pulado' ? (
                  <span>Confirmação pulada: o e-mail fica provado quando ela abrir o link de criar a senha. Confira a grafia com ela antes de criar. <button type="button" className="plat-link" onClick={() => setCod({ fase: 'nada', valor: '', msg: '', ruim: false, indo: false })}>Confirmar por código</button></span>
                ) : (
                  <>
                    <span>Ela recebe um código de 6 números no e-mail e te passa pelo WhatsApp. Sem tempo para isso, dá para pular.</span>
                    <div className="plat-cadastro-codigo-acoes">
                      {cod.fase === 'enviado' && <>
                        <input value={cod.valor} onChange={(e) => setCod((c) => ({ ...c, valor: soDigitos(e.target.value).slice(0, 6) }))} inputMode="numeric" placeholder="000000" aria-label="Código de 6 números" data-teste="cad-codigo-valor" />
                        <button type="button" className="btn btn-primary" onClick={conferirCodigo} disabled={cod.indo || cod.valor.length !== 6} data-teste="cad-codigo-conferir">{cod.indo ? girando : null} Conferir</button>
                      </>}
                      <button type="button" className="btn btn-ghost" onClick={mandarCodigo} disabled={cod.indo || !emailOk(f.email)} data-teste="cad-codigo-enviar">{cod.indo && cod.fase !== 'enviado' ? girando : null} {cod.fase === 'enviado' ? 'Mandar outro' : 'Mandar o código'}</button>
                      <button type="button" className="btn btn-ghost" onClick={() => setCod({ fase: 'pulado', valor: '', msg: '', ruim: false, indo: false })} data-teste="cad-codigo-pular">Pular a confirmação</button>
                    </div>
                  </>
                )}
                {cod.msg && cod.fase !== 'conferido' && <p className={'pg-novo-msg' + (cod.ruim ? ' ruim' : '')} data-teste="cad-codigo-msg">{cod.msg}</p>}
              </div>
              <p className="pg-nota"><Info size={13} aria-hidden="true" /> Não peça senha: ela cria a dela pelo link que vai por e-mail quando você entregar a agenda.</p>
            </section>

            <section className="pg-novo-grupo">
              <h4><MapPin size={14} aria-hidden="true" /> Endereço</h4>
              <div className="pg-novo-cep">
                <label className="pg-campo">CEP<input value={f.cep} onChange={(e) => campo('cep', formatarCep(e.target.value))} inputMode="numeric" placeholder="00000-000" data-teste="cad-cep" /></label>
                <button type="button" className="btn btn-ghost" onClick={puxarCep} disabled={cep.indo || limparCep(f.cep).length !== 8} data-teste="cad-cep-puxar">{cep.indo ? girando : <Search size={15} />} Buscar CEP</button>
              </div>
              {cep.msg && <p className={'pg-novo-msg' + (cep.ruim ? ' ruim' : '')}>{cep.msg}</p>}
              <div className="pg-dupla pg-dupla-endereco">
                <label className="pg-campo">Rua ou avenida<input value={f.rua} onChange={(e) => campo('rua', e.target.value)} maxLength={120} data-teste="cad-rua" /></label>
                <label className="pg-campo">Número<input value={f.numero} onChange={(e) => campo('numero', e.target.value)} maxLength={12} data-teste="cad-numero" /></label>
              </div>
              <div className="pg-dupla">
                <label className="pg-campo">Complemento<input value={f.complemento} onChange={(e) => campo('complemento', e.target.value)} maxLength={60} placeholder="sala, loja, andar" /></label>
                <label className="pg-campo">Bairro<input value={f.bairro} onChange={(e) => campo('bairro', e.target.value)} maxLength={80} /></label>
              </div>
              <div className="pg-dupla pg-dupla-cidade">
                <label className="pg-campo">Cidade<input value={f.cidade} onChange={(e) => campo('cidade', e.target.value)} maxLength={80} data-teste="cad-cidade" /></label>
                <label className="pg-campo">UF<input value={f.uf} onChange={(e) => campo('uf', e.target.value.toUpperCase().slice(0, 2))} maxLength={2} /></label>
              </div>
            </section>

            <section className="pg-novo-grupo">
              <h4><Phone size={14} aria-hidden="true" /> Contato do salão</h4>
              <div className="pg-dupla">
                <label className="pg-campo">WhatsApp do salão (se for outro número)<input value={formatarFone(f.whatsapp_salao)} onChange={(e) => campo('whatsapp_salao', soDigitos(e.target.value).slice(0, 11))} inputMode="tel" placeholder="o mesmo dela, se ficar vazio" /></label>
                <label className="pg-campo">Instagram<input value={f.instagram} onChange={(e) => campo('instagram', e.target.value)} placeholder="@perfil" maxLength={60} /></label>
              </div>
            </section>
          </div>

          {erro && <div className="alert alert-error" data-teste="cad-erro">{erro}</div>}
          <div className="pg-novo-rodape">
            <button type="button" className="btn btn-ghost" onClick={onFechar} disabled={salvando}>Cancelar</button>
            <button type="submit" className="btn btn-primary" disabled={salvando} data-teste="cad-criar">{salvando ? <>{girando} Criando…</> : 'Criar e montar a agenda'}</button>
          </div>
        </form>
      </div>
    </Portal>
  )
}
