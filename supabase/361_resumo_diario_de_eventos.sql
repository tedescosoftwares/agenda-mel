-- 361 · O resumo diário dos eventos do site, por salão (primeira parte: a tabela e o contador).
-- Por que existe: para ordenar a fila de salões (Comercial › Salões), o banco somava as visitas e os contatos de cada
-- salão lendo a tabela site_eventos INTEIRA, toda vez que alguém abria a fila. A tabela só cresce (cada visita ao guia
-- é uma linha), então a consulta foi ficando lenta até passar do limite de 8 segundos e a tela parar de abrir
-- ("canceling statement due to statement timeout").
-- A solução: uma tabela pequena, site_eventos_dia, com uma linha por salão, dia e tipo de evento. Um gatilho soma 1
-- nela a cada evento novo (e tira 1 quando um evento é apagado, como na limpeza de robôs). A fila passa a ler só ela.
-- Esta migração cria a tabela e liga o contador, e anota até qual evento o passado ainda precisa ser somado
-- (ate_id). A 362 soma esse passado e troca a consulta da fila. São duas para o site não ficar esperando: ligar o
-- contador trava a gravação de eventos só por um instante; somar o passado (que demora) roda depois, sem travar.

create table if not exists public.site_eventos_dia (
  lugar_id uuid not null,
  dia date not null,          -- o dia em São Paulo
  tipo text not null,
  n integer not null default 0,
  primary key (lugar_id, dia, tipo)
);
create index if not exists site_eventos_dia_por_dia on public.site_eventos_dia (dia, lugar_id);
-- o que a fila lê (por salão, a partir de um dia) cabe inteiro neste índice: o banco nem abre a tabela
create index if not exists site_eventos_dia_da_fila on public.site_eventos_dia (lugar_id, dia) include (tipo, n);
alter table public.site_eventos_dia enable row level security;
revoke all on public.site_eventos_dia from anon, authenticated;

create table if not exists public.site_eventos_dia_controle (
  id integer primary key default 1 check (id = 1),
  ate_id bigint not null,            -- os eventos até este id são somados pela 362; os seguintes, pelo gatilho
  preenchido_em timestamptz
);
alter table public.site_eventos_dia_controle enable row level security;
revoke all on public.site_eventos_dia_controle from anon, authenticated;

create or replace function public.site_eventos_dia_contar()
returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if tg_op = 'INSERT' then
    if new.lugar_id is not null then
      insert into public.site_eventos_dia (lugar_id, dia, tipo, n)
      values (new.lugar_id, (new.em at time zone 'America/Sao_Paulo')::date, new.tipo, 1)
      on conflict (lugar_id, dia, tipo) do update set n = public.site_eventos_dia.n + 1;
    end if;
  elsif old.lugar_id is not null then
    update public.site_eventos_dia set n = greatest(n - 1, 0)
     where lugar_id = old.lugar_id and dia = (old.em at time zone 'America/Sao_Paulo')::date and tipo = old.tipo;
  end if;
  return null;
end $$;

drop trigger if exists site_eventos_dia_contar on public.site_eventos;
create trigger site_eventos_dia_contar after insert or delete on public.site_eventos
  for each row execute function public.site_eventos_dia_contar();

-- com o gatilho ligado (e a gravação parada até o fim desta transação), o último evento que ele NÃO contou
insert into public.site_eventos_dia_controle (id, ate_id)
values (1, (select coalesce(max(id), 0) from public.site_eventos))
on conflict (id) do nothing;
