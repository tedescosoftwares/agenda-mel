import { useEffect, useState } from 'react'
import Shell from '../../components/plataforma/Shell'
import CodigoDeEntrada from '../../components/plataforma/CodigoDeEntrada'
import { Cabecalho, Painel, Pilula, Vazio } from '../../components/plataforma/Pecas'
import { supabase } from '../../lib/supabase'
import { useDialogo } from '../../context/DialogoContext'
import { VERSAO, ENTREGA } from '../../lib/versao'
import { EngrenagemIcon, ClockIcon, UsersIcon } from '../../components/icons'
import { MessageCircle } from 'lucide-react'
import { carregarConfig } from '../../lib/config'
import { WHATSAPP_MIMO, bonito, numeroWhats, CHAMADAS, ONDE, lerChamadas } from '../../lib/contato'

// Configurações da plataforma: o relógio, a versão, e quem mais cuida.
export default function Configuracoes() {
  const { avisar } = useDialogo()
  const [relogio, setRelogio] = useState(null)
  const [email, setEmail] = useState('')
  const [erro, setErro] = useState('')
  const [zap, setZap] = useState('')
  const [zapSalvo, setZapSalvo] = useState('')
  useEffect(() => { supabase.rpc('relogio_status').then(({ data }) => setRelogio(data)) }, [])
  const [cham, setCham] = useState({})
  // 4.13 (migração 268): a cliente marca só com nome, sobrenome e WhatsApp, sem criar conta
  const [semCadastro, setSemCadastro] = useState(false)
  async function mudarSemCadastro(ligar) {
    const { error } = await supabase.rpc('definir_config_publica', { chave_: 'agendar_sem_cadastro', valor_: ligar ? 'ligado' : 'desligado' })
    if (error) setErro(error.message); else setSemCadastro(ligar)
  }
  useEffect(() => { carregarConfig().then((c) => { const v = String(c?.whatsapp_suporte || ''); setZap(v); setZapSalvo(v); setCham(lerChamadas(c)); setSemCadastro(c?.agendar_sem_cadastro === 'ligado') }) }, [])

  // as chamadas do WhatsApp: só o que difere do código vai para o banco
  const chamadaAtual = (nome, campo) => cham[nome]?.[campo] ?? CHAMADAS[nome][campo]
  const mudarChamada = (nome, campo, v) => setCham((c) => ({ ...c, [nome]: { ...(c[nome] || {}), [campo]: v } }))
  async function salvarChamadas() {
    const limpo = {}
    for (const nome of Object.keys(CHAMADAS)) {
      const r = String(cham[nome]?.rotulo ?? '').trim(), x = String(cham[nome]?.texto ?? '').trim()
      const d = {}
      if (r && r !== CHAMADAS[nome].rotulo) d.rotulo = r
      if (x && x !== CHAMADAS[nome].texto) d.texto = x
      if (Object.keys(d).length) limpo[nome] = d
    }
    const { error } = await supabase.rpc('definir_config_publica', { chave_: 'whatsapp_chamadas', valor_: JSON.stringify(limpo) })
    if (error) setErro(error.message); else { setCham(limpo); await avisar({ titulo: 'Feito', texto: Object.keys(limpo).length ? `${Object.keys(limpo).length} chamada(s) com texto seu; as outras seguem o código.` : 'Todas as chamadas voltaram ao texto do código.' }) }
  }

  // o WhatsApp da MIMO que o site e o app mostram (reserva: lib/contato.js)
  async function salvarZap() {
    const digitos = zap.replace(/\D/g, '')
    const { error } = await supabase.rpc('definir_config_publica', { chave_: 'whatsapp_suporte', valor_: digitos })
    if (error) setErro(error.message); else { setZapSalvo(digitos); setZap(digitos); await avisar({ titulo: 'Feito', texto: digitos ? `O site e o app passam a chamar ${bonito(numeroWhats({ whatsapp_suporte: digitos }))}.` : `Sem número salvo: vale a reserva do código, ${bonito(WHATSAPP_MIMO)}.` }) }
  }

  async function promover() {
    if (!email.trim()) return
    const { data, error } = await supabase.rpc('promover_plataforma', { email_: email.trim() })
    if (error) setErro(error.message); else { setEmail(''); await avisar({ titulo: 'Feito', texto: String(data) }) }
  }

  return (
    <Shell>
      <Cabecalho titulo="Configurações" sub="O que mantém o MIMO rodando, e quem tem a chave." direita={<span />} />
      {erro && <div className="alert alert-error">{erro}</div>}
      <div className="plat-grade-3">
        <Painel Icon={ClockIcon} titulo="Relógio (pg_cron)" sub="Os ponteiros que empurram filas, prazos e lembretes.">
          {!relogio ? <Vazio>Sem resposta — a migração 052 rodou?</Vazio> : !relogio.ligado ? <Vazio>{relogio.motivo}</Vazio> : (relogio.jobs ?? []).map((j) => (
            <div key={j.nome} className="dado-linha"><span className="muted mono">{j.nome} <small>({j.agenda})</small></span><span><Pilula>{j.status === 'succeeded' ? 'ok' : j.status || 'parado'}</Pilula> <small className="muted">{j.ultima ? new Date(j.ultima).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : 'nunca'}</small></span></div>
          ))}
          <p className="muted plat-nota">Liga e desliga pelo SQL Editor: <code>select public.ligar_relogio(url, chave)</code> / <code>select public.desligar_relogio()</code>.</p>
        </Painel>
        <Painel Icon={UsersIcon} titulo="Quem cuida da plataforma" sub="Promover uma conta a plataforma dá acesso a tudo isto.">
          <div className="form">
            <label>E-mail da conta<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="pessoa@email.com" /></label>
            <button className="btn btn-primary" onClick={promover} disabled={!email.trim()}>Promover a plataforma</button>
          </div>
          <p className="muted plat-nota">Use com quem cuida do MIMO, não com dona de salão. Tirar o papel é pelo SQL Editor.</p>
        </Painel>
        <Painel Icon={MessageCircle} titulo="WhatsApp da MIMO" sub="O número que o site e o app chamam, com a conversa já começada.">
          <div className="form">
            <label>Número com DDD<input type="tel" value={zap} onChange={(e) => setZap(e.target.value)} placeholder={WHATSAPP_MIMO.slice(2)} /></label>
            <button className="btn btn-primary" onClick={salvarZap} disabled={zap.replace(/\D/g, '') === zapSalvo}>Salvar número</button>
          </div>
          <p className="muted plat-nota">Hoje: <strong>{bonito(numeroWhats({ whatsapp_suporte: zapSalvo }))}</strong>{zapSalvo ? '' : ' (a reserva do código)'}. Só números; o 55 entra sozinho. Vale na hora, sem publicar.</p>
        </Painel>
        <Painel Icon={UsersIcon} titulo="Marcar sem cadastro" sub="Na página do salão, a cliente dá nome, sobrenome e WhatsApp e já escolhe o horário.">
          <label className="cfg-chave"><input type="checkbox" checked={semCadastro} onChange={(e) => mudarSemCadastro(e.target.checked)} /> <span>{semCadastro ? 'Ligado: não pede conta nem senha' : 'Desligado: pede criar conta ou entrar'}</span></label>
          <p className="muted cfg-nota">O número não é conferido na hora. Quem já tem conta com aquele WhatsApp entra pelo link que vai para o WhatsApp dela, ou pela senha. Vale em poucos minutos para quem já está com o site aberto.</p>
        </Painel>
        <CodigoDeEntrada />
        <Painel Icon={EngrenagemIcon} titulo="Versão">
          <div className="dado-linha"><span className="muted">App</span><strong>v{VERSAO}</strong></div>
          <div className="dado-linha"><span className="muted">Entrega</span><strong className="plat-normal">{ENTREGA}</strong></div>
          <div className="dado-linha"><span className="muted">Site</span><strong>{window.location.host}</strong></div>
          <p className="muted plat-nota">Publicar: opção 2 do Conectar_MIMO_VPS.bat. Banco: atualizacao_040_em_diante.sql no SQL Editor.</p>
        </Painel>
      </div>
      <Painel Icon={MessageCircle} titulo="Chamadas do WhatsApp" sub="O texto de cada botão e a mensagem que já chega escrita. {extra} vira o título do artigo ou o endereço; {quem} vira “Sou Fulana, do Salão X e ”." direita={<button className="btn btn-primary" onClick={salvarChamadas}>Salvar chamadas</button>}>
        <div className="cont-form cont-chamadas">
          {Object.keys(CHAMADAS).map((nome) => (
            <div className="cont-item" key={nome}>
              <div className="cont-item-cabeca"><strong>{nome}</strong><small className="muted">{ONDE[nome]}</small></div>
              <label className="cont-campo"><span>Texto do botão</span><input value={chamadaAtual(nome, 'rotulo')} onChange={(e) => mudarChamada(nome, 'rotulo', e.target.value)} /></label>
              <label className="cont-campo"><span>Mensagem que chega escrita</span><textarea rows={2} value={chamadaAtual(nome, 'texto')} onChange={(e) => mudarChamada(nome, 'texto', e.target.value)} /></label>
              {cham[nome] && (cham[nome].rotulo || cham[nome].texto) && <button type="button" className="plat-link" onClick={() => setCham((c) => { const n = { ...c }; delete n[nome]; return n })}>Voltar ao texto do código</button>}
            </div>
          ))}
        </div>
      </Painel>
    </Shell>
  )
}
