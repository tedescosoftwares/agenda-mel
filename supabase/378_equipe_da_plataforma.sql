-- 378: a equipe da Plataforma, com um login para cada pessoa (Plataforma › Configurações › Quem cuida da plataforma).
--
-- Até aqui a tela só promovia uma conta que já existisse, não mostrava quem tinha o acesso e, para tirar alguém, era
-- preciso ir ao SQL Editor. Na prática a equipe dividia uma conta só, e aí ninguém sabia quem abordou qual salão: o
-- nome gravado em cada ação era sempre o mesmo.
--
-- Agora: a lista de quem tem acesso, incluir pelo e-mail (a função de borda plataforma-cadastrar cria a conta quando
-- ela ainda não existe e manda o link de criar a senha) e tirar o acesso pela tela.

-- quem tem acesso
create or replace function public.plataforma_equipe()
returns jsonb
language sql
stable
security definer set search_path = public
as $$
  select case when not public.eh_plataforma() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', p.id, 'nome', p.full_name, 'email', u.email, 'eu', p.id = auth.uid(),
             -- via jsonb: o auth.users de teste não tem todas as colunas
             'ultimo_acesso', (to_jsonb(u) ->> 'last_sign_in_at')::timestamptz,
             'entrou', (to_jsonb(u) ->> 'last_sign_in_at') is not null)
           order by (p.id = auth.uid()) desc, p.full_name nulls last)
      from public.profiles p
      left join auth.users u on u.id = p.id
     where p.role = 'plataforma'), '[]'::jsonb) end
$$;
revoke execute on function public.plataforma_equipe() from public, anon;
grant execute on function public.plataforma_equipe() to authenticated;

-- incluir uma conta que já existe (a que não existe é criada antes pela função de borda)
create or replace function public.plataforma_equipe_por(email_ text)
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
  if p.id is null then return jsonb_build_object('ok', false, 'existe', true, 'motivo', 'Essa conta está sem perfil. Peça para ela entrar uma vez e tente de novo.'); end if;
  if p.role = 'plataforma' then return jsonb_build_object('ok', true, 'existe', true, 'ja', true, 'id', uid, 'nome', p.full_name, 'email', em); end if;
  update public.profiles set role = 'plataforma' where id = uid;
  return jsonb_build_object('ok', true, 'existe', true, 'ja', false, 'id', uid, 'nome', p.full_name, 'email', em, 'papel_antes', p.role);
end;
$$;
revoke execute on function public.plataforma_equipe_por(text) from public, anon;
grant execute on function public.plataforma_equipe_por(text) to authenticated;

-- tirar o acesso: a conta continua existindo e volta ao papel que o resto dos dados dela indica
create or replace function public.plataforma_equipe_tirar(pessoa uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  p public.profiles%rowtype;
  papel text;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if pessoa = auth.uid() then return jsonb_build_object('ok', false, 'motivo', 'Você não tira o seu próprio acesso. Peça para outra pessoa da equipe.'); end if;
  select * into p from public.profiles where id = pessoa;
  if p.id is null or p.role <> 'plataforma' then return jsonb_build_object('ok', false, 'motivo', 'Essa conta não está na equipe.'); end if;
  papel := case
    when exists (select 1 from public.salons s where s.owner_id = pessoa)
      or exists (select 1 from public.salon_members m where m.user_id = pessoa and m.papel in ('admin', 'recepcao')) then 'admin'
    when exists (select 1 from public.professionals f where f.user_id = pessoa) then 'profissional'
    else 'cliente' end;
  update public.profiles set role = papel where id = pessoa;
  return jsonb_build_object('ok', true, 'nome', p.full_name, 'papel', papel);
end;
$$;
revoke execute on function public.plataforma_equipe_tirar(uuid) from public, anon;
grant execute on function public.plataforma_equipe_tirar(uuid) to authenticated;

-- a conta foi criada agora pela função de borda: manda o link de criar a senha (e segura o e-mail de boas-vindas
-- de cliente, que não é o caso dela)
create or replace function public.plataforma_equipe_convite(pessoa uuid, link text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  p public.profiles%rowtype;
  em text;
  quem text;
  e record;
  enviado uuid;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select * into p from public.profiles where id = pessoa;
  if p.id is null or p.role <> 'plataforma' then return jsonb_build_object('ok', false, 'motivo', 'Essa conta não está na equipe.'); end if;
  select lower(u.email) into em from auth.users u where u.id = pessoa;
  select full_name into quem from public.profiles where id = auth.uid();
  update public.email_outbox set status = 'cancelado' where user_id = pessoa and kind = 'boas_vindas' and status in ('na_fila', 'aguarda_confirmacao');
  if coalesce(link, '') <> '' then
    select * into e from public.email_aviso(p.full_name, 'Seu acesso à Plataforma da MIMO',
      format('%s incluiu você na equipe que cuida da MIMO. Para entrar, crie a sua senha pelo botão abaixo. Depois é só entrar em mimo.com.vc/plataforma com este e-mail.',
        coalesce(nullif(split_part(coalesce(quem, ''), ' ', 1), ''), 'A equipe da MIMO')),
      'Criar minha senha', link);
    enviado := public.enfileirar_email(em, e.assunto, e.html, 'equipe_plataforma', e.texto, p.full_name, pessoa);
    begin perform public.chutar_agora(); exception when others then null; end;
  end if;
  return jsonb_build_object('ok', true, 'email', em, 'email_enviado', enviado is not null);
end;
$$;
revoke execute on function public.plataforma_equipe_convite(uuid, text) from public, anon;
grant execute on function public.plataforma_equipe_convite(uuid, text) to authenticated;

insert into public.migracoes_aplicadas (arquivo) values ('378_equipe_da_plataforma.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '378: plataforma_equipe, plataforma_equipe_por, plataforma_equipe_tirar, plataforma_equipe_convite'; end $$;
