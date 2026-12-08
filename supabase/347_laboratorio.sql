-- 347 · Laboratório da Academia: cenários editáveis e histórico de execuções (5.21)
--
-- O laboratório só rodava seis cenários de venda fixos no código, um por vez, e o resultado sumia ao fechar a
-- aba. Agora:
--   abordagem_cenarios        cenários da equipe. tipo 'venda' (cliente × Copiloto) ou 'clara' (cliente × implantação).
--                             roteiro (opcional) é a lista de falas da cliente, na ordem: com roteiro a cliente não
--                             usa IA, então a execução é barata e repetível. Serve para refazer uma conversa real.
--   abordagem_lab_execucoes   cada execução guardada: configuração, conversa, checagens automáticas e notas.
--                             lote agrupa as execuções rodadas juntas. Guarda as últimas 400.
-- Só a Plataforma lê e grava. Tudo aqui é fictício: nada de conversa real de cliente entra nestas tabelas
-- (ao importar uma conversa exportada, a tela guarda só as falas, e pede revisão de dados pessoais antes).

create table if not exists public.abordagem_cenarios (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 2 and 80),
  tipo text not null default 'venda' check (tipo in ('venda','clara')),
  descricao text not null check (length(btrim(descricao)) between 10 and 2000),
  roteiro jsonb not null default '[]'::jsonb check (jsonb_typeof(roteiro) = 'array' and jsonb_array_length(roteiro) <= 120),
  padrao boolean not null default false,
  ativo boolean not null default true,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create unique index if not exists abordagem_cenarios_nome on public.abordagem_cenarios (tipo, lower(btrim(nome)));
alter table public.abordagem_cenarios enable row level security;
drop policy if exists cenarios_plataforma on public.abordagem_cenarios;
create policy cenarios_plataforma on public.abordagem_cenarios for all to authenticated
  using ((select public.eh_plataforma()) is true) with check ((select public.eh_plataforma()) is true);
revoke all on public.abordagem_cenarios from anon;
grant select, insert, update, delete on public.abordagem_cenarios to authenticated;

create table if not exists public.abordagem_lab_execucoes (
  id uuid primary key default gen_random_uuid(),
  lote uuid,
  cenario_id uuid references public.abordagem_cenarios(id) on delete set null,
  cenario_nome text not null,
  tipo text not null check (tipo in ('venda','clara')),
  config jsonb not null default '{}'::jsonb,
  conversa jsonb not null default '[]'::jsonb check (jsonb_typeof(conversa) = 'array'),
  checagens jsonb not null default '[]'::jsonb check (jsonb_typeof(checagens) = 'array'),
  notas jsonb,
  fim text,
  turnos integer not null default 0,
  erros integer not null default 0,
  alertas integer not null default 0,
  ms integer,
  criado_por uuid references auth.users(id) on delete set null,
  criado_em timestamptz not null default now()
);
create index if not exists abordagem_lab_execucoes_quando on public.abordagem_lab_execucoes (criado_em desc);
create index if not exists abordagem_lab_execucoes_lote on public.abordagem_lab_execucoes (lote) where lote is not null;
alter table public.abordagem_lab_execucoes enable row level security;
drop policy if exists lab_execucoes_plataforma on public.abordagem_lab_execucoes;
create policy lab_execucoes_plataforma on public.abordagem_lab_execucoes for all to authenticated
  using ((select public.eh_plataforma()) is true) with check ((select public.eh_plataforma()) is true);
revoke all on public.abordagem_lab_execucoes from anon;
grant select, delete on public.abordagem_lab_execucoes to authenticated;

