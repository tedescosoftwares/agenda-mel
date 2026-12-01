-- 301 · Subcategorias (4.95)
--
-- Uma categoria do salão pode ficar DENTRO de outra: "Loiras" dentro de "Cabelo", "Fibra" dentro de "Unhas".
-- Um nível só (a subcategoria não tem filhas), e a mãe é uma categoria da plataforma ou do mesmo salão.
-- Para a cliente, os serviços de uma subcategoria aparecem na categoria mãe, agrupados pelo nome da subcategoria.
-- As regras de quem cria e muda categoria (082) continuam as mesmas; a coluna nova só entra no que já é permitido.

alter table public.categorias_de_servico add column if not exists pai_id uuid references public.categorias_de_servico (id) on delete set null;
create index if not exists categorias_de_servico_pai_idx on public.categorias_de_servico (pai_id) where pai_id is not null;

create or replace function public.tg_categoria_pai_ok()
returns trigger language plpgsql set search_path = public as $$
declare mae public.categorias_de_servico%rowtype;
begin
  if new.pai_id is null then return new; end if;
  if new.pai_id = new.id then raise exception 'A categoria não pode ficar dentro dela mesma.'; end if;
  if new.salon_id is null then raise exception 'Só categoria do salão pode ser subcategoria.'; end if;
  select * into mae from public.categorias_de_servico where id = new.pai_id;
  if not found then new.pai_id := null; return new; end if;
  if mae.pai_id is not null then raise exception 'Essa categoria já é uma subcategoria: escolha a categoria principal.'; end if;
  if mae.salon_id is not null and mae.salon_id is distinct from new.salon_id then raise exception 'A categoria principal é de outro salão.'; end if;
  if exists (select 1 from public.categorias_de_servico f where f.pai_id = new.id) then raise exception 'Essa categoria tem subcategorias: ela não pode virar subcategoria.'; end if;
  return new;
end $$;
drop trigger if exists categoria_pai_ok on public.categorias_de_servico;
create trigger categoria_pai_ok before insert or update of pai_id on public.categorias_de_servico
  for each row execute function public.tg_categoria_pai_ok();

notify pgrst, 'reload schema';
do $$ begin raise notice '301: categorias_de_servico.pai_id — subcategorias (um nível)'; end $$;
