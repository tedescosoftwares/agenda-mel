-- Ensaio da 398: os avisos automáticos de mensalidade pelo WhatsApp. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_avisos_de_cobranca_whatsapp.sql
begin;
do $$
declare
  sal uuid; dona uuid; chefe uuid; cob uuid; n int; r record; m uuid; cfg jsonb; hora int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e de uma cliente'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set phone = '(13) 99999-0101', accepts_reminders = true where id = dona;
  delete from public.cobranca_whats_fila;
  update public.cobranca_config set whatsapp_auto = false where id = 1;

  -- A: nasce desligada: o aviso sai no app e nada entra na fila do WhatsApp
  perform public.notificar(dona, 'teste_acabando', 'Seu teste grátis acaba em 2 dias', 'Studio Ensaio: faltam 2 dias.', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  if (select count(*) from public.cobranca_whats_fila) <> 0 then raise exception 'A: enfileirou com a chave desligada'; end if;
  if not exists (select 1 from public.notifications where user_id = dona and kind = 'teste_acabando') then raise exception 'A: o aviso do app sumiu'; end if;
  raise notice 'A desligada (como nasce): o aviso sai no app e nada vai para o WhatsApp';

  -- B: só a Plataforma liga
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.plataforma_cobranca_config() is not null then raise exception 'B: a dona leu a chave'; end if;
  begin perform public.plataforma_cobranca_config_salvar(true); raise exception 'B: a dona ligou';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  if has_function_privilege('authenticated', 'public.cobranca_whats_puxar(integer)', 'execute')
     or has_function_privilege('authenticated', 'public.cobranca_whats_resultado(uuid,text,text,text,boolean,text)', 'execute')
     or has_table_privilege('authenticated', 'public.cobranca_whats_fila', 'select') then raise exception 'B: a fila está aberta'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  cfg := public.plataforma_cobranca_config_salvar(true);
  if not (cfg ->> 'whatsapp_auto')::boolean then raise exception 'B: não ligou'; end if;
  raise notice 'B só a Plataforma vê e liga a chave; a fila é fechada';

  -- C: ligada: o aviso entra na fila, com título, texto, link do painel e fora do horário de silêncio
  perform public.notificar(dona, 'modo_leitura', 'Seu teste grátis acabou', 'Studio Ensaio está em modo leitura por 7 dias.', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  select * into r from public.cobranca_whats_fila where kind = 'modo_leitura';
  if r.id is null then raise exception 'C: não enfileirou'; end if;
  if r.telefone <> '5513999990101' or r.status <> 'na_fila' then raise exception 'C: telefone/status: % %', r.telefone, r.status; end if;
  if r.corpo not like '*Seu teste grátis acabou*%' or r.corpo not like '%modo leitura por 7 dias%' or r.corpo not like '%pro.%/admin/assinatura%' or r.corpo not like '%Aqui é da MIMO%' then
    raise exception 'C: texto: %', r.corpo; end if;
  hora := extract(hour from (r.liberado_em at time zone 'America/Sao_Paulo'))::int;
  if hora < 8 or hora >= 21 then raise exception 'C: liberou às %h (silêncio é das 21h às 8h)', hora; end if;
  raise notice 'C ligada: entra na fila com título, texto e link do painel, e nunca das 21h às 8h';

  -- D: o Pix pronto leva o código numa segunda mensagem
  delete from public.cobrancas_mimo where salon_id = sal;
  insert into public.cobrancas_mimo (salon_id, tipo, periodo_inicio, periodo_fim, agendas, plano, valor_cents, total_cents, metodo, status, vencimento, copia_cola)
  values (sal, 'renovacao', current_date, current_date + 30, 1, 'pro', 4990, 4990, 'pix', 'aguardando', current_date + 3, '00020126ENSAIOPIX6304ABCD') returning id into cob;
  perform public.notificar(dona, 'cobranca_pix', 'Sua mensalidade está pronta para pagar', 'Studio Ensaio: R$ 49,90 por Pix.', '/admin/assinatura', jsonb_build_object('salon_id', sal, 'cobranca', cob));
  if (select count(*) from public.cobranca_whats_fila where kind in ('cobranca_pix', 'cobranca_pix_codigo')) <> 2 then raise exception 'D: esperava texto + código'; end if;
  if (select corpo from public.cobranca_whats_fila where kind = 'cobranca_pix_codigo') <> '00020126ENSAIOPIX6304ABCD' then raise exception 'D: o código veio diferente'; end if;
  if (select liberado_em from public.cobranca_whats_fila where kind = 'cobranca_pix_codigo') <= (select liberado_em from public.cobranca_whats_fila where kind = 'cobranca_pix') then raise exception 'D: o código sairia antes do texto'; end if;
  raise notice 'D Pix pronto: o texto e, depois, o código sozinho';

  -- E: o que NÃO entra: outros avisos, a cobrança à mão, dona que desligou os lembretes, sem telefone, aviso de outra pessoa
  select count(*) into n from public.cobranca_whats_fila;
  perform public.notificar(dona, 'cobranca_lembrete', 'Sua mensalidade está em aberto', 'x', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  perform public.notificar(dona, 'novo_agendamento', 'Novo horário', 'x', '/admin', jsonb_build_object('salon_id', sal));
  perform public.notificar(chefe, 'teste_acabando', 'Teste', 'x', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  update public.profiles set accepts_reminders = false where id = dona;
  perform public.notificar(dona, 'painel_bloqueado', 'Painel pausado', 'x', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  update public.profiles set accepts_reminders = true, phone = null where id = dona;
  update public.salons set whatsapp = null, phone = null where id = sal;
  perform public.notificar(dona, 'painel_bloqueado', 'Painel pausado', 'x', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  if (select count(*) from public.cobranca_whats_fila) <> n then raise exception 'E: entrou o que não devia (% → %)', n, (select count(*) from public.cobranca_whats_fila); end if;
  update public.profiles set phone = '(13) 99999-0101' where id = dona;
  raise notice 'E não entram: outros avisos, a cobrança à mão, quem desligou os lembretes, sem telefone e aviso de quem não é a dona';

  -- F: o envio: puxa na ordem, confirma, espera o número e desiste depois de 3 falhas
  -- (429: na hora de sair o aviso é conferido contra a situação do salão; aqui o teste venceu ontem de verdade)
  insert into public.assinaturas (salon_id) values (sal) on conflict (salon_id) do nothing;
  update public.assinaturas set situacao = 'teste', teste_ate = now() - interval '1 day' where salon_id = sal;
  update public.cobranca_whats_fila set liberado_em = now() - interval '1 minute' + (case kind when 'modo_leitura' then interval '0' when 'cobranca_pix' then interval '1 second' else interval '2 seconds' end);
  if (select array_agg(c.corpo like '0002%' order by ordem) from (select p.corpo, row_number() over () as ordem from public.cobranca_whats_puxar(10) p) c) <> array[false, false, true] then
    raise exception 'F: a ordem de saída não é texto, texto, código'; end if;
  if (select count(*) from public.cobranca_whats_fila where status = 'enviando') <> 3 then raise exception 'F: não marcou como enviando'; end if;
  if (select count(*) from public.cobranca_whats_puxar(10)) <> 0 then raise exception 'F: puxou de novo o que já estava saindo'; end if;
  select id into m from public.cobranca_whats_fila where kind = 'modo_leitura';
  perform public.cobranca_whats_resultado(m, 'enviado', 'comercial');
  if (select status || '/' || remetente from public.cobranca_whats_fila where id = m) <> 'enviado/comercial' then raise exception 'F: não confirmou'; end if;
  select id into m from public.cobranca_whats_fila where kind = 'cobranca_pix';
  perform public.cobranca_whats_resultado(m, 'esperar');
  select * into r from public.cobranca_whats_fila where id = m;
  if r.status <> 'na_fila' or r.tentativas <> 0 or r.liberado_em <= now() or r.erro not like '%desconectado%' then raise exception 'F: esperar: % % %', r.status, r.tentativas, r.erro; end if;
  select id into m from public.cobranca_whats_fila where kind = 'cobranca_pix_codigo';
  perform public.cobranca_whats_resultado(m, 'falhou', 'casa', 'tempo esgotado');
  if (select status from public.cobranca_whats_fila where id = m) <> 'na_fila' then raise exception 'F: a primeira falha devia voltar para a fila'; end if;
  update public.cobranca_whats_fila set tentativas = 3 where id = m;
  perform public.cobranca_whats_resultado(m, 'falhou', 'casa', 'tempo esgotado');
  if (select status from public.cobranca_whats_fila where id = m) <> 'falhou' then raise exception 'F: depois de 3 tentativas devia desistir'; end if;
  raise notice 'F envio: sai na ordem, confirma, espera o número desconectado sem gastar tentativa e desiste depois de 3 falhas';

  -- G: 24 horas esperando o número: cancela. E desligar a chave cancela o que estava na fila.
  select id into m from public.cobranca_whats_fila where kind = 'cobranca_pix';
  update public.cobranca_whats_fila set criado_em = now() - interval '25 hours', liberado_em = now() - interval '1 minute' where id = m;
  select count(*) into n from public.cobranca_whats_puxar(10);
  if n <> 0 or (select status from public.cobranca_whats_fila where id = m) <> 'cancelado' then raise exception 'G: não cancelou depois de 24h'; end if;
  perform public.notificar(dona, 'teste_acabando', 'Seu teste grátis acaba em 2 dias', 'x', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  cfg := public.plataforma_cobranca_config();
  if (cfg ->> 'na_fila')::int <> 1 or (cfg ->> 'enviados_7d')::int <> 1 then raise exception 'G: contagem da tela: %', cfg; end if;
  cfg := public.plataforma_cobranca_config_salvar(false);
  if (cfg ->> 'whatsapp_auto')::boolean or (cfg ->> 'na_fila')::int <> 0 then raise exception 'G: desligar não esvaziou a fila: %', cfg; end if;
  perform public.notificar(dona, 'teste_acabando', 'Seu teste grátis acaba em 2 dias', 'x', '/admin/assinatura', jsonb_build_object('salon_id', sal));
  if (select count(*) from public.cobranca_whats_fila where status = 'na_fila') <> 0 then raise exception 'G: enfileirou depois de desligar'; end if;
  raise notice 'G esperou 24 horas: cancela; desligar a chave cancela o que estava na fila e nada novo entra';
  raise notice 'tudo certo';
end $$;
rollback;
