-- 382: continuar uma conversa por outro número de vendas (Comercial › Conversas › Trocar número).
--
-- A conversa pertence a um número. Quando ele caía, a aba Conversas só recusava o envio, e o jeito de falar com o
-- salão era abrir uma mensagem pela aba Salões, o que criava uma segunda conversa, sem o histórico.
-- Agora a própria conversa muda de número: o histórico, a ficha comercial e o vínculo com o salão continuam, e as
-- próximas mensagens saem (e chegam) pelo número novo.
--
-- Regras:
--   · não troca durante a implantação (a assistente conduz pelo número em que começou);
--   · se o salão já tem conversa aberta no número de destino, não troca: a tela abre a que existe;
--   · número marcado como restrito, ou que o WhatsApp acabou de recusar, não recebe conversa;
--   · conversa em que o salão nunca respondeu é uma abordagem nova para o número de destino: conta no teto do dia
--     dele e é barrada quando o teto já foi atingido. Quem já respondeu troca sem esse freio.
-- O que o salão ainda mandar para o número antigo continua caindo na mesma conversa.

create table if not exists public.abordagem_trocas (
  id bigint generated always as identity primary key,
  conversa_id uuid not null references public.abordagem_conversas(id) on delete cascade,
  de text not null,
  para text not null,
  telefone text not null,
  lid_antigo text,
  fria boolean not null default false,          -- o salão ainda não tinha respondido: vale como abordagem nova
  por uuid references public.profiles(id) on delete set null,
  em timestamptz not null default now()
);
create index if not exists abordagem_trocas_conversa on public.abordagem_trocas (conversa_id, em desc);
create index if not exists abordagem_trocas_de on public.abordagem_trocas (de, telefone);
create index if not exists abordagem_trocas_para on public.abordagem_trocas (para, em);
alter table public.abordagem_trocas enable row level security;   -- só as funções abaixo leem e gravam
create index if not exists guia_abordagem_envios_telefone on public.guia_abordagem_envios (telefone, criado_em desc);
create index if not exists abordagem_mensagens_da_equipe_por_data on public.abordagem_mensagens (em) where direcao = 'equipe';

-- por qual número uma mensagem saiu: o da conversa, a não ser que ela tenha trocado de número depois
create or replace function public.abordagem_numero_da_mensagem(conversa_ uuid, atual_ text, em_ timestamptz)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select t.de from public.abordagem_trocas t where t.conversa_id = conversa_ and t.em > em_ order by t.em limit 1), atual_)
$$;
revoke execute on function public.abordagem_numero_da_mensagem(uuid, text, timestamptz) from public, anon, authenticated;

-- o freio dos números (373/374) com as trocas: a recusa e o envio confirmado contam para o número por onde a
-- mensagem saiu (não para o número atual da conversa), e a conversa fria que chegou hoje conta no teto do destino
create or replace function public.abordagem_chips_dados()
returns table(instancia text, rotulo text, dias integer, teto integer, teto_automatico boolean, novas_hoje bigint, recusando boolean, ultima_recusa_em timestamptz, restrito_ate timestamptz)
language sql stable security definer set search_path to 'public' as $$
  with h as (select ((now() at time zone 'America/Sao_Paulo')::date)::timestamp at time zone 'America/Sao_Paulo' as ini)
  select d.instancia, d.rotulo, x.dias,
         coalesce(d.teto_dia, case when x.dias <= 3 then 10 when x.dias <= 7 then 20 when x.dias <= 14 then 30 else 40 end) as teto,
         d.teto_dia is null as teto_automatico,
         -- conversas deste número cuja primeira mensagem (nossa) saiu hoje, fora as que vieram de outro número...
         (select count(*) from public.abordagem_conversas c
           where c.instancia = d.instancia and c.reiniciada_de is null
             and not exists (select 1 from public.abordagem_trocas t where t.conversa_id = c.id and t.para = d.instancia)
             and (select m.direcao = 'equipe' and m.em >= h.ini from public.abordagem_mensagens m where m.conversa_id = c.id order by m.id limit 1))
         -- ...mais as conversas sem resposta do salão que foram trazidas hoje para este número
         + (select count(distinct t.conversa_id) from public.abordagem_trocas t where t.para = d.instancia and t.fria and t.em >= h.ini) as novas_hoje,
         coalesce(r.em > now() - interval '60 minutes' and not exists (
           select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
            where m.direcao = 'equipe' and m.status in ('enviado', 'entregue', 'lido') and m.em > r.em
              and public.abordagem_numero_da_mensagem(c.id, c.instancia, m.em) = d.instancia), false) as recusando,
         r.em as ultima_recusa_em,
         case when d.restrito_ate > now() then d.restrito_ate end as restrito_ate
    from public.disparo_numeros d cross join h
    cross join lateral (select ((now() at time zone 'America/Sao_Paulo')::date - (d.criado_em at time zone 'America/Sao_Paulo')::date) + 1 as dias) x
    left join lateral (select max(m.em) as em from public.abordagem_mensagens m join public.abordagem_conversas c on c.id = m.conversa_id
                        where m.direcao = 'equipe' and m.status = 'recusada' and m.em > now() - interval '24 hours'
                          and public.abordagem_numero_da_mensagem(c.id, c.instancia, m.em) = d.instancia) r on true
