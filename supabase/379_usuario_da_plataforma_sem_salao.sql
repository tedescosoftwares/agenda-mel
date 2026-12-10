-- 379: o usuário da Plataforma é uma conta própria, sem ligação com salão.
--
-- A 378 tratava a inclusão como "dar o acesso a uma conta que já existe", o que na prática era promover uma conta de
-- salão ou de cliente. Não é esse o uso: quem cuida da MIMO entra com um usuário criado para isso. Então:
--   · e-mail sem conta: a função de borda cria o usuário (é o caminho normal);
--   · e-mail de conta ligada a salão (dona, equipe ou profissional): recusa, com o motivo;
--   · e-mail de conta só de cliente: só com confirmação de quem está criando.

drop function if exists public.plataforma_equipe_por(text);
create or replace function public.plataforma_equipe_por(email_ text, confirma boolean default false)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  em text := lower(btrim(coalesce(email_, '')));
  uid uuid;
  p public.profiles%rowtype;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('ok', false, 'existe', null, 'motivo', 'Confere o e-mail: parece incompleto.'); end if;
  if em like '%@whatsapp.mimo.com.vc' then return jsonb_build_object('ok', false, 'existe', null, 'motivo', 'Esse endereço é só de entrada pelo WhatsApp. Use um e-mail de verdade.'); end if;
  select id into uid from auth.users where lower(email) = em;
  if uid is null then return jsonb_build_object('ok', false, 'existe', false); end if;
  select * into p from public.profiles where id = uid;
  if p.id is null then return jsonb_build_object('ok', false, 'existe', true, 'motivo', 'Esse e-mail tem uma conta sem perfil. Use outro e-mail.'); end if;
  if p.role = 'plataforma' then return jsonb_build_object('ok', true, 'existe', true, 'ja', true, 'id', uid, 'nome', p.full_name, 'email', em); end if;
  if p.role in ('admin', 'profissional')
     or exists (select 1 from public.salons s where s.owner_id = uid)
     or exists (select 1 from public.salon_members m where m.user_id = uid)
     or exists (select 1 from public.professionals f where f.user_id = uid) then
    return jsonb_build_object('ok', false, 'existe', true, 'de_salao', true, 'nome', p.full_name,
      'motivo', 'Esse e-mail já é de uma conta de salão (dona, equipe ou profissional). O usuário da Plataforma precisa de um e-mail só dele.');
  end if;
  if not coalesce(confirma, false) then
    return jsonb_build_object('ok', false, 'existe', true, 'confirmar', true, 'nome', p.full_name,
      'motivo', format('Esse e-mail já tem uma conta de cliente na MIMO%s. Dá para usar essa mesma conta na Plataforma: ela entra com a senha que já tem.',
        case when nullif(btrim(coalesce(p.full_name, '')), '') is null then '' else ', em nome de ' || p.full_name end));
  end if;
  update public.profiles set role = 'plataforma' where id = uid;
  return jsonb_build_object('ok', true, 'existe', true, 'ja', false, 'id', uid, 'nome', p.full_name, 'email', em);
end;
$$;
revoke execute on function public.plataforma_equipe_por(text, boolean) from public, anon;
grant execute on function public.plataforma_equipe_por(text, boolean) to authenticated;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('379_usuario_da_plataforma_sem_salao.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '379: plataforma_equipe_por(email, confirma) recusa conta de salão e pede confirmação para conta de cliente'; end $$;
