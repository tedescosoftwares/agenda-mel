-- 296 · Números de teste: podem repetir (4.83)
--
-- O WhatsApp é único no cadastro inteiro (067). Para testar, a equipe da MIMO tem poucos números próprios, que já
-- são donos de salão ou profissionais, e todo teste de cliente nova batia em "esse WhatsApp já tem conta".
-- Os números listados em telefones_que_repetem (cadastrados na Plataforma, não no código) ficam fora da regra:
-- podem ter quantas contas forem precisas. Para todo o resto do mundo nada muda.
-- (A tabela telefones_de_teste já existe desde a 070 e é outra coisa: para onde vai o "Testar no meu WhatsApp".)
--
--   telefones_que_repetem     a lista (a chave normalizada do número)
--   profiles.de_teste        marcado sozinho, por gatilho, em toda conta com um desses números
--   o índice de unicidade    passa a valer só para quem não é de teste
--   quem acha a conta pelo número   com várias contas num número de teste: a senha entra na mais antiga (a de
--                            verdade: dona ou profissional); o cadastro de cliente pelo site sempre cria uma nova.

create table if not exists public.telefones_que_repetem (
  chave text primary key,
  telefone text not null,
  rotulo text,
  criado_em timestamptz not null default now()
);
alter table public.telefones_que_repetem enable row level security;
revoke all on public.telefones_que_repetem from anon, authenticated;

create or replace function public.telefone_e_de_teste(tel text)
returns boolean
language sql
stable
security definer set search_path = public
as $$ select exists (select 1 from public.telefones_que_repetem t where t.chave = public.telefone_chave(tel)); $$;
revoke execute on function public.telefone_e_de_teste(text) from public, anon;
grant execute on function public.telefone_e_de_teste(text) to authenticated;

alter table public.profiles add column if not exists de_teste boolean not null default false;

create or replace function public.tg_perfil_de_teste()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  new.de_teste := public.telefone_e_de_teste(new.phone);
  return new;
end;
$$;
drop trigger if exists aa_perfil_de_teste on public.profiles;
create trigger aa_perfil_de_teste before insert or update of phone on public.profiles
  for each row execute function public.tg_perfil_de_teste();

-- a unicidade continua para todo mundo, menos para as contas de número de teste
drop index if exists public.profiles_phone_chave_unico;
create unique index profiles_phone_chave_unico on public.profiles (phone_chave) where phone_chave is not null and not de_teste;

-- a Plataforma cuida da lista
create or replace function public.telefones_de_teste_listar()
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('chave', t.chave, 'telefone', t.telefone, 'rotulo', t.rotulo,
      'contas', (select count(*) from public.profiles p where p.phone_chave = t.chave)) order by t.criado_em) from public.telefones_que_repetem t), '[]'::jsonb);
end;
$$;
revoke execute on function public.telefones_de_teste_listar() from public, anon;
grant execute on function public.telefones_de_teste_listar() to authenticated;

