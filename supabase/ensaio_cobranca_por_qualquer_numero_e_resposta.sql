-- Ensaio da 429: por qual número o aviso de mensalidade saiu, e a resposta da dona. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_cobranca_por_qualquer_numero_e_resposta.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; f1 uuid := gen_random_uuid(); r jsonb; n int; antes int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e outra conta'; end if;
  set local session_replication_role = replica;
  update public.profiles set role = 'plataforma' where id = chefe;
  delete from public.cobranca_whats_respostas; delete from public.cobranca_whats_fila where salon_id = sal;
  insert into public.cobranca_whats_fila (id, salon_id, kind, telefone, corpo, status) values (f1, sal, 'cobranca_lembrete', '5587988881234', 'aviso de mensalidade', 'enviando');
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.role', 'service_role', true);

  -- A: o resultado guarda por qual instância saiu; a chamada antiga (sem a instância) continua valendo
  perform public.cobranca_whats_resultado(mensagem => f1, resultado => 'enviado', remetente_ => 'reserva', instancia_ => 'guia-2');
  if (select status <> 'enviado' or remetente <> 'reserva' or instancia <> 'guia-2' from public.cobranca_whats_fila where id = f1) then raise exception 'A: o resultado não guardou a instância'; end if;
  perform public.cobranca_whats_resultado(mensagem => f1, resultado => 'enviado', remetente_ => 'reserva');
  update public.cobranca_whats_fila set instancia = 'guia-2' where id = f1;
  raise notice 'A o aviso fica gravado com a instância por onde saiu (e a chamada antiga não quebra)';

  -- B: a dona responde nesse mesmo número (o WhatsApp entrega sem o nono dígito): é resposta à cobrança
  select count(*) into antes from public.notifications where kind = 'cobranca_resposta';
  r := public.cobranca_whats_resposta('558788881234', 'guia-2', 'Oi, já paguei ontem', 'ens-429-1');
  if not (r ->> 'da_cobranca')::boolean or not (r ->> 'responder')::boolean then raise exception 'B: veio %', r; end if;
  select count(*) - antes into n from public.notifications where kind = 'cobranca_resposta';
  if n < 1 then raise exception 'B: a equipe não foi avisada'; end if;
  if (select salon_id <> sal or texto <> 'Oi, já paguei ontem' or not respondida_auto from public.cobranca_whats_respostas where provider_id = 'ens-429-1') then raise exception 'B: a resposta não ficou guardada'; end if;
  raise notice 'B a resposta é reconhecida (sem o 9), guardada, e a equipe é avisada no sino';

  -- C: a segunda mensagem em seguida não repete a resposta automática nem o aviso; o evento repetido não conta
  select count(*) into antes from public.notifications where kind = 'cobranca_resposta';
  r := public.cobranca_whats_resposta('558788881234', 'guia-2', 'Pode conferir?', 'ens-429-2');
  if not (r ->> 'da_cobranca')::boolean or (r ->> 'responder')::boolean then raise exception 'C: a segunda mensagem veio %', r; end if;
  if (select count(*) from public.notifications where kind = 'cobranca_resposta') <> antes then raise exception 'C: avisou a equipe de novo em menos de 30 minutos'; end if;
  r := public.cobranca_whats_resposta('558788881234', 'guia-2', 'Pode conferir?', 'ens-429-2');
  if not (r ->> 'repetida')::boolean or (select count(*) from public.cobranca_whats_respostas) <> 2 then raise exception 'C: o evento repetido foi contado: %', r; end if;
  raise notice 'C mensagens seguidas: uma resposta automática e um aviso só; evento repetido não conta';

  -- D: em outro número da MIMO, ou de outro telefone, a conversa não é sobre a cobrança (o robô segue normal)
  r := public.cobranca_whats_resposta('558788881234', 'guia-1', 'Oi', 'ens-429-3');
  if (r ->> 'da_cobranca')::boolean then raise exception 'D: outro número foi tratado como cobrança'; end if;
  r := public.cobranca_whats_resposta('5587977770000', 'guia-2', 'Oi', 'ens-429-4');
  if (r ->> 'da_cobranca')::boolean then raise exception 'D: outro telefone foi tratado como cobrança'; end if;
  raise notice 'D outro número ou outro telefone: não é resposta à cobrança';

  -- E: depois de 72 horas a conversa volta a ser uma conversa qualquer
  update public.cobranca_whats_fila set enviado_em = now() - interval '4 days' where id = f1;
  r := public.cobranca_whats_resposta('5587988881234', 'guia-2', 'Oi', 'ens-429-5');
  if (r ->> 'da_cobranca')::boolean then raise exception 'E: aviso de 4 dias atrás ainda segurou a conversa'; end if;
  raise notice 'E passadas 72 horas, deixa de valer';
  raise notice 'tudo certo';
end $$;
rollback;
