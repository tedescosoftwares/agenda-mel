-- 388: o site não oferece mais o plano grátis de autônoma.
--
-- Desde a 3.78 todo cadastro novo é salão (o plano gratuito de autônoma está desligado), mas o site continuava
-- prometendo "Autônoma grátis" na home, em /planos, nas páginas por profissão, na comparação com o Trinks e em quatro
-- artigos do blog. Os textos das páginas saem do código (5.79.0); aqui vai o que mora no banco e passa por cima do código:
--   · seo_pages: título e descrição (e as cópias og_*) das páginas que falavam do plano;
--   · blog_posts: os trechos dos quatro artigos.
-- Cada troca só acontece se o texto no banco ainda for exatamente o antigo: o que foi editado na Plataforma fica como está.
-- "Autônoma vinculada" (um tipo de vínculo da profissional com o salão) não é plano e continua.
-- Pode rodar de novo: na segunda vez não encontra mais o texto antigo.

do $$
declare
  r record;
  n int := 0;
  k int;
begin
  for r in
    select * from (values
  ($m$/$m$, 'meta_description', $m$Organize agenda, clientes, equipe, WhatsApp, retorno e pagamentos com a MIMO. Sistema para salão de beleza e profissional autônoma. Plano grátis para autônomas.$m$, $m$Organize agenda, clientes, equipe, WhatsApp, retorno e pagamentos com a MIMO. Sistema para salão de beleza, estúdio e clínica de estética. 7 dias grátis, sem cartão.$m$),
  ($m$/$m$, 'og_description', $m$Organize agenda, clientes, equipe, WhatsApp, retorno e pagamentos com a MIMO. Sistema para salão de beleza e profissional autônoma. Plano grátis para autônomas.$m$, $m$Organize agenda, clientes, equipe, WhatsApp, retorno e pagamentos com a MIMO. Sistema para salão de beleza, estúdio e clínica de estética. 7 dias grátis, sem cartão.$m$),
  ($m$/agenda-para-cabeleireira$m$, 'meta_description', $m$Agenda online para cabeleireira: corte, escova, coloração e progressiva com duração real, combinações de serviços, retorno de clientes e agenda por profissional. Grátis para autônoma.$m$, $m$Agenda online para cabeleireira: corte, escova, coloração e progressiva com duração real, combinações de serviços, retorno de clientes e agenda por profissional. 7 dias grátis, sem cartão.$m$),
  ($m$/agenda-para-cabeleireira$m$, 'og_description', $m$Agenda online para cabeleireira: corte, escova, coloração e progressiva com duração real, combinações de serviços, retorno de clientes e agenda por profissional. Grátis para autônoma.$m$, $m$Agenda online para cabeleireira: corte, escova, coloração e progressiva com duração real, combinações de serviços, retorno de clientes e agenda por profissional. 7 dias grátis, sem cartão.$m$),
  ($m$/agenda-para-designer-de-sobrancelhas$m$, 'meta_description', $m$Agenda online para designer de sobrancelhas: design, henna e brow lamination com tempos próprios, retorno de clientes a cada ciclo, encaixes e link próprio para marcar. Grátis.$m$, $m$Agenda online para designer de sobrancelhas: design, henna e brow lamination com tempos próprios, retorno de clientes a cada ciclo, encaixes e link próprio para marcar. 7 dias grátis.$m$),
  ($m$/agenda-para-designer-de-sobrancelhas$m$, 'og_description', $m$Agenda online para designer de sobrancelhas: design, henna e brow lamination com tempos próprios, retorno de clientes a cada ciclo, encaixes e link próprio para marcar. Grátis.$m$, $m$Agenda online para designer de sobrancelhas: design, henna e brow lamination com tempos próprios, retorno de clientes a cada ciclo, encaixes e link próprio para marcar. 7 dias grátis.$m$),
  ($m$/agenda-para-esteticista$m$, 'meta_description', $m$Agenda online para esteticista: sessões longas com duração real, retorno por protocolo, sinal por Pix para horários longos, histórico de cada cliente e link próprio para marcar. Grátis.$m$, $m$Agenda online para esteticista: sessões longas com duração real, retorno por protocolo, sinal por Pix para horários longos, histórico de cada cliente e link próprio para marcar. 7 dias grátis.$m$),
  ($m$/agenda-para-esteticista$m$, 'og_description', $m$Agenda online para esteticista: sessões longas com duração real, retorno por protocolo, sinal por Pix para horários longos, histórico de cada cliente e link próprio para marcar. Grátis.$m$, $m$Agenda online para esteticista: sessões longas com duração real, retorno por protocolo, sinal por Pix para horários longos, histórico de cada cliente e link próprio para marcar. 7 dias grátis.$m$),
  ($m$/agenda-para-lash-designer$m$, 'meta_description', $m$Agenda online para lash designer: aplicação e manutenção de cílios com tempo real, retorno automático no ciclo certo, sinal por Pix para segurar o horário e link próprio. Grátis.$m$, $m$Agenda online para lash designer: aplicação e manutenção de cílios com tempo real, retorno automático no ciclo certo, sinal por Pix para segurar o horário e link próprio. 7 dias grátis.$m$),
  ($m$/agenda-para-lash-designer$m$, 'og_description', $m$Agenda online para lash designer: aplicação e manutenção de cílios com tempo real, retorno automático no ciclo certo, sinal por Pix para segurar o horário e link próprio. Grátis.$m$, $m$Agenda online para lash designer: aplicação e manutenção de cílios com tempo real, retorno automático no ciclo certo, sinal por Pix para segurar o horário e link próprio. 7 dias grátis.$m$),
  ($m$/agenda-para-manicure$m$, 'seo_title', $m$Agenda para Manicure: online, grátis, manutenção em dia | MIMO$m$, $m$Agenda para Manicure: online, com a manutenção em dia | MIMO$m$),
  ($m$/agenda-para-manicure$m$, 'meta_description', $m$Agenda para manicure com aviso de manutenção vencida, encaixe de serviço curto, remarcação pelo app, sinal por Pix e link para a cliente marcar sozinha. Grátis.$m$, $m$Agenda para manicure com aviso de manutenção vencida, encaixe de serviço curto, remarcação pelo app, sinal por Pix e link para a cliente marcar sozinha. 7 dias grátis.$m$),
  ($m$/agenda-para-manicure$m$, 'og_title', $m$Agenda para Manicure: online, grátis, manutenção em dia | MIMO$m$, $m$Agenda para Manicure: online, com a manutenção em dia | MIMO$m$),
  ($m$/agenda-para-manicure$m$, 'og_description', $m$Agenda para manicure com aviso de manutenção vencida, encaixe de serviço curto, remarcação pelo app, sinal por Pix e link para a cliente marcar sozinha. Grátis.$m$, $m$Agenda para manicure com aviso de manutenção vencida, encaixe de serviço curto, remarcação pelo app, sinal por Pix e link para a cliente marcar sozinha. 7 dias grátis.$m$),
  ($m$/alternativa-ao-trinks$m$, 'meta_description', $m$Alternativa ao Trinks: preço público (grátis para autônoma, R$ 49,90 o salão), sem marketplace, WhatsApp no seu número e sinal por Pix. Com o lado de lá incluído.$m$, $m$Alternativa ao Trinks: preço público (R$ 49,90 por mês), sem marketplace, WhatsApp no seu número e sinal por Pix. Com o lado de lá incluído.$m$),
  ($m$/alternativa-ao-trinks$m$, 'og_description', $m$Alternativa ao Trinks: preço público (grátis para autônoma, R$ 49,90 o salão), sem marketplace, WhatsApp no seu número e sinal por Pix. Com o lado de lá incluído.$m$, $m$Alternativa ao Trinks: preço público (R$ 49,90 por mês), sem marketplace, WhatsApp no seu número e sinal por Pix. Com o lado de lá incluído.$m$),
  ($m$/app-para-profissional-de-beleza$m$, 'seo_title', $m$App para Profissional de Beleza Autônoma (Grátis) | MIMO$m$, $m$App para Profissional de Beleza: agenda no celular | MIMO$m$),
  ($m$/app-para-profissional-de-beleza$m$, 'meta_description', $m$App grátis para profissional de beleza autônoma: agenda online, serviços e preços, clientes com histórico, QR e link próprios e retorno de clientes. Sem mensalidade.$m$, $m$App para profissional de beleza: agenda online, serviços e preços, clientes com histórico, QR e link próprios e retorno de clientes. 7 dias grátis, sem cartão.$m$),
  ($m$/app-para-profissional-de-beleza$m$, 'og_title', $m$App para Profissional de Beleza Autônoma (Grátis) | MIMO$m$, $m$App para Profissional de Beleza: agenda no celular | MIMO$m$),
  ($m$/app-para-profissional-de-beleza$m$, 'og_description', $m$App grátis para profissional de beleza autônoma: agenda online, serviços e preços, clientes com histórico, QR e link próprios e retorno de clientes. Sem mensalidade.$m$, $m$App para profissional de beleza: agenda online, serviços e preços, clientes com histórico, QR e link próprios e retorno de clientes. 7 dias grátis, sem cartão.$m$),
  ($m$/contato$m$, 'meta_description', $m$Fale com a equipe da MIMO: dúvidas sobre o sistema para salão, a conta de autônoma ou parcerias.$m$, $m$Fale com a equipe da MIMO: dúvidas sobre o sistema para salão, os planos ou parcerias.$m$),
  ($m$/contato$m$, 'og_description', $m$Fale com a equipe da MIMO: dúvidas sobre o sistema para salão, a conta de autônoma ou parcerias.$m$, $m$Fale com a equipe da MIMO: dúvidas sobre o sistema para salão, os planos ou parcerias.$m$),
  ($m$/planos$m$, 'meta_description', $m$Autônoma grátis. Salão por R$ 49,90/mês mais R$ 9,90 por profissional ativa na agenda. Sem orçamento, sem surpresa.$m$, $m$MIMO Pro por R$ 49,90/mês até 3 profissionais, mais R$ 9,90 por profissional até 10. MIMO Pro+ por R$ 149,90/mês para 11 ou mais. 7 dias grátis, sem cartão.$m$),
  ($m$/planos$m$, 'og_description', $m$Autônoma grátis. Salão por R$ 49,90/mês mais R$ 9,90 por profissional ativa na agenda. Sem orçamento, sem surpresa.$m$, $m$MIMO Pro por R$ 49,90/mês até 3 profissionais, mais R$ 9,90 por profissional até 10. MIMO Pro+ por R$ 149,90/mês para 11 ou mais. 7 dias grátis, sem cartão.$m$),
  ($m$/termos/profissional$m$, 'meta_description', $m$Termos de uso da MIMO para autônomas e profissionais de salão.$m$, $m$Termos de uso da MIMO para profissionais de beleza.$m$),
  ($m$/termos/profissional$m$, 'og_description', $m$Termos de uso da MIMO para autônomas e profissionais de salão.$m$, $m$Termos de uso da MIMO para profissionais de beleza.$m$)
    ) as t(rota, coluna, antes, depois)
  loop
    execute format('update public.seo_pages set %I = $1 where route = $2 and %I = $3', r.coluna, r.coluna) using r.depois, r.rota, r.antes;
    get diagnostics k = row_count;
    n := n + k;
  end loop;
  raise notice '388: % textos de seo_pages trocados', n;
