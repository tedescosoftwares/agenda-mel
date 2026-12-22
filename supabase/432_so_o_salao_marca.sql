-- 432 · Só o salão marca.
-- Para o salão que combina os horários com a cliente (pelo WhatsApp, no balcão) e lança ele mesmo na agenda: com a
-- opção ligada, a cliente NÃO marca nem remarca sozinha, por nenhum caminho (link do salão, app, guia, assistente do
-- WhatsApp, fila de espera). A página continua mostrando serviços e preços, com o contato do salão no lugar do
-- "Agendar". A dona, a gerente e as profissionais marcam pelo painel como sempre, e a cliente segue vendo os horários
-- dela e recebendo os lembretes. Nasce desligado; liga quem administra o salão ou a Plataforma.

alter table public.salons add column if not exists so_salao_marca boolean not null default false;
comment on column public.salons.so_salao_marca is 'Salão (432): só a equipe marca; a cliente não agenda sozinha por nenhum caminho.';

create or replace function public.so_o_salao_marca(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select s.so_salao_marca from public.salons s where s.id = salao), false)
$$;
revoke execute on function public.so_o_salao_marca(uuid) from public;
grant execute on function public.so_o_salao_marca(uuid) to anon, authenticated, service_role;

-- quem é da casa: administra o salão ou atende nele
create or replace function public.eh_da_casa(salao uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and (public.is_admin_do_salao(salao)
    or exists (select 1 from public.professionals p where p.salon_id = salao and p.user_id = auth.uid() and p.active))
$$;
revoke execute on function public.eh_da_casa(uuid) from public, anon;
grant execute on function public.eh_da_casa(uuid) to authenticated, service_role;

-- a pergunta do app antes de abrir o agendamento: pelo salão ou pela profissional. A resposta traz o contato só para
-- quem está logada (a mesma regra da página do salão).
create or replace function public.quem_marca(salao uuid default null, profissional uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('so_salao_marca', s.so_salao_marca and not public.eh_da_casa(s.id), 'salao_id', s.id, 'nome', s.name,
           'whatsapp', case when auth.uid() is not null and s.so_salao_marca then coalesce(s.whatsapp, s.phone) end)
    from public.salons s
   where s.id = coalesce(salao, (select p.salon_id from public.professionals p where p.id = profissional))
$$;
revoke execute on function public.quem_marca(uuid, uuid) from public;
grant execute on function public.quem_marca(uuid, uuid) to anon, authenticated, service_role;

-- ligar e desligar: quem administra o salão, ou a Plataforma
create or replace function public.salao_quem_marca(salao uuid, so_salao boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_admin_do_salao(salao) or public.eh_plataforma()) then raise exception 'Só quem administra o salão muda quem marca os horários.'; end if;
  update public.salons set so_salao_marca = coalesce(so_salao, false) where id = salao;
  return jsonb_build_object('so_salao_marca', (select s.so_salao_marca from public.salons s where s.id = salao));
end $$;
revoke execute on function public.salao_quem_marca(uuid, boolean) from public, anon;
grant execute on function public.salao_quem_marca(uuid, boolean) to authenticated, service_role;

-- a fila de espera é um pedido de horário: também fica com a equipe
create or replace function public.fila_so_o_salao_marca()
returns trigger language plpgsql security definer set search_path = public as $$
declare sal uuid;
begin
  if new.client_id is null or new.client_id is distinct from auth.uid() then return new; end if;
  select p.salon_id into sal from public.professionals p where p.id = new.professional_id;
  if sal is not null and public.so_o_salao_marca(sal) and not public.eh_da_casa(sal) then
    raise exception using errcode = 'MI003', message = 'Neste salão os horários são marcados pela equipe. Fale com o salão para agendar.';
  end if;
  return new;
end $$;
drop trigger if exists tg_fila_so_o_salao_marca on public.waitlist_entries;
create trigger tg_fila_so_o_salao_marca before insert on public.waitlist_entries for each row execute function public.fila_so_o_salao_marca();

-- ------------------------------------------------------------------------------------------------------------------
-- As funções que já existiam, com a regra nova: o gatilho dos limites da cliente (barra o horário), a página do salão
-- (conta para a tela), a assistente (passa para a equipe) e as regras lidas pelo painel.
-- ------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.limites_da_cliente()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare sit jsonb; n integer;
begin
  -- 432: no salão em que só a equipe marca, a cliente não marca nem remarca sozinha (app, link, guia ou assistente).
  -- Quem é da casa (dona, gerente, profissional) continua marcando, inclusive para si mesma.
  if new.client_id is not null and new.client_id = auth.uid() and new.status <> 'cancelado' and new.salon_id is not null
     and public.so_o_salao_marca(new.salon_id) and not public.eh_da_casa(new.salon_id) then
    raise exception using errcode = 'MI003', message = 'Neste salão os horários são marcados pela equipe. Fale com o salão para agendar.';
  end if;
  if new.client_id is null or new.client_id is distinct from auth.uid() or new.remarca_de is not null
     or new.status = 'cancelado' or new.salon_id is null then
    return new;
  end if;
  if new.visita_id is not null and exists (select 1 from public.appointments a where a.visita_id = new.visita_id) then
    return new;
  end if;
  sit := public.situacao_da_cliente(new.salon_id, new.client_id);
  if sit is null then return new; end if;
  n := (sit ->> 'futuros')::integer;
  if n >= (sit ->> 'limite_futuros')::integer then
    raise exception using errcode = 'MI001',
      message = format('Você já tem %s %s neste salão. Para marcar mais, fale com o salão.', n, case when n = 1 then 'horário marcado' else 'horários marcados' end);
  end if;
  if (sit ->> 'nova')::boolean and sit ->> 'cliente_nova' = 'so_equipe' and coalesce(current_setting('mimo.origem', true), '') = 'assistente' then
    raise exception using errcode = 'MI002', message = 'O primeiro horário de cliente nova é marcado pela equipe do salão.';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.pagina_do_salao(salao uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with logada as (select auth.uid() as uid),
  saiu as (
    select exists (
      select 1 from public.vinculos v, logada l
      where l.uid is not null and v.client_id = l.uid and v.salon_id = salao and v.saiu_em is not null
        and not exists (select 1 from public.vinculos v2 where v2.client_id = l.uid and v2.salon_id = salao and v2.saiu_em is null)
    ) as sim
  ),
  hoje as (select (public.agora_local())::date as d)
  select jsonb_build_object(
    'salao', (select jsonb_build_object(
        'id', s.id, 'nome', s.name, 'tipo', s.tipo, 'descricao', s.descricao, 'fotos', to_jsonb(s.fotos), 'logo_url', s.logo_url,
        'endereco', s.address, 'bairro', s.bairro, 'cidade', s.city, 'cep', s.cep, 'lat', s.lat, 'lng', s.lng,
        'telefone', case when l.uid is not null then s.phone end,
        'whatsapp', case when l.uid is not null then coalesce(s.whatsapp, s.phone) end,
        'tem_contato', (s.phone is not null or s.whatsapp is not null),
        'instagram', s.instagram, 'codigo', s.codigo, 'subdominio', s.subdominio,
        'pagamento', public.pagamento_do_salao(s.id),
        'aceita', public.aceita_agendamentos(s.id),
        'so_salao_marca', s.so_salao_marca)
      from public.salons s cross join logada l where s.id = salao and s.active),
    'horarios', (select coalesce(jsonb_agg(jsonb_build_object('weekday', h.weekday, 'open', h.open, 'start_time', h.start_time, 'end_time', h.end_time) order by h.weekday), '[]'::jsonb)
      from public.business_hours h where h.salon_id = salao),
    'nota', (select jsonb_build_object('media', round(avg(r.nota)::numeric, 1), 'quantas', count(*))
      from public.reviews r join public.professionals p on p.id = r.professional_id where p.salon_id = salao),
    'avaliacoes', (select coalesce(jsonb_agg(jsonb_build_object(
        'nota', a.nota, 'comentario', a.comentario, 'quem', a.quem, 'quando', a.quando, 'profissional', a.profissional, 'servico', a.servico)
        order by a.quando desc), '[]'::jsonb)
      from (
        select r.nota, r.comentario, split_part(coalesce(pf.full_name, 'Cliente'), ' ', 1) as quem, r.created_at as quando,
               p.name as profissional, sv.name as servico
        from public.reviews r
        join public.professionals p on p.id = r.professional_id and p.salon_id = salao
        left join public.profiles pf on pf.id = r.client_id
        left join public.appointments ap on ap.id = r.appointment_id
        left join public.services sv on sv.id = ap.service_id
        order by (nullif(btrim(coalesce(r.comentario, '')), '') is not null) desc, r.created_at desc
        limit 12
      ) a),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.name, 'foto', p.photo_url, 'bio', p.bio, 'slug', p.slug, 'especialidade', p.especialidade,
        'faz', (select coalesce(jsonb_agg(sv.name order by sv.name), '[]'::jsonb) from public.professional_services ps join public.services sv on sv.id = ps.service_id and sv.active where ps.professional_id = p.id),
        'nota', (select round(avg(r.nota)::numeric, 1) from public.reviews r where r.professional_id = p.id),
        'avaliacoes', (select count(*) from public.reviews r where r.professional_id = p.id)
      ) order by p.name), '[]'::jsonb)
      from public.professionals p where p.salon_id = salao and p.active),
    'servicos', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', sv.id, 'name', sv.name, 'price', sv.price, 'duration_minutes', sv.duration_minutes, 'images', to_jsonb(sv.images),
        'description', sv.description, 'is_combo', sv.is_combo, 'categoria_id', sv.categoria_id, 'destaque', sv.destaque, 'a_partir', sv.a_partir,
        'quem', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.name, 'foto', p.photo_url, 'preco_cents', ps.preco_cents, 'duracao_minutos', ps.duracao_minutos) order by p.name), '[]'::jsonb)
                 from public.professional_services ps join public.professionals p on p.id = ps.professional_id and p.active where ps.service_id = sv.id)
      ) order by sv.name), '[]'::jsonb)
      from public.services sv where sv.salon_id = salao and sv.active),
    'capas', (select coalesce(jsonb_object_agg(k.categoria_id, to_jsonb(k.imagens)), '{}'::jsonb) from public.capas_do_salao(salao) k),
    'preferida', (select professional_id from public.profissional_preferida where client_id = auth.uid() and salon_id = salao),
    'promocoes', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', pr.id, 'titulo', pr.titulo, 'texto', pr.texto, 'imagem_url', pr.imagem_url, 'service_id', pr.service_id,
        'professional_id', pr.professional_id, 'desconto_pct', pr.desconto_pct, 'fim', pr.fim) order by pr.created_at desc), '[]'::jsonb)
      from public.promocoes pr
      cross join hoje
      left join public.professionals p on p.id = pr.professional_id
      where pr.salon_id = salao and pr.ativa and pr.aprovacao = 'aprovada'
        and pr.inicio <= hoje.d and (pr.fim is null or pr.fim >= hoje.d)
        and (p.id is null or p.active)
        and not (select sim from saiu))
  );
