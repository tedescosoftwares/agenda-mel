-- Ensaio da 413: enquetes para os salões. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_enquetes_para_os_saloes.sql
begin;
do $$
declare sal uuid; dona uuid; chefe uuid; ajudante uuid; cli uuid; r jsonb; e1 uuid; e2 uuid; n int; alc int;
begin
  select s.id, s.owner_id into sal, dona from public.salons s where s.owner_id is not null and s.active order by s.created_at limit 1;
  select id into chefe from public.profiles where role = 'cliente' and id <> dona order by id limit 1;
  select id into ajudante from public.profiles where role = 'cliente' and id <> dona order by id offset 1 limit 1;
  select id into cli from public.profiles where role = 'cliente' and id <> dona order by id offset 2 limit 1;
  if sal is null or chefe is null or ajudante is null or cli is null then raise exception 'o ensaio precisa de um salão ativo com dona e de três contas'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  delete from public.salon_members where user_id in (ajudante, cli, chefe);
  delete from public.salons where owner_id in (ajudante, cli, chefe);
  insert into public.salon_members (salon_id, user_id, papel) values (sal, ajudante, 'recepcao');
  delete from public.enquetes;

  -- A: só a Plataforma publica; a pergunta e as opções são conferidas
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_enquete_publicar('{"pergunta": "Você usaria comanda digital?", "opcoes": ["Sim", "Não"]}'); raise exception 'A: a dona publicou';
  exception when others then if sqlerrm not like 'Só a equipe MIMO%' then raise; end if; end;
  if public.enquete_para_mim() is not null then raise exception 'A: enquete sem haver nenhuma'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  begin perform public.plataforma_enquete_publicar('{"pergunta": "Curta", "opcoes": ["Sim", "Não"]}'); raise exception 'A: aceitou pergunta curta';
  exception when others then if sqlerrm not like 'A pergunta precisa ter%' then raise; end if; end;
  begin perform public.plataforma_enquete_publicar('{"pergunta": "Você usaria comanda digital?", "opcoes": ["Sim", " sim ", ""]}'); raise exception 'A: aceitou uma opção só (repetida)';
  exception when others then if sqlerrm not like 'A enquete precisa de 2 a 5 opções%' then raise; end if; end;
  begin perform public.plataforma_enquete_publicar('{"pergunta": "Você usaria comanda digital?", "opcoes": ["1","2","3","4","5","6"]}'); raise exception 'A: aceitou seis opções';
  exception when others then if sqlerrm not like 'A enquete precisa de 2 a 5 opções%' then raise; end if; end;
  r := public.plataforma_enquete_publicar('{"pergunta": "Você usaria comanda digital no salão?", "texto": "Fechar a conta da cliente pelo app.", "opcoes": ["Usaria com certeza", "Talvez", " ", "Não preciso"], "comentario": true}');
  e1 := (r ->> 'id')::uuid; alc := (r ->> 'alcance')::int;
  if alc < 1 or (select jsonb_array_length(opcoes) from public.enquetes where id = e1) <> 3 then raise exception 'A: publicar: %', r; end if;
  raise notice 'A só a equipe publica; pergunta curta, opção repetida ou vazia e mais de cinco opções são recusadas';

  -- B: a dona vê, adia (a janela volta) e responde uma vez; a recepção e quem é de fora não veem a enquete "só donas"
  perform set_config('request.jwt.claim.sub', ajudante::text, true);
  if public.enquete_para_mim() is not null then raise exception 'B: a recepção viu enquete só de donas'; end if;
  begin perform public.enquete_responder(e1, 0); raise exception 'B: a recepção respondeu';
  exception when others then if sqlerrm not like 'Esta enquete não é para a sua conta%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', cli::text, true);
  if public.enquete_para_mim() is not null then raise exception 'B: quem é de fora viu'; end if;
  begin perform public.enquete_responder(e1, 0); raise exception 'B: quem é de fora respondeu';
  exception when others then if sqlerrm not like 'Esta enquete não é para a sua conta%' then raise; end if; end;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  r := public.enquete_para_mim();
  if (r ->> 'id')::uuid <> e1 or r #>> '{opcoes,2}' <> 'Não preciso' or not (r ->> 'comentario')::boolean then raise exception 'B: a dona: %', r; end if;
  perform public.enquete_vista(e1); perform public.enquete_vista(e1);   -- abriu duas vezes e deixou para depois
  if (public.enquete_para_mim() ->> 'id')::uuid <> e1 then raise exception 'B: adiar fez a enquete sumir'; end if;
  begin perform public.enquete_responder(e1, 3); raise exception 'B: aceitou opção que não existe';
  exception when others then if sqlerrm not like 'Escolha uma das opções%' then raise; end if; end;
  r := public.enquete_responder(e1, 1, '  Depende do preço.  ');
  if not (r ->> 'ok')::boolean or public.enquete_para_mim() is not null then raise exception 'B: respondeu e a janela continua: %', r; end if;
  perform public.enquete_responder(e1, 0, 'mudei de ideia');
  if (select opcao from public.enquete_respostas where enquete_id = e1 and user_id = dona) <> 1 then raise exception 'B: a resposta mudou'; end if;
  raise notice 'B a dona vê, pode adiar (a janela volta) e responde uma vez só; recepção e quem é de fora não veem nem respondem';

  -- C: a Plataforma lê o resultado
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  r := public.plataforma_enquetes() -> 0;
  if (r ->> 'respostas')::int <> 1 or (r ->> 'viram')::int <> 1 or (r ->> 'comentarios')::int <> 1 or r -> 'por_opcao' <> '[0, 1, 0]'::jsonb or (r ->> 'alcance')::int <> alc then raise exception 'C: o resumo: %', r; end if;
  r := public.plataforma_enquete(e1);
  if jsonb_array_length(r -> 'respostas') <> 1 or r #>> '{respostas,0,comentario}' <> 'Depende do preço.' or (r #>> '{respostas,0,opcao}')::int <> 1
     or r #>> '{respostas,0,salao}' is null or jsonb_array_length(r -> 'faltam') <> alc - 1 then raise exception 'C: o detalhe: %', r; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  begin perform public.plataforma_enquete(e1); raise exception 'C: a dona leu o resultado';
  exception when others then if sqlerrm not like 'Só a equipe MIMO%' then raise; end if; end;
  raise notice 'C a Plataforma vê quantos viram e responderam, cada opção, o comentário, o salão e quem falta';

  -- D: enquete para todo o painel; uma por vez (a mais antiga primeiro); encerrar para de mostrar
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  e2 := (public.plataforma_enquete_publicar('{"pergunta": "Qual destas você quer primeiro?", "opcoes": ["Estoque", "Comissão", "Fidelidade"], "publico": "salao"}') ->> 'id')::uuid;
  perform set_config('request.jwt.claim.sub', ajudante::text, true);
  r := public.enquete_para_mim();
  if (r ->> 'id')::uuid <> e2 or (r ->> 'comentario')::boolean then raise exception 'D: a recepção devia ver a enquete do painel: %', r; end if;
  r := public.enquete_responder(e2, 2, 'isto não é guardado');
  if (select comentario from public.enquete_respostas where enquete_id = e2 and user_id = ajudante) is not null then raise exception 'D: guardou comentário numa enquete sem comentário'; end if;
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if (public.enquete_para_mim() ->> 'id')::uuid <> e2 then raise exception 'D: a dona devia ver a segunda'; end if;
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  perform public.plataforma_enquete_encerrar(e2);
  perform set_config('request.jwt.claim.sub', dona::text, true);
  if public.enquete_para_mim() is not null then raise exception 'D: encerrada e ainda aparece'; end if;
  r := public.enquete_responder(e2, 0);
  if (r ->> 'ok')::boolean or not (r ->> 'encerrada')::boolean then raise exception 'D: respondeu enquete encerrada: %', r; end if;
  if has_function_privilege('anon', 'public.enquete_para_mim()', 'execute') or has_function_privilege('authenticated', 'public.enquete_gente()', 'execute')
     or has_table_privilege('authenticated', 'public.enquete_respostas', 'select') then raise exception 'D: alguma porta aberta'; end if;
  raise notice 'D enquete para todo o painel inclui a recepção; aparece uma por vez; encerrada, some e não aceita resposta';
  raise notice 'tudo certo';
end $$;
rollback;
