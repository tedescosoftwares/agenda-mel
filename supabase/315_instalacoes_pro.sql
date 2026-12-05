-- 315 · Adoção do MIMO Pro: evidência positiva de instalação por conta/sistema.
-- Não é telemetria de navegação, nem prova de que a PWA continua instalada.
create table if not exists public.instalacoes_pro (
  user_id uuid not null references public.profiles(id) on delete cascade,
  sistema text not null check (sistema in ('ios', 'android', 'computador')),
  evidencia text not null check (evidencia in ('appinstalled', 'standalone')),
  identificada_em timestamptz not null default now(),
  primary key (user_id, sistema)
);
alter table public.instalacoes_pro enable row level security;
revoke all on public.instalacoes_pro from public, anon, authenticated;

create or replace function public.registrar_instalacao_pro(sistema_ text, evidencia_ text)
returns boolean language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (
    select 1 from public.profiles p where p.id = uid and p.role in ('admin', 'profissional')
    and (exists (select 1 from public.salons s where s.owner_id = uid)
      or exists (select 1 from public.professionals f where f.user_id = uid and f.active))
  ) then return false; end if;
  if sistema_ is null or evidencia_ is null
    or sistema_ not in ('ios', 'android', 'computador')
    or evidencia_ not in ('appinstalled', 'standalone') then return false; end if;
  insert into public.instalacoes_pro(user_id, sistema, evidencia)
  values (uid, sistema_, evidencia_) on conflict (user_id, sistema) do nothing;
  return true;
end $$;
revoke execute on function public.registrar_instalacao_pro(text,text) from public, anon;
grant execute on function public.registrar_instalacao_pro(text,text) to authenticated;

-- Uma chamada para a lista inteira, sem expor os dados para os salões.
create or replace function public.plataforma_instalacoes_pro()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce(jsonb_object_agg(s.id::text,
    jsonb_build_object(
      'dona', case when s.owner_id is null then null else coalesce(i.sistemas, '[]'::jsonb) end,
      'equipe', coalesce(e.fichas, '{}'::jsonb),
      'total', coalesce(e.total, 0),
      'instaladas', coalesce(e.instaladas, 0)
    )), '{}'::jsonb) else null end
  from public.salons s
  left join lateral (
    select jsonb_agg(x.sistema order by x.sistema) as sistemas
    from public.instalacoes_pro x where x.user_id = s.owner_id
  ) i on true
  left join lateral (
    select jsonb_object_agg(p.id::text, case when p.user_id is null then null else coalesce(x.sistemas, '[]'::jsonb) end) as fichas,
      count(*) filter (where p.active) as total,
      count(*) filter (where p.active and x.sistemas is not null) as instaladas
    from public.professionals p
    left join lateral (
      select jsonb_agg(z.sistema order by z.sistema) as sistemas
      from public.instalacoes_pro z where z.user_id = p.user_id
    ) x on true
    where p.salon_id = s.id
  ) e on true
  where public.eh_plataforma();
$$;
revoke execute on function public.plataforma_instalacoes_pro() from public, anon;
grant execute on function public.plataforma_instalacoes_pro() to authenticated;
notify pgrst, 'reload schema';
