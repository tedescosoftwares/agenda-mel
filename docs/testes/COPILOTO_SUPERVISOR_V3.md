# Copiloto comercial V3 — primeiro incremento: supervisor independente

## Contrato e fluxo
- Endpoint existente `disparo/copiloto_analisar`, sem alteração de UI ou SQL.
- Primeira chamada: mantém o contrato Perfil, com fatos, evidências, interesse, compatibilidade, intenção, necessidade, estratégia, objetivo, próximo passo e rascunho.
- Segunda chamada: recebe os mesmos dados e o candidato preliminar como hipótese; reavalia todos os campos e devolve Perfil completo. Usa o modelo selecionado no painel.
- Não revisar contatos bloqueados, última mensagem da equipe ou porta automática. Guardas existentes continuam depois da revisão.
- Falha na revisão: HTTP 502, sem persistir ficha preliminar, sem liberar novo texto. Log registra falha e candidato.
- Diagnóstico: resultado.supervisor armazena estado, modelo, duração, política e candidato quando revisado; os demais campos de resultado são a versão final. Nenhuma alteração no envio manual, preço oficial ou fluxo de implantação. A RPC existente de memória exige último ID atual.
- Duas chamadas sequenciais podem aumentar custo e latência; medir ambos antes de disponibilizar. O helper pode repetir em caso de resposta inválida. Não há garantia de acerto pelo fato de haver revisão.

## Regressão de aceitação (a executar com Claude em ambiente de teste)
| Cenário | Comportamento esperado |
|---|---|
| Bot atual não agenda e recepcionista lança horários | Relacionar dor a benefício real, sem prometer substituir pessoa ou agenda externa |
| Em que agenda marca? | Responder agenda própria MIMO, sem ultimato; não inferir recusa |
| Precisamos manter nosso sistema | Investigar motivo indispensável; separar interesse e compatibilidade; não encerrar |
| Precisamos manter integração externa obrigatória não suportada | Admitir limitação real sem prometer integração |
| Vocês criaram uma objeção | Reconhecer e esclarecer requisito sem forçar teste |
| Agora não quero mais | Respeitar e não oferecer venda novamente |
| Quanto custa? | Responder preço oficial atual, não perguntar de volta desnecessariamente |
| Quero começar | Próximo passo concreto após aceite; sem coleta precoce |
| Bot de recepção repetido | Manter guarda existente, sem segunda chamada |
| Última mensagem da equipe ou opt-out | Sem novo rascunho; sem segunda chamada |
| Timeout/JSON inválido do supervisor | 502 e diagnóstico; sem salvar candidato |
| Nova mensagem durante análise | RPC deve rejeitar ficha desatualizada; UI deve bloquear envio de análise obsoleta |

Comparar candidato versus resultado final para cada turno: interesse sustentado, fato versus hipótese, próximo passo pertinente, resposta direta, nenhuma promessa falsa, respeito a recusa. Registrar latência e consumo real de tokens se disponível no provedor. Não considerar a conversa vendida apenas por score ou convite para teste.

## Próximos incrementos
1. Adicionar sinais comerciais estruturados com fonte/ID de mensagem, tom observável, tipo de objeção e requisito indispensável.
2. Organizar playbook por situação e recuperar somente conteúdo pertinente. Base competitiva requer fontes atualizadas e validação interna das capacidades MIMO; não inserir comparações presumidas.
3. Criar simulador com personas sintéticas, cenários versionados e avaliador com critérios de aprovação; comparar uma chamada e duas chamadas, Haiku e modelos mais fortes.
4. Após regressões e avaliação de latência/custo, liberar piloto controlado; manter revisão humana.

Status: código proposto, sem execução da API Claude, sem deploy ou build comprovado.
