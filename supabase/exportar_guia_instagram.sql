-- Exportação do guia para prospecção pelo Instagram: a consulta (SOMENTE LEITURA).
--
-- Devolve uma linha por estabelecimento PUBLICADO no guia, com as colunas do CSV, o motivo de ter ficado de fora
-- (motivo: nulo = entra no arquivo) e a posição na ordem pedida (pos, só para quem entra). Quem usa é o
-- exportar_guia_instagram.sh (que grava os CSV) e o ensaio_exportar_guia_instagram.sql (que confere as regras).
-- Não tem ponto e vírgula no fim de propósito: entra como subconsulta.
--
-- Feita para o guia inteiro: cada tabela é lida uma vez e os cruzamentos são por igualdade (a primeira versão
-- comparava cada estabelecimento com cada salão, chamando telefone_chave a cada par, e estourava o tempo do banco).
--
-- As regras, e de onde cada uma vem (as mesmas contas da fila de abordagem da Plataforma, guia_fila_abordagem):
--   ativo                  guia_lugares.status = 'publicado'
--   instagram              guia_lugares.instagram, normalizado: sem espaços, sem @, sem domínio, sem parâmetros e sem
--                          barra no fim. Inválido: vazio depois de limpar, link de outra rede ou de site, link de
--                          postagem (p/, reel/…), só números (telefone no campo errado), caractere fora de
--                          a-z 0-9 . _, mais de 30 letras, ponto no começo, no fim ou dobrado.
--   cliente pagante        o salão ligado ao estabelecimento (salon_id, ou mesmo Instagram, ou mesmo WhatsApp/telefone)
--                          tem assinatura 'ativa'; ou a equipe marcou o estabelecimento como 'cliente' na abordagem
--   em teste               o salão ligado tem assinatura 'teste' ainda valendo (teste_ate no futuro ou não começou)
--   pediu para não receber abordagem 'nao_abordar'; pedido de "remover" do guia (não recusado); respondeu SAIR aos
--                          pedidos da Mel (guia_whats_saidas, ou lead com status 'salao_saiu')
--   duplicado              mesmo Instagram: fica o primeiro na ordem pedida
--   visitas_7d / _30d      site_eventos_dia, tipo 'visita', hoje e os 6 (ou 29) dias anteriores
--   tentativas_agendamento_30d   site_eventos_dia, toques em "Quero marcar" e em "Agendar pela MIMO" na página do
--                          estabelecimento, nos mesmos 30 dias
--   ultimo_contato         guia_abordagens.ultimo_contato_em (a data que a tela Comercial mostra)
--   status_comercial       guia_abordagens.status (a_abordar quando a equipe nunca mexeu). Se o estabelecimento tem
--                          conta na MIMO sem pagar e sem teste valendo: conta_sem_ativar, teste_vencido,
--                          assinatura_cancelada ou conta_gratis_autonoma
select x.id, x.nome, x.instagram, x.cidade, x.estado, x.segmento, x.bairro, x.nota_google, x.avaliacoes_google,
       x.visitas_7d, x.visitas_30d, x.tentativas_agendamento_30d, x.link_guia, x.ultimo_contato, x.status_comercial,
       x.instagram_original, x.motivo,
       case when x.motivo is null then row_number() over (partition by (x.motivo is null)
              order by x.tentativas_agendamento_30d desc, x.visitas_7d desc, x.avaliacoes_google desc nulls last, x.nome, x.id) end as pos
  from (
    with
    -- os estabelecimentos publicados, com o Instagram limpo (nulo quando não é um perfil)
    lug as materialized (
      select l.id, l.nome, l.cidade, l.uf, l.categoria, l.bairro, l.nota, l.avaliacoes, l.cidade_slug, l.slug, l.salon_id,
             l.instagram as instagram_original, l.whatsapp, l.telefone, n.insta
        from public.guia_lugares l
        cross join lateral (
          select case when s3.u ~ '^[a-z0-9_]([a-z0-9._]{0,28}[a-z0-9_])?$' and s3.u !~ '[.][.]' and s3.u !~ '^[0-9]{8,}$'
                       and s3.u not in ('p', 'reel', 'reels', 'tv', 'explore', 'stories', 'accounts', 'direct', 'about', 'developer', 'legal', 'invites', 'share', 'web', 'instagram')
                       and not s3.outro_site
                      then s3.u end as insta
            from (
              select split_part(split_part(split_part(regexp_replace(regexp_replace(s2.resto, '^(_u|stories)/+', ''), '^@+', ''), '/', 1), '?', 1), '#', 1) as u,
                     -- não é link do Instagram e tem cara de endereço: outra rede (facebook.com/…, linktr.ee/…, wa.me/…) ou o site do salão
                     (not s2.link_do_insta and (s2.t ~ '^@*(https?:)?//' or s2.t ~ '^@*[a-z0-9.-]+[.](com|net|org|me|ee|br|app|co|link|bio|site)(/|$)')) as outro_site
                from (
                  select s1.t,
                         s1.t ~ '^@*(https?:)?(//)?(www[.]|m[.]|l[.])?(instagram[.]com|instagr[.]am)/' as link_do_insta,
                         regexp_replace(s1.t, '^@*(https?:)?(//)?(www[.]|m[.]|l[.])?(instagram[.]com|instagr[.]am)/+', '') as resto
                    from (select regexp_replace(lower(coalesce(l.instagram, '')), '[[:space:]]+', '', 'g') as t) s1
                ) s2
            ) s3
        ) n
       where l.status = 'publicado'
    ),
    -- as contas da MIMO: a situação de cada salão e uma ordem (a mais "cliente" primeiro)
    contas as materialized (
      select s.id as salon_id, k.conta, s.tipo = 'autonoma' as gratis,
             case k.conta when 'pagante' then 0 when 'teste' then 1 when 'teste_vencido' then 2 when 'cancelada' then 3 else 4 end as ordem,
             nullif(split_part(split_part(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(s.instagram, '')), '[[:space:]]+', '', 'g'),
                      '^(https?:)?(//)?(www[.]|m[.])?(instagram[.]com|instagr[.]am)/+', ''), '^@+', ''), '/', 1), '?', 1), '') as insta,
             s.whatsapp, s.phone
        from public.salons s
        left join public.assinaturas q on q.salon_id = s.id
        cross join lateral (
          select case when q.situacao = 'ativa' then 'pagante'
                      when q.situacao = 'teste' and (q.teste_ate is null or q.teste_ate >= now()) then 'teste'
                      when q.situacao = 'teste' then 'teste_vencido'
                      when q.situacao = 'cancelada' then 'cancelada'
                      else 'sem_assinatura' end as conta
        ) k
    ),
    -- os números dos salões (poucos): a chave de cada um, calculada uma vez
    fone_conta as materialized (
      select c.salon_id, t.chave, right(t.chave, 8) as fim
        from contas c
        cross join lateral (values (c.whatsapp), (c.phone)) v(bruto)
        cross join lateral (select public.telefone_chave(v.bruto) as chave) t
       where t.chave is not null
    ),
    -- os números dos estabelecimentos que terminam igual ao de algum salão (conta barata, sem chamar função)...
    fone_candidato as materialized (
      select v.lugar_id, v.bruto, f.salon_id, f.chave
        from (select l.id as lugar_id, l.whatsapp as bruto from lug l where l.whatsapp is not null
              union all
              select l.id, l.telefone from lug l where l.telefone is not null) v
        join fone_conta f on f.fim = right(regexp_replace(v.bruto, '\D', '', 'g'), 8)
    ),
    -- ...e a conta ligada a cada estabelecimento: pelo vínculo, pelo mesmo Instagram ou pelo mesmo número.
    -- Havendo mais de uma, vale a mais "cliente": pagante, depois teste, depois as outras.
    conta_do_lugar as (
      select distinct on (g.lugar_id) g.lugar_id, c.conta, c.gratis
        from (
          select l.id as lugar_id, l.salon_id from lug l where l.salon_id is not null
          union all
          select l.id, c0.salon_id from lug l join contas c0 on c0.insta = l.insta
          union all
          select fc.lugar_id, fc.salon_id from fone_candidato fc where public.telefone_chave(fc.bruto) = fc.chave
        ) g
        join contas c on c.salon_id = g.salon_id
       order by g.lugar_id, c.ordem, c.gratis, c.salon_id
    ),
    -- as visitas e os toques de agendar (resumo diário), somados uma vez para todos
    eventos as (
      select d.lugar_id,
             sum(d.n) filter (where d.tipo = 'visita' and d.dia >= hj.d - 6) as visitas_7d,
             sum(d.n) filter (where d.tipo = 'visita') as visitas_30d,
             sum(d.n) filter (where d.tipo in ('quero_marcar', 'agendar_mimo')) as tentativas_30d
        from (select (now() at time zone 'America/Sao_Paulo')::date as d) hj
        join public.site_eventos_dia d on d.dia >= hj.d - 29 and d.dia <= hj.d
       where d.lugar_id is not null
       group by d.lugar_id
    ),
    -- pediu para sair: SAIR aos pedidos da Mel, lead marcado como "salão saiu", ou pedido de remover do guia
    saiu_lead as (select distinct ld.lugar_id from public.guia_whats_leads ld where ld.status = 'salao_saiu' and ld.lugar_id is not null),
    saiu_pedido as (select distinct i.lugar_id from public.guia_interesses i where i.tipo = 'remover' and coalesce(i.status, 'nova') <> 'recusada' and i.lugar_id is not null)
    select w.*,
           case when w.motivo_0 is not null then w.motivo_0
                when row_number() over (partition by (w.motivo_0 is null), w.instagram
                       order by w.tentativas_agendamento_30d desc, w.visitas_7d desc, w.avaliacoes_google desc nulls last, w.nome, w.id) > 1 then 'duplicado'
           end as motivo
      from (
        select l.id, l.nome, l.insta as instagram, l.cidade, l.uf as estado, l.categoria as segmento, l.bairro,
               l.nota as nota_google, l.avaliacoes as avaliacoes_google,
               coalesce(e.visitas_7d, 0) as visitas_7d, coalesce(e.visitas_30d, 0) as visitas_30d,
               coalesce(e.tentativas_30d, 0) as tentativas_agendamento_30d,
               'https://mimo.com.vc/saloes/' || l.cidade_slug || '/' || l.slug as link_guia,
               to_char((a.ultimo_contato_em at time zone 'America/Sao_Paulo')::date, 'YYYY-MM-DD') as ultimo_contato,
               case when c.conta = 'sem_assinatura' and c.gratis then 'conta_gratis_autonoma'
                    when c.conta = 'sem_assinatura' then 'conta_sem_ativar'
                    when c.conta = 'teste_vencido' then 'teste_vencido'
                    when c.conta = 'cancelada' then 'assinatura_cancelada'
                    else coalesce(a.status, 'a_abordar') end as status_comercial,
               l.instagram_original,
               case when coalesce(btrim(l.instagram_original), '') = '' then 'sem_instagram'
                    when l.insta is null then 'instagram_invalido'
                    when c.conta = 'pagante' or a.status = 'cliente' then 'cliente_pagante'
                    when c.conta = 'teste' then 'em_teste'
                    when a.status = 'nao_abordar' or sd.chave is not null or sl.lugar_id is not null or sp.lugar_id is not null then 'pediu_para_nao_receber'
               end as motivo_0
          from lug l
          left join public.guia_abordagens a on a.lugar_id = l.id
          left join public.guia_lugares_zap z on z.lugar_id = l.id
          left join eventos e on e.lugar_id = l.id
          left join conta_do_lugar c on c.lugar_id = l.id
          -- a chave do WhatsApp do estabelecimento já fica guardada (guia_lugares_zap); só calcula se a linha faltar
          left join public.guia_whats_saidas sd on sd.quem = 'salao'
               and sd.chave = case when z.lugar_id is not null then z.chave
                                   else public.guia_whats_chave(public.guia_whats_do_salao(l.whatsapp, l.telefone)) end
          left join saiu_lead sl on sl.lugar_id = l.id
          left join saiu_pedido sp on sp.lugar_id = l.id
      ) w
  ) x
