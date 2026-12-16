-- 405: Sinal por Pix (em teste): o simulador do salão ("de um sinal de R$ X, quanto fica comigo?").
--
-- A dona escolhe o valor do sinal sem ver quanto sai em tarifa. A tela passa a mostrar a conta: o que a cliente paga,
-- a tarifa do Pix (da instituição de pagamento), a taxa da MIMO e o que entra no saldo dela.
--
-- A tarifa do Pix não é um número nosso: em cada pagamento o sistema usa o valor líquido que o Asaas informa. Para
-- SIMULAR é preciso um valor de referência: sinal_config.pix_tarifa_cents (R$ 1,99 hoje), que a Plataforma ajusta se a
-- tarifa da conta no Asaas mudar. Ele só alimenta o simulador e os textos; o desconto real continua sendo o do Asaas.
alter table public.sinal_config add column if not exists pix_tarifa_cents integer not null default 199;

-- as três funções abaixo são as da 403/402, com o campo novo (o resto é o texto de antes, igual)
CREATE OR REPLACE FUNCTION public.sinal_painel(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  k public.sinal_contas%rowtype;
  s public.salons%rowtype;
  c public.sinal_config%rowtype;
  t public.sinal_chave_trocas%rowtype;
  saldo integer;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  doc text;
  motivo text;
  proposta jsonb;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  select * into k from public.sinal_contas where salon_id = salao;
  if k.salon_id is null or not k.liberado then return jsonb_build_object('liberado', false); end if;
  select * into s from public.salons where id = salao;
  select * into c from public.sinal_config where id = 1;
  -- o último pedido de troca: aparece enquanto está aberto, ou por 7 dias se foi recusado (para ela ler o motivo)
  select * into t from public.sinal_chave_trocas x where x.salon_id = salao order by (x.status in ('pedido', 'liberado')) desc, x.pedido_em desc limit 1;
  if t.id is not null and not (t.status in ('pedido', 'liberado') or (t.status = 'recusado' and t.resolvido_em > now() - interval '7 days')) then t := null; end if;
  saldo := public.sinal_saldo(salao);
  doc := public.sinal_documento_do_salao(salao);
  motivo := case
    when not k.chave_confere then 'Registre a chave Pix do saque primeiro.'
    when exists (select 1 from public.sinal_saques q where q.salon_id = salao and q.dia = hoje and q.status not in ('falhou', 'recusado')) then 'Você já pediu um saque hoje. É um por dia.'
    when saldo <= c.saque_tarifa_cents then 'O saldo precisa ser maior que a tarifa do saque.'
  end;
  -- a proposta que ela ainda não declarou vale 30 minutos (os dados do titular têm de estar frescos)
  if k.proposta_chave is not null and (k.proposta_declarada_em is not null or k.proposta_em > now() - interval '30 minutes') then
    proposta := jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'titular_nome', k.proposta_titular_nome, 'titular_doc', k.proposta_titular_doc,
      'situacao', k.proposta_situacao, 'em', k.proposta_em, 'declarada_em', k.proposta_declarada_em);
  end if;
  return jsonb_build_object(
    'liberado', true, 'ativo', k.ativo, 'no_ar', public.sinal_modelo_do_salao(salao) = 'mimo',
    'termo_versao', k.termo_versao, 'termo_aceito_em', k.termo_aceito_em,
    'eh_titular', s.owner_id is not null and s.owner_id = auth.uid(),
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em, 'registrada_em', k.chave_registrada_em) end,
    'proposta', proposta,
    'troca_liberada', k.troca_liberada,
    'troca', case when t.id is null then null else jsonb_build_object('id', t.id, 'status', t.status, 'motivo', t.motivo, 'nota', t.nota, 'pedido_em', t.pedido_em, 'resolvido_em', t.resolvido_em) end,
    'taxa', jsonb_build_object('modo', c.taxa_modo, 'pct', c.taxa_pct, 'fixo_cents', c.taxa_fixo_cents),
    'saque_tarifa_cents', c.saque_tarifa_cents,
    'pix_tarifa_cents', c.pix_tarifa_cents,
    'saldo_cents', saldo, 'pode_sacar', motivo is null, 'motivo_saque', motivo,
    'sinal', jsonb_build_object('pagamento_modo', s.pagamento_modo, 'sinal_modo', coalesce(s.sinal_modo, 'pct'), 'sinal_pct', s.sinal_pct,
      'sinal_fixo_cents', s.sinal_fixo_cents, 'politica', coalesce(s.politica_cancelamento, 'moderada')),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.status, q.solicitado_em, q.resolvido_em, q.nota,
             case when q.status = 'falhou' then q.erro end as erro
        from public.sinal_saques q where q.salon_id = salao order by q.solicitado_em desc limit 20) x), '[]'::jsonb),
    'extrato', coalesce((select jsonb_agg(to_jsonb(x) order by x.quando desc) from (
      select p.id, p.status, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents)) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             coalesce(p.liquido_cents, p.valor_cents) - coalesce(p.mimo_cents, 0) as liquido_cents,
             p.devolucao_com_salao_em is not null as cancelado,
             coalesce(nullif(btrim(pf.full_name), ''), 'Cliente') as cliente, a.service_name as servico, a.date as dia, a.start_time as hora
        from public.pagamentos p
        left join public.appointments a on a.id = p.appointment_id
        left join public.profiles pf on pf.id = p.client_id
       where p.salon_id = salao and p.modelo = 'mimo' and p.status in ('pago', 'estorno_pendente', 'estornado')
       order by coalesce(p.pago_em, p.criado_em) desc limit 60) x), '[]'::jsonb));
