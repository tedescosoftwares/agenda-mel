-- 356 · Comercial › Solicitações: responder de verdade, por e-mail em nome da MIMO ou pelo WhatsApp dos chips.
-- Até aqui a equipe só tinha um link para o WhatsApp do próprio celular e um "mailto:". Agora cada solicitação
-- (reivindicação, quero marcar, correção, remoção) pode receber:
--   · um e-mail da MIMO, pela mesma fila dos outros e-mails (email_outbox, Resend), com o molde da casa;
--   · uma conversa pelo WhatsApp de um chip de vendas (a tela usa o envio do Copiloto e só registra aqui).
-- Tudo o que sai fica anotado em guia_interesse_contatos, para a equipe ver o que já foi dito e por quem.
-- O e-mail só vai para o endereço que a própria pessoa deixou na solicitação.

create table if not exists public.guia_interesse_contatos (
  id uuid primary key default gen_random_uuid(),
  interesse_id uuid not null references public.guia_interesses(id) on delete cascade,
  canal text not null check (canal in ('email', 'whatsapp')),
  assunto text,
  texto text not null,
  email_id uuid,
  conversa_id uuid,
  por uuid default auth.uid(),
  criado_em timestamptz not null default now()
);
create index if not exists guia_interesse_contatos_interesse on public.guia_interesse_contatos (interesse_id, criado_em desc);
alter table public.guia_interesse_contatos enable row level security;
drop policy if exists guia_interesse_contatos_plataforma on public.guia_interesse_contatos;
create policy guia_interesse_contatos_plataforma on public.guia_interesse_contatos for select using (public.eh_plataforma());
revoke all on public.guia_interesse_contatos from anon;
grant select on public.guia_interesse_contatos to authenticated;

-- o e-mail em nome da MIMO para quem fez a solicitação
create or replace function public.guia_solicitacao_email(interesse_ uuid, assunto_ text, mensagem_ text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  i public.guia_interesses%rowtype;
  salao text;
  ass text := btrim(regexp_replace(coalesce(assunto_, ''), '[\r\n]+', ' ', 'g'));
  msg text := btrim(coalesce(mensagem_, ''));
  primeiro text;
  corpo text;
  rodape text;
  eid uuid;
  cid uuid;
begin
  if not public.eh_plataforma() then raise exception 'só a equipe da MIMO responde solicitações'; end if;
  select * into i from public.guia_interesses where id = interesse_;
  if not found then raise exception 'solicitação não encontrada'; end if;
  if i.email is null or i.email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'esta solicitação não tem e-mail'; end if;
  if char_length(ass) < 3 or char_length(ass) > 150 then raise exception 'o assunto precisa ter de 3 a 150 letras'; end if;
  if char_length(msg) < 10 or char_length(msg) > 4000 then raise exception 'a mensagem precisa ter de 10 a 4000 letras'; end if;
  select l.nome into salao from public.guia_lugares l where l.id = i.lugar_id;
  -- a primeira palavra do nome, só se parecer um nome
  primeiro := (select p from (select nullif(split_part(btrim(coalesce(i.nome, '')), ' ', 1), '') as p) x where p ~ '^[[:alpha:]''-]{2,30}$');
  corpo := '<p style="font-size:15px;line-height:1.6;margin:0 0 14px;color:#3d3d44">' || replace(public.escapar_html(msg), E'\n', '<br>') || '</p>'
        || '<p style="font-size:14px;line-height:1.5;margin:18px 0 0;color:#3d3d44">Equipe MIMO</p>';
  rodape := 'Você recebe este e-mail porque deixou este endereço numa solicitação sobre a página de '
            || coalesce(nullif(btrim(salao), ''), 'um salão') || ' no guia de salões da MIMO. Para responder, é só responder este e-mail.';
  eid := public.enfileirar_email(i.email, ass, public.email_layout(public.escapar_html(primeiro), corpo, null, null, rodape), 'solicitacao',
           coalesce(primeiro || E',\n\n', '') || msg || E'\n\nEquipe MIMO\n\n' || rodape, i.nome, null);
  if eid is null then raise exception 'este endereço de e-mail não recebe mensagens'; end if;
  insert into public.guia_interesse_contatos (interesse_id, canal, assunto, texto, email_id) values (i.id, 'email', ass, msg, eid) returning id into cid;
  return jsonb_build_object('ok', true, 'id', cid, 'email_id', eid, 'para', i.email);
end $$;

-- a anotação de uma mensagem que saiu pelo WhatsApp de um chip (o envio em si é o do Copiloto)
create or replace function public.guia_solicitacao_whats(interesse_ uuid, texto_ text, conversa_ uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare cid uuid;
begin
  if not public.eh_plataforma() then raise exception 'só a equipe da MIMO responde solicitações'; end if;
  if not exists (select 1 from public.guia_interesses where id = interesse_) then raise exception 'solicitação não encontrada'; end if;
  if char_length(btrim(coalesce(texto_, ''))) < 1 then raise exception 'mensagem vazia'; end if;
  insert into public.guia_interesse_contatos (interesse_id, canal, texto, conversa_id) values (interesse_, 'whatsapp', left(btrim(texto_), 4000), conversa_) returning id into cid;
  return jsonb_build_object('ok', true, 'id', cid);
end $$;

-- o que já foi enviado, para a tela (com a situação de cada e-mail na fila)
create or replace function public.guia_solicitacao_contatos()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when not public.eh_plataforma() then '[]'::jsonb else coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'interesse_id', c.interesse_id, 'canal', c.canal, 'assunto', c.assunto, 'texto', c.texto,
             'conversa_id', c.conversa_id, 'criado_em', c.criado_em, 'por', p.full_name,
             'email_status', e.status, 'email_erro', e.erro) order by c.criado_em desc)
      from (select * from public.guia_interesse_contatos order by criado_em desc limit 1000) c
      left join public.email_outbox e on e.id = c.email_id
      left join public.profiles p on p.id = c.por), '[]'::jsonb) end
$$;

revoke all on function public.guia_solicitacao_email(uuid, text, text) from public, anon;
revoke all on function public.guia_solicitacao_whats(uuid, text, uuid) from public, anon;
revoke all on function public.guia_solicitacao_contatos() from public, anon;
grant execute on function public.guia_solicitacao_email(uuid, text, text) to authenticated;
grant execute on function public.guia_solicitacao_whats(uuid, text, uuid) to authenticated;
grant execute on function public.guia_solicitacao_contatos() to authenticated;
