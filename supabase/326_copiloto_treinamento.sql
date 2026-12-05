-- 326: treinamento comercial e diagnóstico de sugestões, exclusivamente Plataforma.
create table if not exists public.abordagem_treinamento (
 id integer primary key check(id=1), conteudo jsonb not null,
 revisao bigint not null default 1, atualizado_em timestamptz not null default now(), atualizado_por uuid
);
insert into public.abordagem_treinamento(id,conteudo) values(1,$treino${"produto":"A MIMO oferece guia de salões, agenda online, link e QR Code de agendamento, assistente de WhatsApp, gestão de serviços, profissionais e horários, confirmações e lembretes. Clientes podem agendar pelo link conforme a disponibilidade configurada.","condicoes":"Não informar preços, duração do teste ou condições de contratação sem confirmação da equipe. Não prometer resultados, novos clientes ou economia garantida.","limites":"Hoje não existe demonstração interativa pronta para oferecer. Não ofereça demo, demonstração, vídeo, reunião ou material que a equipe não tenha confirmado. Não invente links, funcionalidades, descontos ou ofertas.","estrategia":"Venda consultiva. Responda à pergunta primeiro, descubra uma necessidade por vez e conecte os benefícios reais da MIMO ao negócio. Não encerre uma conversa aberta por excesso de cautela. Respeite recusas e pedidos de não contato. Quando houver interesse, pergunte se deseja conhecer melhor a plataforma ou iniciar a configuração, sem prometer recurso indisponível.","exemplos":"Cliente: Do que se trata? Resposta: A MIMO ajuda salões a organizar horários e facilita os agendamentos pelo WhatsApp e pelo link online. Hoje vocês organizam os horários pelo WhatsApp ou usam algum sistema?"}$treino$::jsonb) on conflict(id) do nothing;
create table if not exists public.abordagem_analises (
 id uuid primary key default gen_random_uuid(), conversa_id uuid not null references public.abordagem_conversas(id) on delete cascade,
 ultimo_id bigint, modelo text not null, instrucao text not null, treinamento_revisao bigint, treinamento jsonb,
 prompt text not null, contexto jsonb not null, resultado jsonb, erro text, criada_em timestamptz not null default now(),
 autor uuid
);
create index if not exists abordagem_analises_conversa on public.abordagem_analises(conversa_id,criada_em,id);
alter table public.abordagem_treinamento enable row level security;
alter table public.abordagem_analises enable row level security;
revoke all on public.abordagem_treinamento,public.abordagem_analises from public,anon,authenticated;
grant select,insert,update on public.abordagem_treinamento,public.abordagem_analises to service_role;
create or replace function public.abordagem_treinamento_salvar(conteudo_ jsonb,revisao_ bigint)
returns jsonb language plpgsql security definer set search_path=public as $$
declare r public.abordagem_treinamento;
begin
 if public.eh_plataforma() is not true then raise exception 'Só a Plataforma'; end if;
 if jsonb_typeof(conteudo_) is distinct from 'object' or length(conteudo_::text)>20000 or
 exists(select 1 from jsonb_each(conteudo_) x where x.key not in ('produto','condicoes','limites','estrategia','exemplos') or jsonb_typeof(x.value)<>'string' or length(x.value#>>'{}')>4000)
 or not(conteudo_ ?& array['produto','condicoes','limites','estrategia','exemplos']) then raise exception 'Treinamento inválido'; end if;
 update public.abordagem_treinamento set conteudo=conteudo_,revisao=revisao+1,atualizado_em=now(),atualizado_por=auth.uid() where id=1 and revisao=revisao_ returning * into r;
 if not found then raise exception 'Treinamento alterado por outra pessoa; recarregue antes de salvar'; end if;
 return to_jsonb(r)-'atualizado_por';
end $$;
revoke execute on function public.abordagem_treinamento_salvar(jsonb,bigint) from public,anon;
grant execute on function public.abordagem_treinamento_salvar(jsonb,bigint) to authenticated;
notify pgrst,'reload schema';
