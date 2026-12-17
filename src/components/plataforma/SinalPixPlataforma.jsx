import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { QrCode, TriangleAlert, KeyRound } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Painel, Pilula } from './Pecas'
import '../../cobranca-plataforma.css'

// 5.97.0 (migração 402): Sinal por Pix recebido pela MIMO, EM TESTE. Este é o resumo que aparece em Salões.
// 5.100.0 (411): tudo o que se fazia aqui numa janela (liberar salões, taxas, saques, chaves) foi para a tela própria,
// /plataforma/sinal (src/pages/plataforma/Sinal.jsx). O quadro ficou só com os números e o atalho.
const reais = (c) => (Number(c ?? 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })

export default function SinalPixPlataforma() {
  const [d, setD] = useState(null)
  useEffect(() => { supabase.rpc('plataforma_sinal').then(({ data, error }) => setD(error ? null : data), () => setD(null)) }, [])
  if (!d) return null   // sem a migração 402 o quadro não aparece
  const liberados = (d.saloes ?? []).filter((s) => s.liberado)
  const pendentes = (d.saques ?? []).filter((q) => q.status === 'solicitado' || q.status === 'aguardando_aprovacao')
  const chaves = (d.trocas ?? []).length + (d.saloes ?? []).filter((x) => x.analise).length
  return (
    <Painel titulo="Pix pelo app" sub="Sinal ou serviço inteiro, recebido pela MIMO e repassado ao salão">
      <div className="pc-auto" data-teste="sinal-plataforma">
        <p className="pc-auto-numero"><Pilula tom="ambar">Em teste</Pilula> <small className="muted">{liberados.length === 0 ? 'nenhum salão liberado' : `${liberados.length} ${liberados.length === 1 ? 'salão liberado' : 'salões liberados'}`}</small></p>
        <p className="pc-nota">Taxa da MIMO: {d.config?.taxa_modo === 'fixo' ? `${reais(d.config.taxa_fixo_cents)} por sinal` : `${String(d.config?.taxa_pct ?? 0).replace('.', ',')}% por sinal`} · saque {reais(d.config?.saque_tarifa_cents)} · saldo dos salões {reais(d.saldo_total_cents)}</p>
        {pendentes.length > 0 && <p className="pc-nota aviso"><TriangleAlert size={13} /> {pendentes.length === 1 ? 'Um saque esperando você' : `${pendentes.length} saques esperando você`}</p>}
        {chaves > 0 && <p className="pc-nota aviso"><KeyRound size={13} /> {chaves === 1 ? 'Uma chave Pix esperando você' : `${chaves} chaves Pix esperando você`}</p>}
        <Link to={pendentes.length > 0 || chaves === 0 ? '/plataforma/sinal' : '/plataforma/sinal?aba=chaves'} className="btn btn-ghost btn-block plat-btn-suave pc-hist-abrir" data-teste="sinal-abrir"><QrCode size={14} /> Abrir o Sinal por Pix</Link>
      </div>
    </Painel>
  )
}
