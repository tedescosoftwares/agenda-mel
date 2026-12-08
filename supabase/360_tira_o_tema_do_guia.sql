-- 360 · Tira o tema de época do guia (o de Natal, da 359): a equipe decidiu não usar.
-- A 359 criou a tabela site_tema e três funções. Aqui elas saem, para não ficar nada sobrando no banco.
-- Num banco que nunca recebeu a 359, não faz nada.

drop function if exists public.site_tema_publico();
drop function if exists public.site_tema_salvar(text, date);
drop function if exists public.site_tema_plataforma();
drop table if exists public.site_tema;
