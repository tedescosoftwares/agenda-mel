-- Ensaio da 427: a resposta ao lembrete vale com o número chegando sem o nono dígito. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_resposta_ao_lembrete_sem_o_nono_digito.sql
begin;
do $$
declare sal uuid; dona uuid; cli uuid; outra uuid; molde public.appointments%rowtype; ap uuid := gen_random_uuid(); r jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into outra from public.profiles where role = 'cliente' and id not in (dona, cli) order by id limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  if sal is null or cli is null or outra is null or molde.id is null then raise exception 'o ensaio precisa de um salão com dona, duas clientes e um horário de molde'; end if;

  -- as variantes: só celular brasileiro de faixa antiga ganha o par; fixo, faixa nova e número de fora ficam como estão
  if public.telefone_variantes('(87) 98888-1234') <> array['5587988881234', '558788881234'] then raise exception '0: variantes do celular com 9: %', public.telefone_variantes('(87) 98888-1234'); end if;
  if public.telefone_variantes('558788881234') <> array['558788881234', '5587988881234'] then raise exception '0: variantes do celular sem 9'; end if;
  if public.telefone_variantes('(87) 3226-1234') <> array['558732261234'] then raise exception '0: o fixo ganhou um par'; end if;
  if public.telefone_variantes('(11) 94567-1234') <> array['5511945671234'] then raise exception '0: a faixa nova (9 4...) ganhou um par'; end if;
  if public.telefone_variantes(null) <> '{}'::text[] then raise exception '0: nulo'; end if;
  raise notice '0 variantes: celular antigo tem o par com/sem o 9; fixo, faixa nova e nulo não';

  set local session_replication_role = replica;
  update public.profiles set phone = null where id not in (cli, outra) and public.telefone_chave(phone) = any (array['5587988881234', '558788881234']);
  update public.profiles set phone = '(87) 98888-1234', accepts_reminders = true where id = cli;
  update public.profiles set phone = '(87) 8888-1234' where id = outra;   -- cadastro antigo, sem o 9: outra pessoa
  insert into public.whatsapp_channels (salon_id, canal, identificador, numero_exibicao, ativo, usa_ia, numero_proprio) values (sal, 'evolution', 'ens-427', '(87) 97777-0000', true, true, true)
    on conflict (salon_id) do update set usa_ia = true, numero_proprio = true, ativo = true;
  molde.id := ap; molde.client_id := cli; molde.guest_name := null; molde.status := 'pendente'; molde.date := current_date + 1; molde.start_time := '15:00'; molde.end_time := '15:30'; molde.created_at := now() - interval '6 hours';
  molde.cancelado_por := null; molde.cancelado_em := null; molde.remarcado_para := null; molde.remarca_de := null;
  delete from public.appointments where client_id = cli and status in ('pendente', 'confirmado');
  insert into public.appointments select (molde).*;
  delete from public.message_outbox where client_id = cli;
  insert into public.message_outbox (salon_id, client_id, appointment_id, telefone, kind, corpo, canal, status, enviado_em)
  values (sal, cli, ap, '5587988881234', 'lembrete_agendamento', 'lembrete', 'evolution', 'enviado', now() - interval '20 seconds');
  set local session_replication_role = origin;

  -- A: quem escreveu com o número idêntico ao cadastro é reconhecida como ela mesma, não como a de número parecido
  if public.cliente_pelo_telefone('5587988881234') <> cli then raise exception 'A: o número com 9 não achou a cliente certa'; end if;
  if public.cliente_pelo_telefone('558788881234') <> outra then raise exception 'A: o número sem 9 deveria achar primeiro o cadastro idêntico'; end if;
  raise notice 'A com dois cadastros que só diferem no 9, ganha o idêntico';

  -- B: só ela tem esse número; o WhatsApp entrega a resposta sem o 9 e o "1" confirma o horário
  update public.profiles set phone = null where id = outra;
  if public.cliente_pelo_telefone('558788881234') <> cli then raise exception 'B: o número sem o 9 não achou a cliente'; end if;
  r := public.receber_mensagem('558788881234', '1', 'ens-427-1', null, null, sal);
  if r ->> 'acao' <> 'confirmado' or (select status from public.appointments where id = ap) <> 'confirmado' then raise exception 'B: o "1" sem o 9 deu %', r; end if;
  raise notice 'B o "1" vindo do número sem o nono dígito confirma o horário';

  -- C: o "2" também (desmarca), pelo mesmo caminho
  r := public.receber_mensagem('558788881234', '2', 'ens-427-2', null, null, sal);
  if r ->> 'acao' <> 'cancelado' or (select status from public.appointments where id = ap) <> 'cancelado' then raise exception 'C: o "2" sem o 9 deu %', r; end if;
  raise notice 'C o "2" vindo do número sem o nono dígito desmarca';

  -- D: a lista "não responder" do salão vale para o número com ou sem o 9
  insert into public.assistente_nao_responder (salon_id, telefone) values (sal, '(87) 96666-4321');
  if not public.numero_sem_resposta(sal, '558766664321') then raise exception 'D: a lista "não responder" não valeu para o número sem o 9'; end if;
  if public.numero_sem_resposta(sal, '558755554321') then raise exception 'D: calou um número que não está na lista'; end if;
  raise notice 'D a lista "não responder" reconhece o número sem o 9';
  raise notice 'tudo certo';
end $$;
rollback;
