-- 428: profissional na agenda sem acesso ao app ("só eu cuido da agenda")
--
-- Muito salão tem funcionária que nunca vai abrir o app: quem cuida da agenda é a dona. O cadastro exigia
-- WhatsApp e e-mail mesmo assim, e a profissional ficava para sempre como "falta ativar".
-- professionals.sem_app marca essa escolha do salão. Com ela, equipe_salvar_profissional aceita o cadastro
-- sem WhatsApp e sem e-mail e não gera o link de acesso. Os pedidos de horário dela já iam para a casa
-- (pedir_aceite, 270: profissional sem conta). Quem já tem conta continua usando o app: a marca não vale para ela.

alter table public.professionals add column if not exists sem_app boolean not null default false;

CREATE OR REPLACE FUNCTION public.professionals_token()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  -- 428: quem fica sem app não ganha link de acesso
  if new.situacao = 'configurada' and new.user_id is null and not coalesce(new.sem_app, false) then perform public.token_da_profissional(new.id); end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.equipe_salvar_profissional(salao uuid, dados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare p public.professionals%rowtype; pid uuid; base text; sl text; i integer := 0; h jsonb; nome text; fone text; e164 text; dup uuid; herda boolean; novo_slug text; sem boolean;
begin
  if not public.is_admin_do_salao(salao) then raise exception 'Só a dona do salão monta a equipe.'; end if;
  nome := nullif(btrim(dados ->> 'name'), '');
  if nome is null then raise exception 'Diga o nome da profissional.'; end if;
  fone := nullif(btrim(dados ->> 'phone'), '');
  -- 428: "só eu cuido da agenda". A profissional fica na agenda sem acesso ao app, e aí não precisa de WhatsApp nem
  -- de e-mail. Quem não manda a chave (telas antigas) mantém o que estava; quem já tem conta usa o app e pronto.
  sem := case when dados ? 'sem_app' then coalesce((dados ->> 'sem_app')::boolean, false)
              else coalesce((select x.sem_app from public.professionals x where x.id = nullif(dados ->> 'id', '')::uuid and x.salon_id = salao), false) end;
  if sem and exists (select 1 from public.professionals x where x.id = nullif(dados ->> 'id', '')::uuid and x.user_id is not null) then sem := false; end if;
  if fone is null and not sem then raise exception 'Diga o WhatsApp: é por ele que ela ativa o acesso.'; end if;
  e164 := public.telefone_e164(fone);
  if fone is not null and e164 is null then raise exception 'Confere o WhatsApp.'; end if;
  if nullif(dados ->> 'vinculo', '') is not null and dados ->> 'vinculo' not in ('parceira', 'funcionaria', 'autonoma', 'aluga', 'temporaria') then raise exception 'Vínculo desconhecido.'; end if;
  pid := nullif(dados ->> 'id', '')::uuid;
  if pid is not null then
    select * into p from public.professionals where id = pid and salon_id = salao;
    if p.id is null then raise exception 'Profissional não encontrada.'; end if;
  end if;
  select x.id into dup from public.professionals x
  where x.salon_id = salao and x.id is distinct from pid and x.situacao <> 'inativa' and public.telefone_e164(x.phone) = e164 limit 1;
  if dup is not null then raise exception 'Já existe alguém na equipe com esse WhatsApp.'; end if;

  if pid is null then
    base := coalesce(nullif(public.slug_de(nome), ''), 'profissional'); sl := base;
    while exists (select 1 from public.professionals where slug = sl) loop i := i + 1; sl := base || '-' || i; end loop;
    insert into public.professionals (salon_id, name, slug, phone, email, especialidade, photo_url, bio, vinculo, usa_horario_salao, cota_pct, cota_excecoes, permissoes, sem_app, situacao)
    values (salao, nome, sl, fone,
            nullif(lower(btrim(dados ->> 'email')), ''), nullif(btrim(dados ->> 'especialidade'), ''), nullif(dados ->> 'photo_url', ''), nullif(btrim(dados ->> 'bio'), ''),
            nullif(dados ->> 'vinculo', ''), coalesce((dados ->> 'usa_horario_salao')::boolean, true),
            nullif(dados ->> 'cota_pct', '')::numeric, coalesce(dados -> 'cota_excecoes', '[]'::jsonb), coalesce(dados -> 'permissoes', '{}'::jsonb), sem,
            case when dados ->> 'situacao' = 'rascunho' then 'rascunho' else 'configurada' end)
    returning * into p;
  else
    -- o link dela (/p/slug) só muda se a dona pedir e estiver livre
    novo_slug := nullif(public.slug_de(coalesce(dados ->> 'slug', '')), '');
    if novo_slug is not null and novo_slug <> p.slug and exists (select 1 from public.professionals x where x.slug = novo_slug) then raise exception 'Já existe uma profissional com esse link. Escolha outro.'; end if;
    update public.professionals set
      name = nome, phone = coalesce(fone, phone), sem_app = sem,
      slug = coalesce(novo_slug, slug),
      bio = case when dados ? 'bio' then nullif(btrim(dados ->> 'bio'), '') else bio end,
      email = case when dados ? 'email' then nullif(lower(btrim(dados ->> 'email')), '') else email end,
      especialidade = case when dados ? 'especialidade' then nullif(btrim(dados ->> 'especialidade'), '') else especialidade end,
      photo_url = case when dados ? 'photo_url' then nullif(dados ->> 'photo_url', '') else photo_url end,
      vinculo = case when dados ? 'vinculo' then nullif(dados ->> 'vinculo', '') else vinculo end,
      usa_horario_salao = coalesce((dados ->> 'usa_horario_salao')::boolean, usa_horario_salao),
      cota_pct = case when dados ? 'cota_pct' then nullif(dados ->> 'cota_pct', '')::numeric else cota_pct end,
      cota_excecoes = case when dados ? 'cota_excecoes' then coalesce(dados -> 'cota_excecoes', '[]'::jsonb) else cota_excecoes end,
      permissoes = case when dados ? 'permissoes' then coalesce(dados -> 'permissoes', permissoes) else permissoes end,
      -- o rascunho vira configurada ao ser salvo pela dona
      situacao = case when situacao = 'rascunho' and coalesce(dados ->> 'situacao', 'configurada') <> 'rascunho' then 'configurada' else situacao end
    where id = p.id returning * into p;
  end if;

  -- 428: virou "sem app": o link de acesso que ainda não foi usado deixa de valer
  if p.sem_app then delete from public.acessos_equipe where professional_id = p.id and usado_em is null; end if;

  -- os serviços que ela faz, com preço/duração próprios quando houver
  if dados ? 'servicos' and jsonb_typeof(dados -> 'servicos') = 'array' then
    delete from public.professional_services where professional_id = p.id;
    insert into public.professional_services (professional_id, service_id, preco_cents, duracao_minutos)
    select p.id, s.id, nullif(it ->> 'preco_cents', '')::integer, nullif(it ->> 'duracao_minutos', '')::integer
    from jsonb_array_elements(dados -> 'servicos') it
    join public.services s on s.id = (it ->> 'service_id')::uuid and s.salon_id = salao and s.active;
  end if;

  -- horários: os dela, ou os do salão (e aí acompanha quando o salão mudar)
  herda := coalesce((dados ->> 'usa_horario_salao')::boolean, p.usa_horario_salao);
  if dados ? 'horarios' and jsonb_typeof(dados -> 'horarios') = 'array' and not herda then
    for h in select * from jsonb_array_elements(dados -> 'horarios') loop
      insert into public.professional_hours (professional_id, weekday, open, start_time, end_time)
      values (p.id, (h ->> 'weekday')::smallint, coalesce((h ->> 'open')::boolean, false),
              case when coalesce((h ->> 'open')::boolean, false) then coalesce(nullif(h ->> 'start_time', '')::time, time '09:00') else time '09:00' end,
              case when coalesce((h ->> 'open')::boolean, false) then coalesce(nullif(h ->> 'end_time', '')::time, time '18:00') else time '18:00' end)
      on conflict (professional_id, weekday) do update set open = excluded.open, start_time = excluded.start_time, end_time = excluded.end_time;
    end loop;
    update public.professionals set usa_horario_salao = false where id = p.id;
  elsif herda then
    perform set_config('mimo.propagando', '1', true);
    insert into public.professional_hours (professional_id, weekday, open, start_time, end_time)
    select p.id, b.weekday, b.open, b.start_time, b.end_time from public.business_hours b where b.salon_id = salao
    on conflict (professional_id, weekday) do update set open = excluded.open, start_time = excluded.start_time, end_time = excluded.end_time;
    perform set_config('mimo.propagando', '', true);
    update public.professionals set usa_horario_salao = true where id = p.id;
  end if;

  select * into p from public.professionals where id = p.id;
  return jsonb_build_object('ok', true, 'id', p.id, 'situacao', p.situacao, 'slug', p.slug, 'sem_app', p.sem_app,
                            'token', case when p.situacao = 'configurada' and not p.sem_app then public.token_da_profissional(p.id) end);
end;
$function$;

CREATE OR REPLACE FUNCTION public.equipe_da_casa(salao uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'name', p.name, 'phone', p.phone, 'email', p.email, 'photo_url', p.photo_url, 'especialidade', p.especialidade, 'slug', p.slug, 'bio', p.bio,
    'user_id', p.user_id, 'vinculo', p.vinculo, 'situacao', p.situacao, 'sem_app', p.sem_app, 'permissoes', p.permissoes, 'cota_pct', p.cota_pct, 'cota_excecoes', p.cota_excecoes,
    'usa_horario_salao', p.usa_horario_salao, 'configurada_em', p.configurada_em, 'ativada_em', p.ativada_em, 'created_at', p.created_at,
    'categorias', to_jsonb(p.categorias),
    'dona', p.user_id is not null and p.user_id = s.owner_id,
    'servicos', (select coalesce(jsonb_agg(jsonb_build_object('service_id', ps.service_id, 'preco_cents', ps.preco_cents, 'duracao_minutos', ps.duracao_minutos) order by sv.name), '[]'::jsonb)
                 from public.professional_services ps join public.services sv on sv.id = ps.service_id and sv.active where ps.professional_id = p.id),
    'horarios', (select coalesce(jsonb_agg(jsonb_build_object('weekday', h.weekday, 'open', h.open, 'start_time', h.start_time, 'end_time', h.end_time) order by h.weekday), '[]'::jsonb)
                 from public.professional_hours h where h.professional_id = p.id),
    'token', case when not p.sem_app then (select a.token from public.acessos_equipe a where a.professional_id = p.id and a.usado_em is null order by a.criado_em desc limit 1) end,
    'acesso_enviado_em', (select max(a.enviado_em) from public.acessos_equipe a where a.professional_id = p.id),
    'parceria', (select x.status from public.parcerias x where x.professional_id = p.id order by x.inicio desc limit 1),
    'tem_historico', exists (select 1 from public.appointments a where a.professional_id = p.id)
  ) order by (p.situacao = 'inativa'), p.created_at), '[]'::jsonb)
  from public.professionals p
  join public.salons s on s.id = p.salon_id
  where p.salon_id = salao and public.is_admin_do_salao(salao) and p.excluida_em is null;
