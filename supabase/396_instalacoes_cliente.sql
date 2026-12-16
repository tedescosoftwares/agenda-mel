-- 396 · Quem instalou o app da cliente (5.91.0).
--
-- Até aqui só o MIMO Pro anotava instalação (315: donas e profissionais). Para a cliente a Plataforma não sabia.
-- A regra é a mesma da 315: uma evidência POSITIVA por conta e sistema, anotada quando o app é instalado
-- (appinstalled) ou quando é aberto pelo ícone (standalone). É isso que pega quem já tinha instalado antes:
-- na próxima vez que abrir pelo ícone, entra na lista. Não é telemetria de navegação, não guarda IP, e não prova
-- que o app continua instalado (o navegador não avisa quando desinstalam).
create table if not exists public.instalacoes_cliente (
  user_id uuid not null references public.profiles(id) on delete cascade,
  sistema text not null check (sistema in ('ios', 'android', 'computador')),
  evidencia text not null check (evidencia in ('appinstalled', 'standalone')),
  identificada_em timestamptz not null default now(),
  primary key (user_id, sistema)
);
alter table public.instalacoes_cliente enable row level security;
revoke all on public.instalacoes_cliente from public, anon, authenticated;

-- true = anotado (ou já estava); false = conta fora da regra (o app não insiste)
create or replace function public.registrar_instalacao_cliente(sistema_ text, evidencia_ text)
returns boolean language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null or not exists (select 1 from public.profiles p where p.id = uid and p.role = 'cliente') then return false; end if;
  if sistema_ is null or evidencia_ is null
    or sistema_ not in ('ios', 'android', 'computador')
    or evidencia_ not in ('appinstalled', 'standalone') then return false; end if;
  insert into public.instalacoes_cliente(user_id, sistema, evidencia)
  values (uid, sistema_, evidencia_) on conflict (user_id, sistema) do nothing;
  return true;
end $$;
revoke execute on function public.registrar_instalacao_cliente(text,text) from public, anon;
grant execute on function public.registrar_instalacao_cliente(text,text) to authenticated;

-- Pessoas (Plataforma): o mesmo retorno da 322, com 'sistemas_cliente' a mais. Para quem é cliente vem a lista dos
-- sistemas em que o app foi identificado ([] = ainda não identificado); para os outros papéis vem nulo.
create or replace function public.plataforma_pessoas_detalhes(contas_ uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce(jsonb_object_agg(p.id::text, jsonb_build_object(
    'id', p.id, 'nome', p.full_name, 'email', u.email, 'telefone', p.phone, 'papel', p.role,
    'sistemas', case when p.role in ('admin','profissional') and
      (exists (select 1 from public.salons s where s.owner_id = p.id)
       or exists (select 1 from public.professionals f where f.user_id = p.id and f.active))
      then coalesce((select jsonb_agg(i.sistema order by i.sistema) from public.instalacoes_pro i where i.user_id = p.id), '[]'::jsonb) end,
    'sistemas_cliente', case when p.role = 'cliente'
      then coalesce((select jsonb_agg(i.sistema order by i.sistema) from public.instalacoes_cliente i where i.user_id = p.id), '[]'::jsonb) end,
    'push_aparelhos', (select count(*) from public.push_subscriptions z where z.user_id=p.id and public.push_web_elegivel(p.id,'pro',z.ambiente)),
    'push_legado', (select count(*) from public.push_subscriptions z where z.user_id=p.id and z.ambiente is null),
    'push_pro_confirmado', (select count(*) from public.push_subscriptions z where z.user_id=p.id and z.ambiente='pro'),
    'destinos', coalesce((select jsonb_agg(to_jsonb(d) order by d.ordem, d.nome, d.salao_id, d.ficha_id)
      from (
        select s.id as salao_id, s.name as nome, 'dona'::text as tipo, null::uuid as ficha_id, 1 as ordem
        from public.salons s where s.owner_id = p.id
        union all
        select s.id, s.name, 'profissional', f.id, 2
        from public.professionals f join public.salons s on s.id = f.salon_id where f.user_id = p.id and f.active
        union all
        select distinct s.id, s.name, m.papel, null::uuid, 3
        from public.salon_members m join public.salons s on s.id = m.salon_id
        where m.user_id = p.id and m.papel in ('admin','recepcao') and s.owner_id is distinct from p.id
        union all
        select distinct s.id, s.name, 'cliente', null::uuid, 4
        from public.vinculos v join public.salons s on s.id = v.salon_id where v.client_id = p.id and v.saiu_em is null
      ) d), '[]'::jsonb)
  )), '{}'::jsonb) end
  from public.profiles p left join auth.users u on u.id = p.id
  where public.eh_plataforma() and p.id = any(contas_) and cardinality(contas_) <= 500;
$$;
revoke execute on function public.plataforma_pessoas_detalhes(uuid[]) from public, anon;
grant execute on function public.plataforma_pessoas_detalhes(uuid[]) to authenticated;
notify pgrst, 'reload schema';
