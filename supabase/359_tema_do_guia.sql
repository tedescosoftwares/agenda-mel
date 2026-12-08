-- 359 · O tema do guia: uma "skin" de época (Natal) que a equipe liga e desliga na Plataforma.
-- Uma linha só diz qual tema está ligado e até quando. As páginas do guia perguntam uma vez por visita; sem tema (ou
-- depois da data), as páginas ficam exatamente como sempre. O enfeite é só visual e fica todo no navegador.

create table if not exists public.site_tema (
  id integer primary key default 1 check (id = 1),
  tema text check (tema is null or tema in ('natal')),
  ate date,
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid
);
insert into public.site_tema (id) values (1) on conflict (id) do nothing;
alter table public.site_tema enable row level security;

-- o que o site lê (qualquer visitante): o tema ligado hoje, ou nada
create or replace function public.site_tema_publico()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object('tema', (select t.tema from public.site_tema t
    where t.id = 1 and t.tema is not null and (t.ate is null or (now() at time zone 'America/Sao_Paulo')::date <= t.ate)))
$$;

-- a Plataforma liga (com a data em que desliga sozinho, opcional) ou desliga (tema_ nulo)
create or replace function public.site_tema_salvar(tema_ text, ate_ date default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.eh_plataforma() then raise exception 'só a equipe da MIMO muda o tema'; end if;
  if tema_ is not null and tema_ not in ('natal') then raise exception 'tema desconhecido'; end if;
  update public.site_tema set tema = tema_, ate = case when tema_ is null then null else ate_ end, atualizado_em = now(), atualizado_por = auth.uid() where id = 1;
  return (select jsonb_build_object('tema', t.tema, 'ate', t.ate) from public.site_tema t where t.id = 1);
end $$;

create or replace function public.site_tema_plataforma()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when public.eh_plataforma() then (select jsonb_build_object('tema', t.tema, 'ate', t.ate, 'atualizado_em', t.atualizado_em) from public.site_tema t where t.id = 1) else '{}'::jsonb end
$$;

revoke all on public.site_tema from anon, authenticated;
revoke all on function public.site_tema_salvar(text, date) from public, anon;
revoke all on function public.site_tema_plataforma() from public, anon;
grant execute on function public.site_tema_publico() to anon, authenticated;
grant execute on function public.site_tema_salvar(text, date) to authenticated;
grant execute on function public.site_tema_plataforma() to authenticated;
