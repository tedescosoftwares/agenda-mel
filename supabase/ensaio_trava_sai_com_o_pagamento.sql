-- Ensaio da 448: o bloqueio sai sozinho quando o pagamento cai. Transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_trava_sai_com_o_pagamento.sql
begin;
do $$
declare plat uuid := gen_random_uuid(); sal uuid; dona uuid; svc uuid; c1 uuid; c2 uuid; r jsonb;
begin
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo <> 'autonoma' and exists (select 1 from public.services v where v.salon_id = s.id) limit 1;
  if sal is null then raise exception 'o banco de teste não tem salão com serviço (rode o povoar.sql)'; end if;
  select id into svc from public.services where salon_id = sal limit 1;
  -- duas cobranças abertas do salão, copiadas do que a tabela exige
  insert into public.cobrancas_mimo (salon_id, tipo, metodo, meses, status, agendas, plano, valor_cents, total_cents, vencimento, periodo_inicio, periodo_fim)
  values (sal, 'renovacao', 'pix', 1, 'aguardando', 3, coalesce((select plano from public.salons where id = sal), 'pro'), 4990, 4990, current_date, current_date, current_date + 30) returning id into c1;
  insert into public.cobrancas_mimo (salon_id, tipo, metodo, meses, status, agendas, plano, valor_cents, total_cents, vencimento, periodo_inicio, periodo_fim)
  values (sal, 'renovacao', 'pix', 1, 'aguardando', 3, coalesce((select plano from public.salons where id = sal), 'pro'), 4990, 4990, current_date, current_date, current_date + 30) returning id into c2;
  set local session_replication_role = origin;

  perform set_config('request.jwt.claim.sub', plat::text, true);
  perform public.plataforma_salao_travar(sal, 'Mensalidade em aberto.');
  if not public.salao_travado(sal) then raise exception 'não travou'; end if;

  -- A: cobrança que falha, expira ou é cancelada não libera ninguém
  perform set_config('request.jwt.claim.sub', '', true);
  update public.cobrancas_mimo set status = 'falhou' where id = c2;
  update public.cobrancas_mimo set status = 'expirado' where id = c2;
  if not public.salao_travado(sal) then raise exception 'A liberou sem pagamento'; end if;
  raise notice 'A cobrança que falha ou expira não libera';

  -- B: o pagamento caiu: o salão é liberado na hora, e a dona volta a alterar
  update public.cobrancas_mimo set status = 'pago', pago_em = now() where id = c1;
  if public.salao_travado(sal) then raise exception 'B o pagamento caiu e o salão continua bloqueado'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  update public.services set name = name where id = svc;
  r := public.acesso_do_salao(sal);
  if r ? 'travado' then raise exception 'B o acesso ainda vem travado: %', r; end if;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  r := public.plataforma_travas(sal);
  if r #>> '{historico,0,acao}' <> 'destravou' or r #>> '{historico,0,recado}' not like 'Liberado sozinho%' or r #>> '{historico,0,por}' is not null then raise exception 'B histórico: %', r -> 'historico'; end if;
  raise notice 'B o pagamento caiu: liberado na hora, e o histórico diz que foi o pagamento';

  -- C: mexer de novo numa cobrança já paga não cria linha nova no histórico; e bloquear de novo continua possível
  perform set_config('request.jwt.claim.sub', '', true);
  update public.cobrancas_mimo set status = 'pago' where id = c1;
  if (select count(*) from public.salao_travas where salon_id = sal) <> 2 then raise exception 'C histórico repetido: %', (select count(*) from public.salao_travas where salon_id = sal); end if;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  perform public.plataforma_salao_travar(sal, null);
  if not public.salao_travado(sal) then raise exception 'C não deu para bloquear de novo'; end if;
  raise notice 'C cobrança já paga não mexe em nada; dá para bloquear de novo';

  raise notice 'tudo certo';
end $$;
rollback;