$$;

-- a troca em si (chamada pela função de borda disparo, que antes confere se o número de destino está conectado)
create or replace function public.abordagem_trocar_numero(conversa_ uuid, para_ text, por_ uuid, so_conferir boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.abordagem_conversas;
  de_rotulo text; para_rotulo text;
  s record;
  outra uuid;
  respondeu boolean;
begin
  select * into c from public.abordagem_conversas where id = conversa_ for update;
  if not found or c.arquivada_em is not null then return jsonb_build_object('ok', false, 'motivo', 'indisponivel', 'texto', 'Esta conversa não está mais disponível.'); end if;
  select rotulo into para_rotulo from public.disparo_numeros where instancia = para_;
  if not found then return jsonb_build_object('ok', false, 'motivo', 'numero', 'texto', 'Escolha um número de vendas cadastrado.'); end if;
  select rotulo into de_rotulo from public.disparo_numeros where instancia = c.instancia;
  if c.instancia = para_ then return jsonb_build_object('ok', false, 'motivo', 'mesmo', 'texto', 'A conversa já corre por esse número.'); end if;
  if c.implantacao_lease is not null or c.implantacao_estado in ('iniciando', 'ativa', 'pausada') then
    return jsonb_build_object('ok', false, 'motivo', 'implantacao', 'texto', 'Esta conversa está em implantação, e a assistente conduz pelo número em que começou. A troca de número não vale para ela.');
  end if;
  select id into outra from public.abordagem_conversas where instancia = para_ and telefone = c.telefone and arquivada_em is null limit 1;
  if outra is not null then
    return jsonb_build_object('ok', false, 'motivo', 'ja_existe', 'conversa', outra, 'texto', 'Este contato já tem uma conversa aberta no ' || coalesce(para_rotulo, para_) || '. Continue por ela.');
  end if;
  respondeu := exists (select 1 from public.abordagem_mensagens where conversa_id = c.id and direcao = 'cliente');
  select * into s from public.abordagem_chips_dados() where instancia = para_;
  if s.restrito_ate is not null then
    return jsonb_build_object('ok', false, 'motivo', 'restrito', 'texto', 'O ' || s.rotulo || ' está marcado como restrito pelo WhatsApp até ' || to_char(s.restrito_ate at time zone 'America/Sao_Paulo', 'DD/MM "às" HH24:MI') || '. Ele não consegue começar conversa com quem nunca falou com ele.');
  end if;
  if s.recusando then
    return jsonb_build_object('ok', false, 'motivo', 'recusando', 'texto', 'O WhatsApp recusou as últimas mensagens do ' || s.rotulo || '. Ele não consegue começar conversa agora; escolha outro número ou espere.');
  end if;
  if not respondeu and s.novas_hoje >= s.teto then
    return jsonb_build_object('ok', false, 'motivo', 'teto', 'texto', 'O salão ainda não respondeu nesta conversa, então para o ' || s.rotulo || ' ela é uma abordagem nova, e ele já fez ' || s.novas_hoje || ' hoje (teto: ' || s.teto || '). Fica para amanhã ou vai por outro número.');
  end if;
  if so_conferir then
    return jsonb_build_object('ok', true, 'conferido', true, 'de', coalesce(de_rotulo, c.instancia), 'para', coalesce(para_rotulo, para_), 'respondeu', respondeu);
  end if;
  insert into public.abordagem_trocas (conversa_id, de, para, telefone, lid_antigo, fria, por) values (c.id, c.instancia, para_, c.telefone, c.lid, not respondeu, por_);
  -- o identificador interno (lid) fica: se o WhatsApp usar o mesmo no número novo, a resposta já é reconhecida; se
  -- não, o primeiro envio pelo número novo refaz o pareamento (369)
  update public.abordagem_conversas set instancia = para_, digitando_em = null where id = c.id;
  return jsonb_build_object('ok', true, 'de', coalesce(de_rotulo, c.instancia), 'para', coalesce(para_rotulo, para_), 'respondeu', respondeu);
end $$;
revoke execute on function public.abordagem_trocar_numero(uuid, text, uuid, boolean) from public, anon, authenticated;
grant execute on function public.abordagem_trocar_numero(uuid, text, uuid, boolean) to service_role;

-- o que o salão ainda mandar para o número antigo cai na mesma conversa
create or replace function public.abordagem_conversa_trocada(instancia_ text, telefone_ text)
returns uuid language sql stable security definer set search_path = public as $$
  select c.id from public.abordagem_trocas t join public.abordagem_conversas c on c.id = t.conversa_id
   where t.de = instancia_ and public.guia_whats_chave(t.telefone) = public.guia_whats_chave(telefone_) and c.arquivada_em is null
   order by t.em desc limit 1
$$;
revoke execute on function public.abordagem_conversa_trocada(text, text) from public, anon, authenticated;
grant execute on function public.abordagem_conversa_trocada(text, text) to service_role;

create or replace function public.abordagem_capturar(instancia_ text, telefone_ text, msg_ text, direcao_ text, texto_ text)
returns boolean language plpgsql security definer set search_path to 'public' as $$
declare cid uuid; direcao_real text;
begin
 if not exists(select 1 from public.disparo_numeros where instancia=instancia_) or coalesce(msg_,'')='' or coalesce(texto_,'')='' or direcao_ not in ('cliente','equipe') then return false; end if;
 -- Serializa captura com reinício; ecos antigos não entram no novo teste.
 select id into cid from public.abordagem_conversas where instancia=instancia_ and public.guia_whats_chave(telefone)=public.guia_whats_chave(telefone_) and arquivada_em is null order by id limit 1 for update;
 if exists(select 1 from public.abordagem_mensagens m join public.abordagem_conversas c on c.id=m.conversa_id where c.instancia=instancia_ and public.guia_whats_chave(c.telefone)=public.guia_whats_chave(telefone_) and c.arquivada_em is not null and m.msg_id=msg_) then return false;end if;
 -- 382: a conversa mudou de número; o que ainda chega pelo antigo entra nela
 if cid is null then
  cid := public.abordagem_conversa_trocada(instancia_, telefone_);
  if cid is not null then perform 1 from public.abordagem_conversas where id = cid for update; end if;
 end if;
 if cid is null then return false; end if;
 direcao_real:=case when exists(select 1 from public.guia_abordagem_envios e where e.instancia=instancia_ and public.guia_whats_chave(e.telefone)=public.guia_whats_chave(telefone_) and e.msg_id=msg_ and e.estado='enviado') then 'equipe' else direcao_ end;
 insert into public.abordagem_mensagens(conversa_id,msg_id,direcao,texto) values(cid,msg_,direcao_real,left(public.mascarar_link_de_acesso(texto_),8000))
 on conflict(conversa_id,msg_id) do update set direcao='equipe'
 where excluded.direcao='equipe' and abordagem_mensagens.direcao='cliente';
 if found and direcao_real='equipe' then
  update public.abordagem_conversas set perfil_ultimo_id=null where id=cid;
 end if;
 return true;
end $$;

create or replace function public.abordagem_tel_do_lid(instancia_ text, lid_ text)
returns text language sql stable security definer set search_path to 'public' as $$
  select telefone from (
    select c.telefone, 0 as ordem, (c.arquivada_em is null) as viva, c.criado_em as em
      from public.abordagem_conversas c
     where coalesce(lid_, '') <> '' and c.instancia = instancia_ and c.lid = left(lid_, 80)
    union all
    -- 382: a conversa foi para outro número, mas o salão respondeu no antigo
    select t.telefone, 1, true, t.em
      from public.abordagem_trocas t
     where coalesce(lid_, '') <> '' and t.de = instancia_ and t.lid_antigo = left(lid_, 80)
  ) x order by ordem, viva desc, em desc limit 1
$$;

-- o nome de quem enviou (380/381) não pode depender do número atual da conversa: o que saiu antes da troca saiu pelo outro
create or replace function public.abordagem_conversa(id_ uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then (select (to_jsonb(c)-'implantacao_lease')||jsonb_build_object('implantacao_estado',case when l.estado='concluido' then 'concluida' else c.implantacao_estado end,'pode_reiniciar',c.arquivada_em is null and public.telefone_e_de_teste(c.telefone),'testes_anteriores',coalesce((select jsonb_agg(to_jsonb(a) order by a.arquivada_em desc) from (select h.id,h.arquivada_em from public.abordagem_conversas h where h.instancia=c.instancia and h.telefone=c.telefone and h.arquivada_em is not null order by h.arquivada_em desc limit 50)a),'[]'::jsonb),'implantacao_passo',l.dados->>'passo','implantacao_cadastro',l.estado,'implantacao_ultimo_contato',coalesce(l.dados->>'ultimo_contato_em',l.atualizada_em::text),'implantacao_lembrete_em',l.implantacao_lembrete_em,'implantacao_lembrete_ok',l.implantacao_lembrete_ok,'digitando',coalesce(c.digitando_em>now()-interval '12 seconds',false),
   'rotulo',(select d.rotulo from public.disparo_numeros d where d.instancia=c.instancia),
   'trocas',coalesce((select jsonb_agg(jsonb_build_object('em',t.em,'de',coalesce((select d.rotulo from public.disparo_numeros d where d.instancia=t.de),t.de),'para',coalesce((select d.rotulo from public.disparo_numeros d where d.instancia=t.para),t.para),'por_nome',(select p.full_name from public.profiles p where p.id=t.por)) order by t.em) from public.abordagem_trocas t where t.conversa_id=c.id),'[]'::jsonb),
   'mensagens',coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (
   select mm.id,mm.direcao,mm.texto,mm.em,mm.status,
          case when mm.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                               where e.msg_id=mm.msg_id and e.telefone=c.telefone limit 1) end por_nome
     from public.abordagem_mensagens mm where mm.conversa_id=c.id order by mm.id desc limit 100)m),'[]'::jsonb)) from public.abordagem_conversas c left join public.guia_onboarding_leads l on l.id=c.implantacao_lead where c.id=id_) end
