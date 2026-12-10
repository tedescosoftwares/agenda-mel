-- 383: as conversas feitas por fora da MIMO entram na aba Conversas (Comercial).
--
-- Até aqui, conversa começada direto no WhatsApp Web ou no celular de um número de vendas, com um contato sem conversa
-- aberta na MIMO, ficava de fora: nem o que a equipe mandou nem a resposta apareciam, e o teto do dia não contava.
--
-- Agora:
--   · a MIMO guarda o identificador de toda mensagem que ela mesma envia pelos números de vendas (whats_api_envios);
--     com isso dá para saber que uma mensagem nossa que não está nessa lista foi escrita por fora;
--   · abordagem_sincronizar_contato abre a conversa que falta (ligada ao salão do guia quando o telefone é dele; senão,
--     contato avulso) e grava as mensagens com a hora original. É usada pelo webhook, na hora em que a mensagem passa,
--     e pelo botão "Sincronizar conversas", para o que já aconteceu;
--   · a mensagem nossa escrita por fora sai marcada (fora = true) para a tela mostrar "Feita pelo WhatsApp Web".
-- Grupos não entram. Contato que o WhatsApp entrega só pelo identificador interno, sem telefone, continua de fora.

alter table public.abordagem_mensagens add column if not exists origem text;   -- 'fora' = escrita fora da MIMO (gravada pela sincronização)

-- o que a própria MIMO mandou pelos números de vendas (a função de borda registra depois de cada envio)
create table if not exists public.whats_api_envios (
  msg_id text primary key,
  instancia text not null,
  em timestamptz not null default now()
);
create index if not exists whats_api_envios_em on public.whats_api_envios (em);
alter table public.whats_api_envios enable row level security;

create or replace function public.whats_api_envio(instancia_ text, msg_ text)
returns void language sql security definer set search_path = public as $$
  insert into public.whats_api_envios (msg_id, instancia)
  select left(msg_, 200), instancia_
   where coalesce(msg_, '') <> '' and exists (select 1 from public.disparo_numeros d where d.instancia = instancia_)
  on conflict (msg_id) do nothing
$$;
revoke execute on function public.whats_api_envio(text, text) from public, anon, authenticated;
grant execute on function public.whats_api_envio(text, text) to service_role;

-- uma mensagem nossa foi escrita por fora? (a marca gravada pela sincronização, ou: não saiu pela MIMO, e a MIMO já
-- estava registrando os envios dela quando a mensagem saiu)
create or replace function public.abordagem_mensagem_de_fora(msg_ text, origem_ text, em_ timestamptz, telefone_ text)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when origem_ = 'fora' then true
    when exists (select 1 from public.whats_api_envios a where a.msg_id = msg_) then false
    when exists (select 1 from public.guia_abordagem_envios e where e.msg_id = msg_ and e.telefone = telefone_) then false
    when em_ > now() - interval '30 seconds' then false          -- o registro do envio pode estar a caminho
    else coalesce(em_ > (select min(a.em) from public.whats_api_envios a), false)
  end
$$;
revoke execute on function public.abordagem_mensagem_de_fora(text, text, timestamptz, text) from public, anon, authenticated;

