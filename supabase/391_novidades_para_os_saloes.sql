-- 391 · Novidades: a MIMO avisa os salões quando sai uma função nova
--
-- A equipe escreve na Plataforma › Novidades. Quem administra o salão vê uma janela ao abrir o painel, uma vez por
-- pessoa; o botão "Novidades" do menu mostra as anteriores. Não manda WhatsApp, e-mail nem push: é só dentro do
-- painel (para avisar por fora existe Recados, 061).
--
--   novidades                       o que foi publicado (não se edita; tira-se do ar)
--   novidades_vistas                quem já viu o quê
--   novidades_para_mim()            as que ainda não vi e são para mim (a janela)
--   novidade_vista(id_)             marquei como vista
--   novidades_publicadas(quantas)   as últimas no ar para o meu papel (o botão do menu)
--   plataforma_novidades()          a lista da equipe, com "vista por X de Y"
--   plataforma_novidade_publicar(n) publica
--   plataforma_novidade_retirar(id_) tira do ar
--
-- Públicos: donas = dona e administradoras · salao = também a recepção.
-- A janela só mostra o que foi publicado depois que a pessoa chegou (salão novo não recebe uma pilha de avisos
-- antigos) e nos últimos 60 dias; pelo menu ela vê todas.

create table if not exists public.novidades (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (char_length(titulo) between 4 and 70),
  texto text not null check (char_length(texto) between 10 and 600),
  icone text not null default 'brilho' check (char_length(icone) <= 20),
  publico text not null default 'donas' check (publico in ('donas', 'salao')),
  botao_rotulo text not null default '' check (char_length(botao_rotulo) <= 28),
  botao_destino text not null default '' check (botao_destino = '' or botao_destino ~ '^/admin/[a-z-]+$'),
  autor uuid references public.profiles (id) on delete set null,
  publicada_em timestamptz not null default now(),
  retirada_em timestamptz
);
create index if not exists novidades_no_ar_idx on public.novidades (publicada_em desc) where retirada_em is null;

create table if not exists public.novidades_vistas (
  novidade_id uuid not null references public.novidades (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  vista_em timestamptz not null default now(),
  primary key (novidade_id, user_id)
);
create index if not exists novidades_vistas_pessoa_idx on public.novidades_vistas (user_id);

-- só pelas funções abaixo
alter table public.novidades enable row level security;
alter table public.novidades_vistas enable row level security;
revoke all on public.novidades, public.novidades_vistas from anon, authenticated;

-- 1. Quem é do painel do salão: a pessoa, o papel mais alto dela e desde quando ---------------------------------
create or replace function public.novidades_gente()
returns table (user_id uuid, administra boolean, desde timestamptz)
language sql stable security definer set search_path = public as $$
  select x.user_id, bool_or(x.administra), min(x.desde)
    from (select s.owner_id user_id, true administra, s.created_at desde from public.salons s where s.owner_id is not null
          union all
          select m.user_id, m.papel = 'admin', m.created_at from public.salon_members m where m.papel in ('admin', 'recepcao')) x
   group by x.user_id
$$;
revoke execute on function public.novidades_gente() from public, anon, authenticated;

-- 2. O salão ------------------------------------------------------------------------------------------------------
create or replace function public.novidades_para_mim()
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(y) order by y.publicada_em desc), '[]'::jsonb)
    from (select n.id, n.titulo, n.texto, n.icone, n.botao_rotulo, n.botao_destino, n.publicada_em
            from public.novidades n
            join public.novidades_gente() g on g.user_id = auth.uid()
           where n.retirada_em is null
             and (n.publico = 'salao' or g.administra)
             and n.publicada_em >= g.desde
             and n.publicada_em > now() - interval '60 days'
             and not exists (select 1 from public.novidades_vistas v where v.novidade_id = n.id and v.user_id = auth.uid())
           order by n.publicada_em desc limit 3) y
$$;