$$;

create or replace function public.abordagem_caixa()
returns jsonb language sql stable security definer set search_path to 'public' as $$
 select case when public.eh_plataforma() then coalesce(jsonb_agg((to_jsonb(y)-'ultimo_msg') order by y.ultimo_em desc nulls last),'[]'::jsonb) end from (
  select x.*,
         case when x.direcao='equipe' then (select p.full_name from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                                             where e.msg_id=x.ultimo_msg and e.telefone=x.telefone limit 1) end ultima_por,
         u.nome enviou_por, u.em enviou_em, u.id enviou_id
    from (
     select c.id,c.lugar_id,c.instancia,c.telefone,c.para,coalesce(l.nome,nullif(btrim(c.nome_avulso),''),'Contato '||right(c.telefone,4)) nome,c.avulsa,s.rotulo,m.texto ultima,m.direcao,coalesce(m.em,c.criado_em) ultimo_em,m.id ultimo_id,m.msg_id ultimo_msg,
            l.cidade, l.bairro,
            case when o.estado='concluido' then 'concluida' else c.implantacao_estado end implantacao_estado, o.dados->>'passo' implantacao_passo, o.estado implantacao_cadastro
     from public.abordagem_conversas c left join public.guia_lugares l on l.id=c.lugar_id join public.disparo_numeros s on s.instancia=c.instancia
     left join public.guia_onboarding_leads o on o.id=c.implantacao_lead
     left join lateral(select id,msg_id,texto,direcao,em from public.abordagem_mensagens where conversa_id=c.id order by id desc limit 1)m on true
     where c.arquivada_em is null and (l.id is not null or c.avulsa) and (m.id is not null or c.reiniciada_de is not null)
     order by coalesce(m.em,c.criado_em) desc limit 200) x
    left join lateral (select p.id, p.full_name nome, e.criado_em em from public.guia_abordagem_envios e join public.profiles p on p.id=e.autor
                        where e.telefone=x.telefone and e.estado='enviado' and (e.conversa_id=x.id or e.instancia=x.instancia) order by e.criado_em desc limit 1) u on true
 ) y;
$$;

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('382_trocar_o_numero_da_conversa.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '382: abordagem_trocas, abordagem_trocar_numero, abordagem_conversa_trocada; capturar, tel_do_lid, chips_dados, conversa e caixa cientes da troca'; end $$;
