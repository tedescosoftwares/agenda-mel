-- 424: o texto da novidade vai de 600 para 1.200 letras
--
-- 600 letras não davam para explicar uma entrega maior (o Pix pelo app, por exemplo). A janela do salão já rola
-- quando o texto é comprido. O destino "Pix pelo app" (/admin/sinal) já passava na regra do botão; só entrou na lista da tela.

alter table public.novidades drop constraint if exists novidades_texto_check;
alter table public.novidades add constraint novidades_texto_check check (char_length(texto) between 10 and 1200);

CREATE OR REPLACE FUNCTION public.plataforma_novidade_publicar(n jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  t text := btrim(coalesce(n->>'titulo', ''));
  x text := btrim(coalesce(n->>'texto', ''));
  ic text := coalesce(nullif(btrim(n->>'icone'), ''), 'brilho');
  pb text := coalesce(nullif(n->>'publico', ''), 'donas');
  bd text := btrim(coalesce(n->>'botao_destino', ''));
  br text := btrim(coalesce(n->>'botao_rotulo', ''));
  novo uuid;
begin
  if not public.eh_plataforma() then raise exception 'Só a equipe MIMO.' using errcode = '42501'; end if;
  if char_length(t) < 4 or char_length(t) > 70 then raise exception 'O título precisa ter de 4 a 70 letras.'; end if;
  if char_length(x) < 10 or char_length(x) > 1200 then raise exception 'O texto precisa ter de 10 a 1.200 letras.'; end if;
  if pb not in ('donas', 'salao') then raise exception 'Público desconhecido.'; end if;
  if bd <> '' and bd !~ '^/admin/[a-z-]+$' then raise exception 'O botão só pode levar a uma tela do painel.'; end if;
  if bd <> '' and br = '' then raise exception 'Escreva o texto do botão.'; end if;
  if bd = '' then br := ''; end if;
  if char_length(br) > 28 then raise exception 'O texto do botão passa de 28 letras.'; end if;
  insert into public.novidades (titulo, texto, icone, publico, botao_rotulo, botao_destino, autor)
  values (t, x, left(ic, 20), pb, br, bd, auth.uid()) returning id into novo;
  return jsonb_build_object('id', novo,
    'alcance', (select count(*) from public.novidades_gente() g where pb = 'salao' or g.administra));
end $function$;
