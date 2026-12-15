-- 395: a mensagem de depois do atendimento, no WhatsApp do salão, passa a agradecer E pedir a avaliação.
--
-- Antes, o agradecimento ("Obrigada pela visita") levava para a página pública da profissional, e o pedido de
-- avaliação ("Como foi com a Ana?") saía uma hora depois só pelo app: no WhatsApp o link de avaliar nunca chegava.
-- Agora é uma mensagem só, na hora em que o atendimento é concluído, e o link abre a tela de avaliar aquele horário
-- (/cliente/agendamento/<id>?avaliar=1). O aviso do app de uma hora depois continua igual.
--
-- montar_texto_whatsapp é a mesma da 246, com três mudanças: lê o nome do salão, troca o {link} do agradecimento
-- pelo de avaliar, e escreve o texto novo quando a Plataforma não editou o modelo. Modelo editado continua valendo,
-- já com o {link} novo.

CREATE OR REPLACE FUNCTION public.montar_texto_whatsapp(tipo text, titulo text, corpo text, appt uuid, prof uuid, cliente uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d_data date; d_hora time; servico text;
  prof_nome text; prof_slug text; base text; prazo integer;
  link text; link_app text; nome_cliente text; nome_na_agenda text; tel_na_agenda text;
  quando text; quando_longo text; origem uuid; antes_data date; antes_hora time; quando_antes text;
  desistiu boolean := false;
  chave text := tipo; editado text; vars jsonb;
  nome_salao text;
  dias text[] := array['domingo','segunda','terça','quarta','quinta','sexta','sábado'];
begin
  if appt is not null then
    select ap.date, ap.start_time, coalesce(ap.service_name, s.name), ap.professional_id, ap.remarca_de,
           nullif(btrim(coalesce(cl.full_name, '')), ''), cl.phone
      into d_data, d_hora, servico, prof, origem, nome_na_agenda, tel_na_agenda
    from public.appointments ap
    left join public.services s on s.id = ap.service_id
    left join public.profiles cl on cl.id = ap.client_id
    where ap.id = appt;
    if origem is not null then
      select o.date, o.start_time into antes_data, antes_hora from public.appointments o where o.id = origem;
      if antes_data is not null then
        quando_antes := dias[extract(dow from antes_data)::int + 1] || ', ' || to_char(antes_data, 'DD/MM') || ' às ' || to_char(antes_hora, 'HH24:MI');
      end if;
    end if;
    select exists (select 1 from public.aceites where appointment_id = appt and resultado = 'desistiu') into desistiu;
  end if;
  if prof is not null then
    select pr.name, pr.slug, rtrim(sl.app_url, '/'), pr.minutos_para_aceitar, nullif(btrim(sl.name), '') into prof_nome, prof_slug, base, prazo, nome_salao
    from public.professionals pr join public.salons sl on sl.id = pr.salon_id where pr.id = prof;
  end if;
  if cliente is not null then
    select nullif(split_part(coalesce(full_name, ''), ' ', 1), '') into nome_cliente from public.profiles where id = cliente;
  end if;
  if base is not null then
    link_app := base || '/';
    if prof_slug is not null then link := base || '/p/' || prof_slug; end if;
  end if;
  -- 395: o agradecimento de depois do atendimento também pede a avaliação; o link abre a tela de avaliar aquele horário
  if tipo = 'pos_atendimento' and appt is not null and base is not null then
    link := base || '/cliente/agendamento/' || appt || '?avaliar=1';
  end if;
  if d_data is not null then
    quando := to_char(d_data, 'DD/MM') || ' às ' || to_char(d_hora, 'HH24:MI');
    quando_longo := dias[extract(dow from d_data)::int + 1] || ', ' || quando;
  end if;

  -- a variante certa da chave
  if tipo = 'pedido_de_aceite' and quando_antes is not null then chave := 'pedido_de_aceite_remarcacao';
  elsif tipo = 'novo_agendamento' and quando_antes is not null then chave := 'novo_agendamento_remarcacao';
  elsif tipo = 'cancelou_comigo' and desistiu and quando_antes is not null then chave := 'cancelou_comigo_desistiu_remarcacao';
  elsif tipo = 'cancelou_comigo' and desistiu then chave := 'cancelou_comigo_desistiu';
  end if;

  editado := public.modelo_editado(chave);
  if editado is null then
    if tipo = 'pos_atendimento' and appt is not null and link is not null then
      return '💅 *' || public.titulo_com_salao(nome_salao, 'Obrigada pela visita!') || '*' || E'\n\n'
        || coalesce('Oi, ' || nome_cliente || '! ', '') || 'Esperamos que tenha gostado.' || E'\n\n'
        || 'Conta pra gente como foi' || coalesce(' com ' || nullif(split_part(btrim(prof_nome), ' ', 1), ''), '') || '? Leva 10 segundos:' || E'\n'
        || '⭐ ' || link;
    end if;
    -- tipo desconhecido com modelo próprio (aviso novo): usa o padrão do modelo
    if not exists (select 1 from public.modelos_de_mensagem where public.modelos_de_mensagem.chave = tipo)
       or tipo in ('pedido_de_aceite','novo_agendamento','cancelou_comigo','profissional_cancelou','pedido_aceito','pedido_recusado',
                   'remarcacao_aceita','remarcacao_recusada','lembrete_agendamento','agendamento_confirmado','agendamento_cancelado',
                   'convite_retorno','pos_atendimento','vaga_disponivel','agenda_adiantada') then
      return public.montar_texto_padrao(tipo, titulo, corpo, appt, prof, cliente);
    end if;
    select m.padrao into editado from public.modelos_de_mensagem m where m.chave = tipo;
    if editado is null or editado = '' then
      return public.montar_texto_padrao(tipo, titulo, corpo, appt, prof, cliente);
    end if;
  end if;

  vars := jsonb_build_object(
    'nome', nome_cliente, 'nome_agenda', coalesce(nome_na_agenda, 'Cliente'), 'telefone_cliente', tel_na_agenda,
    'servico', coalesce(servico, 'Atendimento'), 'profissional', coalesce(prof_nome, 'profissional'),
    'quando', quando, 'quando_longo', quando_longo, 'quando_antes', quando_antes,
    'prazo', coalesce(prazo, 120)::text, 'link', link, 'link_app', link_app,
    'titulo', case when tipo = 'lembrete_agendamento' and appt is not null then public.titulo_do_lembrete(appt) else titulo end, 'corpo', corpo);
  return public.renderizar_modelo(editado, vars);
end;
$function$
;

-- o padrão que a Plataforma vê em Mensagens (e para onde "restaurar o padrão" volta)
update public.modelos_de_mensagem
   set padrao = E'💅 *Obrigada pela visita!*\n\nOi, {nome}! Esperamos que tenha gostado.\n\nConta pra gente como foi com {profissional}? Leva 10 segundos:\n⭐ {link}',
       descricao = 'Depois do atendimento: agradece e pede a avaliação. O {link} abre a tela de avaliar aquele horário.',
       variaveis = array['nome', 'profissional', 'link']
 where chave = 'pos_atendimento';

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('395_agradecimento_pede_avaliacao.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '395: o agradecimento de depois do atendimento pede a avaliação, com o link de avaliar'; end $$;
