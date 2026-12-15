-- Ensaio da 391 (5.82.0): as novidades da MIMO para os salões. Só a equipe publica; a dona vê uma vez; a recepção só
-- vê o que é para "todo o salão"; quem chegou depois não recebe a janela das antigas; tirar do ar some para todos;
-- cliente e profissional não veem nada. Dados fictícios. Desfaz no fim.
begin;
do $$
declare dona uuid; salao uuid; recep uuid; equipe uuid; cliente uuid; prof uuid; r jsonb; a uuid; b uuid; velha uuid;
begin
  select s.owner_id, s.id into dona, salao from public.salons s where s.owner_id is not null limit 1;
  select p.id into recep from public.profiles p where p.role = 'cliente' and not exists (select 1 from public.salon_members m where m.user_id = p.id) order by p.id limit 1;
  select p.id into equipe from public.profiles p where p.role = 'cliente' and p.id <> recep order by p.id limit 1;
  select p.id into cliente from public.profiles p where p.role = 'cliente' and p.id not in (recep, equipe) limit 1;
  select m.user_id into prof from public.salon_members m where m.papel = 'profissional' and m.user_id <> dona limit 1;
  if dona is null or recep is null or equipe is null or cliente is null or prof is null then raise exception 'faltam contas de teste no banco'; end if;
  update public.profiles set role = 'plataforma' where id = equipe;
  update public.salons set created_at = now() - interval '30 days' where id = salao;
  insert into public.salon_members (salon_id, user_id, papel, created_at) values (salao, recep, 'recepcao', now() - interval '30 days');

  -- A. só a equipe publica, e com o texto dentro das regras
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_novidade_publicar('{"titulo":"Teste de novidade","texto":"Um texto qualquer de teste."}'); raise exception 'A1: a dona publicou';
  exception when insufficient_privilege then null; end;
  begin perform public.plataforma_novidades(); raise exception 'A2: a dona leu a lista da equipe';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', equipe::text, true);
  begin perform public.plataforma_novidade_publicar('{"titulo":"Oi","texto":"Um texto qualquer de teste."}'); raise exception 'A3: aceitou título curto demais';
  exception when raise_exception then if sqlerrm like 'A3:%' then raise; end if; end;
  begin perform public.plataforma_novidade_publicar('{"titulo":"Teste de novidade","texto":"Um texto qualquer de teste.","botao_destino":"https://exemplo.com","botao_rotulo":"Abrir"}'); raise exception 'A4: aceitou botão para fora do painel';
  exception when raise_exception then if sqlerrm like 'A4:%' then raise; end if; end;
  begin perform public.plataforma_novidade_publicar('{"titulo":"Teste de novidade","texto":"Um texto qualquer de teste.","botao_destino":"/admin/agenda"}'); raise exception 'A5: aceitou botão sem texto';
  exception when raise_exception then if sqlerrm like 'A5:%' then raise; end if; end;
  r := public.plataforma_novidade_publicar('{"titulo":"  Fechar horário na agenda  ","texto":"Toque no horário e escolha fechar.\n\n- A cliente deixa de ver","icone":"agenda","publico":"donas","botao_destino":"/admin/agenda","botao_rotulo":"Ver na agenda"}');
  a := (r ->> 'id')::uuid;
  if a is null or (r ->> 'alcance')::int < 1 then raise exception 'A6: não publicou: %', r; end if;
  r := public.plataforma_novidade_publicar('{"titulo":"Recado para todo o salão","texto":"Vale para a recepção também.","publico":"salao","botao_rotulo":"sobrou"}');
  b := (r ->> 'id')::uuid;
  if (select titulo from public.novidades where id = a) <> 'Fechar horário na agenda' then raise exception 'A7: não aparou o título'; end if;
  if (select botao_rotulo from public.novidades where id = b) <> '' then raise exception 'A8: guardou texto de botão sem destino'; end if;
  raise notice 'A só a equipe publica; título curto, botão para fora e botão sem texto são recusados';

  -- B. a dona vê as duas, uma vez
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.novidades_para_mim();
  if jsonb_array_length(r) <> 2 then raise exception 'B1: a dona deveria ver 2, viu %', jsonb_array_length(r); end if;
  if r -> 0 ? 'publico' or r -> 0 ? 'autor' then raise exception 'B2: devolveu campo que o salão não precisa'; end if;
  if (public.novidade_vista(a)) ->> 'ok' <> 'true' then raise exception 'B3: não marcou como vista'; end if;
  perform public.novidade_vista(a);  -- duas vezes não dá erro
  r := public.novidades_para_mim();
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'id' <> b::text then raise exception 'B4: depois de ver uma, deveria sobrar a outra: %', r; end if;
  if jsonb_array_length(public.novidades_publicadas(12)) <> 2 then raise exception 'B5: o menu deveria mostrar as 2'; end if;
  raise notice 'B a dona vê as duas na janela; a que ela viu não volta; no menu continuam as duas';

  -- C. a recepção só vê a que é para todo o salão
  perform set_config('request.jwt.claim.sub', recep::text, true);
  r := public.novidades_para_mim();
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'id' <> b::text then raise exception 'C1: recepção viu errado: %', r; end if;
  if jsonb_array_length(public.novidades_publicadas(12)) <> 1 then raise exception 'C2: o menu da recepção deveria ter 1'; end if;
  raise notice 'C a recepção só recebe o que é para todo o salão';

  -- D. cliente e profissional: nada, nem marcando
  perform set_config('request.jwt.claim.sub', cliente::text, true);
  if jsonb_array_length(public.novidades_para_mim()) <> 0 or jsonb_array_length(public.novidades_publicadas(12)) <> 0 then raise exception 'D1: cliente viu novidade do painel'; end if;
  if (public.novidade_vista(a)) ->> 'ok' <> 'false' then raise exception 'D2: cliente marcou vista'; end if;
  perform set_config('request.jwt.claim.sub', prof::text, true);
  if jsonb_array_length(public.novidades_para_mim()) <> 0 then raise exception 'D3: profissional viu novidade do painel'; end if;
  perform set_config('request.jwt.claim.sub', '', true);
  if jsonb_array_length(public.novidades_para_mim()) <> 0 then raise exception 'D4: sem login viu novidade'; end if;
  raise notice 'D cliente, profissional e quem não entrou não veem nada';

  -- E. quem chegou depois não recebe a janela das antigas (mas vê pelo menu); velha demais também não abre
  update public.salons set created_at = now() + interval '1 minute' where id = salao;
  update public.salon_members set created_at = now() + interval '1 minute' where user_id = dona;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if jsonb_array_length(public.novidades_para_mim()) <> 0 then raise exception 'E1: salão novo recebeu novidade antiga na janela'; end if;
  if jsonb_array_length(public.novidades_publicadas(12)) <> 2 then raise exception 'E2: salão novo deveria ver as antigas pelo menu'; end if;
  update public.salons set created_at = now() - interval '200 days' where id = salao;
  update public.salon_members set created_at = now() - interval '200 days' where user_id = dona;
  insert into public.novidades (titulo, texto, publicada_em) values ('Novidade de três meses atrás', 'Texto antigo de teste.', now() - interval '90 days') returning id into velha;
  r := public.novidades_para_mim();
  if exists (select 1 from jsonb_array_elements(r) e where e ->> 'id' = velha::text) then raise exception 'E3: abriu janela de novidade com mais de 60 dias'; end if;
  raise notice 'E salão criado depois não recebe a janela das antigas; novidade com mais de 60 dias não abre sozinha';

  -- F. a equipe vê quantas viram; tirar do ar some para todo mundo
  perform set_config('request.jwt.claim.sub', equipe::text, true);
  r := public.plataforma_novidades();
  if (select (e ->> 'vistas')::int from jsonb_array_elements(r) e where e ->> 'id' = a::text) <> 1 then raise exception 'F1: contagem de vistas errada: %', r; end if;
  if (select (e ->> 'alcance')::int from jsonb_array_elements(r) e where e ->> 'id' = b::text)
     <= (select (e ->> 'alcance')::int from jsonb_array_elements(r) e where e ->> 'id' = a::text) then raise exception 'F2: "todo o salão" deveria alcançar mais gente que "donas"'; end if;
  if (public.plataforma_novidade_retirar(b)) ->> 'ok' <> 'true' then raise exception 'F3: não tirou do ar'; end if;
  if (public.plataforma_novidade_retirar(b)) ->> 'ok' <> 'false' then raise exception 'F4: tirou do ar duas vezes'; end if;
  perform set_config('request.jwt.claim.sub', recep::text, true);
  if jsonb_array_length(public.novidades_para_mim()) <> 0 or jsonb_array_length(public.novidades_publicadas(12)) <> 0 then raise exception 'F5: a retirada continuou aparecendo'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_novidade_retirar(a); raise exception 'F6: a dona tirou do ar';
  exception when insufficient_privilege then null; end;
  raise notice 'F a equipe vê "vista por X de Y"; tirada do ar, some da janela e do menu';

  -- G. as tabelas não abrem direto para quem está logada
  if has_table_privilege('authenticated', 'public.novidades', 'select') or has_table_privilege('authenticated', 'public.novidades_vistas', 'insert')
     or has_table_privilege('anon', 'public.novidades', 'select') then raise exception 'G1: tabela aberta sem passar pelas funções'; end if;
  if has_function_privilege('anon', 'public.novidades_para_mim()', 'execute') or has_function_privilege('authenticated', 'public.novidades_gente()', 'execute') then raise exception 'G2: função aberta demais'; end if;
  raise notice 'G tabelas fechadas; só pelas funções';
  raise notice 'tudo certo';
end $$;
rollback;
