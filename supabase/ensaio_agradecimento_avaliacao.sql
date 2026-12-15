-- Ensaio da 395 (5.90.2): o agradecimento de depois do atendimento pede a avaliação e leva para a tela de avaliar
-- aquele horário; modelo editado pela Plataforma continua valendo, com o {link} novo; os outros avisos não mudam
-- de link. Dados do banco de teste. Desfaz no fim.
begin;
do $$
declare a record; t text; base text;
begin
  select ap.id, ap.professional_id, ap.client_id, rtrim(s.app_url, '/') as base, split_part(p.name, ' ', 1) as prof, p.slug
    into a
    from public.appointments ap join public.professionals p on p.id = ap.professional_id join public.salons s on s.id = p.salon_id
   where ap.client_id is not null and ap.status = 'concluido' and s.app_url is not null limit 1;
  if a.id is null then raise exception 'falta um atendimento concluído de cliente com conta no banco de teste'; end if;
  update public.modelos_de_mensagem set texto = null where chave = 'pos_atendimento';

  t := public.montar_texto_whatsapp('pos_atendimento', 'Obrigada pela visita', 'x', a.id, a.professional_id, a.client_id);
  if t not like '%' || a.base || '/cliente/agendamento/' || a.id || '?avaliar=1' then raise exception 'A1: o link não é o de avaliar: %', t; end if;
  if t not like '%Obrigada pela visita%' and t not like '%obrigada pela visita%' then raise exception 'A2: sumiu o agradecimento: %', t; end if;
  if t not like '%como foi com ' || a.prof || '?%' then raise exception 'A3: não pede a avaliação: %', t; end if;
  if t like '%/p/' || a.slug || '%' then raise exception 'A4: ainda manda para a página da profissional'; end if;
  raise notice 'A o agradecimento pede a avaliação e o link abre a tela de avaliar aquele horário';

  update public.modelos_de_mensagem set texto = E'Oi, {nome}! Avalie aqui: {link}' where chave = 'pos_atendimento';
  t := public.montar_texto_whatsapp('pos_atendimento', 'Obrigada pela visita', 'x', a.id, a.professional_id, a.client_id);
  if t not like 'Oi, %! Avalie aqui: ' || a.base || '/cliente/agendamento/' || a.id || '?avaliar=1' then raise exception 'B1: o modelo editado não recebeu o link novo: %', t; end if;
  raise notice 'B modelo editado pela Plataforma continua valendo, com o {link} de avaliar';

  t := public.montar_texto_whatsapp('lembrete_agendamento', 'Lembrete', 'x', a.id, a.professional_id, a.client_id);
  if t like '%avaliar=1%' then raise exception 'C1: o lembrete ganhou o link de avaliar'; end if;
  t := public.montar_texto_whatsapp('pos_atendimento', 'Obrigada pela visita', 'x', null, a.professional_id, a.client_id);
  if t like '%avaliar=1%' or t is null then raise exception 'C2: sem horário, deveria ficar o texto de antes: %', t; end if;
  if (select padrao from public.modelos_de_mensagem where chave = 'pos_atendimento') not like '%como foi com {profissional}%' then raise exception 'C3: o padrão que a Plataforma vê não mudou'; end if;
  raise notice 'C os outros avisos não mudam; sem horário, o agradecimento fica como era';
  raise notice 'tudo certo';
end $$;
rollback;
