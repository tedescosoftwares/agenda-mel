-- 413: enquetes da MIMO para os salões.
--
-- A equipe quer saber, antes de construir, se uma função nova interessa. Escreve a pergunta na Plataforma > Enquetes,
-- com 2 a 5 opções (e, se quiser, espaço para um comentário). No painel do salão abre uma janela com a pergunta, e ela
-- volta a cada vez que a pessoa abre o painel, até responder. "Responder depois" fecha só daquela vez: a janela nunca
-- prende o salão (se a resposta não gravar, ele segue trabalhando). Cada pessoa responde uma vez e a resposta não muda.
--
-- Quem responde: por padrão só a titular do salão (um voto por dona, para a medida ficar limpa); dá para abrir para
-- todo o painel (admins e recepção). A Plataforma vê quantos viram, quantos responderam, cada opção, os comentários e
-- quem ainda falta. Encerrar a enquete para de mostrar a janela.
create table if not exists public.enquetes (
  id uuid primary key default gen_random_uuid(),
  pergunta text not null check (char_length(pergunta) between 8 and 120),
  texto text not null default '' check (char_length(texto) <= 600),
  opcoes jsonb not null check (jsonb_typeof(opcoes) = 'array' and jsonb_array_length(opcoes) between 2 and 5),
  comentario boolean not null default false,
  publico text not null default 'donas' check (publico in ('donas', 'salao')),
  autor uuid references public.profiles (id) on delete set null,
  publicada_em timestamptz not null default now(),
  encerrada_em timestamptz
);
create index if not exists enquetes_abertas_idx on public.enquetes (publicada_em) where encerrada_em is null;

create table if not exists public.enquete_respostas (
  enquete_id uuid not null references public.enquetes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  salon_id uuid references public.salons (id) on delete set null,
  opcao smallint not null check (opcao between 0 and 4),
  comentario text check (comentario is null or char_length(comentario) <= 400),
  respondida_em timestamptz not null default now(),
  primary key (enquete_id, user_id)
);

