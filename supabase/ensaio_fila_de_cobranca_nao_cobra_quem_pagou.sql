-- Ensaio da 429 (segunda parte): o aviso que esperou na fila não sai para quem já pagou. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_fila_de_cobranca_nao_cobra_quem_pagou.sql
begin;
do $$
declare
  sal uuid; dona uuid; chefe uuid; n int; cfg jsonb;
  cob uuid := gen_random_uuid(); nt uuid := gen_random_uuid(); nt2 uuid := gen_random_uuid();
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid(); a5 uuid := gen_random_uuid();
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e outra conta'; end if;
  set local session_replication_role = replica;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.cobranca_config set whatsapp_auto = true where id = 1;
  delete from public.cobranca_whats_fila;
  delete from public.cobrancas_mimo where salon_id = sal;
  insert into public.assinaturas (salon_id) values (sal) on conflict (salon_id) do nothing;
  -- a mensalidade venceu ontem: o salão está em modo leitura, com o Pix da renovação em aberto
  update public.assinaturas set situacao = 'ativa', pago_ate = now() - interval '1 day' where salon_id = sal;
  insert into public.cobrancas_mimo (id, salon_id, tipo, periodo_inicio, periodo_fim, agendas, plano, valor_cents, total_cents, metodo, status, copia_cola, vencimento)
  values (cob, sal, 'renovacao', current_date, current_date + 30, 1, 'pro', 4990, 4990, 'pix', 'aguardando', '00020126ENSAIO', current_date);
  insert into public.notifications (id, user_id, kind, title, body, data) values
    (nt, dona, 'cobranca_pix', 'Sua mensalidade está pronta para pagar', 'x', jsonb_build_object('salon_id', sal, 'cobranca', cob)),
    (nt2, dona, 'modo_leitura', 'Sua mensalidade venceu', 'x', jsonb_build_object('salon_id', sal));
  insert into public.cobranca_whats_fila (id, salon_id, notification_id, kind, telefone, corpo, criado_em, liberado_em) values
    (a1, sal, nt2, 'modo_leitura', '5587988881234', 'Sua mensalidade venceu', now() - interval '5 hours', now() - interval '5 hours'),
    (a2, sal, nt, 'cobranca_pix', '5587988881234', 'Sua mensalidade está pronta', now() - interval '4 hours', now() - interval '4 hours'),
    (a3, sal, nt, 'cobranca_pix_codigo', '5587988881234', '00020126ENSAIO', now() - interval '4 hours', now() - interval '4 hours' + interval '3 seconds');
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.role', 'service_role', true);

  -- A: ninguém pagou ainda: os três avisos saem
  select count(*) into n from public.cobranca_whats_puxar(10);
  if n <> 3 then raise exception 'A: devia puxar 3 avisos de quem ainda deve, puxou %', n; end if;
  raise notice 'A quem ainda deve recebe os avisos normalmente';

  -- o número estava fora: voltam para a fila esperando
  perform public.cobranca_whats_resultado(mensagem => x, resultado => 'esperar', erro_ => 'nenhum número da MIMO conectado') from unnest(array[a1, a2, a3]) x;
  update public.cobranca_whats_fila set liberado_em = now() - interval '1 minute' where salon_id = sal;

  -- B: a dona pagou enquanto o aviso esperava: nada sai, e fica marcado como dispensado (não como falha)
  set local session_replication_role = replica;
  update public.cobrancas_mimo set status = 'pago', pago_em = now() where id = cob;
  update public.assinaturas set pago_ate = now() + interval '29 days' where salon_id = sal;
  set local session_replication_role = origin;
  select count(*) into n from public.cobranca_whats_puxar(10);
  if n <> 0 then raise exception 'B: cobrou % aviso(s) de quem já pagou', n; end if;
  if (select count(*) from public.cobranca_whats_fila where salon_id = sal and status = 'cancelado' and erro like 'dispensado:%') <> 3 then raise exception 'B: os avisos não ficaram como dispensados'; end if;
  raise notice 'B pagou enquanto o aviso esperava: nenhum dos três sai (vencida, Pix pronto e código)';

  -- C: no cartão da Plataforma, dispensado não conta como "não saiu"
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  cfg := public.plataforma_cobranca_config();
  if (cfg ->> 'dispensados_7d')::int <> 3 or (cfg ->> 'falhas_7d')::int <> 0 then raise exception 'C: contagem errada: %', cfg; end if;
  raise notice 'C a Plataforma conta os dispensados à parte das falhas';
  perform set_config('request.jwt.claim.role', 'service_role', true);

  -- D: o Pix foi trocado por outro (a equipe mudou): o código antigo não sai
  set local session_replication_role = replica;
  update public.cobrancas_mimo set status = 'aguardando', pago_em = null, copia_cola = '00020126NOVO' where id = cob;
  update public.assinaturas set pago_ate = now() - interval '1 day' where salon_id = sal;
  insert into public.cobranca_whats_fila (id, salon_id, notification_id, kind, telefone, corpo) values
    (a4, sal, nt, 'cobranca_pix_codigo', '5587988881234', '00020126ENSAIO'),
    (a5, sal, nt, 'cobranca_pix_codigo', '5587988881234', '00020126NOVO');
  set local session_replication_role = origin;
  if (select array_agg(p.id) from public.cobranca_whats_puxar(10) p) is distinct from array[a5] then raise exception 'D: devia sair só o código que ainda vale'; end if;
  raise notice 'D código de Pix que foi trocado não sai; o atual sai';

  -- E: "faltam 2 dias" não sai para quem renovou, nem depois de já ter vencido
  set local session_replication_role = replica;
  delete from public.cobranca_whats_fila;
  update public.assinaturas set pago_ate = now() + interval '1 day' where salon_id = sal;
  insert into public.cobranca_whats_fila (id, salon_id, kind, telefone, corpo) values (a1, sal, 'teste_acabando', '5587988881234', 'faltam 2 dias');
  set local session_replication_role = origin;
  if not public.cobranca_whats_ainda_vale((select f from public.cobranca_whats_fila f where f.id = a1)) then raise exception 'E: faltando 1 dia o aviso devia valer'; end if;
  set local session_replication_role = replica;
  update public.assinaturas set pago_ate = now() + interval '31 days' where salon_id = sal;
  set local session_replication_role = origin;
  if (select count(*) from public.cobranca_whats_puxar(10)) <> 0 then raise exception 'E: avisou "faltam 2 dias" a quem já renovou'; end if;
  raise notice 'E "faltam 2 dias" não sai para quem já renovou';

  -- F: só o serviço chama a conferência
  if has_function_privilege('authenticated', 'public.cobranca_whats_ainda_vale(public.cobranca_whats_fila)', 'execute')
     or has_function_privilege('anon', 'public.cobranca_whats_ainda_vale(public.cobranca_whats_fila)', 'execute') then raise exception 'F: a conferência ficou aberta'; end if;
  raise notice 'F a conferência é só do serviço';
  raise notice 'tudo certo';
end $$;
rollback;