create or replace function public.telefone_de_teste_salvar(telefone_ text, rotulo_ text default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare ch text := public.telefone_chave(telefone_);
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if ch is null then return jsonb_build_object('ok', false, 'motivo', 'Confere o número: DDD e 9 dígitos.'); end if;
  if (select count(*) from public.telefones_que_repetem) >= 10 and not exists (select 1 from public.telefones_que_repetem where chave = ch) then
    return jsonb_build_object('ok', false, 'motivo', 'São no máximo 10 números de teste.');
  end if;
  insert into public.telefones_que_repetem (chave, telefone, rotulo) values (ch, regexp_replace(telefone_, '\D', '', 'g'), nullif(btrim(rotulo_), ''))
  on conflict (chave) do update set rotulo = excluded.rotulo;
  update public.profiles set de_teste = true where phone_chave = ch and not de_teste;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.telefone_de_teste_salvar(text, text) from public, anon;
grant execute on function public.telefone_de_teste_salvar(text, text) to authenticated;

-- tirar da lista só com uma conta (ou nenhuma) no número: senão a regra de unicidade voltaria quebrada
create or replace function public.telefone_de_teste_apagar(chave_ text)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare n integer;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select count(*) into n from public.profiles where phone_chave = chave_;
  if n > 1 then return jsonb_build_object('ok', false, 'motivo', format('Esse número tem %s contas. Apague as contas de teste em Pessoas até sobrar uma, e aí tire o número da lista.', n)); end if;
  delete from public.telefones_que_repetem where chave = chave_;
  update public.profiles set de_teste = false where phone_chave = chave_;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.telefone_de_teste_apagar(text) from public, anon;
grant execute on function public.telefone_de_teste_apagar(text) to authenticated;

-- ---------------------------------------------------------------------------
-- quem pergunta "esse número está livre?" passa a responder sim para número de teste
-- ---------------------------------------------------------------------------
create or replace function public.telefone_disponivel(fone text)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  chave text := public.telefone_chave(fone);
  dono record;
  mascarado text;
begin
  if chave is null then
    return jsonb_build_object('disponivel', false, 'motivo', 'Confere o WhatsApp: DDD + 9 dígitos.');
  end if;
  if public.telefone_e_de_teste(fone) then return jsonb_build_object('disponivel', true); end if;
  select p.id, u.email into dono
    from public.profiles p join auth.users u on u.id = p.id
   where p.phone_chave = chave limit 1;
  if not found then return jsonb_build_object('disponivel', true); end if;
  mascarado := left(dono.email, 1) || repeat('*', greatest(2, position('@' in dono.email) - 2)) || substr(dono.email, position('@' in dono.email));
  return jsonb_build_object('disponivel', false, 'motivo', 'Esse WhatsApp já tem conta.', 'email', mascarado);
end;
$$;
revoke execute on function public.telefone_disponivel(text) from public;
grant execute on function public.telefone_disponivel(text) to anon, authenticated;

create or replace function public.equipe_conferir_contato(salao uuid, fone text, email text, prof uuid default null)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  chave text := public.telefone_chave(fone);
  em text := lower(btrim(coalesce(email, '')));
  do_fone uuid; do_email uuid; conta uuid; dela uuid;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Sem permissão.'; end if;
  if prof is not null then select user_id into dela from public.professionals where id = prof and salon_id = salao; end if;
  -- número de teste (296) não prende ninguém: vale só o e-mail
  if chave is not null and not public.telefone_e_de_teste(fone) then select p.id into do_fone from public.profiles p where p.phone_chave = chave limit 1; end if;
  if em <> '' then select u.id into do_email from auth.users u where lower(u.email) = em limit 1; end if;
  if dela is not null and coalesce(do_fone, dela) = dela and coalesce(do_email, dela) = dela then return jsonb_build_object('caso', 'livre'); end if;
  if do_fone is not null and em <> '' and do_email is distinct from do_fone then return jsonb_build_object('caso', 'fone_de_outra'); end if;
  conta := coalesce(do_fone, do_email);
  if conta is null then return jsonb_build_object('caso', 'livre'); end if;
  if exists (select 1 from public.profiles p where p.id = conta and p.role in ('admin', 'plataforma'))
     or exists (select 1 from public.salons s where s.owner_id = conta) then
    return jsonb_build_object('caso', 'dona');
  end if;
  if exists (select 1 from public.professionals x where x.user_id = conta and x.id is distinct from prof) then
    return jsonb_build_object('caso', 'outro_salao');
  end if;
  return jsonb_build_object('caso', 'tem_conta');
end;
$$;
revoke execute on function public.equipe_conferir_contato(uuid, text, text, uuid) from public, anon;
grant execute on function public.equipe_conferir_contato(uuid, text, text, uuid) to authenticated;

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
  if not public.telefone_e_de_teste(fone_) and exists (select 1 from public.profiles p where p.phone_chave = chave) then
    return jsonb_build_object('ok', false, 'campo', 'whatsapp', 'motivo', 'Esse WhatsApp já é de uma conta na MIMO.');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.plataforma_cadastro_conferir(text, text) from public, anon;
grant execute on function public.plataforma_cadastro_conferir(text, text) to authenticated;

create or replace function public.completar_perfil(nome_ text default null, fone_ text default null, nascimento_ date default null, aceites_ jsonb default null)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  eu uuid := auth.uid();
  p public.profiles%rowtype;
  fone text := nullif(btrim(coalesce(fone_, '')), '');
  nome text := nullif(btrim(coalesce(nome_, '')), '');
  e164 text;
  chave text;
  foto text;
  encaixes integer := 0;
  agendas integer := 0;
begin
  if eu is null then
    return jsonb_build_object('ok', false, 'motivo', 'Entre na conta primeiro.');
  end if;
  select * into p from public.profiles where id = eu;
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'Perfil não encontrado.');
  end if;
  if p.role <> 'cliente' then
    return jsonb_build_object('ok', false, 'motivo', 'Essa conta não é de cliente.');
  end if;

  -- o WhatsApp: DDD + 9 dígitos, e um número por conta (067)
  e164 := public.telefone_e164(fone);
  chave := public.telefone_chave(fone);
  if fone is null or e164 is null or length(e164) < 12 then
    return jsonb_build_object('ok', false, 'motivo', 'Confere o WhatsApp: DDD + 9 dígitos.');
  end if;
  if p.phone is not null and public.telefone_chave(p.phone) is distinct from chave then
    return jsonb_build_object('ok', false, 'motivo', 'Esse perfil já tem WhatsApp. Para trocar, use o perfil.', 'ja_tinha', true);
  end if;
  if not public.telefone_e_de_teste(fone) and exists (select 1 from public.profiles x where x.phone_chave = chave and x.id <> eu) then
    return jsonb_build_object('ok', false, 'em_uso', true,
      'motivo', 'Esse WhatsApp já está em uso e não dá pra cadastrar de novo. Se a conta é sua, entre por ela.');
  end if;

  -- a foto do Google, quando o perfil não tem nenhuma
  if p.avatar_url is null then
    select nullif(btrim(coalesce(u.raw_user_meta_data ->> 'avatar_url', u.raw_user_meta_data ->> 'picture', '')), '')
      into foto from auth.users u where u.id = eu;
    if foto is not null and foto !~* '^https?://' then foto := null; end if;
  end if;

  update public.profiles
     set full_name = coalesce(nome, full_name),
         phone = coalesce(phone, fone),
         nascimento = coalesce(nascimento_, nascimento),
         avatar_url = coalesce(avatar_url, foto)
   where id = eu;

  -- os aceites do cadastro (120): a versão de cada documento, como no cadastro por e-mail
  if jsonb_typeof(aceites_) = 'object' then
    begin
      perform public.aceitar_documentos_interno(eu, aceites_, 'cadastro');
    exception when others then
      raise notice 'aceites de % não gravados: %', eu, sqlerrm;
    end;
  end if;

  -- (b) já foi encaixada pelo telefone: os horários passam a ser dela, e o salão que a encaixou vira vínculo
  begin
    update public.appointments a
       set client_id = eu
     where a.client_id is null
       and public.telefone_e164(a.guest_phone) = e164;
    get diagnostics encaixes = row_count;

    perform public.vincular_interno(eu, a.salon_id, a.professional_id, 'encaixe')
      from (select distinct on (salon_id) salon_id, professional_id
              from public.appointments
             where client_id = eu
             order by salon_id, date) a;
  exception when others then
    raise notice 'encaixes de % não amarrados: %', e164, sqlerrm;
  end;

  select count(*) into agendas from public.vinculos v where v.client_id = eu and v.saiu_em is null;
  return jsonb_build_object('ok', true, 'phone', fone, 'encaixes', encaixes, 'agendas', agendas);
