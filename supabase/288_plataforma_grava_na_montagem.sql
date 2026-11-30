-- 288 · A Plataforma grava direto nas tabelas da montagem (4.65)
--
-- Mesmo com a 287, salvar um serviço pela montagem seguiu devolvendo "new row violates row-level security policy for
-- table services" no banco no ar (num Postgres local, com a mesma regra, grava). Em vez de depender da cadeia
-- is_admin_do_salao() → meus_saloes() dentro da regra da tabela, as tabelas que as telas da montagem gravam direto
-- ganham uma regra própria para a conta da Plataforma, com a mesma conferência que já funciona nas outras regras dela
-- (eh_plataforma(), calculada uma vez por consulta, como na 191). As regras de dona, admin e recepção não mudam, e as
-- funções (equipe_salvar_profissional, onboarding_horarios…) seguem conferindo a licença da montagem.

do $$
declare t text;
begin
  foreach t in array array['services', 'professional_services', 'business_hours', 'categorias_de_servico', 'capas_de_categoria', 'servicos_juntos', 'professionals', 'salons']
  loop
    if to_regclass('public.' || t) is null then
      raise notice '288: a tabela % não existe aqui, pulei', t;
      continue;
    end if;
    execute format('drop policy if exists "plataforma monta" on public.%I', t);
    execute format('create policy "plataforma monta" on public.%I for all to authenticated using ((select public.eh_plataforma())) with check ((select public.eh_plataforma()))', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
do $$ begin raise notice '288: regra "plataforma monta" nas tabelas da montagem'; end $$;