create or replace function public.novidades_publicadas(quantas integer default 12)
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(to_jsonb(y) order by y.publicada_em desc), '[]'::jsonb)
    from (select n.id, n.titulo, n.texto, n.icone, n.botao_rotulo, n.botao_destino, n.publicada_em
            from public.novidades n
            join public.novidades_gente() g on g.user_id = auth.uid()
           where n.retirada_em is null and (n.publico = 'salao' or g.administra)
           order by n.publicada_em desc limit least(greatest(coalesce(quantas, 12), 1), 30)) y
$$;

create or replace function public.novidade_vista(id_ uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from public.novidades_gente() g where g.user_id = auth.uid()) then
    return jsonb_build_object('ok', false);
  end if;
  insert into public.novidades_vistas (novidade_id, user_id)
  select n.id, auth.uid() from public.novidades n where n.id = id_
  on conflict do nothing;
  return jsonb_build_object('ok', true);
end $$;

-- 3. A equipe MIMO ------------------------------------------------------------------------------------------------
create or replace function public.plataforma_novidades()
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  return (
    select coalesce(jsonb_agg(to_jsonb(y) order by y.publicada_em desc), '[]'::jsonb)
      from (select n.id, n.titulo, n.texto, n.icone, n.publico, n.botao_rotulo, n.botao_destino, n.publicada_em, n.retirada_em,
                   (select count(*) from public.novidades_gente() g where n.publico = 'salao' or g.administra) alcance,
                   (select count(*) from public.novidades_vistas v join public.novidades_gente() g on g.user_id = v.user_id
                     where v.novidade_id = n.id and (n.publico = 'salao' or g.administra)) vistas
              from public.novidades n order by n.publicada_em desc limit 60) y);
end $$;

create or replace function public.plataforma_novidade_publicar(n jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t text := btrim(coalesce(n->>'titulo', ''));
  x text := btrim(coalesce(n->>'texto', ''));
  ic text := coalesce(nullif(btrim(n->>'icone'), ''), 'brilho');
  pb text := coalesce(nullif(n->>'publico', ''), 'donas');
  bd text := btrim(coalesce(n->>'botao_destino', ''));
  br text := btrim(coalesce(n->>'botao_rotulo', ''));
  novo uuid;
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  if char_length(t) < 4 or char_length(t) > 70 then raise exception 'O título precisa ter de 4 a 70 letras.'; end if;
  if char_length(x) < 10 or char_length(x) > 600 then raise exception 'O texto precisa ter de 10 a 600 letras.'; end if;
  if pb not in ('donas', 'salao') then raise exception 'Público desconhecido.'; end if;
  if bd <> '' and bd !~ '^/admin/[a-z-]+$' then raise exception 'O botão só pode levar a uma tela do painel.'; end if;
  if bd <> '' and br = '' then raise exception 'Escreva o texto do botão.'; end if;
  if bd = '' then br := ''; end if;
  if char_length(br) > 28 then raise exception 'O texto do botão passa de 28 letras.'; end if;
  insert into public.novidades (titulo, texto, icone, publico, botao_rotulo, botao_destino, autor)
  values (t, x, left(ic, 20), pb, br, bd, auth.uid()) returning id into novo;
  return jsonb_build_object('id', novo,
    'alcance', (select count(*) from public.novidades_gente() g where pb = 'salao' or g.administra));
end $$;

create or replace function public.plataforma_novidade_retirar(id_ uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  update public.novidades set retirada_em = now() where id = id_ and retirada_em is null;
  return jsonb_build_object('ok', found);
end $$;

revoke execute on function public.novidades_para_mim(), public.novidades_publicadas(integer), public.novidade_vista(uuid),
  public.plataforma_novidades(), public.plataforma_novidade_publicar(jsonb), public.plataforma_novidade_retirar(uuid) from public, anon;
grant execute on function public.novidades_para_mim(), public.novidades_publicadas(integer), public.novidade_vista(uuid),
  public.plataforma_novidades(), public.plataforma_novidade_publicar(jsonb), public.plataforma_novidade_retirar(uuid) to authenticated;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('391_novidades_para_os_saloes.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '391: novidades para os salões (janela no painel, uma vez por pessoa; a equipe publica na Plataforma)'; end $$;
