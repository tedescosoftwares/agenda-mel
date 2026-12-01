-- 308 · Mensagens recebidas: o salão vê só o que o sistema tratou (5.7)
--
-- A aba WhatsApp › Mensagens mostrava ao salão TUDO o que chegava no número dele, inclusive conversa que ninguém do
-- sistema respondeu (assistente desligada, número na lista "não responder", gente da equipe, conversa pessoal).
-- Isso dá a impressão de que a MIMO lê a conversa da cliente. Passa a valer:
--
--   dona, admin, recepção   só as mensagens que o sistema tratou:
--                             · a resposta mexeu na agenda ou na conversa de marcar (confirmou, cancelou, remarcou,
--                               pediu para sair, quis agendar, resposta de aceite, o menu de marcar, conversa encerrada)
--                             · a IA leu a mensagem (via = 'ia')
--                             · a assistente respondeu esse número nas 2 horas seguintes (a resposta dela na fila)
--   Plataforma              tudo, como antes (a página do salão na Plataforma e o modo master)
--
-- Nada é apagado: só muda o que a função devolve para quem não é da Plataforma.

create or replace function public.leituras_recentes(salao uuid, quantas integer default 20)
returns table (quando timestamptz, telefone text, texto text, entendeu text, via text, intencao text)
language sql
stable
security definer set search_path = public
as $$
  select i.recebido_em, i.telefone, i.texto, i.acao, i.via, i.intencao_ia
  from public.whatsapp_inbox i
  where salao is not null
    and (public.is_admin_do_salao(salao) or public.eh_plataforma())
    and (
      i.salon_id = salao
      or (i.salon_id is null and (
        exists (select 1 from public.appointments a where a.id = i.appointment_id and a.salon_id = salao)
        or (i.appointment_id is null and exists (
          select 1 from public.message_outbox o
           where o.telefone = i.telefone and o.salon_id = salao and o.status in ('enviado', 'entregue', 'lido')
             and o.criado_em <= i.recebido_em and o.criado_em > i.recebido_em - interval '3 days'))
      ))
    )
    and (
      public.eh_plataforma() is true
      or i.acao in ('confirmado', 'cancelado', 'remarcado', 'sair', 'quer_agendar', 'conversa_encerrada')
      or i.acao like 'aceite%' or i.acao like 'bot%'
      or i.via = 'ia'
      or exists (
        select 1 from public.message_outbox r
         where r.salon_id = salao and r.telefone = i.telefone and r.kind in ('agente', 'resposta_do_bot')
           and r.criado_em >= i.recebido_em and r.criado_em < i.recebido_em + interval '2 hours')
    )
  order by i.recebido_em desc
  limit greatest(1, least(coalesce(quantas, 20), 100));
$$;
revoke execute on function public.leituras_recentes(uuid, integer) from public, anon;
grant execute on function public.leituras_recentes(uuid, integer) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '308: leituras_recentes mostra ao salão só o que o sistema tratou; a Plataforma vê tudo'; end $$;
