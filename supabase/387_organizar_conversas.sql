-- 387: organizar a lista de conversas do Comercial: encerrar com motivo, adiar e excluir.
--
-- A aba Conversas só tinha as listas do que está em andamento. Tudo o que não ia para a frente ficava ali para sempre,
-- misturado com o que precisa de resposta. Agora cada conversa pode ser:
--   · encerrada, com o motivo (sem interesse, não abordar, já é cliente, número errado). Sai das listas ativas e, quando
--     é de um salão do guia, "sem interesse" e "não abordar" viram o status do salão na aba Salões;
--   · adiada até uma data ("abordar em X dias"). Some da frente e volta no dia; o salão ganha o lembrete na aba Salões;
--   · excluída (lixo: número errado, spam, teste). Fica recuperável por 30 dias em Encerradas.
-- Qualquer mensagem nova na conversa (do salão ou nossa) desfaz a marca: a conversa volta para as listas ativas.
-- Reabrir à mão desfaz também o status e o lembrete que a marca pôs no salão.
-- Nada disso impede envio: é organização. Os bloqueios que existem (salão que pediu remoção, quem respondeu SAIR)
-- continuam onde estavam.

alter table public.abordagem_conversas
  add column if not exists encerrada_em timestamptz,
  add column if not exists encerrada_motivo text,
  add column if not exists encerrada_por uuid references public.profiles(id) on delete set null,
  add column if not exists adiada_ate date,
  add column if not exists adiada_em timestamptz,
  add column if not exists adiada_por uuid references public.profiles(id) on delete set null,
  add column if not exists excluida_em timestamptz,
  add column if not exists excluida_por uuid references public.profiles(id) on delete set null;
do $$ begin
  alter table public.abordagem_conversas add constraint abordagem_conversas_encerrada_motivo_check
    check (encerrada_motivo is null or encerrada_motivo in ('sem_interesse', 'nao_abordar', 'cliente', 'numero_errado'));
exception when duplicate_object then null; end $$;

-- mensagem nova depois da marca: a conversa volta a ser ativa
create or replace function public.tg_abordagem_reabrir()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.abordagem_conversas c
     set encerrada_em = null, encerrada_motivo = null, encerrada_por = null, adiada_ate = null, adiada_em = null, adiada_por = null, excluida_em = null, excluida_por = null
   where c.id = new.conversa_id
     and (c.encerrada_em is not null or c.adiada_em is not null or c.excluida_em is not null)
     and new.em > greatest(coalesce(c.encerrada_em, '-infinity'::timestamptz), coalesce(c.adiada_em, '-infinity'::timestamptz), coalesce(c.excluida_em, '-infinity'::timestamptz));
  return new;
end $$;
drop trigger if exists abordagem_reabrir on public.abordagem_mensagens;
create trigger abordagem_reabrir after insert on public.abordagem_mensagens for each row execute function public.tg_abordagem_reabrir();

-- o status ou o lembrete do salão do guia, com o registro no histórico (leve: sem reler a fila inteira)
create or replace function public.abordagem_marcar_salao(lugar_ uuid, status_ text, proximo_ date, texto_ text, conversa_ uuid)
returns void language plpgsql security definer set search_path = public as $$
declare a public.guia_abordagens;
begin
  if lugar_ is null or not exists (select 1 from public.guia_lugares l where l.id = lugar_ and l.status <> 'removido') then return; end if;
  insert into public.guia_abordagens (lugar_id, atualizado_por) values (lugar_, auth.uid()) on conflict (lugar_id) do nothing;
  select * into a from public.guia_abordagens where lugar_id = lugar_ for update;
  if status_ is not null and a.status is distinct from status_ then
    insert into public.guia_abordagem_acoes (lugar_id, tipo, de_status, para_status, texto, dados, por)
    values (lugar_, 'status', a.status, status_, texto_, jsonb_build_object('origem', 'conversa', 'conversa', conversa_), auth.uid());
    update public.guia_abordagens set status = status_, proximo_contato = null, atualizado_por = auth.uid(), atualizado_em = now() where lugar_id = lugar_;
  elsif proximo_ is not null and a.proximo_contato is distinct from proximo_ then
    insert into public.guia_abordagem_acoes (lugar_id, tipo, de_status, para_status, texto, proximo_contato, dados, por)
    values (lugar_, 'lembrete', a.status, a.status, texto_, proximo_, jsonb_build_object('origem', 'conversa', 'conversa', conversa_, 'motivo', 'Adiada na conversa'), auth.uid());
    update public.guia_abordagens set proximo_contato = proximo_, atualizado_por = auth.uid(), atualizado_em = now() where lugar_id = lugar_;
  end if;
