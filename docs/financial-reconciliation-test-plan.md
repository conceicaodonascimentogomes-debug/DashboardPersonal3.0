# Testes da conciliação gradual

| Caso | Resultado esperado |
|---|---|
| Mesmo FITID, conta, direção e valor reimportados | Idempotência impede segunda gravação; auditoria preserva evento |
| Mesmo valor/data, descrição diferente | Não auto-duplicar; revisão ou nenhum alerta |
| Duas despesas iguais em contas diferentes | Não marcar duplicidade |
| Saída + entrada de mesmo valor em contas próprias confirmadas | Candidato a transferência |
| Saída + entrada sem titularidade confirmada | Revisão; não neutralizar |
| Duas saídas de mesmo valor | Não formar par |
| Pix agendado ainda pendente | Não confirmar transferência liquidada |
| Estorno/chargeback | Preservar evento original; revisão, sem neutralização automática |
| Duas parcelas de mesmo valor | Não marcar duplicidade apenas pelo valor |
| OFX sobreposto com FITID repetido | Idempotência por conta/origem/FITID |
| Dois imports concorrentes do mesmo FITID | Índice único aceita apenas uma chave |
| Usuário A tenta ler/alterar dados do usuário B | RLS bloqueia |
| Desfazer associação | Novo evento auditável; lançamentos originais restaurados |
| JSON legado sem metadados | Continua carregando e salvando sem migração forçada |

Observação: esta etapa cria estrutura e política; os testes de integração devem ser executados no Sandbox antes de aplicar a migration no banco de produção.
