-- 318 · Rastreamento Web Push por tentativa/aparelho, sem exigir sessão no service worker.
-- O token aleatório é uma capacidade limitada a uma tentativa e a 30 dias.
create table if not exists public.push_entregas (
  id uuid primary key default gen_random_uuid(),
  notification_id uuid not null references public.notifications(id) on delete cascade,
  assinatura_id uuid not null,
  token uuid not null unique default gen_random_uuid(),
  criada_em timestamptz not null default now(),
  aceita_em timestamptz,
  falhou_em timestamptz,
  recebida_em timestamptz,
  exibida_em timestamptz,
  clicada_em timestamptz,
  aberta_em timestamptz,
  unique(notification_id, assinatura_id)
);
create index if not exists push_entregas_notificacao on public.push_entregas(notification_id);
alter table public.push_entregas enable row level security;
revoke all on public.push_entregas from public, anon, authenticated;
create or replace function public.push_iniciar_entrega(aviso_ uuid, assinatura_ uuid)
returns uuid language plpgsql security definer set search_path=public as $$
declare t uuid;
begin
  insert into public.push_entregas(notification_id,assinatura_id)
  select n.id,s.id from public.notifications n join public.push_subscriptions s on s.user_id=n.user_id
  where n.id=aviso_ and s.id=assinatura_
  on conflict(notification_id,assinatura_id) do update set assinatura_id=excluded.assinatura_id
  returning token into t;
  return t;
end $$;
revoke execute on function public.push_iniciar_entrega(uuid,uuid) from public, anon, authenticated;
grant execute on function public.push_iniciar_entrega(uuid,uuid) to service_role;

create or replace function public.push_resultado_entrega(token_ uuid, ok_ boolean)
returns void language sql security definer set search_path=public as $$
  update public.push_entregas set aceita_em=case when ok_ then coalesce(aceita_em,now()) else aceita_em end,
    falhou_em=case when not ok_ then coalesce(falhou_em,now()) else falhou_em end where token=token_;
$$;
revoke execute on function public.push_resultado_entrega(uuid,boolean) from public, anon, authenticated;
grant execute on function public.push_resultado_entrega(uuid,boolean) to service_role;

create or replace function public.push_evento(token_ uuid, evento_ text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if evento_ not in ('recebida','exibida','clicada','aberta') then return false; end if;
  update public.push_entregas set
    recebida_em=case when evento_ in ('recebida','exibida','clicada') then coalesce(recebida_em,now()) else recebida_em end,
    exibida_em=case when evento_ in ('exibida','clicada') then coalesce(exibida_em,now()) else exibida_em end,
    clicada_em=case when evento_='clicada' then coalesce(clicada_em,now()) else clicada_em end,
    aberta_em=case when evento_='aberta' then coalesce(aberta_em,now()) else aberta_em end
  where token=token_ and criada_em>now()-interval '30 days';
  return found;
end $$;
revoke execute on function public.push_evento(uuid,text) from public;
grant execute on function public.push_evento(uuid,text) to anon, authenticated;

-- Histórico das campanhas manuais, por pessoa (não soma aparelhos como pessoas).
create or replace function public.plataforma_historico_push_pro()
returns jsonb language sql stable security definer set search_path=public as $$
  with campanhas as (
    select n.data->>'pedido' pedido, min(n.created_at) quando
    from public.notifications n where public.eh_plataforma() and n.kind='push_plataforma_pro' and n.data->>'pedido' is not null
    group by n.data->>'pedido' order by min(n.created_at) desc limit 50
  ), pessoas as (
    select c.pedido,c.quando,n.id,n.user_id,n.title,n.body,n.push_em,n.push_resultado,p.full_name nome,
      coalesce(e.total,0) tentativas,e.aceita,e.falhou,e.recebida,e.exibida,e.clicada,e.aberta,
      (select string_agg(distinct s.name, ', ') from public.salons s where s.owner_id=n.user_id or exists
        (select 1 from public.professionals f where f.salon_id=s.id and f.user_id=n.user_id and f.active)) saloes
    from campanhas c join public.notifications n on n.kind='push_plataforma_pro' and n.data->>'pedido'=c.pedido
    join public.profiles p on p.id=n.user_id
    left join lateral (select count(*) total,min(aceita_em) aceita,min(falhou_em) falhou,min(recebida_em) recebida,
      min(exibida_em) exibida,min(clicada_em) clicada,min(aberta_em) aberta from public.push_entregas x where x.notification_id=n.id) e on true
  ), grupos as (
    select pedido,quando,min(title) titulo,min(body) texto,count(*) total,
      count(*) filter(where aceita is not null or push_resultado ~ '^[1-9][0-9]*/') aceitas,
      count(*) filter(where recebida is not null) recebidas,
      count(*) filter(where exibida is not null) exibidas,
      count(*) filter(where clicada is not null) clicadas,
      count(*) filter(where aberta is not null) abertas,
      jsonb_agg(to_jsonb(pessoas) order by nome,id) pessoas
    from pessoas group by pedido,quando
  )
  select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(grupos) order by quando desc),'[]'::jsonb) end from grupos;
$$;
revoke execute on function public.plataforma_historico_push_pro() from public, anon;
grant execute on function public.plataforma_historico_push_pro() to authenticated;
create index if not exists notifications_push_campanha on public.notifications ((data->>'pedido')) where kind='push_plataforma_pro';
notify pgrst,'reload schema';
