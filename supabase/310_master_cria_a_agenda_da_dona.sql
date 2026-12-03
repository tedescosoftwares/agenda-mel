-- 310 · No modo master, a Plataforma cria a agenda da dona por ela (5.12.3)
--
-- Na etapa Profissionais, o cartão "Você também atende?" mostrava o nome de quem estava logado. Pelo modo master
-- (a Plataforma dentro do painel de um salão) aparecia o nome da pessoa da MIMO, e o botão "Sim, criar minha agenda"
-- era recusado: dona_atender só aceitava a própria dona.
--
--   dona_atender(salao, atende)   passa a aceitar também a Plataforma. A agenda criada continua sendo a da DONA
--                                  (salons.owner_id): nada é criado em nome de quem clicou.
--   salao_dona(salao)             nome e foto da dona do salão, para o cartão mostrar quem ela é. Só para quem
--                                  administra o salão ou para a Plataforma.

create or replace function public.salao_dona(salao uuid)
returns jsonb
language sql
stable
security definer set search_path = public
as $$
  select case when public.is_admin_do_salao(salao) is true or public.eh_plataforma() is true
    then (select jsonb_build_object('id', p.id, 'nome', nullif(btrim(p.full_name), ''), 'foto', p.avatar_url)
            from public.salons s join public.profiles p on p.id = s.owner_id where s.id = salao)
    else null end;
$$;
revoke execute on function public.salao_dona(uuid) from public, anon;
grant execute on function public.salao_dona(uuid) to authenticated;

create or replace function public.dona_atender(salao uuid, atende boolean)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  s public.salons%rowtype; prof uuid; nome text; fone text; e164 text; base text; sl text; i integer := 0;
begin
  select * into s from public.salons where id = salao;
  if s.id is null then raise exception 'Salão não encontrado.'; end if;
  if s.owner_id is null then raise exception 'Este salão está sem dona definida.'; end if;
  -- 310: a própria dona, ou a Plataforma agindo por ela (modo master)
  if s.owner_id is distinct from auth.uid() and public.eh_plataforma() is not true then
    raise exception 'Só a dona do salão decide isso.';
  end if;

  select id into prof from public.professionals where salon_id = salao and user_id = s.owner_id order by created_at limit 1;

  if atende then
    if prof is null then
      select full_name, phone into nome, fone from public.profiles where id = s.owner_id;
      -- uma ficha sem conta com o telefone dela? é ela: liga em vez de duplicar
      e164 := public.telefone_e164(fone);
      if e164 is not null then
        select id into prof from public.professionals p
         where p.salon_id = salao and p.user_id is null and p.situacao <> 'inativa' and public.telefone_e164(p.phone) = e164
         order by created_at limit 1;
      end if;
      if prof is not null then
        update public.professionals
           set user_id = s.owner_id, situacao = 'ativa', ativada_em = coalesce(ativada_em, now())
         where id = prof;
      else
        base := coalesce(nullif(public.slug_de(coalesce(nome, s.name)), ''), 'profissional'); sl := base;
        while exists (select 1 from public.professionals where slug = sl) loop i := i + 1; sl := base || '-' || i; end loop;
        insert into public.professionals (salon_id, user_id, name, slug, phone, situacao, ativada_em, usa_horario_salao)
        values (salao, s.owner_id, coalesce(nullif(btrim(nome), ''), 'Você'), sl, fone, 'ativa', now(), true)
        returning id into prof;
      end if;
    else
      update public.professionals
         set situacao = case when situacao = 'inativa' then 'ativa' else situacao end,
             ativada_em = coalesce(ativada_em, now())
       where id = prof;
    end if;
  elsif prof is not null then
    update public.professionals set situacao = 'inativa' where id = prof;
  end if;

  update public.salons set dona_atende = atende where id = salao;
  return jsonb_build_object('ok', true, 'professional_id', prof, 'atende', atende);
end;
$$;
revoke execute on function public.dona_atender(uuid, boolean) from public, anon;
grant execute on function public.dona_atender(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '310: dona_atender aceita a Plataforma (a agenda é sempre a da dona) e salao_dona'; end $$;