end;
$$;

revoke execute on function public.completar_perfil(text, text, date, jsonb) from public, anon;
grant execute on function public.completar_perfil(text, text, date, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- quem acha "a conta desse número": com várias (número de teste), a mais antiga, que é a de verdade
-- ---------------------------------------------------------------------------
create or replace function public.conta_para_entrar(tel text)
returns uuid
language sql
stable
security definer set search_path = public
as $$
  select case
    when count(*) = 1 then (array_agg(p.id))[1]
    when count(*) > 1 and public.telefone_e_de_teste(tel) then (array_agg(p.id order by p.created_at))[1]
  end
  from public.profiles p
  where public.telefone_chave(p.phone) = public.telefone_chave(tel) and p.phone_verificado_em is not null;
$$;

-- a conta de CLIENTE mais nova de um número de teste (o "já tenho conta" do site, para quem está testando)
create or replace function public.conta_de_teste_cliente(tel text)
returns uuid
language sql
stable
security definer set search_path = public
as $$
  select p.id from public.profiles p
   where public.telefone_e_de_teste(tel) and p.phone_chave = public.telefone_chave(tel) and p.role = 'cliente'
   order by p.created_at desc limit 1;
$$;
revoke execute on function public.conta_de_teste_cliente(text) from public, anon, authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '296: telefones_de_teste, profiles.de_teste, unicidade só fora dos números de teste'; end $$;
