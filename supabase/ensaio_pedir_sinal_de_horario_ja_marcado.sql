-- Ensaio da 422: o salão pede o sinal de um horário que já estava marcado. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_pedir_sinal_de_horario_ja_marcado.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; cli uuid; r jsonb; molde public.appointments%rowtype;
  a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); falhou boolean; texto text;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or chefe is null or cli is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas e um horário de molde'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set cpf = '52998224725' where id = cli;
  update public.salons set cnpj = null, responsavel_cpf = '111.444.777-35', pagamento_modo = 'opcional', sinal_modo = 'pct', sinal_pct = 30 where id = sal;
  delete from public.sinal_usos; delete from public.sinal_saques; delete from public.sinal_chave_trocas; delete from public.sinal_chave_eventos; delete from public.sinal_contas;
  delete from public.pagamentos where modelo = 'mimo'; delete from public.notifications where kind = 'sinal_pedido';
  update public.sinal_config set taxa_modo = 'pct', taxa_pct = 5, saque_tarifa_cents = 200, pix_tarifa_cents = 199 where id = 1;
  set local session_replication_role = replica;
  molde.client_id := cli; molde.status := 'confirmado'; molde.pago_cents := 0; molde.price_cents := 10000; molde.created_at := now() - interval '5 days';
  molde.remarcado_para := null; molde.cancelado_por := null; molde.date := current_date + 49; molde.sinal_pedido_em := null; molde.sinal_pedido_por := null;
  molde.id := a1; molde.start_time := '09:31'; molde.end_time := '10:01'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.start_time := '10:31'; molde.end_time := '11:01'; insert into public.appointments select (molde).*;
  molde.id := a3; molde.start_time := '11:31'; molde.end_time := '12:01'; molde.client_id := null; molde.guest_name := 'Cliente Avulsa'; insert into public.appointments select (molde).*;
  set local session_replication_role = origin;

  -- A: sem o Pix pelo app cobrando, não há o que pedir
  perform set_config('request.jwt.claim.sub', dona::text, true);
  falhou := false;
  begin perform public.pedir_sinal(a1); exception when others then falhou := sqlerrm like 'O Pix pelo app não está cobrando%'; end;
  if not falhou then raise exception 'A: pediu sinal sem o Pix pelo app ligado'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_sinal_liberar(sal, true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  perform public.sinal_termo_aceitar(sal, '2026-12');
  perform public.sinal_chave_propor(sal, 'CPF', '11144477735', 'Marina Ensaio', '***.444.777-**', 'conferida', dona);
  perform public.sinal_chave_registrar(sal, true);
  perform public.sinal_ativar(sal, true);
  raise notice 'A sem o Pix pelo app cobrando, o pedido é recusado';

  -- B: horário já marcado, sem pedido: pagar pelo app é o valor inteiro (como antes)
  r := public.pagamento_preparar(a2, cli);
  if (r ->> 'valor_cents')::int <> 10000 then raise exception 'B: sem pedido de sinal devia ser o total: %', r; end if;
  raise notice 'B sem pedido, pagar pelo app continua sendo o valor inteiro (R$ 100,00)';

  -- C: a dona pede o sinal: a cliente é avisada, e pagar vira o sinal (30% = R$ 30,00)
  r := public.pedir_sinal(a1);
  if not (r ->> 'ok')::boolean or (r ->> 'valor_cents')::int <> 3000 then raise exception 'C: retorno: %', r; end if;
  if (select status from public.appointments where id = a1) <> 'confirmado' or (select sinal_pedido_em from public.appointments where id = a1) is null then raise exception 'C: o horário devia continuar confirmado, com o pedido anotado'; end if;
  if not exists (select 1 from public.notifications where user_id = cli and kind = 'sinal_pedido' and action_url = '/cliente/pagamento/' || a1 and body like '%R$ 30,00%') then raise exception 'C: a cliente não foi avisada'; end if;
  texto := public.montar_texto_whatsapp('sinal_pedido', 'Sinal do seu horário', 'corpo', a1, null, cli);
  if texto not like '%/cliente/pagamento/' || a1 then raise exception 'C: o WhatsApp devia levar o link de pagar: %', texto; end if;
  r := public.pagamento_preparar(a1, cli);
  if (r ->> 'valor_cents')::int <> 3000 or (r ->> 'sinal_pct')::int <> 30 then raise exception 'C: pagar devia ser o sinal: %', r; end if;
  raise notice 'C pediu: o horário segue confirmado, a cliente recebe o aviso com o link, e ela paga o sinal de R$ 30,00';

  -- D: o que é recusado
  falhou := false;
  begin perform public.pedir_sinal(a1); exception when others then falhou := sqlerrm like 'Você já pediu o sinal deste horário há pouco%'; end;
  if not falhou then raise exception 'D: pediu duas vezes seguidas'; end if;
  falhou := false;
  begin perform public.pedir_sinal(a3); exception when others then falhou := sqlerrm like 'Esta cliente ainda não tem conta no app%'; end;
  if not falhou then raise exception 'D: pediu sinal de cliente sem conta'; end if;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  falhou := false;
  begin perform public.pedir_sinal(a2); exception when others then falhou := sqlerrm = 'Sem permissão.'; end;
  if not falhou then raise exception 'D: a cliente pediu sinal do próprio horário'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  update public.appointments set sinal_pedido_em = now() - interval '13 hours' where id = a1;
  r := public.pedir_sinal(a1);
  if not (r ->> 'ok')::boolean then raise exception 'D: depois de 12 horas devia deixar pedir de novo'; end if;
  raise notice 'D recusa: pedido repetido em menos de 12 h, cliente sem conta, quem não é do salão; depois de 12 h deixa pedir de novo';

  raise notice 'tudo certo';
end $$;
rollback;
