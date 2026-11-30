-- 289 · A conta da Plataforma é master: administra qualquer salão (4.66)
--
-- Decisão de produto: quem é da Plataforma entra em qualquer salão e edita o que for preciso, para fazer a configuração
-- guiada na venda e socorrer quem travou. Até aqui isso dependia de uma licença de 12 h por salão (286). Agora a
-- pergunta "esta conta administra este salão?" responde sim para a Plataforma, sempre: valem para ela todas as regras
-- de tabela e todas as funções que conferem is_admin_do_salao() ou papel_no_salao().
--
-- O que NÃO muda: meus_saloes() continua devolvendo só os salões da própria conta (ninguém ganha uma lista com todos os
-- salões no painel), e para dona, admin, recepção, profissional e cliente nada muda. A conferência da Plataforma só é
-- feita quando a conta não é do salão, para não pesar nas consultas de quem é.

create or replace function public.is_admin_do_salao(salao uuid)
returns boolean
language sql
stable
security definer set search_path = public
as $$
  select case
    when salao is null then false
    when exists (select 1 from public.meus_saloes() s where s = salao) then true
    else exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'plataforma')
  end;
$$;
grant execute on function public.is_admin_do_salao(uuid) to authenticated;

create or replace function public.papel_no_salao(salao uuid)
returns text
language sql
stable
security definer set search_path = public
as $$
  select case
    when exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid()) then 'dona'
    when exists (select 1 from public.salon_members m where m.salon_id = salao and m.user_id = auth.uid() and m.papel in ('admin', 'recepcao'))
      then (select m.papel from public.salon_members m where m.salon_id = salao and m.user_id = auth.uid() and m.papel in ('admin', 'recepcao') limit 1)
    when exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'plataforma') then 'admin'
    else null
  end;
$$;
revoke execute on function public.papel_no_salao(uuid) from public, anon;
grant execute on function public.papel_no_salao(uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '289: a Plataforma administra qualquer salão (is_admin_do_salao, papel_no_salao)'; end $$;