-- abre a conversa que falta e grava as mensagens de um contato.
-- itens_: [{ id, minha, texto, em (segundos desde 1970) }]. so_de_fora_: a conversa só nasce se houver mensagem do
-- contato ou mensagem nossa que não saiu pela MIMO (o eco de um disparo da própria MIMO não abre conversa).
create or replace function public.abordagem_sincronizar_contato(instancia_ text, telefone_ text, itens_ jsonb, nome_ text default null, so_de_fora_ boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  tel text := regexp_replace(coalesce(telefone_, ''), '[^0-9]', '', 'g');
  k text := public.guia_whats_chave(telefone_);
  cid uuid; criada boolean := false; n integer := 0; total integer := 0;
  it record; lugar uuid; quantos integer; origem_msg text; abordou timestamptz; primeiro text;
begin
  if not exists (select 1 from public.disparo_numeros where instancia = instancia_) then return jsonb_build_object('ok', false, 'motivo', 'numero'); end if;
  if k is null or tel !~ '^[0-9]{10,15}$' or jsonb_typeof(itens_) is distinct from 'array' then return jsonb_build_object('ok', false, 'motivo', 'telefone'); end if;
  perform pg_advisory_xact_lock(hashtextextended(instancia_ || ':' || k, 383));
  select id into cid from public.abordagem_conversas where instancia = instancia_ and public.guia_whats_chave(telefone) = k and arquivada_em is null order by id limit 1 for update;
  if cid is null then cid := public.abordagem_conversa_trocada(instancia_, telefone_); end if;
  if cid is null then
    -- vale abrir? precisa de texto, e (com so_de_fora_) de algo que não seja só um envio da própria MIMO
    if not exists (
      select 1 from jsonb_array_elements(itens_) x
       where coalesce(x ->> 'id', '') <> '' and btrim(coalesce(x ->> 'texto', '')) <> ''
         and (not coalesce(so_de_fora_, true) or coalesce((x ->> 'minha')::boolean, false) is false
              or (not exists (select 1 from public.whats_api_envios a where a.msg_id = x ->> 'id')
                  and not exists (select 1 from public.guia_abordagem_envios e where e.msg_id = x ->> 'id')))
    ) then return jsonb_build_object('ok', true, 'ignorada', true); end if;
    -- o telefone é de um salão do guia (e de um só)? então a conversa já nasce ligada a ele
    select count(*), (array_agg(l.id))[1] into quantos, lugar from public.guia_lugares l
     where l.status <> 'removido' and (public.guia_whats_chave(l.whatsapp) = k or public.guia_whats_chave(l.telefone) = k);
    if quantos = 1 then
      insert into public.abordagem_conversas (instancia, telefone, lugar_id, para) values (instancia_, tel, lugar, 'salao')
      on conflict (instancia, telefone) where arquivada_em is null do nothing;
    else
      lugar := null;
      insert into public.abordagem_conversas (instancia, telefone, lugar_id, para, avulsa, nome_avulso)
      values (instancia_, tel, gen_random_uuid(), 'dono', true, nullif(left(btrim(coalesce(nome_, '')), 80), ''))
      on conflict (instancia, telefone) where arquivada_em is null do nothing;
    end if;
    select id into cid from public.abordagem_conversas where instancia = instancia_ and public.guia_whats_chave(telefone) = k and arquivada_em is null order by id limit 1 for update;
    if cid is null then return jsonb_build_object('ok', false, 'motivo', 'nao_abriu'); end if;
    criada := true;
  end if;

  for it in
    select x ->> 'id' as id, coalesce((x ->> 'minha')::boolean, false) as minha, left(btrim(coalesce(x ->> 'texto', '')), 8000) as texto,
           case when (x ->> 'em') ~ '^[0-9]+(\.[0-9]+)?$' and (x ->> 'em')::numeric > 0 then to_timestamp((x ->> 'em')::numeric) else now() end as em
      from jsonb_array_elements(itens_) x
     where coalesce(x ->> 'id', '') <> '' and btrim(coalesce(x ->> 'texto', '')) <> ''
     order by 4, 1
  loop
    total := total + 1;
    -- o eco de um teste reiniciado não volta para a conversa nova
    if exists (select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
                where c.instancia = instancia_ and public.guia_whats_chave(c.telefone) = k and c.arquivada_em is not null and m.msg_id = it.id) then continue; end if;
    origem_msg := case when it.minha and not exists (select 1 from public.whats_api_envios a where a.msg_id = it.id)
                        and not exists (select 1 from public.guia_abordagem_envios e where e.msg_id = it.id) then 'fora' end;
    insert into public.abordagem_mensagens (conversa_id, msg_id, direcao, texto, em, origem)
    values (cid, left(it.id, 200), case when it.minha then 'equipe' else 'cliente' end, public.mascarar_link_de_acesso(it.texto), least(it.em, now()), origem_msg)
    on conflict (conversa_id, msg_id) do nothing;
    if found then
      n := n + 1;
      if it.minha and abordou is null then abordou := least(it.em, now()); primeiro := it.texto; end if;
    end if;
  end loop;
  if n > 0 then update public.abordagem_conversas set perfil_ultimo_id = null where id = cid; end if;

  -- conversa de um salão do guia em que a equipe falou: o salão fica marcado como abordado (sem rebaixar status)
  if abordou is not null then
    select c.lugar_id into lugar from public.abordagem_conversas c where c.id = cid and not c.avulsa and exists (select 1 from public.guia_lugares l where l.id = c.lugar_id);
    if lugar is not null and not exists (select 1 from public.guia_abordagens ab where ab.lugar_id = lugar and ab.status <> 'a_abordar') then
      insert into public.guia_abordagem_acoes (lugar_id, tipo, de_status, para_status, texto, dados, em)
      values (lugar, 'whatsapp', 'a_abordar', 'abordado', left(primeiro, 2000), jsonb_build_object('origem', 'fora_da_mimo', 'conversa', cid), abordou);
      insert into public.guia_abordagens (lugar_id, status, ultimo_contato_em) values (lugar, 'abordado', abordou)
      on conflict (lugar_id) do update set status = 'abordado',
        ultimo_contato_em = greatest(coalesce(public.guia_abordagens.ultimo_contato_em, excluded.ultimo_contato_em), excluded.ultimo_contato_em), atualizado_em = now();
    end if;
  end if;
  return jsonb_build_object('ok', true, 'conversa', cid, 'criada', criada, 'inseridas', n, 'lidas', total);
end $$;
revoke execute on function public.abordagem_sincronizar_contato(text, text, jsonb, text, boolean) from public, anon, authenticated;
grant execute on function public.abordagem_sincronizar_contato(text, text, jsonb, text, boolean) to service_role;

-- a conversa devolve, em cada mensagem nossa, se foi escrita por fora
create or replace function public.abordagem_conversa(id_ uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'pode_reiniciar',c.arquivada_em is null and public.telefone_e_de_teste(c.telefone),'testes_anteriores',coalesce((select jsonb_agg(to_jsonb(a) order by a.arquivada_em desc) from (select h.id,h.arquivada_em from public.abordagem_conversas h where h.instancia=c.instancia and h.telefone=c.telefone and h.arquivada_em is not null order by h.arquivada_em desc limit 50)a),'[]'::jsonb),'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'implantacao_ultimo_contato',coalesce(l.dados->>'ultimo_contato_em',l.atualizada_em::text),'implantacao_lembrete_em',l.implantacao_lembrete_em,'implantacao_lembrete_ok',l.implantacao_lembrete_ok,'digitando',coalesce(c.digitando_em>now()-interval '12 seconds',false),
   'rotulo',(select d.rotulo from public.disparo_numeros d where d.instancia=c.instancia),
   'trocas',coalesce((select jsonb_agg(jsonb_build_object('em',t.em,'de',coalesce((select d.rotulo from public.disparo_numeros d where d.instancia=t.de),t.de),'para',coalesce((select d.rotulo from public.disparo_numeros d where d.instancia=t.para),t.para),'por_nome',(select p.full_name from public.profiles p where p.id=t.por)) order by t.em) from public.abordagem_trocas t where t.conversa_id=c.id),'[]'::jsonb),
   'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (
   select mm.id,mm.direcao,mm.texto,mm.em,mm.status,
          case when mm.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                               where e.msg_id=mm.msg_id and e.telefone=c.telefone limit 1) end por_nome,
          mm.direcao='equipe' and public.abordagem_mensagem_de_fora(mm.msg_id, mm.origem, mm.em, c.telefone) fora
     from public.abordagem_mensagens mm where mm.conversa_id=c.id order by mm.id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end
$$;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('383_sincronizar_conversas.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '383: whats_api_envios, abordagem_sincronizar_contato, abordagem_mensagem_de_fora; abordagem_conversa devolve fora'; end $$;
