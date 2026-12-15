-- 392 · a cliente acha o salão dela pelo nome, por dentro do app
--
-- Quem entra sem estar na agenda de nenhum salão quase sempre veio por causa de um (leu o QR, abriu o link) e se
-- perdeu no caminho. O Início dela pergunta "você já frequenta um salão?" e deixa procurar pelo nome, sem sair do
-- app; ao escolher, o app chama vincular() com o código do salão, como se ela tivesse aberto o link dele.
--
--   salao_procurar(busca)   até 6 salões ativos da MIMO cujo nome contém o que ela digitou (sem acento, sem
--                           maiúsculas). Só para quem está logada, a partir de 3 letras. Devolve o que a página
--                           pública do salão já mostra (nome, bairro, cidade, logo) e o código para vincular.

create or replace function public.salao_procurar(busca text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(public.sem_acento(btrim(coalesce(busca, ''))));
begin
  if auth.uid() is null then raise exception 'entre na sua conta primeiro' using errcode = '42501'; end if;
  if char_length(t) < 3 then return '[]'::jsonb; end if;
  t := replace(replace(replace(t, '\', '\\'), '%', '\%'), '_', '\_');
  return (
    select coalesce(jsonb_agg(to_jsonb(y)), '[]'::jsonb)
      from (select s.id, s.name as nome, s.bairro, s.city as cidade, s.logo_url as logo, s.codigo, s.tipo
              from public.salons s
             where s.active and s.codigo is not null
               and lower(public.sem_acento(s.name)) like '%' || t || '%'
             order by (lower(public.sem_acento(s.name)) like t || '%') desc, s.name
             limit 6) y);
end $$;
revoke execute on function public.salao_procurar(text) from public, anon;
grant execute on function public.salao_procurar(text) to authenticated;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('392_cliente_acha_o_salao_pelo_nome.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '392: salao_procurar (a cliente acha o salão pelo nome, por dentro do app)'; end $$;
