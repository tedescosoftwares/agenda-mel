-- 433 · Política de agendamento do salão.
-- Um texto livre do salão (tolerância de atraso, remarcação, o que levar...) que vai SEMPRE junto com a confirmação do
-- horário para a cliente: no WhatsApp (horário confirmado, pedido aceito, troca aceita e o aviso do horário que o
-- salão marcou para ela) e, no app, antes de confirmar o pedido, na tela do horário e na página do salão.
-- Em branco (como nasce), nada muda. Quem escreve é quem administra o salão, ou a Plataforma.

alter table public.salons add column if not exists politica_agendamento text;
do $$ begin
  alter table public.salons add constraint salons_politica_agendamento_tamanho check (politica_agendamento is null or char_length(politica_agendamento) <= 600);
exception when duplicate_object then null; end $$;
comment on column public.salons.politica_agendamento is 'Salão (433): a política de agendamento (até 600 caracteres), enviada junto com a confirmação de cada horário.';

-- ler: o texto é público (está na página do salão)
create or replace function public.politica_do_salao(salao uuid)
returns text language sql stable security definer set search_path = public as $$
  select nullif(btrim(s.politica_agendamento), '') from public.salons s where s.id = salao and s.active
$$;
revoke execute on function public.politica_do_salao(uuid) from public;
grant execute on function public.politica_do_salao(uuid) to anon, authenticated, service_role;

-- escrever: quem administra o salão, ou a Plataforma. Texto vazio apaga.
create or replace function public.salao_politica_agendamento(salao uuid, texto text)
returns text language plpgsql security definer set search_path = public as $$
declare limpo text := nullif(btrim(regexp_replace(replace(coalesce(texto, ''), E'\r', ''), E'\\n{3,}', E'\n\n', 'g'), E' \n\t'), '');
begin
  if not (public.is_admin_do_salao(salao) or public.eh_plataforma()) then raise exception 'Só quem administra o salão escreve a política de agendamento.'; end if;
  if char_length(coalesce(limpo, '')) > 600 then raise exception 'A política de agendamento tem até 600 caracteres.'; end if;
  update public.salons set politica_agendamento = limpo where id = salao;
  return limpo;
end $$;
revoke execute on function public.salao_politica_agendamento(uuid, text) from public, anon;
grant execute on function public.salao_politica_agendamento(uuid, text) to authenticated, service_role;

-- a mensagem de confirmação com a política no fim. Só nos avisos que confirmam um horário para a cliente.
create or replace function public.com_politica_do_salao(texto text, salao uuid, tipo text)
returns text language sql stable security definer set search_path = public as $$
  select case when tipo in ('agendamento_confirmado', 'pedido_aceito', 'remarcacao_aceita', 'encaixe_convite') and pol.t is not null
              then texto || E'\n\n' || '📌 *Política de agendamento*' || E'\n' || pol.t else texto end
    from (select (select nullif(btrim(s.politica_agendamento), '') from public.salons s where s.id = salao) as t) pol
$$;
revoke execute on function public.com_politica_do_salao(text, uuid, text) from public, anon, authenticated;
grant execute on function public.com_politica_do_salao(text, uuid, text) to service_role;

