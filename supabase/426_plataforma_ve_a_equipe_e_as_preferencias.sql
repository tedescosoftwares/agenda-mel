-- 426: a Plataforma vê em que pé está cada profissional e o que o salão já configurou
--
-- Na ficha do salão a equipe aparecia só como "Ativa/Saiu" e "sem conta". Não dava para separar a profissional
-- que o salão só cadastrou, a que recebeu o convite e ainda não abriu, e a que já entrou e arrumou as coisas dela.
-- plataforma_salao() passa a devolver, por profissional: a situação, o convite (criado, enviado, usado), quando
-- entrou e o último acesso, se ligou os avisos, serviços, dias, foto, bio, regra de aceite e permissões.
-- E 'preferencias': serviços ativos (e quantos sem profissional), dias de funcionamento e a assistente.
-- Só leitura, só para a equipe MIMO (eh_plataforma), como já era.

CREATE OR REPLACE FUNCTION public.plataforma_salao(salao uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case when public.eh_plataforma() then jsonb_build_object(
    'salao', (select to_jsonb(s) - 'brand_color' from public.salons s where s.id = salao),
    'dona', (select jsonb_build_object('nome', p.full_name, 'email', u.email, 'telefone', p.phone)
             from public.salons s left join public.profiles p on p.id = s.owner_id
             left join auth.users u on u.id = s.owner_id where s.id = salao),
    'equipe', (select coalesce(jsonb_agg(jsonb_build_object(
                 'id', p.id, 'nome', p.name, 'slug', p.slug, 'codigo', p.codigo, 'ativa', p.active,
                 'tem_conta', p.user_id is not null, 'telefone', p.phone,
                 -- 426: em que pé ela está (só cadastrada, convidada, entrou) e o que já foi configurado
                 'situacao', p.situacao, 'dona', p.user_id is not null and p.user_id = (select s.owner_id from public.salons s where s.id = salao),
                 'email', coalesce(nullif(p.email, ''), (select u.email from auth.users u where u.id = p.user_id)),
                 'especialidade', p.especialidade, 'vinculo', p.vinculo,
                 'criada_em', p.created_at, 'configurada_em', p.configurada_em, 'ativada_em', p.ativada_em, 'excluida_em', p.excluida_em,
                 'convite', (select jsonb_build_object('criado_em', ac.criado_em, 'enviado_em', ac.enviado_em, 'usado_em', ac.usado_em)
                             from public.acessos_equipe ac where ac.professional_id = p.id order by ac.criado_em desc limit 1),
                 'ultimo_acesso', (select u.last_sign_in_at from auth.users u where u.id = p.user_id),
                 'avisos_ligados', p.user_id is not null and exists (select 1 from public.push_subscriptions ps where ps.user_id = p.user_id),
                 'servicos', (select count(*) from public.professional_services ps join public.services sv on sv.id = ps.service_id where ps.professional_id = p.id and sv.active),
                 'servicos_nomes', (select coalesce(jsonb_agg(x.name order by x.name), '[]'::jsonb)
                                    from (select sv.name from public.professional_services ps join public.services sv on sv.id = ps.service_id
                                          where ps.professional_id = p.id and sv.active order by sv.name limit 8) x),
                 'dias', (select coalesce(jsonb_agg(h.weekday order by h.weekday), '[]'::jsonb) from public.professional_hours h where h.professional_id = p.id and h.open),
                 'usa_horario_salao', coalesce(p.usa_horario_salao, false),
                 'tem_foto', nullif(btrim(coalesce(p.photo_url, '')), '') is not null, 'tem_bio', nullif(btrim(coalesce(p.bio, '')), '') is not null,
                 'aceite_manual', p.aceite_manual, 'minutos_para_aceitar', p.minutos_para_aceitar, 'ao_expirar', p.ao_expirar,
                 'permissoes', p.permissoes,
                 'trouxe', (select count(*) from public.vinculos v where v.trazida_por = p.id and v.saiu_em is null),
                 'atendimentos', (select count(*) from public.appointments a where a.professional_id = p.id and a.status = 'concluido'))
                 order by p.active desc, p.name), '[]'::jsonb)
               from public.professionals p where p.salon_id = salao),
    -- 426: o que o salão já configurou e não está na linha dele (o resto vem em 'salao')
    'preferencias', jsonb_build_object(
      'servicos', (select count(*) from public.services sv where sv.salon_id = salao and sv.active),
      'servicos_sem_profissional', (select count(*) from public.services sv where sv.salon_id = salao and sv.active and not coalesce(sv.is_combo, false)
          and not exists (select 1 from public.professional_services ps join public.professionals p on p.id = ps.professional_id where ps.service_id = sv.id and p.active)),
      'dias', (select coalesce(jsonb_agg(jsonb_build_object('weekday', b.weekday, 'inicio', to_char(b.start_time, 'HH24:MI'), 'fim', to_char(b.end_time, 'HH24:MI')) order by b.weekday), '[]'::jsonb)
               from public.business_hours b where b.salon_id = salao and b.open),
      'assistente', (select jsonb_build_object('nome', a.nome, 'quando', a.quando, 'pode_marcar', a.pode_marcar, 'pode_remarcar', a.pode_remarcar, 'pode_cancelar', a.pode_cancelar)
                     from public.assistentes a where a.salon_id = salao)),
    'clientes', (select coalesce(jsonb_agg(jsonb_build_object(
                   'nome', pf.full_name, 'telefone', pf.phone, 'entrou_em', v.criado_em, 'como', v.como,
                   'trazida_por', (select name from public.professionals where id = v.trazida_por))
                   order by v.criado_em desc), '[]'::jsonb)
                 from (select * from public.vinculos where salon_id = salao and saiu_em is null order by criado_em desc limit 100) v
                 join public.profiles pf on pf.id = v.client_id),
    'ultimos', (select coalesce(jsonb_agg(jsonb_build_object(
                  'data', a.date, 'hora', to_char(a.start_time, 'HH24:MI'), 'status', a.status,
                  'servico', coalesce(a.service_name, sv.name), 'profissional', p.name,
                  'cliente', coalesce(pf.full_name, a.guest_name))
                  order by a.date desc, a.start_time desc), '[]'::jsonb)
                from (select * from public.appointments where salon_id = salao order by date desc, start_time desc limit 30) a
                left join public.services sv on sv.id = a.service_id
                left join public.professionals p on p.id = a.professional_id
                left join public.profiles pf on pf.id = a.client_id)
  ) end;
$function$;
