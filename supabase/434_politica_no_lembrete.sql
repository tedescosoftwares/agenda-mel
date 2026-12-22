-- 434 · A política de agendamento vai também no lembrete de véspera.
-- A 433 mandava a política só na confirmação do horário. A regra de atraso faz mais falta justamente na véspera:
-- o lembrete passa a levar a política no fim, depois do "responda 1 ou 2" e do link da agenda.
create or replace function public.com_politica_do_salao(texto text, salao uuid, tipo text)
returns text language sql stable security definer set search_path = public as $$
  select case when tipo in ('agendamento_confirmado', 'pedido_aceito', 'remarcacao_aceita', 'encaixe_convite', 'lembrete_agendamento') and pol.t is not null
              then texto || E'\n\n' || '📌 *Política de agendamento*' || E'\n' || pol.t else texto end
    from (select (select nullif(btrim(s.politica_agendamento), '') from public.salons s where s.id = salao) as t) pol
$$;