end $function$;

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
        'termo_aceito_em', k.termo_aceito_em, 'chave_tipo', k.chave_tipo, 'chave', k.chave, 'chave_confere', coalesce(k.chave_confere, false), 'titular_nome', k.titular_nome,
        'chave_registrada_em', k.chave_registrada_em, 'troca_liberada', coalesce(k.troca_liberada, false),
        'documento', case when k.liberado then public.sinal_documento_do_salao(s.id) end,
        'analise', case when k.proposta_situacao = 'analise' and k.proposta_declarada_em is not null then
          jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'declarada_em', k.proposta_declarada_em) end,
        'no_ar', public.sinal_modelo_do_salao(s.id) = 'mimo' and s.pagamento_modo <> 'nao', 'saldo_cents', public.sinal_saldo(s.id)) order by coalesce(k.liberado, false) desc, s.name)
      from public.salons s left join public.sinal_contas k on k.salon_id = s.id where s.active and s.tipo <> 'autonoma' or k.liberado), '[]'::jsonb),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.salon_id, s.name as salao, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.chave_tipo, q.chave, q.titular_nome, q.status,
             q.transfer_id, q.erro, q.nota, q.solicitado_em, q.resolvido_em
        from public.sinal_saques q join public.salons s on s.id = q.salon_id
       order by (q.status in ('solicitado', 'aguardando_aprovacao')) desc, q.solicitado_em desc limit 60) x), '[]'::jsonb),
    'trocas', coalesce((select jsonb_agg(to_jsonb(x) order by x.pedido_em) from (
      select t.id, t.salon_id, s.name as salao, t.motivo, t.status, t.pedido_em, k.chave_tipo, k.chave, k.titular_nome, k.chave_registrada_em,
             coalesce(nullif(btrim(pf.full_name), ''), 'a titular') as pedido_por
        from public.sinal_chave_trocas t join public.salons s on s.id = t.salon_id
        left join public.sinal_contas k on k.salon_id = t.salon_id left join public.profiles pf on pf.id = t.pedido_por
       where t.status = 'pedido' order by t.pedido_em) x), '[]'::jsonb),
    'eventos', coalesce((select jsonb_agg(to_jsonb(x) order by x.em desc) from (
      select e.id, s.name as salao, e.evento, e.chave_tipo, e.chave, e.titular_nome, e.titular_doc, e.detalhe, e.em
        from public.sinal_chave_eventos e join public.salons s on s.id = e.salon_id order by e.em desc limit 40) x), '[]'::jsonb),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$function$;

CREATE OR REPLACE FUNCTION public.plataforma_sinal_config_salvar(cfg jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.eh_plataforma() then raise exception 'Só a Plataforma.'; end if;
  if coalesce(cfg ->> 'taxa_modo', '') not in ('pct', 'fixo') then raise exception 'Escolha porcentagem ou valor fixo.'; end if;
  if (cfg ->> 'pix_tarifa_cents')::integer < 0 or (cfg ->> 'pix_tarifa_cents')::integer > 2000 then raise exception 'A tarifa do Pix vai de R$ 0,00 a R$ 20,00.'; end if;
  update public.sinal_config set taxa_modo = cfg ->> 'taxa_modo',
         taxa_pct = coalesce((cfg ->> 'taxa_pct')::numeric, taxa_pct),
         taxa_fixo_cents = coalesce((cfg ->> 'taxa_fixo_cents')::integer, taxa_fixo_cents),
         saque_tarifa_cents = coalesce((cfg ->> 'saque_tarifa_cents')::integer, saque_tarifa_cents),
         pix_tarifa_cents = coalesce((cfg ->> 'pix_tarifa_cents')::integer, pix_tarifa_cents),
         atualizado_por = auth.uid(), atualizado_em = now()
   where id = 1;
  return public.plataforma_sinal();
end $function$;

revoke execute on function public.sinal_painel(uuid), public.plataforma_sinal(), public.plataforma_sinal_config_salvar(jsonb) from public, anon;
grant execute on function public.sinal_painel(uuid), public.plataforma_sinal(), public.plataforma_sinal_config_salvar(jsonb) to authenticated;

do $$ begin raise notice '405: simulador do sinal (tarifa do Pix de referência em sinal_config.pix_tarifa_cents).'; end $$;
