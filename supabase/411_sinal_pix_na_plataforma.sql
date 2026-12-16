-- 411: Sinal por Pix (em teste): a tela própria na Plataforma (/plataforma/sinal).
--
-- O sinal por Pix morava num quadro lateral de Salões, com uma janela. Como vai virar recurso de todos os salões, ganha
-- página própria: números no topo, e abas para os saques, as chaves, os salões, as taxas e o histórico. Para isso:
--   • plataforma_sinal() devolve o resumo dos últimos 30 dias (sinais recebidos, valor, parte da MIMO, tarifa do Pix,
--     saques pagos);
--   • os avisos para a equipe (saque pedido, chave para conferir, pedido de troca) passam a abrir a tela nova.
-- O envio do saque continua manual (a transferência é aprovada no app do Asaas).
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
        'pix_cents', coalesce(sum(greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))), 0))
      from public.pagamentos p where p.modelo = 'mimo' and p.status = 'pago' and coalesce(p.pago_em, p.criado_em) > now() - interval '30 days')
      || jsonb_build_object('saques_pagos_cents', (select coalesce(sum(q.liquido_cents), 0) from public.sinal_saques q where q.status = 'pago' and q.resolvido_em > now() - interval '30 days')),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$function$;

CREATE OR REPLACE FUNCTION public.sinal_avisar_plataforma(tipo text, titulo text, texto text, salao uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare quem record;
begin
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, tipo, titulo, texto, '/plataforma/sinal', jsonb_build_object('salon_id', salao));
  end loop;
end $function$;

CREATE OR REPLACE FUNCTION public.sinal_saque_pedir(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.sinal_contas%rowtype;
  c public.sinal_config%rowtype;
  saldo integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  novo uuid;
  quem record;
  nome text;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if not k.chave_confere or k.chave is null then raise exception 'Cadastre e confira a chave Pix primeiro.'; end if;
  select * into c from public.sinal_config where id = 1;
  if exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.dia = hoje and q.status not in ('falhou', 'recusado')) then
    raise exception 'Você já pediu um saque hoje. É um por dia.';
  end if;
  saldo := public.sinal_saldo(salao);
  if saldo <= c.saque_tarifa_cents then raise exception 'O saldo precisa ser maior que a tarifa do saque (%).', public.reais(c.saque_tarifa_cents); end if;
  insert into public.sinal_saques (salon_id, valor_cents, tarifa_cents, liquido_cents, chave_tipo, chave, titular_nome, chave_banco, solicitado_por)
  values (salao, saldo, c.saque_tarifa_cents, saldo - c.saque_tarifa_cents, k.chave_tipo, k.chave, k.titular_nome, k.chave_banco, auth.uid())
  returning id into novo;
  -- a equipe da MIMO é avisada: o saque sai com a aprovação dela
  select s.name into nome from public.salons s where s.id = salao;
  for quem in select p.id from public.profiles p where p.role = 'plataforma' loop
    perform public.notificar(quem.id, 'saque_pedido', 'Saque pedido', format('%s pediu um saque de %s (vai %s para a chave Pix).', coalesce(nome, 'Um salão'), public.reais(saldo), public.reais(saldo - c.saque_tarifa_cents)),
      '/plataforma/sinal', jsonb_build_object('salon_id', salao));
  end loop;
  return public.sinal_painel(salao);
end $function$;

revoke execute on function public.plataforma_sinal(), public.sinal_saque_pedir(uuid) from public, anon;
grant execute on function public.plataforma_sinal(), public.sinal_saque_pedir(uuid) to authenticated;
revoke execute on function public.sinal_avisar_plataforma(text, text, text, uuid) from public, anon, authenticated;

do $$ begin raise notice '411: o Sinal por Pix tem tela própria na Plataforma (resumo de 30 dias em plataforma_sinal; avisos abrem /plataforma/sinal).'; end $$;
