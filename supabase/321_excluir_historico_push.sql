-- 321: exclusão do histórico operacional, sem apagar avisos ou telemetria.
create table if not exists public.push_campanhas_ocultas (
  pedido text primary key,
  excluida_em timestamptz not null default now(),
  excluida_por uuid references public.profiles(id) on delete set null
);
alter table public.push_campanhas_ocultas enable row level security;
revoke all on public.push_campanhas_ocultas from public, anon, authenticated;

create or replace function public.plataforma_excluir_campanha_push(pedido_ text)
returns boolean language plpgsql security definer set search_path=public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a plataforma.'; end if;
  if not exists (select 1 from public.notifications n where n.kind='push_plataforma_pro' and n.data->>'pedido'=pedido_) then return false; end if;
  insert into public.push_campanhas_ocultas(pedido,excluida_por)
  values(pedido_,auth.uid()) on conflict(pedido) do nothing;
  return true;
end $$;
revoke execute on function public.plataforma_excluir_campanha_push(text) from public, anon;
grant execute on function public.plataforma_excluir_campanha_push(text) to authenticated;

create or replace function public.plataforma_historico_push_pro()
returns jsonb language sql stable security definer set search_path=public as $$
  with campanhas as (
    select n.data->>'pedido' pedido, min(n.created_at) quando
    from public.notifications n where public.eh_plataforma() and n.kind='push_plataforma_pro' and n.data->>'pedido' is not null
      and not exists (select 1 from public.push_campanhas_ocultas o where o.pedido=n.data->>'pedido')
    group by n.data->>'pedido' order by min(n.created_at) desc limit 50
  ), pessoas as (
    select c.pedido,c.quando,n.id,n.user_id,n.title,n.body,n.push_em,n.push_resultado,p.full_name nome,
      coalesce(e.total,0) tentativas,e.aceita,e.falhou,e.recebida,e.exibida,e.clicada,e.aberta,e.aberta_legada,e.clique_via_link,
      (select string_agg(distinct s.name, ', ') from public.salons s where s.owner_id=n.user_id or exists
        (select 1 from public.professionals f where f.salon_id=s.id and f.user_id=n.user_id and f.active)) saloes
    from campanhas c join public.notifications n on n.kind='push_plataforma_pro' and n.data->>'pedido'=c.pedido
    join public.profiles p on p.id=n.user_id
    left join lateral (select count(*) total,min(aceita_em) aceita,min(falhou_em) falhou,min(recebida_em) recebida,
      min(exibida_em) exibida,min(clicada_em) clicada,min(aberta_v2_em) aberta,min(aberta_em) aberta_legada,min(clique_via_link_em) clique_via_link from public.push_entregas x where x.notification_id=n.id) e on true
  ), grupos as (
    select pedido,quando,min(title) titulo,min(body) texto,count(*) total,
      count(*) filter(where aceita is not null or push_resultado ~ '^[1-9][0-9]*/') aceitas,
      count(*) filter(where recebida is not null) recebidas,
      count(*) filter(where exibida is not null) exibidas,
      count(*) filter(where clicada is not null or clique_via_link is not null) clicadas,
      count(*) filter(where aberta is not null) abertas,
      jsonb_agg(to_jsonb(pessoas) order by nome,id) pessoas
    from pessoas group by pedido,quando
  )
  select case when public.eh_plataforma() then coalesce(jsonb_agg(to_jsonb(grupos) order by quando desc),'[]'::jsonb) end from grupos;
$$;
revoke execute on function public.plataforma_historico_push_pro() from public, anon;
grant execute on function public.plataforma_historico_push_pro() to authenticated;

notify pgrst,'reload schema';
