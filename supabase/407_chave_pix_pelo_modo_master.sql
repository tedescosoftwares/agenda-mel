-- 407: Sinal por Pix (em teste): a equipe da MIMO registra a chave Pix do salão pelo modo master.
--
-- A 403 deixou o registro da chave só para a titular da conta do salão. Pelo modo master (a Plataforma dentro do painel
-- do salão) a tela dizia "peça para ela entrar com a conta dela", e nem o salão de teste da própria MIMO dava para
-- configurar por ali. Agora a Plataforma também registra. O que continua valendo, e é o que protege o dinheiro:
--   • o banco tem de mostrar que o titular da chave tem o MESMO CPF/CNPJ do cadastro do salão (ou a chave fica em
--     conferência, como antes);
--   • a titular do salão é avisada na hora ("Não foi você? Fale com a MIMO");
--   • o histórico guarda quem registrou e marca "pela equipe MIMO".
-- Recepção e outras admins do salão continuam sem poder mexer na chave.
create or replace function public.sinal_eh_titular(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.salons s where s.id = salao and s.owner_id is not null and s.owner_id = auth.uid())
      or public.eh_plataforma();
$$;
revoke execute on function public.sinal_eh_titular(uuid) from public, anon;
grant execute on function public.sinal_eh_titular(uuid) to authenticated;

-- o registro feito pela equipe fica marcado (o resto é o texto da 403, igual)
CREATE OR REPLACE FUNCTION public.sinal_chave_registrar(salao uuid, declaro boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare k public.sinal_contas%rowtype; nome text;
begin
  if not public.sinal_eh_titular(salao) then raise exception 'Só a titular da conta do salão registra a chave Pix do saque.'; end if;
  select * into k from public.sinal_contas where salon_id = salao for update;
  if k.salon_id is null or not k.liberado then raise exception 'O sinal por Pix ainda não está liberado para este salão.'; end if;
  if k.proposta_chave is null then raise exception 'Confira a chave primeiro.'; end if;
  if k.chave is not null and not k.troca_liberada then raise exception 'A chave Pix do saque já está registrada. Para trocar, peça a troca à MIMO.'; end if;
  if not coalesce(declaro, false) then raise exception 'Marque a declaração de que a chave é sua.'; end if;
  if k.proposta_declarada_em is not null then raise exception 'Esta chave já foi enviada para conferência.'; end if;
  if k.proposta_em < now() - interval '30 minutes' then
    update public.sinal_contas set proposta_tipo = null, proposta_chave = null, proposta_titular_nome = null, proposta_titular_doc = null, proposta_situacao = null, proposta_em = null where salon_id = salao;
    return public.sinal_painel(salao) || jsonb_build_object('venceu', true);
  end if;
  if k.proposta_situacao = 'conferida' then
    perform public.sinal_chave_efetivar(salao, case when exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid()) then 'banco' else 'banco (pela equipe MIMO)' end);
  else
    update public.sinal_contas set proposta_declarada_em = now(), atualizado_em = now() where salon_id = salao;
    insert into public.sinal_chave_eventos (salon_id, evento, chave_tipo, chave, detalhe, por)
    values (salao, 'em_analise', k.proposta_tipo, k.proposta_chave, 'o banco não informou o titular; enviada para a Plataforma', auth.uid());
    select s.name into nome from public.salons s where s.id = salao;
    perform public.sinal_avisar_plataforma('chave_em_analise', 'Chave Pix para conferir',
      coalesce(nome, 'Um salão') || ' informou a chave Pix do saque e o banco não mostrou o titular. Confira e confirme.', salao);
  end if;
  return public.sinal_painel(salao);
end $function$;

revoke execute on function public.sinal_chave_registrar(uuid, boolean) from public, anon;
grant execute on function public.sinal_chave_registrar(uuid, boolean) to authenticated;

-- o painel diz à tela quando quem está ali é a equipe da MIMO (o resto é o texto da 406, igual)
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
    -- quem pode registrar a chave: a titular, ou a equipe da MIMO pelo modo master (407)
    'eh_titular', public.sinal_eh_titular(salao),
    'pela_plataforma', public.eh_plataforma() and not (s.owner_id is not null and s.owner_id = auth.uid()),
    'documento', doc, 'documento_tipo', case when length(coalesce(doc, '')) = 14 then 'CNPJ' when length(coalesce(doc, '')) = 11 then 'CPF' end,
    'chave', case when k.chave is null then null else jsonb_build_object('tipo', k.chave_tipo, 'chave', k.chave, 'titular_nome', k.titular_nome,
      'titular_doc', k.titular_doc, 'confere', k.chave_confere, 'conferida_em', k.chave_conferida_em, 'registrada_em', k.chave_registrada_em) end,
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

revoke execute on function public.sinal_painel(uuid) from public, anon;
grant execute on function public.sinal_painel(uuid) to authenticated;

do $$ begin raise notice '407: a equipe da MIMO registra a chave Pix do salão pelo modo master (marcado no histórico; a titular é avisada).'; end $$;
