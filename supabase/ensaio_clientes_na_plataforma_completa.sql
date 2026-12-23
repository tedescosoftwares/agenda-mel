-- Ensaio das 438, 439 e 440: ficha completa, registro de consultas, filtros da lista e ações de suporte.
-- Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_clientes_na_plataforma_completa.sql
begin;
do $$
declare sal uuid; sal2 uuid; dona uuid; cli uuid; cli2 uuid; plat uuid := gen_random_uuid(); molde public.appointments%rowtype;
  f1 uuid; f2 uuid; f3 uuid; a1 uuid := gen_random_uuid(); a2 uuid := gen_random_uuid(); a3 uuid := gen_random_uuid(); a4 uuid := gen_random_uuid();
  m1 uuid; m2 uuid; m3 uuid; r jsonb; n integer;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select s.id into sal2 from public.salons s where s.id <> sal order by s.created_at limit 1;
  select * into molde from public.appointments where salon_id = sal order by created_at desc limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into cli2 from public.profiles where role = 'cliente' and id not in (dona, cli) order by id limit 1;
  if sal is null or sal2 is null or cli is null or cli2 is null or molde.id is null then raise exception 'o ensaio precisa de dois salões, duas clientes e um horário de molde'; end if;
  set local session_replication_role = replica;
  insert into public.profiles (id, role, full_name) values (plat, 'plataforma', 'Equipe Ensaio');
  update public.profiles set full_name = 'Zuleica Ensaio', phone = '(87) 96666-1234', accepts_reminders = true, aceita_email = true, marketing_ok = true, phone_verificado_em = now() where id = cli;
  update public.profiles set full_name = 'Outra Ensaio', phone = '(87) 96666-9999' where id = cli2;
  delete from public.reviews where client_id in (cli, cli2); delete from public.appointments where client_id in (cli, cli2);
  delete from public.message_outbox where client_id = cli; delete from public.salao_clientes where client_id in (cli, cli2);
  insert into public.salao_clientes (salon_id, nome, sobrenome, telefone, criado_por) values (sal, 'Zuleica', 'do Salão', '87966661234', dona) returning id into f1;   -- mesma pessoa, sem conta
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal, 'Quitéria Ensaio', '87955551234', dona) returning id into f2;                     -- outra pessoa
  insert into public.salao_clientes (salon_id, nome, telefone, criado_por) values (sal2, 'Zuleica Dois', '87966661234', dona) returning id into f3;
  molde.visita_id := null; molde.remarca_de := null; molde.remarcado_para := null; molde.pago_cents := 0; molde.cancelado_por := null; molde.avaliacao_pedida_em := null;
  molde.client_id := cli; molde.guest_name := null; molde.ficha_id := null;
  molde.id := a1; molde.date := current_date - 90; molde.start_time := '03:00'; molde.end_time := '03:10'; molde.status := 'concluido'; insert into public.appointments select (molde).*;
  molde.id := a2; molde.date := current_date - 70; molde.status := 'faltou'; insert into public.appointments select (molde).*;
  molde.client_id := null; molde.guest_name := 'Zuleica do Salão'; molde.ficha_id := f1;
  molde.id := a3; molde.date := current_date + 4; molde.start_time := '03:20'; molde.end_time := '03:30'; molde.status := 'confirmado'; insert into public.appointments select (molde).*;
  molde.guest_name := 'Quitéria Ensaio'; molde.ficha_id := f2;
  molde.id := a4; molde.date := current_date - 3; molde.start_time := '03:40'; molde.end_time := '03:50'; molde.status := 'concluido'; insert into public.appointments select (molde).*;
  insert into public.reviews (appointment_id, client_id, professional_id, salon_id, nota) values (a1, cli, molde.professional_id, sal, 1);
  insert into public.pagamentos (appointment_id, salon_id, client_id, valor_cents, total_cents, sinal_pct, metodo, status, pago_em, estorno_cents, estornado_em, motivo_estorno)
    values (a1, sal, cli, 3000, 10000, 30, 'pix', 'estornado', now() - interval '91 days', 3000, now() - interval '89 days', 'o salão cancelou');
  insert into public.pagamentos (appointment_id, salon_id, client_id, valor_cents, total_cents, sinal_pct, metodo, status) values (a2, sal, cli, 2000, 10000, 20, 'pix', 'aguardando');
  insert into public.whatsapp_inbox (telefone, texto, client_id, salon_id, via) values ('5587966661234', 'Oi, queria remarcar', cli, sal, 'bot');
  insert into public.whatsapp_inbox (telefone, texto, salon_id, via) values ('5587955551234', 'Sou a Quitéria', sal, 'regra'), ('5587955551234', 'Mensagem para outro salão', sal2, 'regra');
  insert into public.retornos_eventos (salon_id, chave, client_id, service_id, tipo) values (sal, 'ensaio-1', cli, molde.service_id, 'auto');
  insert into public.waitlist_entries (client_id, professional_id, service_id, date_from, date_to, window_start, window_end, status) values (cli, molde.professional_id, molde.service_id, current_date + 1, current_date + 7, '09:00', '12:00', 'aguardando');
  insert into public.message_outbox (salon_id, client_id, appointment_id, telefone, kind, corpo, canal, status, erro) values (sal, cli, a3, '5587966661234', 'lembrete_agendamento', 'Amanhã tem horário', 'evolution', 'falhou', 'instância desconectada') returning id into m1;
  insert into public.message_outbox (salon_id, client_id, appointment_id, telefone, kind, corpo, canal, status, erro) values (sal, cli, a1, '5587966661234', 'lembrete_agendamento', 'Antigo', 'evolution', 'falhou', 'x') returning id into m2;
  insert into public.message_outbox (salon_id, client_id, telefone, kind, corpo, canal, status) values (sal, cli, '5587966661234', 'recado', 'Já saiu', 'evolution', 'enviado') returning id into m3;
  set local session_replication_role = origin;

  -- A: quem não é da plataforma não chama nada disso, nem lê o registro
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_cliente_juntar(f1, cli); raise exception 'A: a dona juntou cadastros'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_cliente_corrigir('conta', cli, 'X', null); raise exception 'A: a dona corrigiu'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_cliente_avisos('conta', cli, false); raise exception 'A: a dona mexeu nos avisos'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_mensagem_reenviar(m1); raise exception 'A: a dona reenviou'; exception when insufficient_privilege then null; end;
  begin perform public.plataforma_clientes_exportou(10); raise exception 'A: a dona registrou exportação'; exception when insufficient_privilege then null; end;
  if has_table_privilege('authenticated', 'public.plataforma_clientes_registro', 'select') or has_function_privilege('authenticated', 'public.plataforma_cliente_anotar(text,text,uuid,text,jsonb)', 'execute') then raise exception 'A: o registro está aberto'; end if;
  perform set_config('request.jwt.claim.sub', plat::text, true);
  raise notice 'A só a equipe da plataforma';

  -- B: a ficha traz pagamentos, o que ela escreveu, retornos e fila; e abrir fica registrado uma vez só
  r := public.plataforma_cliente('conta', cli); r := public.plataforma_cliente('conta', cli);
  if jsonb_array_length(r -> 'pagamentos') <> 2 or (r -> 'pagamentos_resumo' ->> 'pago_cents')::int <> 3000 or (r -> 'pagamentos_resumo' ->> 'estornado_cents')::int <> 3000
     or (r -> 'pagamentos_resumo' ->> 'aguardando')::int <> 1 then raise exception 'B pagamentos: %', r -> 'pagamentos_resumo'; end if;
  if (r ->> 'recebidas_total')::int <> 1 or r -> 'recebidas' -> 0 ->> 'texto' <> 'Oi, queria remarcar' then raise exception 'B recebidas: %', r -> 'recebidas'; end if;
  if jsonb_array_length(r -> 'retornos') <> 1 or r -> 'retornos' -> 0 ->> 'tipo' <> 'auto' or jsonb_array_length(r -> 'fila') <> 1 or r -> 'fila' -> 0 ->> 'status' <> 'aguardando' then raise exception 'B retornos/fila: % %', r -> 'retornos', r -> 'fila'; end if;
  select count(*) into n from public.plataforma_clientes_registro where por = plat and acao = 'abriu' and alvo = cli;
  if n <> 1 or jsonb_array_length(r -> 'acessos') <> 1 or r -> 'acessos' -> 0 ->> 'por' <> 'Equipe Ensaio' then raise exception 'B registro: % linhas, %', n, r -> 'acessos'; end if;
  r := public.plataforma_cliente('ficha', f2);
  if (r ->> 'recebidas_total')::int <> 1 or r -> 'recebidas' -> 0 ->> 'texto' <> 'Sou a Quitéria' or jsonb_array_length(r -> 'pagamentos') <> 0 then raise exception 'B ficha: %', r -> 'recebidas'; end if;
  raise notice 'B ficha completa e consulta registrada';

  -- C: os filtros da lista
  r := public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'nota_baixa');
  if (r ->> 'total')::int <> 1 or r -> 'linhas' -> 0 ->> 'id' <> cli::text then raise exception 'C nota baixa: %', r - 'linhas'; end if;
  if (public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'com_falta') ->> 'total')::int <> 1 then raise exception 'C com falta'; end if;
  r := public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'sumida');   -- a conta: último há 90 dias e nada marcado (o horário futuro é da ficha, ainda separada)
  if (r ->> 'total')::int <> 1 or r -> 'linhas' -> 0 ->> 'id' <> cli::text then raise exception 'C sumida: %', r - 'linhas'; end if;
  r := public.plataforma_clientes('Zuleica', 'todas', null, 1, 25, 'com_horario');
  if (r ->> 'total')::int <> 1 or r -> 'linhas' -> 0 ->> 'id' <> f1::text then raise exception 'C com horário: %', r - 'linhas'; end if;
  r := public.plataforma_clientes('Ensaio') -> 'por_filtro';
  if (r ->> 'nota_baixa')::int <> 1 or (r ->> 'com_falta')::int <> 1 or (r ->> 'sumida')::int <> 1 or (r ->> 'com_horario')::int <> 0 then raise exception 'C por filtro: %', r; end if;
  begin perform public.plataforma_clientes(null, 'todas', null, 1, 25, 'inventado'); raise exception 'C: aceitou filtro inventado'; exception when others then if sqlerrm not like 'Filtro desconhecido%' then raise; end if; end;
  raise notice 'C filtros: nota baixa, com falta, com horário, sumida';

  -- D: juntar só com o mesmo telefone; depois de juntar, o histórico da ficha passa a ser da conta
  r := public.plataforma_cliente_juntar(f2, cli);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Os telefones são diferentes%' then raise exception 'D telefone: %', r; end if;
  -- se a conta já tem uma ficha ligada naquele salão, a segunda não entra por cima
  set local session_replication_role = replica; update public.salao_clientes set salon_id = sal, telefone = '87944441234', client_id = cli where id = f3; set local session_replication_role = origin;
  r := public.plataforma_cliente_juntar(f1, cli);
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Ela já tem uma ficha ligada à conta%' then raise exception 'D segunda ficha: %', r; end if;
  set local session_replication_role = replica; update public.salao_clientes set salon_id = sal2, client_id = null where id = f3; set local session_replication_role = origin;
  r := public.plataforma_cliente_juntar(f1, cli);
  if not (r ->> 'ok')::boolean or (select client_id from public.salao_clientes where id = f1) <> cli then raise exception 'D juntar: %', r; end if;
  r := public.plataforma_cliente('conta', cli);
  if (r ->> 'agendamentos_total')::int <> 3 or (r -> 'resumo' ->> 'proximos')::int <> 1 then raise exception 'D histórico junto: %', r -> 'resumo'; end if;
  if exists (select 1 from jsonb_array_elements(public.plataforma_clientes('Zuleica') -> 'linhas') x where x ->> 'id' = f1::text) then raise exception 'D: a ficha juntada continuou solta na lista'; end if;
  if (public.plataforma_clientes('Ensaio', 'todas', null, 1, 25, 'sumida') ->> 'total')::int <> 0 then raise exception 'D: com horário marcado pela ficha, ela ainda saiu como sumida'; end if;
  if (public.plataforma_cliente_juntar(f1, cli) ->> 'motivo') not like 'Esta ficha já está ligada%' then raise exception 'D: juntou duas vezes'; end if;
  -- e dá para desfazer
  r := public.plataforma_cliente_separar(f1);
  if not (r ->> 'ok')::boolean or (select client_id from public.salao_clientes where id = f1) is not null then raise exception 'D separar: %', r; end if;
  if (select count(*) from public.plataforma_clientes_registro where por = plat and acao in ('juntou', 'separou') and alvo = cli) <> 2 then raise exception 'D: juntar e separar não ficaram no registro'; end if;
  raise notice 'D juntar (só mesmo telefone), histórico num lugar só, e desfazer';

  -- E: corrigir nome e telefone
  r := public.plataforma_cliente_corrigir('conta', cli, '  Zuleica   Corrigida ', '(87) 96666-9999');
  if (r ->> 'ok')::boolean or r ->> 'motivo' not like 'Este telefone já é de outra conta (Outra Ensaio)%' then raise exception 'E telefone de outra: %', r; end if;
  if (public.plataforma_cliente_corrigir('conta', cli, ' ', null) ->> 'motivo') not like 'O nome não pode%' or (public.plataforma_cliente_corrigir('conta', cli, 'Zu', '123') ->> 'motivo') not like 'Telefone inválido%' then raise exception 'E validação'; end if;
  r := public.plataforma_cliente_corrigir('conta', cli, '  Zuleica   Corrigida ', '(87) 96666-7777');
  if not (r ->> 'ok')::boolean or (select full_name || '|' || phone || '|' || coalesce(phone_verificado_em::text, 'nulo') from public.profiles where id = cli) <> 'Zuleica Corrigida|(87) 96666-7777|nulo' then raise exception 'E conta: %', r; end if;
  r := public.plataforma_cliente_corrigir('ficha', f2, 'Quitéria Maria Ensaio', '87955551234');
  if not (r ->> 'ok')::boolean or (select nome || '|' || sobrenome from public.salao_clientes where id = f2) <> 'Quitéria|Maria Ensaio' then raise exception 'E ficha: %', r; end if;
  if (public.plataforma_cliente_corrigir('ficha', f2, 'Quitéria Maria Ensaio', '87966661234') ->> 'motivo') not like 'Este telefone já está em outra ficha deste salão%' then raise exception 'E ficha repetida'; end if;
  select detalhe into r from public.plataforma_clientes_registro where acao = 'corrigiu' and alvo = cli order by em desc limit 1;
  if r -> 'antes' ->> 'nome' <> 'Zuleica Ensaio' or r -> 'depois' ->> 'telefone' <> '(87) 96666-7777' then raise exception 'E registro: %', r; end if;
  raise notice 'E corrigir nome e telefone, com o antes e o depois no registro';

  -- F: avisos: desliga a pedido dela; ofertas não se ligam por aqui
  r := public.plataforma_cliente_avisos('conta', cli, false, null, false);
  if not (r ->> 'ok')::boolean or (select accepts_reminders or marketing_ok or not aceita_email from public.profiles where id = cli) then raise exception 'F desligar: %', r; end if;
  r := public.plataforma_cliente_avisos('conta', cli, null, null, true);
  if (r ->> 'ok')::boolean or (select marketing_ok from public.profiles where id = cli) then raise exception 'F: ligou ofertas pela plataforma'; end if;
  r := public.plataforma_cliente_avisos('conta', cli, true);
  if not (select accepts_reminders from public.profiles where id = cli) then raise exception 'F religar lembretes'; end if;
  r := public.plataforma_cliente_avisos('ficha', f2, null, null, null, false);
  if not (select sem_whatsapp from public.salao_clientes where id = f2) then raise exception 'F ficha sem WhatsApp: %', r; end if;
  raise notice 'F avisos: desliga e religa lembretes, ofertas só desligam';

  -- G: reenviar só a que falhou, é recente e ainda tem horário pela frente
  if (public.plataforma_mensagem_reenviar(m3) ->> 'motivo') not like 'Só dá para reenviar mensagem que falhou%' then raise exception 'G: reenviou a que já saiu'; end if;
  if (public.plataforma_mensagem_reenviar(m2) ->> 'motivo') not like 'O horário desta mensagem já passou%' then raise exception 'G: reenviou lembrete de horário passado'; end if;
  r := public.plataforma_mensagem_reenviar(m1, 'conta', cli);
  if not (r ->> 'ok')::boolean or (select status || '|' || tentativas || '|' || coalesce(erro, 'nulo') from public.message_outbox where id = m1) <> 'na_fila|0|nulo' then raise exception 'G reenviar: %', r; end if;
  set local session_replication_role = replica; update public.message_outbox set status = 'falhou', criado_em = now() - interval '8 days', appointment_id = null where id = m1; set local session_replication_role = origin;
  if (public.plataforma_mensagem_reenviar(m1) ->> 'motivo') not like 'A mensagem tem mais de 7 dias%' then raise exception 'G: reenviou mensagem velha'; end if;
  raise notice 'G reenviar só o que ainda faz sentido';

  -- H: exportar deixa rastro, e tudo o que foi feito aparece na ficha
  perform public.plataforma_clientes_exportou(42, '{"filtro":"sumida"}'::jsonb);
  if (select (detalhe ->> 'quantas')::int from public.plataforma_clientes_registro where por = plat and acao = 'exportou') <> 42 then raise exception 'H exportou'; end if;
  r := public.plataforma_cliente('conta', cli) -> 'acessos';
  if not exists (select 1 from jsonb_array_elements(r) x where x ->> 'acao' = 'corrigiu') or not exists (select 1 from jsonb_array_elements(r) x where x ->> 'acao' = 'avisos')
     or not exists (select 1 from jsonb_array_elements(r) x where x ->> 'acao' = 'reenviou') then raise exception 'H: a ficha não mostra o que foi feito nela: %', r; end if;
  raise notice 'H exportação e ações no registro';

  raise notice 'tudo certo';
end $$;
rollback;
