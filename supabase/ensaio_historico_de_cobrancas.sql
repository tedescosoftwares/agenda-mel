-- Ensaio da 399: o histórico de cobranças da Plataforma. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_historico_de_cobrancas.sql
begin;
do $$
declare
  sal uuid; outro uuid; dona uuid; chefe uuid; cob uuid; h jsonb; e jsonb;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select s.id into outro from public.salons s where s.id <> sal limit 1;
  select id into chefe from public.profiles where role = 'cliente' limit 1;
  if sal is null or chefe is null then raise exception 'o ensaio precisa de um salão com dona e de uma cliente'; end if;
  update public.profiles set role = 'plataforma', full_name = 'Equipe Ensaio' where id = chefe;
  update public.profiles set full_name = 'Marina Teste da Silva', phone = '(13) 99999-0101', accepts_reminders = true where id = dona;
  update public.salons set name = 'Studio Ensaio' where id = sal;
  delete from public.cobranca_whats_fila; delete from public.cobrancas_avisos; delete from public.cobrancas_mimo where salon_id = sal;
  delete from public.assinaturas where salon_id = sal;
  insert into public.assinaturas (salon_id, situacao, teste_ate) values (sal, 'teste', now() - interval '2 days');
  insert into public.cobrancas_mimo (salon_id, tipo, periodo_inicio, periodo_fim, agendas, plano, valor_cents, total_cents, metodo, status, vencimento, copia_cola)
  values (sal, 'renovacao', current_date, current_date + 30, 1, 'pro', 4990, 4990, 'pix', 'aguardando', current_date + 3, '00020126ENSAIOPIX6304ABCD') returning id into cob;

  perform set_config('request.jwt.claim.sub', chefe::text, true);
  -- duas à mão (com e sem Pix) e, com a chave ligada, dois avisos automáticos (um deles com o código)
  perform public.plataforma_cobranca_registrar(sal, true, cob, 'enviado', null, 'comercial', 'Oi, Marina! Aqui é da MIMO.');
  update public.cobrancas_avisos set em = now() - interval '4 hours';
  perform public.plataforma_cobranca_registrar(sal, false, null, 'falhou', 'o número não tem WhatsApp', 'casa');
  update public.cobrancas_avisos set em = now() - interval '3 hours' where not com_pix;
  perform public.plataforma_cobranca_config_salvar(true);
  perform public.notificar(dona, 'cobranca_pix', 'Sua mensalidade está pronta para pagar', 'Studio Ensaio: R$ 49,90 por Pix.', '/admin/assinatura', jsonb_build_object('salon_id', sal, 'cobranca', cob));
  update public.cobranca_whats_fila set criado_em = now() - interval '2 hours', status = 'enviado', remetente = 'comercial';
  perform public.notificar(dona, 'modo_leitura', 'Seu teste grátis acabou', 'Studio Ensaio está em modo leitura.', '/admin/assinatura', jsonb_build_object('salon_id', sal));

  -- A: só a Plataforma lê
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.plataforma_cobranca_historico() is not null then raise exception 'A: a dona leu o histórico'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  h := public.plataforma_cobranca_historico();
  if jsonb_array_length(h) <> 4 then raise exception 'A: esperava 4 linhas (o texto e o código do Pix automático viram uma), vieram %: %', jsonb_array_length(h), h; end if;
  raise notice 'A só a Plataforma lê; o texto e o código do mesmo aviso viram uma linha só';

  -- B: da mais recente para a mais antiga
  if (select array_agg(x ->> 'origem' || ':' || (x ->> 'tipo') order by o) from jsonb_array_elements(h) with ordinality as t(x, o))
     <> array['automatico:modo_leitura', 'automatico:cobranca_pix', 'manual:sem_pix', 'manual:com_pix'] then
    raise exception 'B: ordem: %', (select array_agg(x ->> 'origem' || ':' || (x ->> 'tipo') order by o) from jsonb_array_elements(h) with ordinality as t(x, o)); end if;
  raise notice 'B da mais recente para a mais antiga';

  -- C: a cobrança à mão com Pix mostra o código, para quem foi, quem mandou e como está o Pix
  e := h -> 3;
  if e ->> 'codigo' <> '00020126ENSAIOPIX6304ABCD' or e ->> 'salao' <> 'Studio Ensaio' or e ->> 'dona' <> 'Marina Teste da Silva'
     or e ->> 'telefone_final' <> '0101' or e ->> 'status' <> 'enviado' or e ->> 'remetente' <> 'comercial' or e ->> 'enviado_por' <> 'Equipe Ensaio'
     or (e ->> 'valor_cents')::int <> 4990 or e ->> 'pix_status' <> 'aguardando' or e ->> 'texto' <> 'Oi, Marina! Aqui é da MIMO.' then raise exception 'C: %', e; end if;
  if h::text like '%5513999990101%' or h::text like '%99999-0101%' then raise exception 'C: o telefone inteiro foi para a tela'; end if;
  raise notice 'C à mão com Pix: código, salão, dona, final do telefone, quem mandou, de que número e a situação do Pix';

  -- D: sem Pix não tem código; a que não saiu diz o motivo
  e := h -> 2;
  if e ->> 'codigo' is not null or e ->> 'status' <> 'falhou' or e ->> 'erro' <> 'o número não tem WhatsApp' then raise exception 'D: %', e; end if;
  raise notice 'D sem Pix: sem código; a que não saiu traz o motivo';

  -- E: o automático de Pix pronto traz o texto e o código; o que ainda está na fila aparece como na fila
  e := h -> 1;
  if e ->> 'codigo' <> '00020126ENSAIOPIX6304ABCD' or e ->> 'texto' not like '*Sua mensalidade está pronta para pagar*%' or e ->> 'status' <> 'enviado' or e ->> 'pix_status' <> 'aguardando' then raise exception 'E: %', e; end if;
  e := h -> 0;
  if e ->> 'status' <> 'na_fila' or e ->> 'codigo' is not null or e ->> 'texto' not like '%modo leitura%' then raise exception 'E: o da fila: %', e; end if;
  raise notice 'E automático: texto e código juntos; o que ainda não saiu aparece como na fila';

  -- F: o Pix foi pago: o histórico mostra
  update public.cobrancas_mimo set status = 'pago', pago_em = now() where id = cob;
  h := public.plataforma_cobranca_historico(sal, 50);
  if h -> 3 ->> 'pix_status' <> 'pago' or h -> 3 ->> 'pix_pago_em' is null then raise exception 'F: %', h -> 3; end if;
  raise notice 'F quando o Pix é pago, a linha mostra';

  -- G: o filtro por salão
  if outro is not null and jsonb_array_length(public.plataforma_cobranca_historico(outro, 50)) <> 0 then raise exception 'G: vazou cobrança de outro salão'; end if;
  if jsonb_array_length(public.plataforma_cobranca_historico(sal, 2)) <> 2 then raise exception 'G: o limite não valeu'; end if;
  raise notice 'G o filtro por salão e o limite funcionam';
  raise notice 'tudo certo';
end $$;
rollback;
