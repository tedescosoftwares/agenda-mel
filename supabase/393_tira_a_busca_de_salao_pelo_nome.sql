-- 393: a busca de salão pelo nome (5.88.0) saiu antes de ser usada. Decisão: a cliente não procura salão por
-- dentro do app, porque isso mostraria salões que ela nem conhece; ela entra pelo link ou pelo QR do salão
-- que frequenta. Este arquivo só apaga a função em quem chegou a rodar a 392 (em quem não rodou, não faz nada).
drop function if exists public.salao_procurar(text);

notify pgrst, 'reload schema';
insert into public.migracoes_aplicadas (arquivo) values ('393_tira_a_busca_de_salao_pelo_nome.sql') on conflict (arquivo) do nothing;
do $$ begin raise notice '393: salao_procurar apagada (a cliente entra pelo link ou QR do salão)'; end $$;
