-- 286 · O cadastro completo feito pela Plataforma, a pedido da cliente (4.61)
--
-- Quem vende pelo WhatsApp passa a cadastrar o salão no lugar da cliente: os mesmos dados que ela preencheria
-- (documento, responsável, endereço, contatos), depois os serviços, a equipe, os horários e as fotos, e por fim
-- "entrega" a agenda: ela recebe o link de criar a senha. Três peças no banco:
--
--   1. a MONTAGEM: uma licença com prazo (12 h) para a conta da Plataforma agir como administradora de UM salão.
--      É por ela que as telas do painel (serviços, equipe, horários, página) funcionam dentro da Plataforma, sem
--      a Plataforma virar membro do salão nem aparecer na equipe. Fica registrado quem abriu e quando.
--   2. o CÓDIGO do e-mail: a cliente recebe um código de 6 dígitos, dita pelo WhatsApp e a Plataforma confere.
--      Dá para pular: aí o e-mail só fica provado quando ela abrir o link de criar a senha.
--   3. o registro do cadastro (quem fez, se o e-mail foi conferido) e a ENTREGA (conclui o cadastro e liga o
--      teste grátis, que só começa a contar com serviços e equipe prontos, como no cadastro comum).

-- ---------------------------------------------------------------------------
-- 1. a montagem
-- ---------------------------------------------------------------------------
create table if not exists public.plataforma_montagens (
  user_id uuid not null references auth.users (id) on delete cascade,
  salon_id uuid not null references public.salons (id) on delete cascade,
  aberta_em timestamptz not null default now(),
  ate timestamptz not null,
  primary key (user_id, salon_id)
);
alter table public.plataforma_montagens enable row level security;
revoke all on public.plataforma_montagens from anon, authenticated;

create or replace function public.plataforma_montar(salao uuid, ligar boolean default true)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if not exists (select 1 from public.salons where id = salao) then raise exception 'Salão não encontrado.'; end if;
  if ligar then
    insert into public.plataforma_montagens (user_id, salon_id, ate) values (auth.uid(), salao, now() + interval '12 hours')
    on conflict (user_id, salon_id) do update set ate = excluded.ate;
  else
    delete from public.plataforma_montagens where user_id = auth.uid() and salon_id = salao;
  end if;
  return jsonb_build_object('ok', true, 'montando', ligar);
end;
$$;
revoke execute on function public.plataforma_montar(uuid, boolean) from public, anon;
grant execute on function public.plataforma_montar(uuid, boolean) to authenticated;

-- os salões em que a conta manda: os dela (279) e os que a Plataforma está montando agora
create or replace function public.meus_saloes()
returns setof uuid
language sql
stable
security definer set search_path = public
as $$
  select salon_id from public.salon_members
  where user_id = auth.uid() and papel in ('admin', 'recepcao')
  union
  select id from public.salons where owner_id = auth.uid()
  union
  select m.salon_id from public.plataforma_montagens m
  where m.user_id = auth.uid() and m.ate > now() and public.eh_plataforma();
$$;
grant execute on function public.meus_saloes() to authenticated;

create or replace function public.papel_no_salao(salao uuid)
returns text
language sql
stable
security definer set search_path = public
as $$
  select case
    when exists (select 1 from public.salons s where s.id = salao and s.owner_id = auth.uid()) then 'dona'
    when exists (select 1 from public.plataforma_montagens m where m.salon_id = salao and m.user_id = auth.uid() and m.ate > now()) and public.eh_plataforma() then 'admin'
    else (select m.papel from public.salon_members m where m.salon_id = salao and m.user_id = auth.uid() and m.papel in ('admin', 'recepcao') limit 1)
  end;
