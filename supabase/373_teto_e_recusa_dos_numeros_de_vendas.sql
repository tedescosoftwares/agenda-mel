-- 373 · Os números de vendas ganham freio e passam a mostrar quando o WhatsApp recusa uma mensagem.
-- O que aconteceu: dois números de vendas foram restritos pelo WhatsApp ("conta restringida nos dispositivos
-- conectados") depois de muitas abordagens novas num dia (97 num, 29 no primeiro dia do outro). Durante a restrição a
-- Evolution aceita o envio, o WhatsApp recusa (erro 463) e o painel mostrava a mensagem como enviada.
-- 1) Teto de abordagens novas por dia, por número. "Abordagem nova" = a primeira mensagem de uma conversa. Sem teto
--    digitado, vale o aquecimento pela idade do número no sistema: 10 por dia nos 3 primeiros dias, 20 até o 7º,
--    30 até o 14º e 40 depois. São números prudentes, escolhidos por nós: o WhatsApp não publica um limite.
-- 2) A mensagem que o WhatsApp recusa fica marcada como "recusada", e o número que acabou de ter recusa fica 1 hora
--    sem iniciar conversa nova (insistir durante a restrição piora). Quem já está em conversa pode ser respondido.

alter table public.disparo_numeros add column if not exists teto_dia integer;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'disparo_numeros_teto_dia_check') then
    alter table public.disparo_numeros add constraint disparo_numeros_teto_dia_check check (teto_dia is null or teto_dia between 1 and 500);
  end if;
end $$;

alter table public.abordagem_mensagens drop constraint if exists abordagem_mensagens_status_check;
alter table public.abordagem_mensagens add constraint abordagem_mensagens_status_check
  check (status is null or status in ('enviado', 'entregue', 'lido', 'recusada'));

-- entregue e lida como antes; 'recusada' só entra em mensagem que ainda não tinha confirmação nenhuma
create or replace function public.abordagem_status(instancia_ text, msg_ text, status_ text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare n int;
begin
  if status_ not in ('enviado', 'entregue', 'lido', 'recusada') or coalesce(msg_, '') = '' then return false; end if;
  if status_ = 'recusada' then
    update public.abordagem_mensagens m set status = 'recusada'
      from public.abordagem_conversas c
     where c.id = m.conversa_id and c.instancia = instancia_ and m.msg_id = msg_ and m.direcao = 'equipe' and m.status is null;
  else
    update public.abordagem_mensagens m set status = status_
      from public.abordagem_conversas c
     where c.id = m.conversa_id and c.instancia = instancia_ and m.msg_id = msg_ and m.direcao = 'equipe'
       and array_position(array['enviado', 'entregue', 'lido'], status_) > coalesce(array_position(array['enviado', 'entregue', 'lido'], m.status), 0);
  end if;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- a situação de cada número de vendas hoje: abordagens novas, teto e se o WhatsApp está recusando
create or replace function public.abordagem_chips_dados()
returns table (instancia text, rotulo text, dias integer, teto integer, teto_automatico boolean, novas_hoje bigint, recusando boolean, ultima_recusa_em timestamptz)
language sql stable security definer set search_path to 'public' as $$
  with h as (select ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo' as ini)
  select d.instancia, d.rotulo, x.dias,
         coalesce(d.teto_dia, case when x.dias <= 3 then 10 when x.dias <= 7 then 20 when x.dias <= 14 then 30 else 40 end) as teto,
         d.teto_dia is null as teto_automatico,
         -- conversas deste número cuja primeira mensagem (nossa) saiu hoje
         (select count(*) from public.abordagem_conversas c
           where c.instancia = d.instancia and c.reiniciada_de is null
             and (select m.direcao = 'equipe' and m.em >= h.ini from public.abordagem_mensagens m where m.conversa_id = c.id order by m.id limit 1)) as novas_hoje,
         -- recusa na última hora sem nenhum envio confirmado depois dela
         coalesce(r.em > now() - interval '60 minutes' and not exists (
           select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
            where c.instancia = d.instancia and m.direcao = 'equipe' and m.status in ('enviado', 'entregue', 'lido') and m.em > r.em), false) as recusando,
         r.em as ultima_recusa_em
    from public.disparo_numeros d cross join h
    cross join lateral (select ((now() at time zone 'America/Sao_Paulo')::date - (d.criado_em at time zone 'America/Sao_Paulo')::date) + 1 as dias) x
    left join lateral (select max(m.em) as em from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
                        where c.instancia = d.instancia and m.direcao = 'equipe' and m.status = 'recusada' and m.em > now() - interval '24 hours') r on true
$$;
revoke execute on function public.abordagem_chips_dados() from public, anon, authenticated;
grant execute on function public.abordagem_chips_dados() to service_role;

-- para a tela (Números e Conversas)
create or replace function public.abordagem_chips_situacao()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select case when public.eh_plataforma() then coalesce((select jsonb_agg(to_jsonb(x) order by x.instancia) from public.abordagem_chips_dados() x), '[]'::jsonb) end
$$;
revoke execute on function public.abordagem_chips_situacao() from public, anon;
grant execute on function public.abordagem_chips_situacao() to authenticated, service_role;

-- antes de enviar: esta conversa pode receber mensagem por este número agora? Só a conversa que ainda não tem
-- mensagem nenhuma (a abordagem nova) é freada; resposta a quem já está em conversa passa sempre.
create or replace function public.abordagem_pode_abordar(instancia_ text, conversa_ uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare s record;
begin
  if exists (select 1 from public.abordagem_mensagens where conversa_id = conversa_) then return jsonb_build_object('ok', true); end if;
  select * into s from public.abordagem_chips_dados() where instancia = instancia_;
  if not found then return jsonb_build_object('ok', true); end if;
  if s.recusando then
    return jsonb_build_object('ok', false, 'motivo', 'recusando',
      'texto', 'O WhatsApp recusou as últimas mensagens do ' || s.rotulo || ' (conta restrita nos aparelhos conectados). Abordagens novas por ele ficam pausadas por 1 hora desde a última recusa: insistir durante a restrição piora. Quem já está em conversa pode ser respondido.');
  end if;
  if s.novas_hoje >= s.teto then
    return jsonb_build_object('ok', false, 'motivo', 'teto',
      'texto', 'O ' || s.rotulo || ' já fez ' || s.novas_hoje || ' abordagens novas hoje (teto de hoje: ' || s.teto || case when s.teto_automatico then ', aquecimento do dia ' || s.dias else '' end
               || '). Para proteger o número, as próximas ficam para amanhã ou saem por outro número. Respostas a quem já está em conversa continuam liberadas. O teto muda em Comercial › Números.');
  end if;
  return jsonb_build_object('ok', true, 'novas_hoje', s.novas_hoje, 'teto', s.teto);
end $$;
revoke execute on function public.abordagem_pode_abordar(text, uuid) from public, anon, authenticated;
grant execute on function public.abordagem_pode_abordar(text, uuid) to service_role;

-- o teto digitado em Números (vazio = volta para o aquecimento automático)
create or replace function public.disparo_numero_teto(instancia_ text, teto_ integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma mexe nos números'; end if;
  if teto_ is not null and (teto_ < 1 or teto_ > 500) then raise exception 'o teto vai de 1 a 500 abordagens novas por dia'; end if;
  update public.disparo_numeros set teto_dia = teto_ where instancia = instancia_;
  return jsonb_build_object('ok', found);
end $$;
revoke execute on function public.disparo_numero_teto(text, integer) from public, anon;
grant execute on function public.disparo_numero_teto(text, integer) to authenticated, service_role;
