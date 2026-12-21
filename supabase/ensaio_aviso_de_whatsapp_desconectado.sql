-- Ensaio da 430: o aviso ao salão quando o WhatsApp dele desconecta da MIMO. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_aviso_de_whatsapp_desconectado.sql
begin;
do $$
declare
  sal uuid; dona uuid; chefe uuid; inst text; n int; r jsonb; f record; q jsonb; hora int; outros uuid[]; massa jsonb;
  fora jsonb; aberto jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e outra conta'; end if;
  inst := 'salao-' || replace(sal::text, '-', '');
  set local session_replication_role = replica;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set phone = '(87) 98888-1234', accepts_reminders = true where id = dona;
  update public.salons set name = 'Studio Ensaio' where id = sal;
  delete from public.cobranca_whats_fila; delete from public.whats_salao_vigia; delete from public.cobranca_whats_respostas;
  delete from public.notifications where kind = 'whats_desconectado';
  update public.cobranca_config set whatsapp_auto = false where id = 1;
  update public.whats_queda_config set avisar = false, segurado_em = null where id = 1;
  delete from public.whatsapp_channels where salon_id <> sal;
  insert into public.whatsapp_channels (salon_id, canal, identificador, numero_proprio, ativo, usa_ia, conectado_em)
  values (sal, 'evolution', inst, true, true, true, now() - interval '10 days')
  on conflict (salon_id) do update set canal = 'evolution', identificador = excluded.identificador, numero_proprio = true, ativo = true, usa_ia = true, conectado_em = excluded.conectado_em;
  set local session_replication_role = origin;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  aberto := jsonb_build_array(jsonb_build_object('salon_id', sal, 'instancia', inst, 'estado', 'open'));
  fora := jsonb_build_array(jsonb_build_object('salon_id', sal, 'instancia', inst, 'estado', 'close', 'motivo', '401'));

  -- A: a lista traz o salão com número próprio; com a chave desligada (como nasce) a queda é anotada e ninguém é avisado
  if public.whats_salao_vigia_lista() <> jsonb_build_array(jsonb_build_object('salon_id', sal, 'instancia', inst)) then raise exception 'A: lista: %', public.whats_salao_vigia_lista(); end if;
  perform public.whats_salao_vigia_anotar(aberto);
  for n in 1..4 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if exists (select 1 from public.notifications where kind = 'whats_desconectado') or exists (select 1 from public.cobranca_whats_fila) then raise exception 'A: avisou com a chave desligada'; end if;
  if (select falhas <> 4 or fora_desde is null from public.whats_salao_vigia where salon_id = sal) then raise exception 'A: a queda não foi anotada'; end if;
  raise notice 'A desligada (como nasce): a queda é anotada e ninguém é avisado';

  -- B: só a Plataforma liga; a dona não lê nem liga
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.plataforma_whats_quedas() is not null then raise exception 'B: a dona leu o quadro'; end if;
  begin perform public.plataforma_whats_quedas_salvar(true); raise exception 'B: a dona ligou';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  q := public.plataforma_whats_quedas_salvar(true);
  if not (q ->> 'avisar')::boolean or jsonb_array_length(q -> 'fora') <> 1 or q -> 'fora' -> 0 ->> 'salao' <> 'Studio Ensaio' then raise exception 'B: quadro: %', q; end if;
  if has_function_privilege('authenticated', 'public.whats_salao_vigia_anotar(jsonb)', 'execute') or has_function_privilege('anon', 'public.plataforma_whats_quedas()', 'execute')
     or has_function_privilege('authenticated', 'public.whats_queda_avisar(uuid,integer)', 'execute') then raise exception 'B: função aberta demais'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  raise notice 'B só a Plataforma lê o quadro e liga a chave; o vigia é só do serviço';

  -- C: soluço não avisa (duas passadas fora); na terceira, um aviso no app e um na fila do WhatsApp; a quarta não repete
  perform public.whats_salao_vigia_anotar(aberto);
  perform public.whats_salao_vigia_anotar(fora); perform public.whats_salao_vigia_anotar(fora);
  if exists (select 1 from public.notifications where kind = 'whats_desconectado') then raise exception 'C: avisou num soluço'; end if;
  r := public.whats_salao_vigia_anotar(fora);
  if (r ->> 'avisados')::int <> 1 then raise exception 'C: a terceira passada devia avisar: %', r; end if;
  perform public.whats_salao_vigia_anotar(fora);
  if (select count(*) from public.notifications where kind = 'whats_desconectado' and user_id = dona and action_url = '/admin/whatsapp') <> 1 then raise exception 'C: esperava um aviso no app'; end if;
  select * into f from public.cobranca_whats_fila where kind = 'whats_desconectado';
  if (select count(*) from public.cobranca_whats_fila) <> 1 or f.telefone <> '5587988881234' or f.status <> 'na_fila' then raise exception 'C: fila: % %', f.telefone, f.status; end if;
  if f.corpo not like '*O WhatsApp do salão desconectou da MIMO*%' or f.corpo not like '%Studio Ensaio está desconectado da MIMO desde as __:__. %'
     or f.corpo not like '%a assistente não responde%' or f.corpo not like '%pro.%/admin/whatsapp%' then raise exception 'C: texto: %', f.corpo; end if;
  hora := extract(hour from (f.liberado_em at time zone 'America/Sao_Paulo'))::int;
  if hora < 8 or hora >= 21 then raise exception 'C: liberou às %h', hora; end if;
  raise notice 'C soluço não avisa; 3 passadas fora: um aviso no app e um no WhatsApp (nunca das 21h às 8h), sem repetir';

  -- D: sai mesmo com os avisos de mensalidade desligados, e a resposta da dona é reconhecida como deste assunto
  update public.cobranca_whats_fila set liberado_em = now() - interval '1 minute';
  if (select count(*) from public.cobranca_whats_puxar(10)) <> 1 then raise exception 'D: não saiu com a chave da mensalidade desligada'; end if;
  perform public.cobranca_whats_resultado(mensagem => f.id, resultado => 'enviado', remetente_ => 'reserva', instancia_ => 'guia-2');
  r := public.cobranca_whats_resposta('558788881234', 'guia-2', 'Como eu reconecto?', 'ens-430-1');
  if not (r ->> 'da_cobranca')::boolean or r ->> 'assunto' <> 'whatsapp' then raise exception 'D: resposta: %', r; end if;
  if not exists (select 1 from public.notifications where kind = 'cobranca_resposta' and title like '%respondeu ao aviso de WhatsApp desconectado') then raise exception 'D: o sino da Plataforma não falou do assunto certo'; end if;
  raise notice 'D sai com a mensalidade desligada; a resposta da dona vai para a equipe, com o assunto certo';

  -- E: continua fora: um lembrete 24 horas depois, e para por aí
  for n in 1..3 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if (select count(*) from public.cobranca_whats_fila) <> 1 then raise exception 'E: repetiu antes de 24 horas'; end if;
  update public.whats_salao_vigia set avisado_em = now() - interval '25 hours', fora_desde = now() - interval '25 hours' where salon_id = sal;
  perform public.whats_salao_vigia_anotar(fora);
  if (select count(*) from public.cobranca_whats_fila where corpo like '*O WhatsApp do salão continua desconectado da MIMO*%' and corpo like '%desde __/__ às __:__%') <> 1 then raise exception 'E: faltou o lembrete de 24 horas'; end if;
  update public.whats_salao_vigia set avisado_em = now() - interval '80 hours' where salon_id = sal;
  for n in 1..3 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if (select count(*) from public.cobranca_whats_fila) <> 2 then raise exception 'E: mandou um terceiro aviso'; end if;
  raise notice 'E continua fora: um lembrete depois de 24 horas, e nenhum outro';

  -- F: reconectou antes de o aviso sair: ele é dispensado
  update public.cobranca_whats_fila set liberado_em = now() - interval '1 minute' where status = 'na_fila';
  perform public.whats_salao_vigia_anotar(aberto);
  if (select count(*) from public.cobranca_whats_puxar(10)) <> 0 then raise exception 'F: avisou quem já tinha reconectado'; end if;
  if (select count(*) from public.cobranca_whats_fila where status = 'cancelado' and erro like 'dispensado:%') <> 1 then raise exception 'F: não ficou como dispensado'; end if;
  if (select avisos <> 0 or fora_desde is not null from public.whats_salao_vigia where salon_id = sal) then raise exception 'F: reconectar não zerou a queda'; end if;
  raise notice 'F reconectou antes de o aviso sair: nada é enviado; a queda seguinte avisa de novo';

  -- G: quem desligou os lembretes recebe só no app; quem já estava fora quando o vigia começou não é avisado
  delete from public.cobranca_whats_fila; delete from public.notifications where kind = 'whats_desconectado';
  update public.profiles set accepts_reminders = false where id = dona;
  for n in 1..3 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if (select count(*) from public.notifications where kind = 'whats_desconectado') <> 1 or exists (select 1 from public.cobranca_whats_fila) then raise exception 'G: lembretes desligados: devia sair só no app'; end if;
  update public.profiles set accepts_reminders = true where id = dona;
  delete from public.whats_salao_vigia; delete from public.notifications where kind = 'whats_desconectado';
  for n in 1..5 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if exists (select 1 from public.notifications where kind = 'whats_desconectado') then raise exception 'G: avisou quem nunca foi visto conectado'; end if;
  raise notice 'G lembretes desligados: só no app; quem já estava fora antes do vigia: nenhum aviso';

  -- H: desligou o número pelo painel: sai da lista e deixa de ser acompanhado
  perform public.assistente_numero_desligado(sal);
  if jsonb_array_length(public.whats_salao_vigia_lista()) <> 0 then raise exception 'H: continuou na lista'; end if;
  perform public.whats_salao_vigia_anotar('[]'::jsonb);
  if exists (select 1 from public.whats_salao_vigia) then raise exception 'H: continuou acompanhado'; end if;
  raise notice 'H desligou o número pelo painel: deixa de ser acompanhado';

  -- I: muitos salões fora na mesma passada (5 ou mais, e mais da metade): os avisos ficam segurados
  set local session_replication_role = replica;
  insert into public.salons select (jsonb_populate_record(null::public.salons, to_jsonb(s) || jsonb_build_object('id', gen_random_uuid(), 'slug', 'ens-430-' || i, 'codigo', 'E43' || i, 'codigo_equipe', null, 'subdominio', null, 'name', 'Ensaio ' || i))).*
    from public.salons s, generate_series(1, 5) i where s.id = sal;
  select array_agg(id) into outros from public.salons where slug like 'ens-430-%';
  set local session_replication_role = origin;
  select jsonb_agg(jsonb_build_object('salon_id', x, 'instancia', 'salao-' || replace(x::text, '-', ''), 'estado', 'open')) into massa from unnest(outros) x;
  perform public.whats_salao_vigia_anotar(massa);
  select jsonb_agg(jsonb_build_object('salon_id', x, 'instancia', 'salao-' || replace(x::text, '-', ''), 'estado', 'close')) into massa from unnest(outros) x;
  for n in 1..4 loop r := public.whats_salao_vigia_anotar(massa); end loop;
  if not (r ->> 'segurado')::boolean or (r ->> 'avisados')::int <> 0 or exists (select 1 from public.notifications where kind = 'whats_desconectado') then raise exception 'I: avisou numa queda em massa: %', r; end if;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  q := public.plataforma_whats_quedas();
  if not (q ->> 'segurado')::boolean or jsonb_array_length(q -> 'fora') <> 5 then raise exception 'I: o quadro não mostrou o segurado: %', q; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  -- quatro voltaram, um seguiu fora: esse é avisado
  select jsonb_agg(jsonb_build_object('salon_id', x, 'instancia', 'salao-' || replace(x::text, '-', ''), 'estado', case when x = outros[1] then 'close' else 'open' end)) into massa from unnest(outros) x;
  r := public.whats_salao_vigia_anotar(massa);
  if (r ->> 'segurado')::boolean or (r ->> 'avisados')::int <> 1 then raise exception 'I: depois da queda em massa, o que seguiu fora devia ser avisado: %', r; end if;
  raise notice 'I queda em massa: ninguém é avisado; passou, quem seguiu fora recebe';

  -- J: as contas e o histórico dos avisos de mensalidade não misturam este aviso
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  q := public.plataforma_cobranca_config();
  if (q ->> 'na_fila')::int <> 0 or jsonb_array_length(public.plataforma_cobranca_historico(null, 50)) <> 0 then raise exception 'J: misturou com a mensalidade: %', q; end if;
  raise notice 'J o quadro e o histórico de mensalidade ficam só com a mensalidade';
  raise notice 'tudo certo';
end $$;
rollback;
