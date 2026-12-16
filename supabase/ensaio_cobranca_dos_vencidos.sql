-- Ensaio da 397: quem está vencido e a cobrança à mão. Dados fictícios, numa transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_cobranca_dos_vencidos.sql
begin;
do $$
declare
  sal uuid; dona uuid; chefe uuid; cli uuid;
  t jsonb; l jsonb; aviso uuid; n int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.tipo = 'salao' order by s.created_at limit 1;
  select id into cli from public.profiles where role = 'cliente' limit 1;
  if sal is null or cli is null then raise exception 'o ensaio precisa de um salão com dona e de uma cliente'; end if;
  update public.profiles set full_name = 'Marina Teste da Silva', phone = '(13) 99999-0101' where id = dona;
  update public.salons set name = 'Studio Ensaio' where id = sal;
  -- a conta da Plataforma do ensaio
  chefe := cli;
  update public.profiles set role = 'plataforma' where id = chefe;
  delete from public.cobrancas_mimo where salon_id = sal;
  delete from public.assinaturas where salon_id = sal;

  -- A: as fases
  if public.fase_de_cobranca(sal) <> 'configurando' then raise exception 'A: sem assinatura devia ser configurando, veio %', public.fase_de_cobranca(sal); end if;
  insert into public.assinaturas (salon_id, situacao, teste_ate) values (sal, 'teste', now() + interval '3 days');
  if public.fase_de_cobranca(sal) <> 'teste' then raise exception 'A: teste valendo veio %', public.fase_de_cobranca(sal); end if;
  update public.assinaturas set situacao = 'ativa', pago_ate = now() + interval '10 days' where salon_id = sal;
  if public.fase_de_cobranca(sal) <> 'em_dia' then raise exception 'A: pago veio %', public.fase_de_cobranca(sal); end if;
  update public.assinaturas set situacao = 'cancelada', pago_ate = now() - interval '2 days' where salon_id = sal;
  if public.fase_de_cobranca(sal) <> 'cancelou' then raise exception 'A: cancelada veio %', public.fase_de_cobranca(sal); end if;
  update public.assinaturas set situacao = 'teste', pago_ate = null, teste_ate = now() - interval '20 days' where salon_id = sal;
  if public.fase_de_cobranca(sal) <> 'pausado' then raise exception 'A: teste vencido há 20 dias veio %', public.fase_de_cobranca(sal); end if;
  update public.assinaturas set teste_ate = now() - interval '2 days' where salon_id = sal;
  if public.fase_de_cobranca(sal) <> 'vencido' then raise exception 'A: teste vencido há 2 dias veio %', public.fase_de_cobranca(sal); end if;
  raise notice 'A fases: configurando, teste, em dia, cancelou, pausado e vencido';

  -- B: só a Plataforma lê e cobra
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.plataforma_saloes_cobranca() is not null then raise exception 'B: a dona leu a lista da Plataforma'; end if;
  begin perform public.plataforma_cobranca_texto(sal, false); raise exception 'B: a dona leu o texto';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  begin perform public.plataforma_cobranca_registrar(sal, false, null, 'enviado', null, 'casa'); raise exception 'B: a dona registrou';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  begin perform public.plataforma_cobranca_telefone(sal); raise exception 'B: a dona leu o telefone';
  exception when others then if sqlerrm not like 'Só a Plataforma%' then raise; end if; end;
  if has_table_privilege('authenticated', 'public.cobrancas_avisos', 'select') then raise exception 'B: tabela aberta'; end if;
  raise notice 'B só a Plataforma lê a lista, o texto e o telefone, e só ela registra';

  -- C: o texto sem Pix: nome, salão, valor, link do painel; teste acabou e modo leitura
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  t := public.plataforma_cobranca_texto(sal, false);
  if not (t ->> 'pode')::boolean or t ->> 'fase' <> 'vencido' then raise exception 'C: devia poder cobrar: %', t; end if;
  if t ->> 'texto' not like 'Oi, Marina!%' or t ->> 'texto' not like '%O teste grátis de Studio Ensaio acabou no dia %'
     or t ->> 'texto' not like '%modo leitura%' or t ->> 'texto' not like '%/admin/assinatura%' or t ->> 'texto' not like '%R$%'
     or t ->> 'texto' like '%copia e cola%' then raise exception 'C: texto sem Pix: %', t ->> 'texto'; end if;
  if t ->> 'telefone_final' <> '0101' or not (t ->> 'tem_telefone')::boolean then raise exception 'C: telefone: %', t; end if;
  if (t ->> 'texto') like '%99999-0101%' or (t::text) like '%5513999990101%' then raise exception 'C: o telefone inteiro foi para a tela'; end if;
  raise notice 'C texto sem Pix: chama pelo nome, diz o que aconteceu, o valor e o link do painel';

  -- D: o texto com Pix não leva o link: avisa que o código vem na próxima mensagem
  t := public.plataforma_cobranca_texto(sal, true);
  if t ->> 'texto' not like '%próxima mensagem é o Pix copia e cola%' or t ->> 'texto' like '%/admin/assinatura%' then raise exception 'D: texto com Pix: %', t ->> 'texto'; end if;
  raise notice 'D texto com Pix: avisa que o código vem na mensagem seguinte';

  -- E: mensalidade vencida e painel pausado mudam o texto
  update public.assinaturas set situacao = 'ativa', teste_ate = null, pago_ate = now() - interval '15 days' where salon_id = sal;
  t := public.plataforma_cobranca_texto(sal, false);
  if t ->> 'fase' <> 'pausado' or t ->> 'texto' not like '%A mensalidade de Studio Ensaio venceu no dia %' or t ->> 'texto' not like '%Nada foi apagado%' then
    raise exception 'E: texto do pausado: %', t ->> 'texto'; end if;
  raise notice 'E mensalidade vencida com painel pausado: outro texto, e diz que nada foi apagado';

  -- F: registrar anota, conta na lista e avisa a dona no app
  select count(*) into n from public.notifications where user_id = dona and kind = 'cobranca_lembrete';
  aviso := public.plataforma_cobranca_registrar(sal, true, null, 'enviado', null, 'comercial');
  perform public.plataforma_cobranca_registrar(sal, false, null, 'falhou', 'o número não tem WhatsApp', 'casa');
  -- no ensaio os dois nascem no mesmo instante (uma transação só): o primeiro vai para uma hora atrás
  update public.cobrancas_avisos set em = now() - interval '1 hour' where id = aviso;
  if (select count(*) from public.cobrancas_avisos where salon_id = sal) <> 2 then raise exception 'F: não anotou os dois'; end if;
  if (select enviado_por from public.cobrancas_avisos where id = aviso) <> chefe then raise exception 'F: não anotou quem mandou'; end if;
  if (select count(*) from public.notifications where user_id = dona and kind = 'cobranca_lembrete') <> n + 2 then raise exception 'F: a dona não foi avisada no app'; end if;
  l := public.plataforma_saloes_cobranca() -> sal::text;
  if l ->> 'fase' <> 'pausado' or (l ->> 'avisos')::int <> 2 or l -> 'ultimo_aviso' ->> 'whatsapp' <> 'falhou'
     or (l ->> 'mensalidade_cents')::int <= 0 or l ->> 'telefone_final' <> '0101' then raise exception 'F: a lista veio %', l; end if;
  begin perform public.plataforma_cobranca_registrar(sal, false, null, 'talvez', null, null); raise exception 'F: aceitou resultado inventado';
  exception when others then if sqlerrm not like 'Resultado desconhecido%' then raise; end if; end;
  raise notice 'F o aviso fica anotado (quem, quando, com ou sem Pix, se saiu), aparece na lista e a dona é avisada no app';

  -- G: quem não está vencido não é cobrado
  update public.assinaturas set pago_ate = now() + interval '5 days' where salon_id = sal;
  t := public.plataforma_cobranca_texto(sal, false);
  if (t ->> 'pode')::boolean or t ->> 'motivo' not like '%em dia%' then raise exception 'G: em dia: %', t; end if;
  begin perform public.plataforma_cobranca_registrar(sal, false, null, 'enviado', null, null); raise exception 'G: registrou cobrança de quem está em dia';
  exception when others then if sqlerrm not like 'Este salão não está vencido%' then raise; end if; end;
  update public.assinaturas set situacao = 'cancelada', pago_ate = now() - interval '5 days' where salon_id = sal;
  t := public.plataforma_cobranca_texto(sal, true);
  if (t ->> 'pode')::boolean or t ->> 'motivo' not like '%cancelou%' then raise exception 'G: cancelada: %', t; end if;
  raise notice 'G em dia e quem cancelou não são cobrados';

  -- H: sem telefone em lugar nenhum
  update public.assinaturas set situacao = 'teste', pago_ate = null, teste_ate = now() - interval '1 day' where salon_id = sal;
  update public.profiles set phone = null where id = dona;
  update public.salons set whatsapp = null, phone = null where id = sal;
  t := public.plataforma_cobranca_texto(sal, false);
  if (t ->> 'tem_telefone')::boolean or public.plataforma_cobranca_telefone(sal) is not null then raise exception 'H: inventou telefone'; end if;
  update public.salons set whatsapp = '13 98888-0202' where id = sal;
  if public.plataforma_cobranca_telefone(sal) <> '5513988880202' then raise exception 'H: não usou o WhatsApp do salão: %', public.plataforma_cobranca_telefone(sal); end if;
  raise notice 'H sem telefone da dona usa o do salão; sem nenhum, avisa que não tem';
  raise notice 'tudo certo';
end $$;
rollback;