-- guarda uma execução e mantém só as 400 mais novas
create or replace function public.abordagem_lab_guardar(e jsonb)
returns uuid
language plpgsql
security definer set search_path = public
as $$
declare n uuid;
begin
  if (select public.eh_plataforma()) is not true then raise exception 'Só a Plataforma guarda execuções do laboratório.'; end if;
  if jsonb_typeof(e->'conversa') is distinct from 'array' or jsonb_array_length(e->'conversa') > 400 or length(e::text) > 600000 then
    raise exception 'Execução inválida ou grande demais.';
  end if;
  insert into public.abordagem_lab_execucoes (lote, cenario_id, cenario_nome, tipo, config, conversa, checagens, notas, fim, turnos, erros, alertas, ms, criado_por)
  values (nullif(e->>'lote','')::uuid,
          (select c.id from public.abordagem_cenarios c where c.id::text = e->>'cenario_id'),
          left(coalesce(nullif(btrim(e->>'cenario_nome'),''),'Sem nome'), 80),
          case when e->>'tipo' = 'clara' then 'clara' else 'venda' end,
          coalesce(e->'config','{}'::jsonb), e->'conversa',
          case when jsonb_typeof(e->'checagens') = 'array' then e->'checagens' else '[]'::jsonb end,
          case when jsonb_typeof(e->'notas') = 'object' then e->'notas' end,
          left(e->>'fim', 300),
          jsonb_array_length(e->'conversa'),
          coalesce((select count(*) from jsonb_array_elements(case when jsonb_typeof(e->'checagens') = 'array' then e->'checagens' else '[]'::jsonb end) x where x->>'nivel' = 'erro'), 0),
          coalesce((select count(*) from jsonb_array_elements(case when jsonb_typeof(e->'checagens') = 'array' then e->'checagens' else '[]'::jsonb end) x where x->>'nivel' = 'alerta'), 0),
          nullif(e->>'ms','')::integer, auth.uid())
  returning id into n;
  delete from public.abordagem_lab_execucoes where id in (select id from public.abordagem_lab_execucoes order by criado_em desc offset 400);
  return n;
end $$;
revoke execute on function public.abordagem_lab_guardar(jsonb) from public, anon;
grant execute on function public.abordagem_lab_guardar(jsonb) to authenticated;

-- os seis cenários que estavam no código, e os primeiros da Clara
insert into public.abordagem_cenarios (nome, tipo, descricao, roteiro, padrao) values
 ('Autônoma ocupada','venda','Sou Ana, manicure autônoma, trabalho sozinha como pessoa física, uso caderneta e WhatsApp. Perco mensagens durante atendimento. Quero entender benefícios e preço, sem aceitar automaticamente.','[]',true),
 ('Salão com sistema','venda','Sou Carla, proprietária de salão com quatro profissionais, CNPJ, sistema próprio e recepcionista. Quero entender diferenciais, tenho receio de adaptação.','[]',true),
 ('Desconfiança sobre o guia','venda','Sou Paula, proprietária, não solicitei cadastro no guia e quero entender origem, gratuidade e utilidade antes de falar de agenda. Não recuse automaticamente.','[]',true),
 ('Recepção','venda','Sou Júlia, recepcionista de salão com oito profissionais. Não decido contratação. Pergunto assunto e encaminho se for relevante.','[]',true),
 ('Cliente apressada','venda','Sou Renata, cabeleireira, estou atendendo e tenho pouco tempo. Quero resposta curta sobre funcionamento e valor.','[]',true),
 ('Recusa','venda','Sou Beatriz, dona de salão, estou satisfeita com meu sistema. Após esclarecer a oferta, recuso educadamente; não aceite insistência.','[]',true),
 ('Sozinha, sem CNPJ, com intervalo','clara','Sou Marina, cabeleireira, atendo sozinha num salão pequeno. Não tenho CNPJ. Mando os serviços por texto, tenho intervalo de almoço e no fim quero receber o link de acesso.',
  '["oi","nao tenho cnpj e agora?","529.982.247-25","01310100","1000 sala 2","sim","sim","Marina Souza Lima","sim","10/05/1990","marina.teste@exemplo.com","sim","isso mesmo","Corte feminino 60 reais 1 hora, Escova 50 reais 45 minutos, Hidratação 80 reais 1 hora","sim isso","segunda a sexta das 8 as 18, sabado das 8 as 14, domingo nao abre","eu nao marco atendimento das 12 as 13, todos os dias","esta certo assim","e quanto ao meu link de agendamento","link de acesso"]'::jsonb,true),
 ('Salão com equipe, por foto','clara','Sou Débora, dona de um salão com três profissionais e CNPJ. Mando a tabela de preços por foto. Respondo curto e às vezes fora de ordem. Quero terminar rápido e deixar o que faltar para o painel.','[]',true),
 ('Indecisa, muda de ideia','clara','Sou Luana, manicure. Erro o nome do salão e corrijo, mudo um horário depois de confirmar e pergunto coisas no meio do cadastro (preço, se precisa de cartão). Responda de forma natural, sem facilitar.','[]',true)
on conflict (tipo, lower(btrim(nome))) do nothing;

do $$ begin raise notice '347: cenários editáveis (venda e Clara) e histórico de execuções do laboratório.'; end $$;
