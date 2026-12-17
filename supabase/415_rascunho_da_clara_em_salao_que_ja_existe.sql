-- 415 — O rascunho da Clara num salão que já existe
--
-- O que a Clara anota na conversa (serviços, equipe, horários, intervalos) fica na ficha da implantação e só vai para
-- o painel quando a dona cria a senha pelo link (implantacao_v1_finalizar). Quando a dona cria a conta por outro
-- caminho (pelo site, ou a equipe cadastra), o salão nasce vazio e o rascunho fica preso na ficha: ela teria de
-- repetir tudo.
--
-- Agora a Plataforma aplica o rascunho no salão que já existe, pelo cartão da implantação na conversa:
--   plataforma_implantacao_rascunho(conversa)            o que há no rascunho e quais salões combinam com a ficha
--   plataforma_implantacao_aplicar(conversa, salao, ...)  aplica e liga a ficha ao salão
-- Só entra salão que combina com a ficha pelo WhatsApp, pelo CNPJ/CPF ou pelo e-mail. Vale a mesma regra do link:
-- nada que a dona já tenha no painel é sobrescrito (serviço com o mesmo nome fica como está); os horários do salão só
-- são trocados se a equipe pedir.

-- por onde um salão combina com a ficha da implantação
create or replace function public.implantacao_salao_combina(dados_ jsonb, telefone_ text, salao_ uuid)
returns text[]
language sql
stable security definer set search_path = public
as $$
  select array_remove(array[
    case when nullif(dados_->>'cnpj', '') is not null and regexp_replace(coalesce(s.cnpj, ''), '\D', '', 'g') = regexp_replace(dados_->>'cnpj', '\D', '', 'g') then 'CNPJ' end,
    case when nullif(dados_->>'cpf', '') is not null and regexp_replace(coalesce(s.responsavel_cpf, ''), '\D', '', 'g') = regexp_replace(dados_->>'cpf', '\D', '', 'g') then 'CPF' end,
    case when exists (select 1 from unnest(array[public.telefone_e164(dados_->>'telefone_salao'), public.telefone_e164(telefone_)]) t
                       where t is not null and t in (public.telefone_e164(s.whatsapp), public.telefone_e164(s.phone), public.telefone_e164(p.phone))) then 'WhatsApp' end,
    case when nullif(dados_->>'email', '') is not null and lower(dados_->>'email') in (lower(s.email), lower(u.email)) then 'e-mail' end
  ], null)
    from public.salons s
    left join public.profiles p on p.id = s.owner_id
    left join auth.users u on u.id = s.owner_id
   where s.id = salao_
$$;
revoke execute on function public.implantacao_salao_combina(jsonb, text, uuid) from public, anon, authenticated;