$function$;

CREATE OR REPLACE FUNCTION public.bot_marcar(salao uuid, cliente uuid, profissional_id uuid, servico_id uuid, dia date, hora time without time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_variable
declare dur integer; manual boolean; novo uuid; virou text; nome_s text; nome_p text; sit jsonb; forcado boolean;
begin
  if cliente is null then return jsonb_build_object('erro', 'cliente sem cadastro: peça para ela entrar pelo app'); end if;
  -- 432: só a equipe marca neste salão: a assistente nem tenta; passa para a equipe
  if public.so_o_salao_marca(salao) then
    return jsonb_build_object('erro', 'Neste salão os horários são marcados pela equipe.', 'chamar_equipe', true, 'so_salao_marca', true);
  end if;
  select s.duration_minutes, s.name into dur, nome_s from public.services s where s.id = servico_id and s.salon_id = salao and s.active;
  if dur is null then return jsonb_build_object('erro', 'serviço não encontrado neste salão'); end if;
  select p.aceite_manual, p.name into manual, nome_p from public.professionals p where p.id = profissional_id and p.salon_id = salao and p.active;
  if nome_p is null then return jsonb_build_object('erro', 'profissional não encontrada'); end if;
  if not exists (select 1 from public.professional_services ps where ps.professional_id = profissional_id and ps.service_id = servico_id) then
    return jsonb_build_object('erro', nome_p || ' não faz ' || nome_s);
  end if;
  if not exists (select 1 from public.horarios_livres(profissional_id, dia, dur) h where h.hora = hora) then
    return jsonb_build_object('erro', 'esse horário não está mais livre', 'sugestao', public.bot_horarios(salao, profissional_id, dia, servico_id));
  end if;
  -- 3.98 (242): cliente nova (a casa confirma / só a equipe) e faltas além do limite: entra como pedido; o gatilho de
  -- aceite (avisa_profissional_do_agendamento) abre o pedido para a casa
  sit := public.situacao_da_cliente(salao, cliente);
  forcado := coalesce(((sit ->> 'nova')::boolean and sit ->> 'cliente_nova' in ('casa_confirma', 'so_equipe'))
                      or (sit ->> 'faltas')::integer >= (sit ->> 'limite_faltas')::integer, false)
             -- sem conta da profissional não há quem receba o pedido (o aceite não abre): entra confirmado, como antes
             and exists (select 1 from public.professionals p where p.id = profissional_id and p.user_id is not null);
  -- age em nome da cliente: os gatilhos (aceite, vínculo, avisos, limites) veem o uid dela; a origem diz que foi pelo WhatsApp
  perform set_config('request.jwt.claim.sub', cliente::text, true);
  perform set_config('mimo.origem', 'assistente', true);
  insert into public.appointments (client_id, professional_id, salon_id, service_id, date, start_time, end_time, status)
  values (cliente, profissional_id, salao, servico_id, dia, hora, (hora + make_interval(mins => dur))::time,
          case when coalesce(manual, false) or forcado then 'pendente' else 'confirmado' end)
  returning id into novo;
  perform set_config('mimo.origem', '', true);
  select status into virou from public.appointments where id = novo;
  return jsonb_build_object('ok', true, 'appointment_id', novo, 'status', virou, 'servico', nome_s, 'profissional', nome_p,
    'dia', to_char(dia, 'DD/MM'), 'hora', to_char(hora, 'HH24:MI'),
    'aviso', case when virou = 'pendente' and forcado then 'o salão confirma o horário; a cliente recebe a resposta por aqui'
                 when virou = 'pendente' then 'o salão confirma o horário; a cliente recebe a resposta por aqui' else 'já está confirmado' end);
exception
  when unique_violation or exclusion_violation then
    return jsonb_build_object('erro', 'esse horário acabou de ser reservado por outra pessoa');
  -- 3.98 (242): os limites da cliente (gatilho limites_da_cliente): ela não marca sozinha; a assistente chama a equipe
  when sqlstate 'MI001' then
    return jsonb_build_object('erro', sqlerrm, 'limite', true, 'chamar_equipe', true);
  when sqlstate 'MI002' then
    return jsonb_build_object('erro', sqlerrm, 'chamar_equipe', true);
  -- 432: neste salão só a equipe marca: a assistente atende e passa para a equipe
  when sqlstate 'MI003' then
    return jsonb_build_object('erro', sqlerrm, 'chamar_equipe', true, 'so_salao_marca', true);
end;
$function$;

CREATE OR REPLACE FUNCTION public.regras_da_cliente(salao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not (public.is_admin_do_salao(salao) or public.eh_plataforma()) then
    raise exception 'Só quem administra o salão vê as regras';
  end if;
  return (select jsonb_build_object('cliente_nova', s.cliente_nova, 'limite_futuros', s.limite_futuros, 'limite_faltas', s.limite_faltas, 'so_salao_marca', s.so_salao_marca)
          from public.salons s where s.id = salao);
end;
$function$;
