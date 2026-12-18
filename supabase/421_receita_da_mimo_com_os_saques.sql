-- 421 — A parte da MIMO no Pix pelo app também conta a tarifa dos saques
--
-- O número "Parte da MIMO em 30 dias" (Plataforma › Pix pelo app) somava só a taxa da MIMO de cada pagamento. A tarifa
-- cobrada em cada saque concluído também fica com a MIMO: plataforma_sinal().resumo passa a trazer saques_pagos (quantos)
-- e saques_tarifa_cents (a soma das tarifas), dos saques pagos nos últimos 30 dias. A tela soma os dois.

CREATE OR REPLACE FUNCTION public.plataforma_sinal()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.eh_plataforma() then jsonb_build_object(
    'config', (select jsonb_build_object('taxa_modo', c.taxa_modo, 'taxa_pct', c.taxa_pct, 'taxa_fixo_cents', c.taxa_fixo_cents, 'saque_tarifa_cents', c.saque_tarifa_cents, 'pix_tarifa_cents', c.pix_tarifa_cents, 'atualizado_em', c.atualizado_em) from public.sinal_config c where c.id = 1),
    'saloes', coalesce((select jsonb_agg(jsonb_build_object(
        'id', s.id, 'nome', s.name, 'liberado', coalesce(k.liberado, false), 'ativo', coalesce(k.ativo, false),
        'termo_aceito_em', k.termo_aceito_em, 'chave_tipo', k.chave_tipo, 'chave', k.chave, 'chave_confere', coalesce(k.chave_confere, false), 'titular_nome', k.titular_nome, 'chave_banco', k.chave_banco,
        'chave_registrada_em', k.chave_registrada_em, 'troca_liberada', coalesce(k.troca_liberada, false),
        'documento', case when k.liberado then public.sinal_documento_do_salao(s.id) end,
        'analise', case when k.proposta_situacao = 'analise' and k.proposta_declarada_em is not null then
          jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'banco', k.proposta_banco, 'declarada_em', k.proposta_declarada_em) end,
        'no_ar', public.sinal_modelo_do_salao(s.id) = 'mimo' and s.pagamento_modo <> 'nao', 'saldo_cents', public.sinal_saldo(s.id)) order by coalesce(k.liberado, false) desc, s.name)
      from public.salons s left join public.sinal_contas k on k.salon_id = s.id where s.active and s.tipo <> 'autonoma' or k.liberado), '[]'::jsonb),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.salon_id, s.name as salao, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.chave_tipo, q.chave, q.titular_nome, q.chave_banco, q.status,
             q.transfer_id, q.erro, q.nota, q.solicitado_em, q.resolvido_em
        from public.sinal_saques q join public.salons s on s.id = q.salon_id
       order by (q.status in ('solicitado', 'aguardando_aprovacao')) desc, q.solicitado_em desc limit 60) x), '[]'::jsonb),
    'trocas', coalesce((select jsonb_agg(to_jsonb(x) order by x.pedido_em) from (
      select t.id, t.salon_id, s.name as salao, t.motivo, t.status, t.pedido_em, k.chave_tipo, k.chave, k.titular_nome, k.chave_banco, k.chave_registrada_em,
             coalesce(nullif(btrim(pf.full_name), ''), 'a titular') as pedido_por
        from public.sinal_chave_trocas t join public.salons s on s.id = t.salon_id
        left join public.sinal_contas k on k.salon_id = t.salon_id left join public.profiles pf on pf.id = t.pedido_por
       where t.status = 'pedido' order by t.pedido_em) x), '[]'::jsonb),
    'eventos', coalesce((select jsonb_agg(to_jsonb(x) order by x.em desc) from (
      select e.id, s.name as salao, e.evento, e.chave_tipo, e.chave, e.titular_nome, e.titular_doc, e.banco, e.detalhe, e.em
        from public.sinal_chave_eventos e join public.salons s on s.id = e.salon_id order by e.em desc limit 40) x), '[]'::jsonb),
    -- o movimento dos últimos 30 dias (para os números do topo da tela)
    'resumo', (select jsonb_build_object('sinais', count(*), 'bruto_cents', coalesce(sum(p.valor_cents), 0), 'mimo_cents', coalesce(sum(p.mimo_cents), 0),
        'pix_cents', coalesce(sum(coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents)))), 0),
        -- o que o Asaas cobrou de verdade por esses Pix (para comparar com o que foi descontado dos salões)
        'pix_asaas_cents', coalesce(sum(greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))), 0))
      from public.pagamentos p where p.modelo = 'mimo' and p.status = 'pago' and coalesce(p.pago_em, p.criado_em) > now() - interval '30 days')
      || (select jsonb_build_object('saques_pagos_cents', coalesce(sum(q.liquido_cents), 0),
            -- 421: a tarifa dos saques concluídos também é receita da MIMO
            'saques_pagos', count(*), 'saques_tarifa_cents', coalesce(sum(q.tarifa_cents), 0))
          from public.sinal_saques q where q.status = 'pago' and q.resolvido_em > now() - interval '30 days'),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$function$;
