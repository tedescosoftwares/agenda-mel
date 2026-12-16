-- Ensaio da 400: o registro dos códigos de entrada. Dados fictícios, transação desfeita no fim.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_codigos_de_entrada_enviados.sql
begin;
do $$
declare
  chefe uuid; cli uuid; l jsonb; e jsonb; r text; n int;
  h_certo text := 'hash-do-codigo-certo'; h_errado text := 'hash-errado';
begin
  select id into cli from public.profiles where role = 'cliente' order by id limit 1;
  select id into chefe from public.profiles where role = 'cliente' order by id offset 1 limit 1;
  if cli is null or chefe is null then raise exception 'o ensaio precisa de duas clientes'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  update public.profiles set full_name = 'Bianca Ensaio', phone = '(13) 99777-0001' where id = cli;
  delete from public.acesso_codigos_log;
  delete from public.codigo_canais where instancia in ('mimo-ensaio');
  insert into public.codigo_canais (instancia, numero, rotulo, ativo) values ('mimo-ensaio', '5513999990009', 'Chip do ensaio', true);

  -- A: anota o envio direto para quem já tem conta (entrar) e a resposta a quem é nova e chamou a MIMO (cadastro)
  perform public.acesso_codigo_anotar('13 99777-0001', '123456', 'mimo-ensaio', 'direto', true);
  update public.acesso_codigos_log set em = now() - interval '5 minutes';
  perform public.acesso_codigo_anotar('(13) 98888-4321', '654321', 'mimo-ensaio', 'pedido', true);
  update public.acesso_codigos_log set em = now() - interval '3 minutes' where codigo = '654321';
  perform public.acesso_codigo_anotar('13 97777-1111', '111222', null, 'direto', false, 'a Evolution não respondeu');
  if (select count(*) from public.acesso_codigos_log) <> 3 then raise exception 'A: esperava 3 linhas'; end if;
  if (select motivo from public.acesso_codigos_log where codigo = '123456') <> 'entrar' or (select motivo from public.acesso_codigos_log where codigo = '654321') <> 'cadastro' then
    raise exception 'A: o motivo veio errado'; end if;
  raise notice 'A anota: quem já tem conta = entrar; número novo = cadastro; e o que não saiu, com o erro';

  -- B: lixo não entra e nunca dá erro para quem chama
  perform public.acesso_codigo_anotar('13 97777-1111', 'abc', 'mimo-ensaio', 'direto', true);
  perform public.acesso_codigo_anotar('123', '123456', 'mimo-ensaio', 'direto', true);
  perform public.acesso_codigo_anotar(null, null, null, null, null);
  if (select count(*) from public.acesso_codigos_log) <> 3 then raise exception 'B: anotou lixo'; end if;
  raise notice 'B código que não é de 6 números ou telefone inválido não entram, e não dão erro';

  -- C: só a Plataforma lê; ninguém anota nem lê a tabela direto
  perform set_config('request.jwt.claim.sub', cli::text, true);
  if public.plataforma_codigos_enviados() is not null then raise exception 'C: a cliente leu os códigos'; end if;
  if has_table_privilege('authenticated', 'public.acesso_codigos_log', 'select') or has_table_privilege('anon', 'public.acesso_codigos_log', 'select')
     or has_function_privilege('authenticated', 'public.acesso_codigo_anotar(text,text,text,text,boolean,text)', 'execute')
     or has_function_privilege('anon', 'public.plataforma_codigos_enviados(text,integer)', 'execute') then raise exception 'C: aberto demais'; end if;
  raise notice 'C só a Plataforma lê; a tabela e a anotação são fechadas';

  -- D: a lista: de que número, para quem (com o nome de quem já tem conta), por quê, e o código
  perform set_config('request.jwt.claim.sub', chefe::text, true);
  l := public.plataforma_codigos_enviados();
  if jsonb_array_length(l) <> 3 then raise exception 'D: %', l; end if;
  e := l -> 2;   -- a mais antiga: a Bianca, que já tem conta
  if e ->> 'codigo' <> '123456' or e ->> 'telefone' <> '5513997770001' or e ->> 'para_nome' <> 'Bianca Ensaio' or e ->> 'motivo' <> 'entrar'
     or e ->> 'modo' <> 'direto' or e ->> 'de_nome' <> 'Chip do ensaio' or e ->> 'de_numero' <> '5513999990009' or not (e ->> 'saiu')::boolean
     or not (e ->> 'valendo')::boolean or e ->> 'usado_em' is not null then raise exception 'D: a da Bianca: %', e; end if;
  e := l -> 1;
  if e ->> 'motivo' <> 'cadastro' or e ->> 'modo' <> 'pedido' or e ->> 'para_nome' is not null then raise exception 'D: a nova: %', e; end if;
  e := l -> 0;
  if (e ->> 'saiu')::boolean or e ->> 'erro' <> 'a Evolution não respondeu' or (e ->> 'valendo')::boolean or e ->> 'de_nome' is not null then raise exception 'D: a que não saiu: %', e; end if;
  raise notice 'D a lista traz o número que mandou, para quem (com o nome), o motivo, o modo e o código';

  -- E: a busca pelo telefone
  if jsonb_array_length(public.plataforma_codigos_enviados('98888-4321')) <> 1 or jsonb_array_length(public.plataforma_codigos_enviados('  ')) <> 3 then raise exception 'E: busca'; end if;
  raise notice 'E a busca acha pelo telefone, com ou sem pontuação';

  -- F: usar o código marca a hora; código errado não marca
  insert into public.acesso_codigos (telefone_chave, codigo_hash, expira_em, canal) values (public.telefone_chave('13 99777-0001'), h_certo, now() + interval '10 minutes', 'mimo-ensaio')
  on conflict (telefone_chave) do update set codigo_hash = excluded.codigo_hash, expira_em = excluded.expira_em, tentativas = 0;
  r := public.acesso_codigo_conferir('13 99777-0001', h_errado, true);
  if r <> 'errado' or (select usado_em from public.acesso_codigos_log where codigo = '123456') is not null then raise exception 'F: código errado marcou como usado (%)', r; end if;
  r := public.acesso_codigo_conferir('13 99777-0001', h_certo, false);
  if r <> 'ok' or (select usado_em from public.acesso_codigos_log where codigo = '123456') is not null then raise exception 'F: conferir sem consumir marcou como usado'; end if;
  r := public.acesso_codigo_conferir('13 99777-0001', h_certo, true);
  if r <> 'ok' or (select usado_em from public.acesso_codigos_log where codigo = '123456') is null then raise exception 'F: não marcou o uso (%)', r; end if;
  if (select count(*) from public.acesso_codigos_log where usado_em is not null) <> 1 then raise exception 'F: marcou código de outra pessoa'; end if;
  if public.acesso_codigo_conferir('13 99777-0001', h_certo, true) <> 'sem_codigo' then raise exception 'F: o código valeu duas vezes'; end if;
  l := public.plataforma_codigos_enviados('99777');
  if (l -> 0 ->> 'valendo')::boolean or l -> 0 ->> 'usado_em' is null then raise exception 'F: a lista não mostrou o uso: %', l -> 0; end if;
  raise notice 'F usar o código marca a hora (e só o dela); errado ou conferir sem gastar não marcam; não vale duas vezes';

  -- G: depois de 24 horas o código some da linha; depois de 30 dias a linha some
  update public.acesso_codigos_log set em = now() - interval '25 hours' where codigo = '654321';
  update public.acesso_codigos_log set em = now() - interval '31 days' where codigo = '111222';
  l := public.plataforma_codigos_enviados('98888');
  if l -> 0 ->> 'codigo' is not null then raise exception 'G: mostrou código de mais de 24h'; end if;
  perform public.acesso_codigo_anotar('13 96666-2222', '333444', 'mimo-ensaio', 'direto', true);
  select count(*) into n from public.acesso_codigos_log;
  if n <> 3 or exists (select 1 from public.acesso_codigos_log where em < now() - interval '24 hours' and codigo is not null) then raise exception 'G: limpeza: % linhas', n; end if;
  raise notice 'G o código some da linha depois de 24 horas; a linha some depois de 30 dias';
  raise notice 'tudo certo';
end $$;
rollback;