-- ------------------------------------------------------------------------------------------------------------------
-- As funções que já existiam, com a política: a fila do WhatsApp, o aviso do horário que o salão marcou para a
-- cliente sem conta, e a página do salão.
-- ------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enfileirar_whatsapp(aviso_id uuid, destinatario uuid, tipo text, texto text, prof uuid DEFAULT NULL::uuid, appt uuid DEFAULT NULL::uuid, cabecalho text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  regra public.whatsapp_regras%rowtype;
  cliente public.profiles%rowtype;
  canal public.whatsapp_channels%rowtype;
  salao uuid;
  tel text;
  agora timestamp := public.agora_local();
  libera timestamptz := now();
  hoje_local date := public.agora_local()::date;
  ja_hoje integer;
  fila_id uuid;
  bonito text;
begin
  if texto is null or btrim(texto) = '' then
    return null;
  end if;

  select * into regra from public.whatsapp_regras where kind = tipo;
  if not found or not regra.envia then
    return null;
  end if;

  select * into cliente from public.profiles where id = destinatario;
  if not found or not cliente.accepts_reminders then
    return null;
  end if;

  tel := public.telefone_e164(cliente.phone);
  if tel is null then
    return null;                       -- sem telefone utilizável, fica só no app
  end if;

  if prof is not null then
    select p.salon_id into salao from public.professionals p where p.id = prof;
  end if;
  if salao is null and appt is not null then
    select a.salon_id, a.professional_id into salao, prof
    from public.appointments a where a.id = appt;
  end if;
  if salao is null then
    return null;
  end if;

  select * into canal from public.whatsapp_channels where salon_id = salao;
  if not found or not canal.ativo then
    return null;
  end if;

  -- 246: quem recebe é o próprio número do salão (a dona que pareou o celular dela): mensagem para si mesmo não avisa
  -- ninguém (cai em "Mensagens para mim", sem notificação) e, se falhar, a reserva da MIMO mandaria do número da casa,
  -- que chega no salão como se fosse cliente. Fica só no app (sino e push).
  if canal.numero_proprio and canal.numero_exibicao is not null
     and public.telefone_chave(canal.numero_exibicao) = public.telefone_chave(tel) then
    return null;
  end if;

  select count(*) into ja_hoje
  from public.message_outbox o
  where o.salon_id = salao
    and o.status <> 'cancelado'
    and (o.criado_em at time zone 'America/Sao_Paulo')::date = hoje_local;

  if ja_hoje >= canal.teto_diario then
    return null;
  end if;

  -- Janela de silêncio. Dois motivos para NÃO esperar:
  --   • canal manual: quem toca em enviar é gente, e segurar a mensagem
  --     só a faria sumir da lista dela até as 8h
  --   • a regra diz que isto é resposta, não iniciativa (coluna nova)
  if canal.canal = 'manual' or not regra.respeita_silencio then
    libera := now();
  elsif canal.silencio_inicio < canal.silencio_fim then
    if agora::time >= canal.silencio_inicio and agora::time < canal.silencio_fim then
      libera := ((agora::date + canal.silencio_fim) at time zone 'America/Sao_Paulo');
    end if;
  else
    -- faixa que atravessa a meia-noite (o caso normal: 21h às 8h)
    if agora::time >= canal.silencio_inicio then
      libera := ((agora::date + 1 + canal.silencio_fim) at time zone 'America/Sao_Paulo');
    elsif agora::time < canal.silencio_fim then
      libera := ((agora::date + canal.silencio_fim) at time zone 'America/Sao_Paulo');
    end if;
  end if;

  bonito := public.montar_texto_whatsapp(tipo, cabecalho, texto, appt, prof, destinatario);
  -- 433: a política de agendamento do salão vai junto com a confirmação do horário
  bonito := public.com_politica_do_salao(coalesce(bonito, texto), salao, tipo);

  insert into public.message_outbox
    (salon_id, professional_id, client_id, notification_id, appointment_id,
     telefone, kind, titulo, corpo, canal, liberado_em)
  values
    (salao, prof, destinatario, aviso_id, appt,
     tel, tipo, null, coalesce(bonito, texto), canal.canal, libera)
  on conflict do nothing
  returning id into fila_id;

  return fila_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.encaixar_cliente(prof uuid, servico uuid, dia date, inicio time without time zone, ficha uuid DEFAULT NULL::uuid, cliente uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  salao uuid; f public.salao_clientes%rowtype; conta uuid; pf record; novo uuid; aviso text;
  c public.whatsapp_channels%rowtype; s record; tel text; nome_completo text; primeiro text; texto text; sv text; pn text;
  dias text[] := array['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  pend record; linhas text; quantos integer; link text;
begin
  select salon_id, name into salao, pn from public.professionals where id = prof;
  if salao is null then raise exception 'Profissional não encontrada'; end if;
  if public.atende_no_salao(salao) is not true then raise exception 'Só a profissional ou o salão podem encaixar'; end if;

  if ficha is not null then
    select * into f from public.salao_clientes where id = ficha and salon_id = salao;
    if not found then raise exception 'Cliente não encontrada neste salão.'; end if;
  elsif cliente is not null then
    if not exists (select 1 from public.vinculos v where v.client_id = cliente and v.salon_id = salao and v.saiu_em is null) then raise exception 'Essa cliente não está ligada a este salão.'; end if;
    select * into f from public.salao_clientes where salon_id = salao and client_id = cliente;
    if not found then
      select full_name, phone into pf from public.profiles where id = cliente;
      -- a ficha nasce com o que a conta tem; se o WhatsApp dela já está numa ficha antiga, é essa que vale
      select * into f from public.salao_clientes where salon_id = salao and telefone_chave is not null and telefone_chave = public.telefone_chave(pf.phone);
      if found then update public.salao_clientes set client_id = cliente, atualizado_em = now() where id = f.id returning * into f;
      else
        insert into public.salao_clientes (salon_id, client_id, nome, sobrenome, telefone, criado_por)
        values (salao, cliente, coalesce(nullif(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1), ''), 'Cliente'),
                nullif(btrim(substr(btrim(coalesce(pf.full_name, '')), length(split_part(btrim(coalesce(pf.full_name, '')), ' ', 1)) + 1)), ''),
                nullif(regexp_replace(coalesce(pf.phone, ''), '\D', '', 'g'), ''), auth.uid())
        returning * into f;
      end if;
    end if;
  else
    raise exception 'Diga para qual cliente é o encaixe.';
  end if;

  conta := public.conta_da_ficha(f);
  -- 303: o WhatsApp já é de uma cliente da MIMO (de outro salão): ela passa a ser cliente deste também. A conta e o
  -- acesso dela não mudam; o horário entra para a conta e ela recebe o aviso de sempre, só sobre o atendimento.
  if conta is null then
    conta := public.conta_mimo_pelo_fone(f.telefone);
    if conta is not null then perform public.vincular_interno(conta, salao, prof, 'encaixe'); end if;
  end if;
  if conta is not null and f.client_id is null then update public.salao_clientes set client_id = conta where id = f.id; end if;
  nome_completo := btrim(f.nome || ' ' || coalesce(f.sobrenome, ''));
  primeiro := split_part(btrim(f.nome), ' ', 1);

  novo := public.encaixar_atendimento(prof, servico, dia, inicio, nome_completo, f.telefone, conta);
  update public.appointments set ficha_id = f.id where id = novo;

  tel := public.telefone_e164(f.telefone);
  if conta is not null then aviso := 'tem_conta';
  elsif tel is null then aviso := 'sem_numero';
  else
    select * into c from public.whatsapp_channels where salon_id = salao;
    if not found or not c.ativo or c.canal not in ('evolution', 'cloud') then aviso := 'sem_canal';
    else
      select name, codigo, subdominio into s from public.salons where id = salao;
      -- 386: o link é o endereço próprio do salão (nome.mimo.com.vc) quando ele tem um; senão, o convite pelo código.
      -- Os dois abrem a mesma página do salão, já com o convite dele.
      link := case when nullif(btrim(coalesce(s.subdominio, '')), '') is not null then 'https://' || lower(btrim(s.subdominio)) || '.mimo.com.vc'
                   else 'https://mimo.com.vc/v/' || s.codigo end;
      select name into sv from public.services where id = servico;
      -- 385: a mensagem espera 1 minuto na fila. Se o salão marcar outro horário para a mesma cliente nesse meio
      -- tempo, o aviso que ainda não saiu é reescrito com todos os horários e a espera recomeça: sai uma mensagem só.
      select o.id, o.criado_em into pend from public.message_outbox o
       where o.salon_id = salao and o.telefone = tel and o.kind = 'encaixe_convite' and o.status = 'na_fila' and o.tentativas = 0
         and o.criado_em > now() - interval '15 minutes'
       order by o.criado_em desc limit 1 for update;
      select string_agg(x.linha, E'\n' order by x.d, x.h), count(*) into linhas, quantos
        from (select a.date as d, a.start_time as h,
                     format('• %s, %s (%s) às %s, com %s', coalesce(v.name, 'atendimento'), to_char(a.date, 'DD/MM'), dias[extract(dow from a.date)::int + 1],
                            to_char(a.start_time, 'HH24:MI'), split_part(coalesce(p.name, 'a equipe'), ' ', 1)) as linha
                from public.appointments a
                left join public.services v on v.id = a.service_id
                left join public.professionals p on p.id = a.professional_id
               where a.salon_id = salao and a.ficha_id = f.id and a.status <> 'cancelado'
                 and (a.id = novo or (pend.id is not null and a.created_at >= pend.criado_em - interval '5 seconds'))) x;
      if coalesce(quantos, 0) <= 1 then
        texto := format(E'Oi, %s! Aqui é do %s.\n\nSeu horário está marcado: %s, %s (%s) às %s, com %s.\n\nPara ver, remarcar ou cancelar pelo celular, entre na MIMO: %s',
          primeiro, s.name, coalesce(sv, 'atendimento'), to_char(dia, 'DD/MM'), dias[extract(dow from dia)::int + 1], to_char(inicio, 'HH24:MI'), split_part(coalesce(pn, 'a equipe'), ' ', 1), link);
      else
        texto := format(E'Oi, %s! Aqui é do %s.\n\nSeus horários estão marcados:\n%s\n\nPara ver, remarcar ou cancelar pelo celular, entre na MIMO: %s',
          primeiro, s.name, linhas, link);
      end if;
      -- 432: onde só o salão marca, a cliente vê e cancela pelo app, mas não remarca sozinha
      if public.so_o_salao_marca(salao) then texto := replace(texto, 'Para ver, remarcar ou cancelar pelo celular', 'Para ver ou cancelar pelo celular'); end if;
      -- 433: a política de agendamento do salão vai junto com o aviso do horário marcado
      texto := public.com_politica_do_salao(texto, salao, 'encaixe_convite');
      if pend.id is not null then
        update public.message_outbox set corpo = texto, appointment_id = novo, liberado_em = now() + interval '60 seconds' where id = pend.id;
      else
        insert into public.message_outbox (salon_id, professional_id, appointment_id, telefone, kind, corpo, canal, liberado_em)
        values (salao, prof, novo, tel, 'encaixe_convite', texto, c.canal, now() + interval '60 seconds');
      end if;
      aviso := case when coalesce(c.numero_proprio, false) then 'salao' else 'mimo' end;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'appointment_id', novo, 'ficha_id', f.id, 'aviso', aviso, 'nome', nome_completo);
end $function$;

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
        'so_salao_marca', s.so_salao_marca,
        'politica_agendamento', nullif(btrim(s.politica_agendamento), ''))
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
