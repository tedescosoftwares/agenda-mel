-- 412: Sinal por Pix (em teste): a tarifa do Pix descontada do salão é a que a MIMO define.
--
-- Até aqui o saldo do salão usava o valor líquido que o Asaas informa em cada Pix: se o Asaas cobrasse menos
-- (promoção, negociação), o salão recebia mais; se cobrasse mais, recebia menos. O valor digitado na Plataforma
-- ("Tarifa do Pix") só alimentava o simulador. Agora é ele que vale:
--   • cada pagamento grava a tarifa do Pix da hora (pagamentos.pix_cents), como já grava a taxa da MIMO; mudar o valor
--     na Plataforma vale para os sinais gerados dali em diante;
--   • o saldo do salão é: o que a cliente pagou − a tarifa do Pix gravada − a taxa da MIMO gravada;
--   • o que o Asaas cobrou de verdade continua guardado (pagamentos.liquido_cents) e a Plataforma vê os dois lado a
--     lado. Se o Asaas cobrar MAIS do que o definido, a diferença é da MIMO: ajuste o valor.
-- Pagamentos que já existiam ficam com o que o Asaas cobrou (era a regra da época), então nenhum saldo muda agora.
alter table public.pagamentos add column if not exists pix_cents integer;

-- a tarifa do Pix de um pagamento, pela regra que vale agora (nunca mais que o próprio pagamento)
create or replace function public.sinal_pix_de(valor_cents integer)
returns integer language sql stable security definer set search_path = public as $$
  select greatest(0, least(coalesce(valor_cents, 0), c.pix_tarifa_cents)) from public.sinal_config c where c.id = 1;
$$;
revoke execute on function public.sinal_pix_de(integer) from public, anon, authenticated;

-- os que já existiam: pagos ficam com o que o Asaas cobrou; os que ainda esperam o Pix ficam com a tarifa de hoje
update public.pagamentos p set pix_cents = greatest(0, p.valor_cents - p.liquido_cents)
 where p.modelo = 'mimo' and p.pix_cents is null and p.liquido_cents is not null;
update public.pagamentos p set pix_cents = public.sinal_pix_de(p.valor_cents)
 where p.modelo = 'mimo' and p.pix_cents is null and p.status = 'aguardando';