-- quem viu a janela (e quantas vezes): separa "não viu" de "viu e deixou para depois"
create table if not exists public.enquete_vistas (
  enquete_id uuid not null references public.enquetes (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primeira_em timestamptz not null default now(),
  ultima_em timestamptz not null default now(),
  vezes integer not null default 1,
  primary key (enquete_id, user_id)
);

alter table public.enquetes enable row level security;
alter table public.enquete_respostas enable row level security;
alter table public.enquete_vistas enable row level security;
revoke all on public.enquetes, public.enquete_respostas, public.enquete_vistas from anon, authenticated;

-- 1. Quem é do painel dos salões: a pessoa, se é titular de algum salão, e o salão dela (o próprio, se for titular) -----
create or replace function public.enquete_gente()
returns table (user_id uuid, dona boolean, salon_id uuid, salao text)
language sql stable security definer set search_path = public as $$
  select distinct on (x.user_id) x.user_id, x.dona, x.salon_id, x.salao
    from (select s.owner_id user_id, true dona, s.id salon_id, s.name salao, s.created_at desde
            from public.salons s where s.owner_id is not null and s.active
          union all
          select m.user_id, false, s.id, s.name, m.created_at
            from public.salon_members m join public.salons s on s.id = m.salon_id
           where m.papel in ('admin', 'recepcao') and s.active) x
   order by x.user_id, x.dona desc, x.desde
$$;
revoke execute on function public.enquete_gente() from public, anon, authenticated;

-- 2. O salão ------------------------------------------------------------------------------------------------------
-- a enquete aberta mais antiga que ela ainda não respondeu (uma por vez)
create or replace function public.enquete_para_mim()
returns jsonb language sql stable security definer set search_path = public as $$
  select to_jsonb(y) from (
    select e.id, e.pergunta, e.texto, e.opcoes, e.comentario
      from public.enquetes e
      join public.enquete_gente() g on g.user_id = auth.uid()
     where e.encerrada_em is null and (e.publico = 'salao' or g.dona)
       and not exists (select 1 from public.enquete_respostas r where r.enquete_id = e.id and r.user_id = auth.uid())
     order by e.publicada_em limit 1) y
$$;

create or replace function public.enquete_vista(id_ uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.enquete_gente() g where g.user_id = auth.uid()) then return jsonb_build_object('ok', false); end if;
  insert into public.enquete_vistas (enquete_id, user_id)
  select e.id, auth.uid() from public.enquetes e where e.id = id_ and e.encerrada_em is null
  on conflict (enquete_id, user_id) do update set vezes = public.enquete_vistas.vezes + 1, ultima_em = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.enquete_responder(id_ uuid, opcao_ integer, comentario_ text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare e public.enquetes%rowtype; g record; texto text := nullif(btrim(coalesce(comentario_, '')), '');
begin
  if auth.uid() is null then raise exception 'Entre na sua conta.'; end if;
  select * into e from public.enquetes where id = id_;
  if e.id is null then raise exception 'Enquete não encontrada.'; end if;
  if e.encerrada_em is not null then return jsonb_build_object('ok', false, 'encerrada', true); end if;
  select * into g from public.enquete_gente() x where x.user_id = auth.uid();
  if g.user_id is null or not (e.publico = 'salao' or g.dona) then raise exception 'Esta enquete não é para a sua conta.'; end if;
  if opcao_ is null or opcao_ < 0 or opcao_ >= jsonb_array_length(e.opcoes) then raise exception 'Escolha uma das opções.'; end if;
  insert into public.enquete_respostas (enquete_id, user_id, salon_id, opcao, comentario)
  values (id_, auth.uid(), g.salon_id, opcao_, case when e.comentario then left(texto, 400) end)
  on conflict (enquete_id, user_id) do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- 3. A equipe MIMO ------------------------------------------------------------------------------------------------
create or replace function public.plataforma_enquetes()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(y) order by y.publicada_em desc), '[]'::jsonb)
      from (select e.id, e.pergunta, e.texto, e.opcoes, e.comentario, e.publico, e.publicada_em, e.encerrada_em,
                   (select count(*) from public.enquete_gente() g where e.publico = 'salao' or g.dona) alcance,
                   (select count(*) from public.enquete_vistas v where v.enquete_id = e.id) viram,
                   (select count(*) from public.enquete_respostas r where r.enquete_id = e.id) respostas,
                   (select count(*) from public.enquete_respostas r where r.enquete_id = e.id and r.comentario is not null) comentarios,
                   (select coalesce(jsonb_agg(coalesce(c.n, 0) order by o.i), '[]'::jsonb)
                      from generate_series(0, jsonb_array_length(e.opcoes) - 1) o(i)
                      left join (select r.opcao, count(*) n from public.enquete_respostas r where r.enquete_id = e.id group by r.opcao) c on c.opcao = o.i) por_opcao
              from public.enquetes e order by e.publicada_em desc limit 40) y);
end $$;