create or replace function public.plataforma_implantacao_rascunho(conversa_ uuid)
returns jsonb
language plpgsql
stable security definer set search_path = public
as $$
declare c public.abordagem_conversas; l public.guia_onboarding_leads; o jsonb; d jsonb; saloes jsonb;
begin
  if public.eh_plataforma() is not true then raise exception 'Só a equipe MIMO vê isso.'; end if;
  select * into c from public.abordagem_conversas where id = conversa_;
  if not found then raise exception 'Conversa não encontrada.'; end if;
  select * into l from public.guia_onboarding_leads where id = c.implantacao_lead;
  if l.id is null or coalesce(l.dados->>'implantacao_v1', '') <> 'true' then return jsonb_build_object('tem', false); end if;
  d := l.dados; o := coalesce(d->'operacao_v1', '{}'::jsonb);
  select coalesce(jsonb_agg(x order by x->>'criado_em' desc), '[]'::jsonb) into saloes
    from (select jsonb_build_object('id', s.id, 'nome', s.name, 'cidade', s.city, 'criado_em', s.created_at,
                   'dona', (select p.full_name from public.profiles p where p.id = s.owner_id),
                   'combina', to_jsonb(public.implantacao_salao_combina(d, l.telefone, s.id)),
                   'servicos', (select count(*) from public.services v where v.salon_id = s.id and v.active),
                   'profissionais', (select count(*) from public.professionals f where f.salon_id = s.id and f.active),
                   'dias_abertos', (select count(*) from public.business_hours h where h.salon_id = s.id and h.open),
                   'ja_aplicado', l.salao_id = s.id) as x
            from public.salons s
           where s.owner_id is not null and cardinality(public.implantacao_salao_combina(d, l.telefone, s.id)) > 0) q;
  return jsonb_build_object('tem', true, 'estado', l.estado, 'salao_id', l.salao_id,
    'rascunho', jsonb_build_object(
      'servicos', jsonb_array_length(coalesce(o->'servicos', '[]'::jsonb)),
      'servicos_completos', (select count(*) from jsonb_array_elements(coalesce(o->'servicos', '[]'::jsonb)) v
                              where nullif(btrim(v->>'nome'), '') is not null and jsonb_typeof(v->'preco') = 'number' and jsonb_typeof(v->'duracao') = 'number'),
      'equipe', coalesce((select jsonb_agg(v->>'nome') from jsonb_array_elements(coalesce(o->'equipe', '[]'::jsonb)) v), '[]'::jsonb),
      'horarios', coalesce(o->'horarios', '[]'::jsonb),
      'pausas', jsonb_array_length(coalesce(o->'pausas', '[]'::jsonb)),
      'dona_atende', d->'dona_atende'),
    'saloes', saloes);
end $$;
revoke execute on function public.plataforma_implantacao_rascunho(uuid) from public, anon;
grant execute on function public.plataforma_implantacao_rascunho(uuid) to authenticated;

create or replace function public.plataforma_implantacao_aplicar(conversa_ uuid, salao_ uuid, horarios_ boolean default false)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  eu uuid := auth.uid();
  c public.abordagem_conversas; l public.guia_onboarding_leads; s public.salons; o jsonb; d jsonb; dono uuid;
  antes integer; depois integer; completos integer; trocou_horario boolean := false; agenda_da_dona boolean := false;
