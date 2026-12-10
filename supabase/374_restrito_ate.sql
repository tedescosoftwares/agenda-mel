-- 374 · "Restrito até": o prazo da restrição do WhatsApp, copiado pela equipe do aviso que aparece no celular do chip.
-- A Evolution que usamos não informa esse prazo (o Baileys só passou a ler na 7.0.0-rc10). Enquanto isso, quem vê o
-- aviso no WhatsApp digita quanto falta; o número fica sem iniciar conversa nova até a hora marcada (sem ficar tentando,
-- que é o que não convém durante a restrição) e a tela mostra a contagem. Passado o prazo, a marca deixa de valer sozinha.

alter table public.disparo_numeros add column if not exists restrito_ate timestamptz;

drop function if exists public.abordagem_chips_dados();
-- a situação de cada número de vendas hoje: abordagens novas, teto, se o WhatsApp está recusando e até quando está restrito
create or replace function public.abordagem_chips_dados()
returns table (instancia text, rotulo text, dias integer, teto integer, teto_automatico boolean, novas_hoje bigint, recusando boolean, ultima_recusa_em timestamptz, restrito_ate timestamptz)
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
         r.em as ultima_recusa_em,
         -- 374: o prazo que a equipe copiou do aviso do WhatsApp; vencido, deixa de valer sozinho
         case when d.restrito_ate > now() then d.restrito_ate end as restrito_ate
    from public.disparo_numeros d cross join h
    cross join lateral (select ((now() at time zone 'America/Sao_Paulo')::date - (d.criado_em at time zone 'America/Sao_Paulo')::date) + 1 as dias) x
    left join lateral (select max(m.em) as em from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
                        where c.instancia = d.instancia and m.direcao = 'equipe' and m.status = 'recusada' and m.em > now() - interval '24 hours') r on true
$$;
revoke execute on function public.abordagem_chips_dados() from public, anon, authenticated;
grant execute on function public.abordagem_chips_dados() to service_role;

-- antes de enviar: esta conversa pode receber mensagem por este número agora? Só a conversa que ainda não tem
-- mensagem nenhuma (a abordagem nova) é freada; resposta a quem já está em conversa passa sempre.
create or replace function public.abordagem_pode_abordar(instancia_ text, conversa_ uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare s record;
begin
  if exists (select 1 from public.abordagem_mensagens where conversa_id = conversa_) then return jsonb_build_object('ok', true); end if;
  select * into s from public.abordagem_chips_dados() where instancia = instancia_;
  if not found then return jsonb_build_object('ok', true); end if;
  if s.restrito_ate is not null then
    return jsonb_build_object('ok', false, 'motivo', 'restrito', 'ate', s.restrito_ate,
      'texto', 'O ' || s.rotulo || ' está marcado como restrito pelo WhatsApp até ' || to_char(s.restrito_ate at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI')
               || '. Abordagens novas por ele ficam pausadas até lá. Quem já está em conversa pode ser respondido. Se o WhatsApp já liberou, tire a marca em Comercial › Números.');
  end if;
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

-- marca (ou tira, com nulo) a restrição de um número; o prazo vai de agora até 30 dias
create or replace function public.disparo_numero_restrito(instancia_ text, ate_ timestamptz)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma mexe nos números'; end if;
  if ate_ is not null and (ate_ <= now() or ate_ > now() + interval '30 days') then raise exception 'o prazo precisa ser daqui para a frente, até 30 dias'; end if;
  update public.disparo_numeros set restrito_ate = ate_ where instancia = instancia_;
  return jsonb_build_object('ok', found, 'restrito_ate', ate_);
end $$;
revoke execute on function public.disparo_numero_restrito(text, timestamptz) from public, anon;
grant execute on function public.disparo_numero_restrito(text, timestamptz) to authenticated, service_role;