-- as funções abaixo são as de antes, trocando "o líquido do Asaas" por "valor − tarifa do Pix gravada"
CREATE OR REPLACE FUNCTION public.pagamento_preparar(appt uuid, cliente uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  a public.appointments%rowtype;
  s public.salons%rowtype;
  c public.contas_de_recebimento%rowtype;
  p public.pagamentos%rowtype;
  cli public.profiles%rowtype;
  prof_nome text;
  valor integer;
  pct smallint;
  modelo_ text;
begin
  select * into a from public.appointments where id = appt;
  if a.id is null or a.client_id is distinct from cliente then return jsonb_build_object('ok', false, 'motivo', 'Horário não encontrado.'); end if;
  if a.status not in ('aguardando_pagamento', 'pendente', 'confirmado') then return jsonb_build_object('ok', false, 'motivo', 'Este horário não aceita pagamento.'); end if;
  if (a.date + a.start_time) < public.agora_local() then return jsonb_build_object('ok', false, 'motivo', 'Este horário já passou.'); end if;
  if a.pago_cents > 0 then return jsonb_build_object('ok', false, 'motivo', 'Este horário já está pago.'); end if;
  select * into s from public.salons where id = a.salon_id;
  select * into c from public.contas_de_recebimento where salon_id = a.salon_id;
  modelo_ := public.sinal_modelo_do_salao(a.salon_id);
  if modelo_ is null or s.pagamento_modo = 'nao' then return jsonb_build_object('ok', false, 'motivo', 'Esta profissional não recebe pelo app.'); end if;
  select * into cli from public.profiles where id = cliente;
  if cli.cpf is null then return jsonb_build_object('ok', false, 'motivo', 'sem_cpf'); end if;

  -- um pagamento aguardando já existe? devolve ele
  select * into p from public.pagamentos where appointment_id = appt and status = 'aguardando' order by criado_em desc limit 1;
  if p.id is not null then
    return jsonb_build_object('ok', true, 'pagamento_id', p.id, 'existente', true, 'cobranca_id', p.cobranca_id, 'copia_cola', p.copia_cola, 'valor_cents', p.valor_cents, 'expira_em', p.expira_em, 'sinal_pct', p.sinal_pct, 'modelo', p.modelo, 'salon_id', p.salon_id);
  end if;

  pct := case when a.status = 'aguardando_pagamento' then s.sinal_pct else 100 end;
  -- sinal em valor fixo (onboarding): vale quando o salão escolheu 'fixo' e é o sinal (não o pagamento do total)
  if a.status = 'aguardando_pagamento' and coalesce(s.sinal_modo, 'pct') = 'fixo' and coalesce(s.sinal_fixo_cents, 0) > 0 then
    valor := least(a.price_cents, greatest(100, s.sinal_fixo_cents));
    pct := greatest(1, least(100, round(valor * 100.0 / greatest(1, a.price_cents))))::smallint;
  else
    valor := greatest(100, round(a.price_cents * pct / 100.0)::integer);
    if valor > a.price_cents then valor := a.price_cents; end if;
  end if;
  select p2.name into prof_nome from public.professionals p2 where p2.id = a.professional_id;

  insert into public.pagamentos (appointment_id, salon_id, client_id, valor_cents, total_cents, sinal_pct, modelo, mimo_cents, pix_cents, expira_em)
  values (appt, a.salon_id, cliente, valor, a.price_cents, pct, modelo_, case when modelo_ = 'mimo' then public.sinal_taxa_de(valor) end, case when modelo_ = 'mimo' then public.sinal_pix_de(valor) end,
          case when a.status = 'aguardando_pagamento' then a.created_at + interval '15 minutes'
               else (a.date + a.start_time) at time zone 'America/Sao_Paulo' end)
  returning * into p;

  return jsonb_build_object(
    'ok', true, 'pagamento_id', p.id, 'existente', false,
    'valor_cents', valor, 'total_cents', a.price_cents, 'sinal_pct', pct, 'expira_em', p.expira_em,
    'salon_id', a.salon_id, 'conta_id', c.conta_id, 'wallet_id', c.wallet_id, 'modelo', modelo_,
    'descricao', coalesce(a.service_name, 'Atendimento') || ' com ' || coalesce(prof_nome, 'a profissional') || ' · ' || to_char(a.date, 'DD/MM') || ' ' || to_char(a.start_time, 'HH24:MI')
                 || case when pct < 100 then ' (sinal de ' || pct || '%)' else '' end,
    'cliente', jsonb_build_object('nome', cli.full_name, 'cpf', cli.cpf, 'telefone', cli.phone),
    'customer_id', (select customer_id from public.pagadores where client_id = cliente and salon_id = a.salon_id));
end;
$function$;

CREATE OR REPLACE FUNCTION public.sinal_saldo(salao uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select (coalesce((select sum(p.valor_cents - coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) - coalesce(p.mimo_cents, 0)) from public.pagamentos p
                     where p.salon_id = salao and p.modelo = 'mimo' and p.status = 'pago'), 0)
        - coalesce((select sum(q.valor_cents) from public.sinal_saques q where q.salon_id = salao and q.status not in ('falhou', 'recusado')), 0))::integer;
$function$;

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
  ult timestamptz;
  comp jsonb;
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
    proposta := jsonb_build_object('tipo', k.proposta_tipo, 'chave', k.proposta_chave, 'titular_nome', k.proposta_titular_nome, 'titular_doc', k.proposta_titular_doc, 'banco', k.proposta_banco,
      'situacao', k.proposta_situacao, 'em', k.proposta_em, 'declarada_em', k.proposta_declarada_em);
  end if;
  -- de onde vem o saldo de agora: os sinais pagos depois do último saque (o saque leva o saldo inteiro), com o que saiu
  -- de cada um. A tela mostra a diferença para o saldo, se houver, como "saldo anterior" (saque devolvido, Pix devolvido).
  select max(q.solicitado_em) into ult from public.sinal_saques q where q.salon_id = salao and q.status not in ('falhou', 'recusado');
  select jsonb_build_object(
      'desde', ult,
      'quantos', count(*),
      'bruto_cents', coalesce(sum(x.valor_cents), 0),
      'pix_cents', coalesce(sum(x.tarifa_pix_cents), 0),
      'mimo_cents', coalesce(sum(x.taxa_mimo_cents), 0),
      'liquido_cents', coalesce(sum(x.liquido_cents), 0),
      'sinais', coalesce(jsonb_agg(to_jsonb(x) order by x.quando desc) filter (where x.ordem <= 30), '[]'::jsonb))
    into comp
    from (
      select p.id, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             p.valor_cents - coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) - coalesce(p.mimo_cents, 0) as liquido_cents,
             coalesce(nullif(btrim(pf.full_name), ''), 'Cliente') as cliente, a.service_name as servico,
             row_number() over (order by coalesce(p.pago_em, p.criado_em) desc) as ordem
        from public.pagamentos p
        left join public.appointments a on a.id = p.appointment_id
        left join public.profiles pf on pf.id = p.client_id
       where p.salon_id = salao and p.modelo = 'mimo' and p.status = 'pago'
         and (ult is null or coalesce(p.pago_em, p.criado_em) > ult)) x;
  return jsonb_build_object(
    'liberado', true, 'ativo', k.ativo, 'no_ar', public.sinal_modelo_do_salao(salao) = 'mimo',
    'termo_versao', k.termo_versao, 'termo_aceito_em', k.termo_aceito_em,
    -- quem pode registrar a chave: a titular, ou a equipe da MIMO pelo modo master (407)
    'eh_titular', public.sinal_eh_titular(salao),
    'pela_plataforma', public.eh_plataforma() and not (s.owner_id is not null and s.owner_id = auth.uid()),
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'banco', k.chave_banco, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em, 'registrada_em', k.chave_registrada_em) end,
    'proposta', proposta,
    -- a Plataforma retirou a chave: a titular lê o motivo enquanto não registra outra
    'chave_zerada', case when k.chave is null and k.proposta_chave is null then (select jsonb_build_object('em', e.em, 'motivo', e.detalhe)
        from public.sinal_chave_eventos e where e.salon_id = salao and e.evento = 'zerada' and e.em > now() - interval '30 days' order by e.em desc limit 1) end,
    'troca_liberada', k.troca_liberada,
    'troca', case when t.id is null then null else jsonb_build_object('id', t.id, 'status', t.status, 'motivo', t.motivo, 'nota', t.nota, 'pedido_em', t.pedido_em, 'resolvido_em', t.resolvido_em) end,
    'taxa', jsonb_build_object('modo', c.taxa_modo, 'pct', c.taxa_pct, 'fixo_cents', c.taxa_fixo_cents),
    'saque_tarifa_cents', c.saque_tarifa_cents,
    'pix_tarifa_cents', c.pix_tarifa_cents,
    'saldo_cents', saldo, 'pode_sacar', motivo is null, 'motivo_saque', motivo,
    'composicao', comp,
    'sinal', jsonb_build_object('pagamento_modo', s.pagamento_modo, 'sinal_modo', coalesce(s.sinal_modo, 'pct'), 'sinal_pct', s.sinal_pct,
      'sinal_fixo_cents', s.sinal_fixo_cents, 'politica', coalesce(s.politica_cancelamento, 'moderada')),
    'saques', coalesce((select jsonb_agg(to_jsonb(x) order by x.solicitado_em desc) from (
      select q.id, q.valor_cents, q.tarifa_cents, q.liquido_cents, q.status, q.solicitado_em, q.resolvido_em, q.nota,
             case when q.status = 'falhou' then q.erro end as erro
        from public.sinal_saques q where q.salon_id = salao order by q.solicitado_em desc limit 20) x), '[]'::jsonb),
    'extrato', coalesce((select jsonb_agg(to_jsonb(x) order by x.quando desc) from (
      select p.id, p.status, coalesce(p.pago_em, p.criado_em) as quando, p.valor_cents,
             coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) as tarifa_pix_cents,
             coalesce(p.mimo_cents, 0) as taxa_mimo_cents,
             p.valor_cents - coalesce(p.pix_cents, greatest(0, p.valor_cents - coalesce(p.liquido_cents, p.valor_cents))) - coalesce(p.mimo_cents, 0) as liquido_cents,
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
      || jsonb_build_object('saques_pagos_cents', (select coalesce(sum(q.liquido_cents), 0) from public.sinal_saques q where q.status = 'pago' and q.resolvido_em > now() - interval '30 days')),
    'saldo_total_cents', coalesce((select sum(public.sinal_saldo(k.salon_id)) from public.sinal_contas k), 0)
  ) end;
$function$;

revoke execute on function public.sinal_saldo(uuid) from public, anon, authenticated;
revoke execute on function public.sinal_painel(uuid), public.plataforma_sinal() from public, anon;
grant execute on function public.sinal_painel(uuid), public.plataforma_sinal() to authenticated;

do $$ begin raise notice '412: a tarifa do Pix descontada do salão passa a ser a definida na Plataforma (pagamentos.pix_cents).'; end $$;
