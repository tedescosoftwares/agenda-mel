-- Ensaio da 424: novidade com texto de até 1.200 letras e botão para o Pix pelo app. Dados fictícios, transação desfeita.
--   psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/ensaio_novidade_com_texto_maior.sql
begin;
do $$
declare chefe uuid; r jsonb; falhou boolean;
begin
  select id into chefe from public.profiles order by id limit 1;
  if chefe is null then raise exception 'o ensaio precisa de uma conta'; end if;
  update public.profiles set role = 'plataforma' where id = chefe;
  perform set_config('request.jwt.claim.sub', chefe::text, true);

  r := public.plataforma_novidade_publicar(jsonb_build_object('titulo', 'Pix pelo app chegou', 'texto', repeat('a', 1200), 'botao_destino', '/admin/sinal', 'botao_rotulo', 'Conhecer o Pix pelo app'));
  if (r ->> 'id') is null then raise exception 'A: não publicou com 1.200 letras'; end if;
  if (select botao_destino from public.novidades where id = (r ->> 'id')::uuid) <> '/admin/sinal' then raise exception 'A: o botão não ficou no Pix pelo app'; end if;
  raise notice 'A publica com 1.200 letras e o botão leva ao Pix pelo app';

  falhou := false;
  begin perform public.plataforma_novidade_publicar(jsonb_build_object('titulo', 'Texto grande demais', 'texto', repeat('a', 1201))); exception when others then falhou := sqlerrm like 'O texto precisa ter de 10 a 1.200 letras.'; end;
  if not falhou then raise exception 'B: aceitou 1.201 letras'; end if;
  raise notice 'B com 1.201 letras é recusada';
  raise notice 'tudo certo';
end $$;
rollback;