begin
  if public.eh_plataforma() is not true then raise exception 'Só a equipe MIMO aplica a implantação.'; end if;
  select * into c from public.abordagem_conversas where id = conversa_ for update;
  if not found or c.arquivada_em is not null then raise exception 'Conversa não encontrada.'; end if;
  if c.implantacao_lease is not null and c.implantacao_desde > now() - interval '4 minutes' then raise exception 'A assistente está respondendo agora. Espere um instante e tente de novo.'; end if;
  select * into l from public.guia_onboarding_leads where id = c.implantacao_lead for update;
  if l.id is null or coalesce(l.dados->>'implantacao_v1', '') <> 'true' then raise exception 'Esta conversa não tem implantação.'; end if;
  if l.estado = 'concluido' and l.salao_id is distinct from salao_ then raise exception 'Esta implantação já foi concluída em outro salão.'; end if;
  d := l.dados; o := coalesce(d->'operacao_v1', '{}'::jsonb);
  if jsonb_array_length(coalesce(o->'servicos', '[]'::jsonb)) = 0 and jsonb_array_length(coalesce(o->'horarios', '[]'::jsonb)) = 0 then raise exception 'A assistente ainda não anotou serviços nem horários nesta conversa.'; end if;
  select * into s from public.salons where id = salao_ for update;
  if not found or s.owner_id is null then raise exception 'Salão não encontrado, ou sem dona definida.'; end if;
  if cardinality(public.implantacao_salao_combina(d, l.telefone, salao_)) = 0 then raise exception 'Este salão não combina com a ficha da conversa (WhatsApp, CNPJ/CPF e e-mail são diferentes).'; end if;
  dono := s.owner_id;
  select count(*) into antes from public.services where salon_id = salao_;
  select count(*) into completos from jsonb_array_elements(coalesce(o->'servicos', '[]'::jsonb)) v
   where nullif(btrim(v->>'nome'), '') is not null and jsonb_typeof(v->'preco') = 'number' and jsonb_typeof(v->'duracao') = 'number';

  -- age em nome da dona: as funções da implantação e da equipe conferem que é ela
  perform set_config('request.jwt.claim.sub', dono::text, true);
  -- a ficha primeiro: o painel dela já enxerga a implantação (e o que ficou pendente)
  update public.guia_onboarding_leads
     set estado = 'concluido', salao_id = salao_, concluido_em = coalesce(concluido_em, now()), atualizada_em = now(),
         dados = dados || jsonb_build_object('aplicado_pela_plataforma', jsonb_build_object('por', eu, 'em', now()))
   where id = l.id;
  if horarios_ and jsonb_array_length(coalesce(o->'horarios', '[]'::jsonb)) = 7 then
    perform public.onboarding_horarios(salao_, o->'horarios');
    trocou_horario := true;
  end if;
  perform public.implantacao_v1_importar(salao_, o);
  if d->>'dona_atende' = 'true' then
    -- a ficha que a Clara montou para a dona vira a agenda dela (como no link)
    update public.professionals p set user_id = dono, situacao = 'ativa', ativada_em = coalesce(p.ativada_em, now())
     where p.id = (select x.id from public.professionals x where x.salon_id = salao_ and x.user_id is null and x.situacao <> 'inativa'
                      and (lower(btrim(x.name)) = lower(btrim(d->>'responsavel_nome')) or public.telefone_e164(x.phone) = public.telefone_e164(d->>'telefone_salao'))
                    order by (lower(btrim(x.name)) = lower(btrim(d->>'responsavel_nome'))) desc, x.created_at limit 1)
       and not exists (select 1 from public.professionals y where y.salon_id = salao_ and y.user_id = dono);
    perform public.dona_atender(salao_, true);
    insert into public.professional_services (professional_id, service_id)
    select p.id, sv.id from public.professionals p join public.services sv on sv.salon_id = p.salon_id and sv.active
     where p.salon_id = salao_ and p.user_id = dono and coalesce(nullif(o->>'quantidade', '')::int, 0) = 1
    on conflict do nothing;
    agenda_da_dona := exists (select 1 from public.professionals p where p.salon_id = salao_ and p.user_id = dono);
  end if;
  perform public.implantacao_v1_aplicar_pausas(salao_, o);
  if nullif(d->>'subdominio', '') is not null and s.subdominio is null then
    begin perform public.subdominio_definir(salao_, d->>'subdominio'); exception when others then null; end;
  end if;
  perform public.teste_relogio(salao_);
  -- volta a ser quem chamou
  perform set_config('request.jwt.claim.sub', coalesce(eu::text, ''), true);

  update public.abordagem_conversas set implantacao_estado = 'concluida', implantacao_lease = null, implantacao_erro = null where id = c.id;
  select count(*) into depois from public.services where salon_id = salao_;
  return jsonb_build_object('ok', true, 'salao', s.name,
    'servicos_criados', depois - antes,
    'servicos_ja_existiam', greatest(completos - (depois - antes), 0),
    'servicos_incompletos', jsonb_array_length(coalesce(o->'servicos', '[]'::jsonb)) - completos,
    'horarios_trocados', trocou_horario,
    'agenda_da_dona', agenda_da_dona,
    'servicos_na_agenda_dela', (select count(*) from public.professional_services ps join public.professionals p on p.id = ps.professional_id where p.salon_id = salao_ and p.user_id = dono));
end $$;
revoke execute on function public.plataforma_implantacao_aplicar(uuid, uuid, boolean) from public, anon;
grant execute on function public.plataforma_implantacao_aplicar(uuid, uuid, boolean) to authenticated;