-- as respostas de uma enquete (quem, de qual salão, o quê, o comentário) e quem viu e ainda não respondeu
create or replace function public.plataforma_enquete(id_ uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare e public.enquetes%rowtype;
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  select * into e from public.enquetes where id = id_;
  if e.id is null then raise exception 'Enquete não encontrada.'; end if;
  return jsonb_build_object(
    'id', e.id,
    'respostas', coalesce((select jsonb_agg(to_jsonb(x) order by x.respondida_em desc) from (
      select r.opcao, r.comentario, r.respondida_em, coalesce(nullif(btrim(p.full_name), ''), 'Sem nome') pessoa, coalesce(s.name, g.salao, '') salao
        from public.enquete_respostas r
        left join public.profiles p on p.id = r.user_id
        left join public.salons s on s.id = r.salon_id
        left join public.enquete_gente() g on g.user_id = r.user_id
       where r.enquete_id = id_ order by r.respondida_em desc limit 300) x), '[]'::jsonb),
    'faltam', coalesce((select jsonb_agg(to_jsonb(x) order by x.viu desc, x.salao) from (
      select coalesce(nullif(btrim(p.full_name), ''), 'Sem nome') pessoa, coalesce(g.salao, '') salao, v.user_id is not null viu, coalesce(v.vezes, 0) vezes
        from public.enquete_gente() g
        left join public.profiles p on p.id = g.user_id
        left join public.enquete_vistas v on v.enquete_id = id_ and v.user_id = g.user_id
       where (e.publico = 'salao' or g.dona)
         and not exists (select 1 from public.enquete_respostas r where r.enquete_id = id_ and r.user_id = g.user_id)
       order by (v.user_id is not null) desc, g.salao limit 300) x), '[]'::jsonb));
end $$;

create or replace function public.plataforma_enquete_publicar(e jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  pg text := btrim(coalesce(e->>'pergunta', ''));
  tx text := btrim(coalesce(e->>'texto', ''));
  pb text := coalesce(nullif(e->>'publico', ''), 'donas');
  ops jsonb;
  novo uuid;
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  if char_length(pg) < 8 or char_length(pg) > 120 then raise exception 'A pergunta precisa ter de 8 a 120 letras.'; end if;
  if char_length(tx) > 600 then raise exception 'O texto passa de 600 letras.'; end if;
  if pb not in ('donas', 'salao') then raise exception 'Público desconhecido.'; end if;
  if jsonb_typeof(e->'opcoes') is distinct from 'array' then raise exception 'Escreva as opções de resposta.'; end if;
  -- as opções limpas: sem as vazias, sem repetir
  select coalesce(jsonb_agg(o.t order by o.i), '[]'::jsonb) into ops
    from (select distinct on (lower(btrim(v.t))) btrim(v.t) t, v.i from jsonb_array_elements_text(e->'opcoes') with ordinality v(t, i) where btrim(v.t) <> '' order by lower(btrim(v.t)), v.i) o;
  if jsonb_array_length(ops) < 2 or jsonb_array_length(ops) > 5 then raise exception 'A enquete precisa de 2 a 5 opções diferentes.'; end if;
  if exists (select 1 from jsonb_array_elements_text(ops) t where char_length(t) > 60) then raise exception 'Cada opção vai até 60 letras.'; end if;
  insert into public.enquetes (pergunta, texto, opcoes, comentario, publico, autor)
  values (pg, tx, ops, coalesce((e->>'comentario')::boolean, false), pb, auth.uid()) returning id into novo;
  return jsonb_build_object('id', novo, 'alcance', (select count(*) from public.enquete_gente() g where pb = 'salao' or g.dona));
end $$;

create or replace function public.plataforma_enquete_encerrar(id_ uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  update public.enquetes set encerrada_em = now() where id = id_ and encerrada_em is null;
  return jsonb_build_object('ok', found);
end $$;

revoke execute on function public.enquete_para_mim(), public.enquete_vista(uuid), public.enquete_responder(uuid, integer, text),
  public.plataforma_enquetes(), public.plataforma_enquete(uuid), public.plataforma_enquete_publicar(jsonb), public.plataforma_enquete_encerrar(uuid) from public, anon;
grant execute on function public.enquete_para_mim(), public.enquete_vista(uuid), public.enquete_responder(uuid, integer, text),
  public.plataforma_enquetes(), public.plataforma_enquete(uuid), public.plataforma_enquete_publicar(jsonb), public.plataforma_enquete_encerrar(uuid) to authenticated;

notify pgrst, 'reload schema';
do $$ begin raise notice '413: enquetes para os salões (janela no painel até responder; a equipe publica e lê o resultado na Plataforma).'; end $$;
