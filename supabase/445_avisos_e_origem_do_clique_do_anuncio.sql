-- 445: de onde vêm os cliques do anúncio do guia, e os avisos em tela cheia.
--
-- A 444 contava "viu" e "clicou". Com o anúncio em vários lugares (no alto, na lista, na tira presa e, agora, num
-- aviso antes de a pessoa chamar o salão ou sair da página), faltava saber qual deles traz o clique.
--
--   guia_anuncios_vistos.viu_aviso      o aviso em tela cheia apareceu para aquela pessoa naquele dia
--   guia_anuncios_vistos.clique_origem  de onde veio o primeiro clique do dia: alto, lista, tira, aviso_contato, aviso_saida
--   guia_anuncio_contar                 ganha o_que = 'aviso' e o parâmetro origem_ (a assinatura muda: a antiga sai antes)
--   plataforma_guia_anuncios            cada anúncio ganha avisos, cliques_aviso e cliques_tira
--
-- Ligar e desligar os avisos fica em config_publica (chave guia_anuncio_avisos, pela Plataforma): não precisa de tabela.

alter table public.guia_anuncios_vistos add column if not exists viu_aviso boolean not null default false;
alter table public.guia_anuncios_vistos add column if not exists clique_origem text;

drop function if exists public.guia_anuncio_contar(uuid, text, text);
CREATE OR REPLACE FUNCTION public.guia_anuncio_contar(anuncio_ uuid, o_que text, pagina_ text DEFAULT NULL::text, origem_ text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  cab jsonb; ua text; ip text; sal_ text; visitante_ text; rede_ text;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  pag text := left(coalesce(pagina_, ''), 200);
  -- de onde veio o clique: só os lugares que a página conhece; o resto fica sem origem
  ori text := case when origem_ in ('alto', 'lista', 'tira', 'aviso_contato', 'aviso_saida') then origem_ end;
begin
  if anuncio_ is null or o_que not in ('visto', 'clique', 'aviso') then return; end if;
  if not exists (select 1 from public.guia_anuncios a where a.id = anuncio_ and public.guia_anuncio_no_ar(a)) then return; end if;
  if pag !~ '^/[a-z0-9/_-]{0,200}$' then pag := null; end if;
  begin cab := current_setting('request.headers', true)::jsonb; exception when others then cab := null; end;
  ua := coalesce(cab ->> 'user-agent', '');
  if public.site_eh_robo(ua) then return; end if;
  ip := coalesce(nullif(cab ->> 'cf-connecting-ip', ''), nullif(cab ->> 'x-real-ip', ''), nullif(btrim(split_part(coalesce(cab ->> 'x-forwarded-for', ''), ',', 1)), ''), '');
  -- o mesmo sal do dia das métricas do site: o de ontem já foi apagado, então o código de ontem não se refaz
  insert into public.site_sal (dia) values (hoje) on conflict (dia) do nothing;
  if found then delete from public.site_sal where dia < hoje; end if;
  select sal into sal_ from public.site_sal where dia = hoje;
  visitante_ := left(encode(sha256(convert_to(coalesce(sal_, '') || '|' || ip || '|' || ua, 'UTF8')), 'hex'), 16);
  rede_ := left(encode(sha256(convert_to(coalesce(sal_, '') || '|' || public.rede_do_ip(ip), 'UTF8')), 'hex'), 16);
  -- quem manda demais é ignorado: por rede e um teto geral do dia
  if (select count(*) from public.guia_anuncios_vistos where dia = hoje and rede = rede_) >= 200 then return; end if;
  if (select count(*) from public.guia_anuncios_vistos where dia = hoje) >= 100000 then return; end if;
  insert into public.guia_anuncios_vistos (anuncio_id, dia, visitante, rede, pagina, clicou, viu_aviso, clique_origem)
  values (anuncio_, hoje, visitante_, rede_, pag, o_que = 'clique', o_que = 'aviso', case when o_que = 'clique' then ori end)
  on conflict (anuncio_id, dia, visitante) do update
    set clicou = public.guia_anuncios_vistos.clicou or excluded.clicou,
        viu_aviso = public.guia_anuncios_vistos.viu_aviso or excluded.viu_aviso,
        clique_origem = coalesce(public.guia_anuncios_vistos.clique_origem, excluded.clique_origem);   -- vale o primeiro clique do dia
exception when others then
  return;   -- contar nunca atrapalha a página
end;
$function$;
revoke execute on function public.guia_anuncio_contar(uuid, text, text, text) from public;
grant execute on function public.guia_anuncio_contar(uuid, text, text, text) to anon, authenticated;

CREATE OR REPLACE FUNCTION public.plataforma_guia_anuncios()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.eh_plataforma() then raise exception 'Sem permissão' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(to_jsonb(t) order by t.ordem, t.criado_em desc) from (
      select a.id, a.anunciante, a.titulo, a.texto, a.imagem_url as imagem, a.link, a.botao, a.cidades, a.categorias, a.posicoes,
             a.inicio, a.fim, a.ativo, a.criado_em,
             case when not a.ativo then 'pausado' when a.inicio > hoje then 'agendado' when a.fim is not null and a.fim < hoje then 'encerrado' else 'no_ar' end as situacao,
             case when not a.ativo then 2 when a.inicio > hoje then 1 when a.fim is not null and a.fim < hoje then 3 else 0 end as ordem,
             coalesce(v.vistas, 0) as vistas, coalesce(v.cliques, 0) as cliques,
             coalesce(v.vistas_7, 0) as vistas_7, coalesce(v.cliques_7, 0) as cliques_7, v.ultimo_dia,
             coalesce(v.avisos, 0) as avisos, coalesce(v.cliques_aviso, 0) as cliques_aviso, coalesce(v.cliques_tira, 0) as cliques_tira
      from public.guia_anuncios a
      left join lateral (
        select count(*) as vistas, count(*) filter (where x.clicou) as cliques,
               count(*) filter (where x.dia > hoje - 7) as vistas_7, count(*) filter (where x.clicou and x.dia > hoje - 7) as cliques_7,
               max(x.dia) as ultimo_dia,
               count(*) filter (where x.viu_aviso) as avisos,
               count(*) filter (where x.clicou and x.clique_origem like 'aviso%') as cliques_aviso,
               count(*) filter (where x.clicou and x.clique_origem = 'tira') as cliques_tira
        from public.guia_anuncios_vistos x where x.anuncio_id = a.id) v on true) t), '[]'::jsonb);
end;
$function$;
revoke execute on function public.plataforma_guia_anuncios() from public, anon;
grant execute on function public.plataforma_guia_anuncios() to authenticated;
