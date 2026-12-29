-- 449: o bloqueio de acesso vale também para a dona cuja conta é da Plataforma.
--
-- Na 447 o gatilho deixava passar qualquer conta da Plataforma. Quem é dona (ou da equipe) de um salão e também tem
-- conta na Plataforma continuava alterando tudo no próprio salão bloqueado. Agora a regra é uma só: se a conta é da
-- equipe daquele salão, a alteração é recusada. A equipe da MIMO dando suporte (que não é dona nem funcionária do
-- salão) continua passando, e o que roda sozinho também.
--
-- Do lado da tela (5.137.0), o bloqueio deixou de ser "ver sem alterar": é uma tela que não sai da frente, só com
-- pagar a mensalidade ou sair da conta.

CREATE OR REPLACE FUNCTION public.barrar_salao_travado()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  por text := coalesce(tg_argv[0], 'salon_id'); j jsonb; sal uuid;
  cadastro text[] := array['name', 'slug', 'phone', 'city', 'address', 'logo_url', 'brand_color', 'descricao', 'fotos', 'instagram', 'whatsapp', 'pagamento_modo',
    'sinal_pct', 'estorno_horas', 'estorno_desconta_taxa', 'politica_cancelamento', 'cep', 'lat', 'lng', 'aceite_modo', 'minutos_para_aceitar', 'ao_expirar',
    'cota_padrao_pct', 'base_padrao', 'email', 'uf', 'bairro', 'antecedencia_min_minutos', 'permite_remarcar', 'sinal_modo', 'sinal_fixo_cents', 'subdominio',
    'ramo', 'dona_atende', 'aberto_no_guia', 'cliente_nova', 'limite_futuros', 'limite_faltas', 'casa_avisa_profissional', 'assistente_ignora_equipe',
    'so_salao_marca', 'politica_agendamento', 'redes', 'contatos', 'categorias_escolhidas', 'nome_fantasia', 'tipo', 'active'];
begin
  -- o que roda sozinho (lembretes, webhooks, o SQL Editor) passa. Quem é da equipe do salão é barrada logo abaixo, mesmo
  -- que a conta dela também seja da Plataforma; a Plataforma que não é do salão (o suporte) passa, por não ser da equipe.
  if auth.uid() is null then return coalesce(new, old); end if;
  j := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  if por = 'salons' then sal := (j ->> 'id')::uuid;
  elsif por = 'professional_id' then select p.salon_id into sal from public.professionals p where p.id = (j ->> 'professional_id')::uuid;
  elsif por = 'appointment_id' then select coalesce(a.salon_id, p.salon_id) into sal from public.appointments a left join public.professionals p on p.id = a.professional_id where a.id = (j ->> 'appointment_id')::uuid;
  elsif por = 'service_id' then select s.salon_id into sal from public.services s where s.id = (j ->> 'service_id')::uuid;
  else sal := (j ->> 'salon_id')::uuid;
       if sal is null and j ? 'professional_id' then select p.salon_id into sal from public.professionals p where p.id = (j ->> 'professional_id')::uuid; end if;
  end if;
  if sal is null or not public.salao_travado(sal) or not public.eh_equipe_do_salao(sal) then return coalesce(new, old); end if;
  -- na tabela dos salões, só o cadastro e as regras ficam travados (a assinatura e os aceites mexem em outras colunas)
  if por = 'salons' and tg_op = 'UPDATE' and not exists (select 1 from unnest(cadastro) c where to_jsonb(new) -> c is distinct from to_jsonb(old) -> c) then return new; end if;
  raise exception 'MIMO_TRAVADO: o acesso deste salão está bloqueado. Dá para ver tudo, mas não para alterar. Regularize a mensalidade para voltar a usar.' using errcode = 'P0001';
end;
$function$;
