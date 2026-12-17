-- MODELO: consulta antes da implantação por script (acompanha modelo_implantacao_por_script.sql). Só lê: não grava nem muda nada.
-- 1. Troque o texto da linha "busca" pelo nome do salão (ou da dona), como está na MIMO.
-- 2. Rode no SQL Editor do Supabase.
-- 3. Copie a célula do resultado e mande de volta.
-- O resultado não traz e-mail, telefone nem documento: só o nome do salão, o primeiro nome da dona e o que já existe
-- no painel (serviços, categorias, horários, agenda do período).
with busca as (select 'Studio do Exemplo'::text as texto, date '2030-01-01' as de, date '2030-01-31' as ate),
limpa as (select lower(translate(btrim(texto), 'áàãâäéèêëíìîïóòõôöúùûüç', 'aaaaaeeeeiiiiooooouuuuc')) as alvo, de, ate from busca),
achados as (
  select s.*, p.full_name as dona_nome
    from public.salons s left join public.profiles p on p.id = s.owner_id, limpa
   where s.owner_id is not null and length(limpa.alvo) >= 3
     and (lower(translate(s.name, 'áàãâäéèêëíìîïóòõôöúùûüçÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc')) like '%' || limpa.alvo || '%'
       or lower(translate(coalesce(p.full_name, ''), 'áàãâäéèêëíìîïóòõôöúùûüçÁÀÃÂÄÉÈÊËÍÌÎÏÓÒÕÔÖÚÙÛÜÇ', 'aaaaaeeeeiiiiooooouuuucaaaaaeeeeiiiiooooouuuuc')) like '%' || limpa.alvo || '%')
   order by s.created_at desc limit 5
)
select jsonb_pretty(jsonb_build_object(
  'consulta', jsonb_build_object('busca', (select texto from busca), 'agora_em_sao_paulo', to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI'), 'saloes_encontrados', (select count(*) from achados)),
  -- o que o script de implantação usa precisa existir neste banco
  'banco', jsonb_build_object(
    'encaixar_atendimento', to_regprocedure('public.encaixar_atendimento(uuid,uuid,date,time without time zone,text,text,uuid,integer)') is not null,
    'adicionar_servico_ao_horario', to_regprocedure('public.adicionar_servico_ao_horario(uuid,uuid)') is not null,
    'dona_atender', to_regprocedure('public.dona_atender(uuid,boolean)') is not null,
    'onboarding_horarios', to_regprocedure('public.onboarding_horarios(uuid,jsonb)') is not null,
    'silenciar_gatilho', to_regprocedure('public.silenciar_gatilho()') is not null,
    'coluna_ficha_no_atendimento', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'appointments' and column_name = 'ficha_id'),
    'coluna_subcategoria', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'categorias_de_servico' and column_name = 'pai_id'),
    'cliente_sem_whatsapp', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'salao_clientes' and column_name = 'sem_whatsapp'),
    'categoria_unhas', (select jsonb_build_object('id', c.id, 'ativa', c.ativa) from public.categorias_de_servico c where c.salon_id is null and c.slug = 'unhas')),
  'saloes', coalesce((select jsonb_agg(jsonb_build_object(
    'id', a.id, 'nome', a.name, 'cidade', a.city, 'criado_em', to_char(a.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'), 'ativo', a.active, 'tipo', a.tipo,
    'dona_primeiro_nome', split_part(btrim(coalesce(a.dona_nome, '')), ' ', 1),
    'configuracao_inicial', jsonb_build_object('concluida', a.onboarding_concluido_em is not null, 'passo', a.onboarding_passo, 'dona_atende', a.dona_atende),
    'assinatura', (select jsonb_build_object('situacao', x.situacao, 'teste_comecou', x.teste_comecou_em is not null, 'teste_ate', to_char(x.teste_ate at time zone 'America/Sao_Paulo', 'DD/MM/YYYY')) from public.assinaturas x where x.salon_id = a.id),
    'categorias_escolhidas', coalesce((select jsonb_agg(c.nome order by c.ordem) from public.categorias_de_servico c where c.id = any (coalesce(a.categorias_escolhidas, '{}'::uuid[]))), '[]'::jsonb),
    'categorias_do_salao', coalesce((select jsonb_agg(jsonb_build_object('nome', c.nome, 'dentro_de', m.nome) order by c.nome) from public.categorias_de_servico c left join public.categorias_de_servico m on m.id = c.pai_id where c.salon_id = a.id), '[]'::jsonb),
    'servicos', coalesce((select jsonb_agg(jsonb_build_object('nome', v.name, 'preco', v.price, 'min', v.duration_minutes, 'ativo', v.active, 'categoria', c.nome) order by v.name) from (select * from public.services where salon_id = a.id order by name limit 60) v left join public.categorias_de_servico c on c.id = v.categoria_id), '[]'::jsonb),
    'profissionais', coalesce((select jsonb_agg(jsonb_build_object('primeiro_nome', split_part(btrim(p.name), ' ', 1), 'e_a_dona', p.user_id = a.owner_id, 'tem_conta', p.user_id is not null, 'situacao', p.situacao, 'ativa', p.active, 'usa_horario_do_salao', p.usa_horario_salao,
        'servicos', (select count(*) from public.professional_services ps where ps.professional_id = p.id)) order by p.created_at) from public.professionals p where p.salon_id = a.id), '[]'::jsonb),
    'horario_de_funcionamento', coalesce((select jsonb_agg(jsonb_build_object('dia', h.weekday, 'aberto', h.open, 'de', to_char(h.start_time, 'HH24:MI'), 'ate', to_char(h.end_time, 'HH24:MI')) order by h.weekday) from public.business_hours h where h.salon_id = a.id), '[]'::jsonb),
    'clientes_cadastradas', (select count(*) from public.salao_clientes c where c.salon_id = a.id),
    'agenda_no_periodo', jsonb_build_object('de', (select de from limpa), 'ate', (select ate from limpa),
      'atendimentos', (select count(*) from public.appointments ap, limpa where ap.salon_id = a.id and ap.date between limpa.de and limpa.ate and ap.status not in ('cancelado', 'faltou')),
      'lista', coalesce((select jsonb_agg(jsonb_build_object('dia', to_char(q.date, 'DD/MM'), 'de', to_char(q.start_time, 'HH24:MI'), 'ate', to_char(q.end_time, 'HH24:MI'), 'cliente', split_part(btrim(coalesce(q.guest_name, 'com conta')), ' ', 1), 'servico', q.service_name, 'status', q.status, 'importado', coalesce(q.notes like 'Importado do calendário%', false)) order by q.date, q.start_time)
                 from (select ap.* from public.appointments ap, limpa where ap.salon_id = a.id and ap.date between limpa.de and limpa.ate and ap.status not in ('cancelado', 'faltou') order by ap.date, ap.start_time limit 120) q), '[]'::jsonb),
      'horarios_fechados', coalesce((select jsonb_agg(jsonb_build_object('dia', to_char(b.date, 'DD/MM'), 'de', to_char(b.start_time, 'HH24:MI'), 'ate', to_char(b.end_time, 'HH24:MI'), 'dia_inteiro', b.all_day, 'motivo', b.reason) order by b.date) from public.professional_blocks b join public.professionals p on p.id = b.professional_id, limpa where p.salon_id = a.id and b.kind = 'data' and b.date between limpa.de and limpa.ate), '[]'::jsonb))
  ) order by a.created_at desc) from achados a), '[]'::jsonb),
  -- não achou? os dez salões mais novos, para localizar o nome certo
  'se_nao_achou_os_mais_novos', case when (select count(*) from achados) = 0 then (select jsonb_agg(jsonb_build_object('nome', s.name, 'cidade', s.city, 'criado_em', to_char(s.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY'), 'servicos', (select count(*) from public.services v where v.salon_id = s.id)) order by s.created_at desc) from (select * from public.salons where owner_id is not null order by created_at desc limit 10) s) end
)) as resultado;