$function$;

CREATE OR REPLACE FUNCTION public.plataforma_salao(salao uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.eh_plataforma() then jsonb_build_object(
    'salao', (select to_jsonb(s) - 'brand_color' from public.salons s where s.id = salao),
    'dona', (select jsonb_build_object('nome', p.full_name, 'email', u.email, 'telefone', p.phone)
             from public.salons s left join public.profiles p on p.id = s.owner_id
             left join auth.users u on u.id = s.owner_id where s.id = salao),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', p.id, 'nome', p.name, 'slug', p.slug, 'codigo', p.codigo, 'ativa', p.active,
                 'tem_conta', p.user_id is not null, 'telefone', p.phone,
                 -- 426: em que pé ela está (só cadastrada, convidada, entrou) e o que já foi configurado
                 'situacao', p.situacao, 'sem_app', p.sem_app, 'dona', p.user_id is not null and p.user_id = (select s.owner_id from public.salons s where s.id = salao),
                 'email', coalesce(nullif(p.email, ''), (select u.email from auth.users u where u.id = p.user_id)),
                 'especialidade', p.especialidade, 'vinculo', p.vinculo,
                 'criada_em', p.created_at, 'configurada_em', p.configurada_em, 'ativada_em', p.ativada_em, 'excluida_em', p.excluida_em,
                 'convite', (select jsonb_build_object('criado_em', ac.criado_em, 'enviado_em', ac.enviado_em, 'usado_em', ac.usado_em)
                             from public.acessos_equipe ac where ac.professional_id = p.id order by ac.criado_em desc limit 1),
                 'ultimo_acesso', (select u.last_sign_in_at from auth.users u where u.id = p.user_id),
                 'avisos_ligados', p.user_id is not null and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.user_id),
                 'servicos', (select count(*) from public.professional_services ps join public.services sv on sv.id = ps.service_id where ps.professional_id = p.id and sv.active),
                 'servicos_nomes', (select coalesce(jsonb_agg(x.name order by x.name), '[]'::jsonb)
                                    from (select sv.name from public.professional_services ps join public.services sv on sv.id = ps.service_id
                                          where ps.professional_id = p.id and sv.active order by sv.name limit 8) x),
                 'dias', (select coalesce(jsonb_agg(h.weekday order by h.weekday), '[]'::jsonb) from public.professional_hours h where h.professional_id = p.id and h.open),
                 'usa_horario_salao', coalesce(p.usa_horario_salao, false),
                 'tem_foto', nullif(btrim(coalesce(p.photo_url, '')), '') is not null, 'tem_bio', nullif(btrim(coalesce(p.bio, '')), '') is not null,
                 'aceite_manual', p.aceite_manual, 'minutos_para_aceitar', p.minutos_para_aceitar, 'ao_expirar', p.ao_expirar,
                 'permissoes', p.permissoes,
                 'trouxe', (select count(*) from public.vinculos v where v.trazida_por = p.id and v.saiu_em is null),
                 'atendimentos', (select count(*) from public.appointments a where a.professional_id = p.id and a.status = 'concluido'))
                 order by p.active desc, p.name), '[]'::jsonb)
               from public.professionals p where p.salon_id = salao),
    -- 426: o que o salão já configurou e não está na linha dele (o resto vem em 'salao')
    'preferencias', jsonb_build_object(
      'servicos', (select count(*) from public.services sv where sv.salon_id = salao and sv.active),
      'servicos_sem_profissional', (select count(*) from public.services sv where sv.salon_id = salao and sv.active and not coalesce(sv.is_combo, false)
          and not exists (select 1 from public.professional_services ps join public.professionals p on p.id = ps.professional_id where ps.service_id = sv.id and p.active)),
      'dias', (select coalesce(jsonb_agg(jsonb_build_object('weekday', b.weekday, 'inicio', to_char(b.start_time, 'HH24:MI'), 'fim', to_char(b.end_time, 'HH24:MI')) order by b.weekday), '[]'::jsonb)
               from public.business_hours b where b.salon_id = salao and b.open),
      'assistente', (select jsonb_build_object('nome', a.nome, 'quando', a.quando, 'pode_marcar', a.pode_marcar, 'pode_remarcar', a.pode_remarcar, 'pode_cancelar', a.pode_cancelar)
                     from public.assistentes a where a.salon_id = salao)),
    'clientes', (select coalesce(jsonb_agg(jsonb_build_object(
                   'nome', pf.full_name, 'telefone', pf.phone, 'entrou_em', v.criado_em, 'como', v.como,
                   'trazida_por', (select name from public.professionals where id = v.trazida_por))
                   order by v.criado_em desc), '[]'::jsonb)
                 from (select * from public.vinculos where salon_id = salao and saiu_em is null order by criado_em desc limit 100) v
                 join public.profiles pf on pf.id = v.client_id),
    'ultimos', (select coalesce(jsonb_agg(jsonb_build_object(
                  'data', a.date, 'hora', to_char(a.start_time, 'HH24:MI'), 'status', a.status,
                  'servico', coalesce(a.service_name, sv.name), 'profissional', p.name,
                  'cliente', coalesce(pf.full_name, a.guest_name))
                  order by a.date desc, a.start_time desc), '[]'::jsonb)
                from (select * from public.appointments where salon_id = salao order by date desc, start_time desc limit 30) a
                left join public.services sv on sv.id = a.service_id
                left join public.professionals p on p.id = a.professional_id
                left join public.profiles pf on pf.id = a.client_id)
  ) end;
$function$;
