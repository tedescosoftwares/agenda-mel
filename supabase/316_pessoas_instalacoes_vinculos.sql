-- 316 · Pessoas: instalações por conta e destinos reais, sem procurar pelo nome.
create or replace function public.plataforma_pessoas_detalhes(contas_ uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.eh_plataforma() then coalesce(jsonb_object_agg(p.id::text, jsonb_build_object(
    'nome', p.full_name, 'email', u.email, 'telefone', p.phone, 'papel', p.role,
    'sistemas', case when p.role in ('admin','profissional') and
      (exists (select 1 from public.salons s where s.owner_id = p.id)
       or exists (select 1 from public.professionals f where f.user_id = p.id and f.active))
      then coalesce((select jsonb_agg(i.sistema order by i.sistema) from public.instalacoes_pro i where i.user_id = p.id), '[]'::jsonb) end,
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