end $$;
revoke execute on function public.abordagem_marcar_salao(uuid, text, date, text, uuid) from public, anon, authenticated;

-- encerrar, adiar, excluir ou reabrir uma ou várias conversas
create or replace function public.abordagem_conversas_marcar(ids_ uuid[], acao_ text, motivo_ text default null, ate_ date default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.abordagem_conversas;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  feitas integer := 0; puladas integer := 0; lista uuid[] := '{}'; antes text;
begin
  if not public.eh_plataforma() then raise exception 'só a Plataforma'; end if;
  if acao_ not in ('encerrar', 'adiar', 'excluir', 'reabrir') then raise exception 'ação desconhecida'; end if;
  if coalesce(array_length(ids_, 1), 0) = 0 then return jsonb_build_object('ok', true, 'feitas', 0, 'puladas', 0, 'ids', '{}'::uuid[]); end if;
  if array_length(ids_, 1) > 200 then raise exception 'até 200 conversas por vez'; end if;
  if acao_ = 'encerrar' and coalesce(motivo_, '') not in ('sem_interesse', 'nao_abordar', 'cliente', 'numero_errado') then raise exception 'diga o motivo'; end if;
  if acao_ = 'adiar' and (ate_ is null or ate_ <= hoje or ate_ > hoje + 400) then raise exception 'a data precisa ser de amanhã até um ano para a frente'; end if;

  for c in select * from public.abordagem_conversas where id = any (ids_) and arquivada_em is null order by id for update loop
    -- a conversa em implantação é da assistente: organiza-se depois
    if acao_ <> 'reabrir' and (c.implantacao_lease is not null or c.implantacao_estado in ('iniciando', 'ativa')) then puladas := puladas + 1; continue; end if;
    if acao_ = 'encerrar' then
      update public.abordagem_conversas set encerrada_em = now(), encerrada_motivo = motivo_, encerrada_por = auth.uid(),
             adiada_ate = null, adiada_em = null, adiada_por = null, excluida_em = null, excluida_por = null where id = c.id;
      -- "já é cliente" e "número errado" só organizam a conversa; os outros dois são também o status do salão
      if not c.avulsa and motivo_ in ('sem_interesse', 'nao_abordar') then perform public.abordagem_marcar_salao(c.lugar_id, motivo_, null, 'Encerrada na conversa', c.id); end if;
    elsif acao_ = 'adiar' then
      update public.abordagem_conversas set adiada_ate = ate_, adiada_em = now(), adiada_por = auth.uid(),
             encerrada_em = null, encerrada_motivo = null, encerrada_por = null, excluida_em = null, excluida_por = null where id = c.id;
      if not c.avulsa then perform public.abordagem_marcar_salao(c.lugar_id, null, ate_, null, c.id); end if;
    elsif acao_ = 'excluir' then
      update public.abordagem_conversas set excluida_em = now(), excluida_por = auth.uid(),
             encerrada_em = null, encerrada_motivo = null, encerrada_por = null, adiada_ate = null, adiada_em = null, adiada_por = null where id = c.id;
    else
      -- reabrir à mão desfaz também o que a marca pôs no salão: o status volta ao de antes e o lembrete da data sai
      if not c.avulsa and c.encerrada_motivo in ('sem_interesse', 'nao_abordar') then
        select a.de_status into antes from public.guia_abordagem_acoes a
         where a.lugar_id = c.lugar_id and a.tipo = 'status' and a.para_status = c.encerrada_motivo and a.dados ->> 'conversa' = c.id::text order by a.id desc limit 1;
        if antes is not null and exists (select 1 from public.guia_abordagens g where g.lugar_id = c.lugar_id and g.status = c.encerrada_motivo) then
          perform public.abordagem_marcar_salao(c.lugar_id, antes, null, 'Reaberta na conversa', c.id);
        end if;
      end if;
      if not c.avulsa and c.adiada_ate is not null then
        update public.guia_abordagens set proximo_contato = null, atualizado_por = auth.uid(), atualizado_em = now() where lugar_id = c.lugar_id and proximo_contato = c.adiada_ate;
      end if;
      update public.abordagem_conversas set encerrada_em = null, encerrada_motivo = null, encerrada_por = null, adiada_ate = null, adiada_em = null, adiada_por = null,
             excluida_em = null, excluida_por = null where id = c.id;
    end if;
    feitas := feitas + 1; lista := array_append(lista, c.id);
  end loop;
  return jsonb_build_object('ok', true, 'feitas', feitas, 'puladas', puladas, 'ids', lista);
end $$;
revoke execute on function public.abordagem_conversas_marcar(uuid[], text, text, date) from public, anon;
grant execute on function public.abordagem_conversas_marcar(uuid[], text, text, date) to authenticated;

-- a caixa devolve as marcas (e quem marcou); a excluída some depois de 30 dias
create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg((to_jsonb(y)-'ultimo_msg') order by y.ultimo_em desc nulls last),'[]'::jsonb) end from (
  select x.*,
         case when x.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                             where e.msg_id=x.ultimo_msg and e.telefone=x.telefone limit 1) end ultima_por,
         u.nome enviou_por, u.em enviou_em, u.id enviou_id,
         (select p.full_name from public.profiles p where p.id = x.marcada_por_id) marcada_por,
         (select g.status from public.guia_abordagens g where g.lugar_id = x.lugar_id) salao_status
    from (
     select c.id,c.lugar_id,c.instancia,c.telefone,c.para,coalesce(l.nome,nullif(btrim(c.nome_avulso),''),'Contato '||right(c.telefone,4)) nome,c.avulsa,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id,m.msg_id ultimo_msg,
            l.cidade, l.bairro,
            case when o.estado='concluido' then 'concluida' else c.implantacao_estado end implantacao_estado, o.dados->>'passo' implantacao_passo, o.estado implantacao_cadastro,
            c.encerrada_em, c.encerrada_motivo, c.adiada_ate, c.adiada_em, c.excluida_em, coalesce(c.excluida_por, c.encerrada_por, c.adiada_por) marcada_por_id
     from public.abordagem_conversas c left join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
     left join public.guia_onboarding_leads o on o.id=c.implantacao_lead
     left join lateral(select id,msg_id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
     where c.arquivada_em is null and (l.id is not null or c.avulsa) and (m.id is not null or c.reiniciada_de is not null)
       and (c.excluida_em is null or c.excluida_em > now() - interval '30 days')
     order by coalesce(m.em,c.criado_em) desc limit 400) x
    left join lateral (select p.id, p.full_name nome, e.criado_em em from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                        where e.telefone=x.telefone and e.estado='enviado' and (e.conversa_id=x.id or e.instancia=x.instancia) order by e.criado_em desc limit 1) u on true
 ) y;
$$;

-- o que a função de borda precisa para arquivar no WhatsApp as conversas excluídas
create or replace function public.abordagem_excluidas_para_arquivar(ids_ uuid[])
returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'instancia', c.instancia, 'telefone', c.telefone, 'lid', c.lid)), '[]'::jsonb)
    from public.abordagem_conversas c where c.id = any (ids_) and c.excluida_em is not null and c.arquivada_em is null
$$;
revoke execute on function public.abordagem_excluidas_para_arquivar(uuid[]) from public, anon, authenticated;
grant execute on function public.abordagem_excluidas_para_arquivar(uuid[]) to service_role;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('387_organizar_conversas.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '387: encerrar, adiar e excluir conversas (abordagem_conversas_marcar); mensagem nova reabre; a caixa devolve as marcas'; end $$;
