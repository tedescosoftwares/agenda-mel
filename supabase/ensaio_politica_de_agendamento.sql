-- Ensaio da 433 e da 434: a política de agendamento do salão vai junto com a confirmação do horário e com o lembrete. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_politica_de_agendamento.sql
begin;
do $$
declare sal uuid; dona uuid; cli uuid; chefe uuid; conta uuid; molde public.appointments%rowtype; prof uuid; srv uuid; ficha uuid;
  pol text := E'Tolerância de 10 minutos de atraso.\nRemarcações com 24 horas de antecedência.'; r text; sem text; id_fila uuid; j jsonb; dia date := current_date + 45;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal and status in ('pendente', 'confirmado') order by created_at desc limit 1;
  prof := molde.professional_id; srv := molde.service_id; conta := public.conta_da_profissional(prof);
  select id into cli from public.profiles where role = 'cliente' and id <> dona and id is distinct from conta order by id limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id not in (dona, cli) and id is distinct from conta order by id limit 1;
  if sal is null or cli is null or chefe is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas contas e um horário de molde'; end if;
  set local session_replication_role = replica;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set phone = '(87) 98888-1234', accepts_reminders = true where id = cli;
  update public.salons set politica_agendamento = null, so_salao_marca = false, name = 'Studio Ensaio' where id = sal;
  delete from public.message_outbox where salon_id = sal;
  insert into public.whatsapp_channels (salon_id, canal, identificador, ativo, numero_proprio) values (sal, 'evolution', 'mimo', true, false)
  on conflict (salon_id) do update set canal = 'evolution', identificador = 'mimo', ativo = true, numero_proprio = false, numero_exibicao = null, teto_diario = 300;
  set local session_replication_role = origin;

  -- A: sem política (como nasce), a confirmação sai como sempre saiu
  sem := public.montar_texto_whatsapp('agendamento_confirmado', null, 'x', molde.id, prof, cli);
  id_fila := public.enfileirar_whatsapp(null, cli, 'agendamento_confirmado', 'x', prof, molde.id);
  select corpo into r from public.message_outbox where id = id_fila;
  if id_fila is null or r is distinct from sem then raise exception 'A: sem política a mensagem mudou: %', r; end if;
  raise notice 'A sem política, a confirmação sai igual';

  -- B: só quem administra o salão (ou a Plataforma) escreve; até 600 caracteres; vazio apaga
  perform set_config('request.jwt.claim.sub', cli::text, true);
  begin perform public.salao_politica_agendamento(sal, 'oi'); raise exception 'B: a cliente escreveu';
  exception when others then if sqlerrm not like 'Só quem administra%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.salao_politica_agendamento(sal, repeat('a', 601)); raise exception 'B: passou de 600';
  exception when others then if sqlerrm not like '%600 caracteres%' then raise; end if; end;
  if public.salao_politica_agendamento(sal, E'  \n ') is not null then raise exception 'B: vazio devia apagar'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  if public.salao_politica_agendamento(sal, E'  ' || pol || E'\n\n\n') <> pol then raise exception 'B: a Plataforma não gravou limpo'; end if;
  if has_function_privilege('anon', 'public.salao_politica_agendamento(uuid,text)', 'execute') or has_function_privilege('authenticated', 'public.com_politica_do_salao(text,uuid,text)', 'execute') then raise exception 'B: função aberta demais'; end if;
  raise notice 'B a dona e a Plataforma escrevem (até 600, sem sobras); a cliente não';

  -- C: com política: vai no fim da confirmação, do pedido aceito e da troca aceita; no lembrete, não
  delete from public.message_outbox where salon_id = sal;
  id_fila := public.enfileirar_whatsapp(null, cli, 'agendamento_confirmado', 'x', prof, molde.id);
  select corpo into r from public.message_outbox where id = id_fila;
  if r is distinct from sem || E'\n\n' || '📌 *Política de agendamento*' || E'\n' || pol then raise exception 'C: confirmação: %', r; end if;
  delete from public.message_outbox where salon_id = sal;
  id_fila := public.enfileirar_whatsapp(null, cli, 'pedido_aceito', 'x', prof, molde.id);
  if (select corpo from public.message_outbox where id = id_fila) not like '%📌 *Política de agendamento*%Tolerância de 10 minutos%' then raise exception 'C: pedido aceito sem a política'; end if;
  delete from public.message_outbox where salon_id = sal;
  -- 434: o lembrete de véspera também leva, no fim, depois do "responda 1 ou 2"
  id_fila := public.enfileirar_whatsapp(null, cli, 'lembrete_agendamento', 'x', prof, molde.id);
  select corpo into r from public.message_outbox where id = id_fila;
  if r not like '%Responda *1* pra confirmar%📌 *Política de agendamento*%Tolerância de 10 minutos%' then raise exception 'C: o lembrete sem a política no fim: %', r; end if;
  delete from public.message_outbox where salon_id = sal;
  id_fila := public.enfileirar_whatsapp(null, cli, 'pos_atendimento', 'x', prof, molde.id);
  if (select corpo from public.message_outbox where id = id_fila) like '%Política de agendamento%' then raise exception 'C: o agradecimento levou a política'; end if;
  raise notice 'C com política: vai na confirmação, no pedido aceito e no lembrete de véspera; em outros avisos, não';

  -- D: o app lê: a página do salão e a leitura pública
  if public.pagina_do_salao(sal) -> 'salao' ->> 'politica_agendamento' <> pol then raise exception 'D: a página do salão não trouxe'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if public.politica_do_salao(sal) <> pol then raise exception 'D: a leitura pública não trouxe'; end if;
  raise notice 'D a página do salão e o app leem a política';

  -- E: o horário que o salão marca para a cliente sem conta: o aviso leva a política; onde só o salão marca, não promete remarcar
  perform set_config('request.jwt.claim.sub', dona::text, true);
  set local session_replication_role = replica;
  delete from public.message_outbox where salon_id = sal;
  insert into public.salao_clientes (salon_id, nome, sobrenome, telefone, criado_por) values (sal, 'Clara', 'Ensaio', '87977771234', dona) returning id into ficha;
  set local session_replication_role = origin;
  j := public.encaixar_cliente(prof, srv, dia, time '03:00', ficha, null);
  select corpo into r from public.message_outbox where salon_id = sal and kind = 'encaixe_convite';
  if r is null or r not like 'Oi, Clara! Aqui é do Studio Ensaio.%Para ver, remarcar ou cancelar pelo celular%📌 *Política de agendamento*%Remarcações com 24 horas%' then raise exception 'E: aviso do encaixe (%): %', j ->> 'aviso', r; end if;
  set local session_replication_role = replica; update public.salons set so_salao_marca = true where id = sal; set local session_replication_role = origin;
  j := public.encaixar_cliente(prof, srv, dia, time '09:00', ficha, null);
  select corpo into r from public.message_outbox where salon_id = sal and kind = 'encaixe_convite';
  if r like '%remarcar%pelo celular%' or r not like '%Para ver ou cancelar pelo celular%' or (length(r) - length(replace(r, 'Política de agendamento', ''))) / length('Política de agendamento') <> 1 then raise exception 'E: só o salão marca: %', r; end if;
  raise notice 'E o aviso do horário marcado pelo salão leva a política (uma vez só) e não promete remarcar onde só o salão marca';
  raise notice 'tudo certo';
end $$;
rollback;
