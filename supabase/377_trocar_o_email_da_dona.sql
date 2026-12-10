-- 377: trocar o e-mail de acesso da dona pela ficha do salão (Plataforma › Salões › ficha › Dona).
--
-- Antes a ficha só tinha "Trocar a dona", que passa o salão para OUTRA conta e por isso exige um e-mail que já tenha
-- conta na MIMO. Quem digitava ali um e-mail novo (a dona errou uma letra no cadastro, ou mudou de e-mail) recebia
-- "não existe conta com o e-mail" e nada mudava.
--
-- Agora há uma troca própria: a mesma conta, com outro e-mail. A troca no login é feita pela função de borda
-- plataforma-cadastrar (acao 'trocar_email'), que é quem tem a chave de administração. As duas funções daqui fazem
-- a conferência antes e a arrumação depois (e-mail do negócio, fila de e-mails e o e-mail de confirmação).

-- antes da troca: pode?
create or replace function public.plataforma_dona_email_conferir(salao uuid, email_ text)
returns jsonb
language plpgsql
stable
security definer set search_path = public
as $$
declare
  s public.salons%rowtype;
  em text := lower(btrim(coalesce(email_, '')));
  atual text;
  u jsonb;
  papel text;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select * into s from public.salons where id = salao;
  if s.id is null then return jsonb_build_object('ok', false, 'motivo', 'Salão não encontrado.'); end if;
  if s.owner_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'Esse salão ainda não tem dona. Passe o salão para uma conta que já existe em "Passar para outra conta".');
  end if;
  if em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then return jsonb_build_object('ok', false, 'motivo', 'Confere o e-mail: parece incompleto.'); end if;
  if em like '%@whatsapp.mimo.com.vc' then return jsonb_build_object('ok', false, 'motivo', 'Esse endereço é só de entrada pelo WhatsApp. Use um e-mail de verdade.'); end if;
  select p.role into papel from public.profiles p where p.id = s.owner_id;
  if papel = 'plataforma' then
    return jsonb_build_object('ok', false, 'motivo', 'A dona deste salão é uma conta da equipe da MIMO. O e-mail dela não se troca por aqui.');
  end if;
  -- via jsonb: o auth.users de teste não tem todas as colunas
  select to_jsonb(x) into u from auth.users x where x.id = s.owner_id;
  atual := lower(u ->> 'email');
  if exists (select 1 from auth.users x where lower(x.email) = em and x.id <> s.owner_id) then
    return jsonb_build_object('ok', false, 'motivo', 'Já existe outra conta na MIMO com esse e-mail. Se o salão é dela, use "Passar para outra conta".');
  end if;
  return jsonb_build_object('ok', true, 'dona', s.owner_id, 'atual', atual, 'novo', em, 'igual', atual is not distinct from em,
    -- quem foi cadastrada pela Plataforma e nunca entrou ainda não tem senha que conheça: o link é o de criar a senha
    'criar_senha', coalesce((u -> 'raw_user_meta_data' ->> 'pela_plataforma')::boolean, false) and (u ->> 'last_sign_in_at') is null,
    'outros_saloes', (select count(*) from public.salons o where o.owner_id = s.owner_id and o.id <> s.id));
end;
$$;
revoke execute on function public.plataforma_dona_email_conferir(uuid, text) from public, anon;
grant execute on function public.plataforma_dona_email_conferir(uuid, text) to authenticated;

-- depois da troca no login: arruma o resto e manda o e-mail de confirmação para o endereço novo
create or replace function public.plataforma_dona_email_trocado(salao uuid, antigo text, link text, criar_senha boolean default false)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  s public.salons%rowtype;
  p public.profiles%rowtype;
  novo text;
  velho text := lower(btrim(coalesce(antigo, '')));
  e record;
  enviado uuid;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  select * into s from public.salons where id = salao;
  if s.id is null or s.owner_id is null then return jsonb_build_object('ok', false, 'motivo', 'Salão sem dona.'); end if;
  select lower(x.email) into novo from auth.users x where x.id = s.owner_id;
  select * into p from public.profiles where id = s.owner_id;

  if velho <> '' and velho is distinct from novo then
    -- o e-mail do negócio que era igual ao de acesso acompanha (é para ele que vão os avisos do salão)
    update public.salons set email = novo where owner_id = s.owner_id and lower(email) = velho;
    -- o que estava na fila para o endereço antigo segue para o novo
    update public.email_outbox set para = novo
     where user_id = s.owner_id and lower(para) = velho and status in ('na_fila', 'aguarda_confirmacao');
    -- o endereço novo ainda não foi provado por ninguém
    update public.salons set cadastro_plataforma = cadastro_plataforma || jsonb_build_object('email_conferido', false)
     where owner_id = s.owner_id and cadastro_plataforma is not null;
  end if;

  if coalesce(link, '') <> '' then
    select * into e from public.email_aviso(
      coalesce(p.full_name, s.responsavel_nome),
      'Confirme o seu e-mail na MIMO',
      format('Este passou a ser o e-mail de acesso da agenda do %s na MIMO. %s Se você não conhece este salão, é só ignorar: sem abrir o botão, ninguém entra na conta por este e-mail.',
        s.name,
        case when criar_senha then 'Para confirmar, toque no botão abaixo e crie a sua senha.' else 'Para confirmar, toque no botão abaixo: você já entra na sua agenda, com a mesma senha de antes.' end),
      case when criar_senha then 'Confirmar e criar a senha' else 'Confirmar meu e-mail' end,
      link);
    enviado := public.enfileirar_email(novo, e.assunto, e.html, 'troca_email', e.texto, coalesce(p.full_name, s.responsavel_nome), s.owner_id);
    begin perform public.chutar_agora(); exception when others then null; end;
  end if;
  return jsonb_build_object('ok', true, 'email', novo, 'email_enviado', enviado is not null);
end;
$$;
revoke execute on function public.plataforma_dona_email_trocado(uuid, text, text, boolean) from public, anon;
grant execute on function public.plataforma_dona_email_trocado(uuid, text, text, boolean) to authenticated;

insert into public.migracoes_aplicadas (arquivo) values ('377_trocar_o_email_da_dona.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '377: plataforma_dona_email_conferir, plataforma_dona_email_trocado'; end $$;