$$;
revoke execute on function public.papel_no_salao(uuid) from public, anon;
grant execute on function public.papel_no_salao(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. o código do e-mail
-- ---------------------------------------------------------------------------
create table if not exists public.plataforma_email_codigos (
  email text primary key,
  codigo_hash text not null,
  expira_em timestamptz not null,
  tentativas integer not null default 0,
  enviado_em timestamptz not null default now(),
  conferido_em timestamptz,
  por uuid
);
alter table public.plataforma_email_codigos enable row level security;
revoke all on public.plataforma_email_codigos from anon, authenticated;

-- manda o código para o e-mail da cliente. O código não volta na resposta: só quem lê o e-mail sabe.
create or replace function public.plataforma_codigo_enviar(email_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  em text := lower(btrim(coalesce(email_, '')));
  cod text := lpad((floor(random() * 1000000))::int::text, 6, '0');
  ant public.plataforma_email_codigos%rowtype;
  e record;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('ok', false, 'motivo', 'Confere o e-mail.'); end if;
  if exists (select 1 from auth.users u where lower(u.email) = em) then
    return jsonb_build_object('ok', false, 'motivo', 'Já existe uma conta na MIMO com esse e-mail.');
  end if;
  select * into ant from public.plataforma_email_codigos where email = em;
  if ant.email is not null and ant.enviado_em > now() - interval '50 seconds' then
    return jsonb_build_object('ok', false, 'motivo', 'Acabei de mandar um código. Espere um minuto antes de pedir outro.');
  end if;
  insert into public.plataforma_email_codigos (email, codigo_hash, expira_em, tentativas, enviado_em, conferido_em, por)
  values (em, md5(cod || ':' || em), now() + interval '30 minutes', 0, now(), null, auth.uid())
  on conflict (email) do update set codigo_hash = excluded.codigo_hash, expira_em = excluded.expira_em, tentativas = 0,
    enviado_em = now(), conferido_em = null, por = excluded.por;
  select * into e from public.email_aviso(null, 'Seu código de confirmação da MIMO: ' || cod,
    format('Use o código %s para confirmar este e-mail no cadastro do seu salão na MIMO. Ele vale por 30 minutos. Se você não pediu esse cadastro, é só ignorar esta mensagem.', cod),
    'Conhecer a MIMO', 'https://mimo.com.vc');
  perform public.enfileirar_email(em, e.assunto, e.html, 'ativacao', e.texto, null, null);
  begin perform public.chutar_agora(); exception when others then null; end;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.plataforma_codigo_enviar(text) from public, anon;
grant execute on function public.plataforma_codigo_enviar(text) to authenticated;

create or replace function public.plataforma_codigo_conferir(email_ text, codigo_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  em text := lower(btrim(coalesce(email_, '')));
  cod text := regexp_replace(coalesce(codigo_, ''), '\D', '', 'g');
  c public.plataforma_email_codigos%rowtype;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select * into c from public.plataforma_email_codigos where email = em;
  if c.email is null then return jsonb_build_object('ok', false, 'motivo', 'Mande o código para esse e-mail primeiro.'); end if;
  if c.conferido_em is not null then return jsonb_build_object('ok', true); end if;
  if c.expira_em < now() then return jsonb_build_object('ok', false, 'motivo', 'Esse código venceu. Mande outro.'); end if;
  if c.tentativas >= 6 then return jsonb_build_object('ok', false, 'motivo', 'Muitas tentativas. Mande um código novo.'); end if;
  if c.codigo_hash <> md5(cod || ':' || em) then
    update public.plataforma_email_codigos set tentativas = tentativas + 1 where email = em;
    return jsonb_build_object('ok', false, 'motivo', 'O código não confere. Peça para ela ler de novo.');
  end if;
  update public.plataforma_email_codigos set conferido_em = now() where email = em;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.plataforma_codigo_conferir(text, text) from public, anon;
grant execute on function public.plataforma_codigo_conferir(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. o registro do cadastro e a entrega
-- ---------------------------------------------------------------------------
alter table public.salons add column if not exists cadastro_plataforma jsonb;

-- antes de criar a conta: o e-mail e o WhatsApp estão livres?
create or replace function public.plataforma_cadastro_conferir(email_ text, fone_ text)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare em text := lower(btrim(coalesce(email_, ''))); chave text := public.telefone_chave(fone_);
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if em <> '' and exists (select 1 from auth.users u where lower(u.email) = em) then
    return jsonb_build_object('ok', false, 'campo', 'email', 'motivo', 'Já existe uma conta na MIMO com esse e-mail. Se for a mesma pessoa, use "Trocar a dona" na ficha de um salão criado sem dona.');
  end if;
  if chave is null then return jsonb_build_object('ok', false, 'campo', 'whatsapp', 'motivo', 'Confere o WhatsApp da responsável.'); end if;
  if exists (select 1 from public.profiles p where p.phone_chave = chave) then
    return jsonb_build_object('ok', false, 'campo', 'whatsapp', 'motivo', 'Esse WhatsApp já é de uma conta na MIMO.');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.plataforma_cadastro_conferir(text, text) from public, anon;
grant execute on function public.plataforma_cadastro_conferir(text, text) to authenticated;

-- depois que a conta nasceu (o gatilho de sempre abre o negócio e grava os dados): acha o salão, registra quem
-- cadastrou, cancela o e-mail de boas-vindas da cliente e já abre a montagem
create or replace function public.plataforma_cadastro_registrar(dona uuid, dados jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  s public.salons%rowtype;
  em text;
  conferido boolean;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select * into s from public.salons where owner_id = dona order by created_at desc limit 1;
  if s.id is null then return jsonb_build_object('ok', false, 'motivo', 'A conta foi criada, mas o salão não abriu. Veja em Pessoas e tente de novo.'); end if;
  select lower(u.email) into em from auth.users u where u.id = dona;
  conferido := exists (select 1 from public.plataforma_email_codigos c where c.email = em and c.conferido_em is not null);
  if jsonb_typeof(dados) = 'object' and dados <> '{}'::jsonb then perform public.onboarding_salvar_interno(s.id, dados, 3); end if;
  update public.salons set cadastro_plataforma = jsonb_build_object('por', auth.uid(), 'em', now(), 'email_conferido', conferido, 'entregue_em', null) where id = s.id;
  update public.email_outbox set status = 'cancelado' where user_id = dona and kind = 'boas_vindas' and status in ('na_fila', 'aguarda_confirmacao');
  delete from public.plataforma_email_codigos where email = em;
  perform public.plataforma_montar(s.id, true);
  return jsonb_build_object('ok', true, 'salao_id', s.id, 'nome', coalesce(nullif(btrim(dados ->> 'name'), ''), s.name), 'email_conferido', conferido);
end;
$$;
revoke execute on function public.plataforma_cadastro_registrar(uuid, jsonb) from public, anon;
grant execute on function public.plataforma_cadastro_registrar(uuid, jsonb) to authenticated;

-- a entrega: o cadastro conta como concluído e o teste grátis fica armado (começa com serviços e equipe prontos)
create or replace function public.plataforma_cadastro_entregar(salao uuid)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  s public.salons%rowtype;
  acesso jsonb;
  em text;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select * into s from public.salons where id = salao;
  if s.id is null then return jsonb_build_object('ok', false, 'motivo', 'Salão não encontrado.'); end if;
  if s.owner_id is null then return jsonb_build_object('ok', false, 'motivo', 'Esse salão não tem dona. Defina a dona antes de entregar.'); end if;
  select u.email into em from auth.users u where u.id = s.owner_id;
  update public.salons
     set onboarding_concluido_em = coalesce(onboarding_concluido_em, now()), onboarding_passo = greatest(coalesce(onboarding_passo, 0), 7),
         cadastro_plataforma = coalesce(cadastro_plataforma, '{}'::jsonb) || jsonb_build_object('entregue_em', now(), 'entregue_por', auth.uid())
   where id = s.id;
  if s.ativado_em is null then
    begin
      if s.tipo = 'salao' then perform public.ativacao_inicial_preparar(s.id); end if;
      acesso := public.ativacao_inicial_teste(s.id);
    exception when others then
      acesso := jsonb_build_object('erro', sqlerrm);
    end;
  else
    acesso := public.acesso_do_salao(s.id);
  end if;
  return jsonb_build_object('ok', true, 'salao_id', s.id, 'nome', s.name, 'email', em, 'acesso', acesso,
    'servicos', (select count(*) from public.services v where v.salon_id = s.id),
    'profissionais', (select count(*) from public.professionals p where p.salon_id = s.id and p.situacao <> 'inativa'));
end;
$$;
revoke execute on function public.plataforma_cadastro_entregar(uuid) from public, anon;
grant execute on function public.plataforma_cadastro_entregar(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 4. as fotos: na montagem a Plataforma também envia foto de serviço e de profissional
--    (o balde 'saloes' já aceitava a Plataforma desde a 085)
-- ---------------------------------------------------------------------------
drop policy if exists "plataforma envia fotos na montagem" on storage.objects;
create policy "plataforma envia fotos na montagem" on storage.objects for insert to authenticated
  with check (bucket_id in ('service-images', 'professional-photos') and public.eh_plataforma());
drop policy if exists "plataforma troca fotos na montagem" on storage.objects;
create policy "plataforma troca fotos na montagem" on storage.objects for update to authenticated
  using (bucket_id in ('service-images', 'professional-photos') and public.eh_plataforma());
drop policy if exists "plataforma tira fotos na montagem" on storage.objects;
create policy "plataforma tira fotos na montagem" on storage.objects for delete to authenticated
  using (bucket_id in ('service-images', 'professional-photos') and public.eh_plataforma());

notify pgrst, 'reload schema';
do $$ begin raise notice '286: plataforma_montar, meus_saloes, papel_no_salao, plataforma_codigo_enviar/conferir, plataforma_cadastro_conferir/registrar/entregar'; end $$;