end $$;

do $$
declare
  r record;
  n int := 0;
  k int;
begin
  for r in
    select * from (values
  ($m$a lash designer ou a cabeleireira autônoma, com um agravante$m$, $m$a lash designer ou a cabeleireira que atende sozinha, com um agravante$m$),
  ($m$lista de espera pelo seu link estão na conta gratuita de autônoma da MIMO; a [agenda$m$, $m$lista de espera pelo seu link já vêm no MIMO Pro; a [agenda$m$),
  ($m$tanto no plano de salão quanto na conta gratuita de autônoma.$m$, $m$no MIMO Pro e no MIMO Pro+.$m$),
  ($m$Na MIMO, a conta de autônoma é gratuita e o plano de salão, o MIMO Pro, custa R$ 49,90 por mês com três agendas.$m$, $m$Na MIMO, o MIMO Pro custa R$ 49,90 por mês com três agendas, e os primeiros 7 dias são grátis.$m$),
  ($m$Serve, e nesse caso costuma ser grátis. A conta de autônoma da MIMO tem agenda, link próprio, clientes e retorno sem mensalidade.$m$, $m$Serve. Com uma agenda só você já tem link próprio, clientes com histórico e retorno. Na MIMO isso é o MIMO Pro, R$ 49,90 por mês com até três agendas.$m$),
  ($m$quanto a MIMO cobra para autônoma e para salão, com exemplos.$m$, $m$quanto a MIMO cobra, com exemplos.$m$),
  ($m$- **Autônoma: R$ 0.** Para quem atende sozinha. Agenda, serviços, clientes, retorno, lista de espera, link próprio com QR.
$m$, ''),
  ($m$Existe, com limites. Na MIMO a conta de autônoma é gratuita de verdade para quem atende sozinha; o plano pago começa quando há equipe. Em outros sistemas, o grátis costuma ser um período de teste ou um plano com poucos cadastros.$m$, $m$Existe, com limites: o grátis costuma ser um período de teste ou um plano com poucos cadastros. Na MIMO são 7 dias de teste sem cartão; depois, o MIMO Pro custa R$ 49,90 por mês.$m$)
    ) as t(antes, depois)
  loop
    update public.blog_posts set content = replace(content, r.antes, r.depois) where position(r.antes in content) > 0;
    get diagnostics k = row_count; n := n + k;
    update public.blog_posts set excerpt = replace(excerpt, r.antes, r.depois) where position(r.antes in excerpt) > 0;
    get diagnostics k = row_count; n := n + k;
    update public.blog_posts set meta_description = replace(meta_description, r.antes, r.depois) where position(r.antes in meta_description) > 0;
    get diagnostics k = row_count; n := n + k;
    update public.blog_posts set og_description = replace(og_description, r.antes, r.depois) where position(r.antes in og_description) > 0;
    get diagnostics k = row_count; n := n + k;
    update public.blog_posts set faq = replace(faq::text, r.antes, r.depois)::jsonb where faq is not null and position(r.antes in faq::text) > 0;
    get diagnostics k = row_count; n := n + k;
  end loop;
  raise notice '388: % trechos de blog_posts trocados', n;
end $$;
