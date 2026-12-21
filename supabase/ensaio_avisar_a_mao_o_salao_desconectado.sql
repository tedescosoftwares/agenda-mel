-- Ensaio da 431: a Plataforma avisa à mão o salão que já estava desconectado. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_avisar_a_mao_o_salao_desconectado.sql
begin;
do $$
declare
  sal uuid; dona uuid; chefe uuid; inst text; n int; r jsonb; q jsonb; f record; fora jsonb; aberto jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e outra conta'; end if;
  inst := 'salao-' || replace(sal::text, '-', '');
  set local session_replication_role = replica;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set phone = '(87) 98888-1234', accepts_reminders = true where id = dona;
  update public.salons set name = 'Studio Ensaio' where id = sal;
  delete from public.cobranca_whats_fila; delete from public.whats_salao_vigia; delete from public.notifications where kind = 'whats_desconectado';
  update public.whats_queda_config set avisar = true, segurado_em = null where id = 1;
  delete from public.whatsapp_channels where salon_id <> sal;
  insert into public.whatsapp_channels (salon_id, canal, identificador, numero_proprio, ativo, usa_ia, conectado_em)
  values (sal, 'evolution', inst, true, true, false, now() - interval '10 days')
  on conflict (salon_id) do update set canal = 'evolution', identificador = excluded.identificador, numero_proprio = true, ativo = true, usa_ia = false, usa_bot = false, conectado_em = excluded.conectado_em;
  -- um aviso antigo, de uma queda de semanas atrás: não pode aparecer como o estado desta
  insert into public.cobranca_whats_fila (salon_id, kind, telefone, corpo, status, criado_em, enviado_em) values (sal, 'whats_desconectado', '5587988881234', 'antigo', 'enviado', now() - interval '20 days', now() - interval '20 days');
  set local session_replication_role = origin;
  aberto := jsonb_build_array(jsonb_build_object('salon_id', sal, 'instancia', inst, 'estado', 'open'));
  fora := jsonb_build_array(jsonb_build_object('salon_id', sal, 'instancia', inst, 'estado', 'close'));

  -- A: já estava fora quando o vigia começou: o automático não avisa, e o quadro oferece o aviso à mão
  perform set_config('request.jwt.claim.role', 'service_role', true);
  for n in 1..4 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if exists (select 1 from public.notifications where kind = 'whats_desconectado') then raise exception 'A: o automático avisou quem já estava fora'; end if;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  q := public.plataforma_whats_quedas() -> 'fora' -> 0;
  if q ->> 'fora_desde' is not null or not (q ->> 'pode_avisar')::boolean or q ->> 'whatsapp' is not null then raise exception 'A: linha do quadro: %', q; end if;
  raise notice 'A quem já estava fora: nada automático; o quadro oferece avisar (e não mostra aviso de queda antiga)';

  -- B: só a Plataforma avisa
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_whats_queda_avisar(sal); raise exception 'B: a dona avisou';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  if has_function_privilege('anon', 'public.plataforma_whats_queda_avisar(uuid)', 'execute') then raise exception 'B: aberta para anônimo'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  raise notice 'B só a Plataforma avisa à mão';

  -- C: o aviso à mão: um no app e um na fila do WhatsApp, sem "desde" (a MIMO não sabe) e sem falar da assistente
  r := public.plataforma_whats_queda_avisar(sal);
  select * into f from public.cobranca_whats_fila where status = 'na_fila';
  if not (r ->> 'ok')::boolean or r ->> 'whatsapp' <> 'na_fila' then raise exception 'C: resposta: %', r - 'quadro'; end if;
  if f.corpo not like '*O WhatsApp do salão está desconectado da MIMO*%' or f.corpo not like '%O WhatsApp de Studio Ensaio está desconectado da MIMO. Enquanto%'
     or f.corpo like '%desde%' or f.corpo like '%assistente%' or f.corpo not like '%/admin/whatsapp%' then raise exception 'C: texto: %', f.corpo; end if;
  if (select count(*) from public.notifications where kind = 'whats_desconectado' and user_id = dona and title = 'O WhatsApp do salão está desconectado' and body not like '%desde%') <> 1 then raise exception 'C: aviso do app'; end if;
  q := r -> 'quadro' -> 'fora' -> 0;
  if (q ->> 'avisos')::int <> 1 or q ->> 'whatsapp' <> 'na_fila' or (q ->> 'pode_avisar')::boolean then raise exception 'C: quadro depois: %', q; end if;
  raise notice 'C aviso à mão: app e WhatsApp, sem "desde" e sem prometer o que o salão não usa';

  -- D: não repete em seguida; depois de 12 horas, pode de novo
  begin perform public.plataforma_whats_queda_avisar(sal); raise exception 'D: avisou duas vezes seguidas';
  exception when others then if sqlerrm not like 'Esse salão já foi avisado há pouco%' then raise; end if; end;
  set local session_replication_role = replica;
  update public.cobranca_whats_fila set status = 'enviado', enviado_em = now() where id = f.id;
  update public.whats_salao_vigia set avisado_em = now() - interval '13 hours' where salon_id = sal;
  set local session_replication_role = origin;
  if not (public.plataforma_whats_quedas() -> 'fora' -> 0 ->> 'pode_avisar')::boolean then raise exception 'D: depois de 12 horas devia poder'; end if;
  raise notice 'D no máximo um aviso à mão a cada 12 horas por salão';

  -- E: o automático continua sem falar com quem já estava fora, mesmo depois do aviso à mão
  perform set_config('request.jwt.claim.role', 'service_role', true);
  set local session_replication_role = replica; update public.whats_salao_vigia set avisado_em = now() - interval '30 hours' where salon_id = sal; set local session_replication_role = origin;
  for n in 1..3 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if (select count(*) from public.notifications where kind = 'whats_desconectado') <> 1 then raise exception 'E: o automático mandou lembrete de uma queda que ele não viu'; end if;
  raise notice 'E o lembrete automático de 24 horas não sai para a queda que o vigia não viu';

  -- F: conectado ou com a chave desligada, não avisa; reconectou antes de sair, o aviso é dispensado
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  r := public.plataforma_whats_queda_avisar(sal);
  perform set_config('request.jwt.claim.role', 'service_role', true);
  update public.cobranca_whats_fila set liberado_em = now() - interval '1 minute' where status = 'na_fila';
  perform public.whats_salao_vigia_anotar(aberto);
  if (select count(*) from public.cobranca_whats_puxar(10)) <> 0 then raise exception 'F: saiu para quem reconectou'; end if;
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  begin perform public.plataforma_whats_queda_avisar(sal); raise exception 'F: avisou salão conectado';
  exception when others then if sqlerrm not like 'O WhatsApp desse salão já está conectado%' then raise; end if; end;
  perform public.plataforma_whats_quedas_salvar(false);
  begin perform public.plataforma_whats_queda_avisar(sal); raise exception 'F: avisou com a chave desligada';
  exception when others then if sqlerrm not like 'Ligue os avisos%' then raise; end if; end;
  perform public.plataforma_whats_quedas_salvar(true);
  raise notice 'F conectado ou chave desligada: não avisa; reconectou antes: dispensado';

  -- G: queda que o vigia viu, avisada à mão antes do automático: leva o "desde", e o automático não duplica
  perform set_config('request.jwt.claim.role', 'service_role', true);
  delete from public.cobranca_whats_fila; delete from public.notifications where kind = 'whats_desconectado';
  perform public.whats_salao_vigia_anotar(fora); perform public.whats_salao_vigia_anotar(fora);
  perform set_config('request.jwt.claim.role', 'authenticated', true);
  perform public.plataforma_whats_queda_avisar(sal);
  if (select count(*) from public.cobranca_whats_fila where corpo like '%está desconectado da MIMO desde as __:__. %') <> 1 then raise exception 'G: faltou o "desde"'; end if;
  perform set_config('request.jwt.claim.role', 'service_role', true);
  for n in 1..3 loop perform public.whats_salao_vigia_anotar(fora); end loop;
  if (select count(*) from public.notifications where kind = 'whats_desconectado') <> 1 then raise exception 'G: o automático duplicou o aviso'; end if;
  raise notice 'G queda conhecida avisada à mão: com "desde", e o automático não repete';
  raise notice 'tudo certo';
end $$;
rollback;
