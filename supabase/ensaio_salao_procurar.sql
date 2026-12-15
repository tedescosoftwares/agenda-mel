-- Ensaio da 392 (5.88.0): a cliente acha o salão pelo nome. Só logada, a partir de 3 letras, sem acento, só salão
-- ativo, no máximo 6, e o código devolvido serve para vincular(). Desfaz no fim.
begin;
do $$
declare cliente uuid; s1 uuid; r jsonb; i int;
begin
  select p.id into cliente from public.profiles p where p.role = 'cliente' limit 1;
  select id into s1 from public.salons where active and codigo is not null limit 1;
  update public.salons set name = 'Espaço Açucena Teste' where id = s1;
  perform set_config('request.jwt.claim.sub', '', true);
  begin perform public.salao_procurar('acucena'); raise exception 'A1: procurou sem estar logada';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub', cliente::text, true);
  if jsonb_array_length(public.salao_procurar('ac')) <> 0 then raise exception 'A2: procurou com 2 letras'; end if;
  r := public.salao_procurar('  ACUCENA ');
  if jsonb_array_length(r) <> 1 or r -> 0 ->> 'id' <> s1::text then raise exception 'A3: não achou sem acento e em maiúsculas: %', r; end if;
  if r -> 0 ->> 'codigo' is null or r -> 0 ? 'owner_id' or r -> 0 ? 'phone' then raise exception 'A4: devolveu campo errado: %', r -> 0; end if;
  if jsonb_array_length(public.salao_procurar('%%%')) <> 0 then raise exception 'A5: o coringa trouxe salão'; end if;
  if (public.vincular(r -> 0 ->> 'codigo', 'codigo')) ->> 'ok' <> 'true' then raise exception 'A6: o código devolvido não vinculou'; end if;
  update public.salons set active = false where id = s1;
  if jsonb_array_length(public.salao_procurar('acucena')) <> 0 then raise exception 'A7: salão desativado apareceu'; end if;
  update public.salons set active = true where id = s1;
  for i in 1..8 loop
    insert into public.salons (name, slug, codigo, active, tipo) values ('Açucena Filial ' || i, 'acucena-filial-' || i, 'ZZT' || lpad(i::text, 3, '0'), true, 'salao');
  end loop;
  r := public.salao_procurar('acucena');
  if jsonb_array_length(r) <> 6 then raise exception 'A8: deveria parar em 6, veio %', jsonb_array_length(r); end if;
  if r -> 0 ->> 'nome' not like 'Açucena%' then raise exception 'A9: quem começa com o que ela digitou deveria vir primeiro: %', r -> 0 ->> 'nome'; end if;
  if has_function_privilege('anon', 'public.salao_procurar(text)', 'execute') then raise exception 'A10: aberta para quem não entrou'; end if;
  raise notice 'tudo certo';
end $$;
rollback;
