-- 311: a descrição do serviço escrita pela IA, com limite de uso.
--
-- No formulário do serviço, o botão "Gerar com IA" chama a função descricao-servico, que pede a descrição ao
-- modelo mais barato. Para não virar abuso (cada pedido custa), o salão pode gerar no máximo 5 descrições a
-- cada 10 minutos. Quem conta é o banco: a função chama ia_descricao_pedir com o token de quem está logado,
-- e é ela que diz se pode e registra o uso. Só quem manda no salão (ou a Plataforma) pode pedir.

create table if not exists public.ia_descricao_uso (
  id bigint generated always as identity primary key,
  salon_id uuid not null references public.salons(id) on delete cascade,
  user_id uuid,
  criado_em timestamptz not null default now()
);
create index if not exists ia_descricao_uso_salao_quando on public.ia_descricao_uso (salon_id, criado_em desc);
alter table public.ia_descricao_uso enable row level security;
-- sem política: ninguém lê nem escreve direto; só a função abaixo (security definer)
revoke all on public.ia_descricao_uso from anon, authenticated;

create or replace function public.ia_descricao_pedir(salao uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  limite constant int := 5;
  janela constant interval := interval '10 minutes';
  usadas int;
  mais_antiga timestamptz;
begin
  if auth.uid() is null then
    raise exception 'entre na sua conta';
  end if;
  if not (public.is_admin_do_salao(salao) is true or public.eh_plataforma() is true) then
    raise exception 'só quem cuida do salão pode gerar a descrição';
  end if;

  -- trava por salão: dois toques ao mesmo tempo não passam do limite
  perform pg_advisory_xact_lock(hashtext('ia_descricao:' || salao::text));

  -- faxina: o que tem mais de um dia não serve para nada
  delete from public.ia_descricao_uso where criado_em < now() - interval '1 day';

  select count(*), min(criado_em) into usadas, mais_antiga
    from public.ia_descricao_uso
   where salon_id = salao and criado_em > now() - janela;

  if usadas >= limite then
    return jsonb_build_object(
      'ok', false, 'limite', limite, 'janela_min', 10,
      'espera_s', greatest(1, ceil(extract(epoch from (mais_antiga + janela - now())))::int));
  end if;

  insert into public.ia_descricao_uso (salon_id, user_id) values (salao, auth.uid());
  return jsonb_build_object('ok', true, 'limite', limite, 'janela_min', 10, 'restam', limite - usadas - 1);
end;
$$;

revoke all on function public.ia_descricao_pedir(uuid) from public, anon;
grant execute on function public.ia_descricao_pedir(uuid) to authenticated;
