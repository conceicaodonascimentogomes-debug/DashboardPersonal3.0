# Monera Financy — evolução gradual da conciliação

## Compatibilidade
- A fonte atual continua sendo `public.user_data.data` (JSON em texto).
- As tabelas relacionais novas guardam apenas metadados e referências por `user_id + transaction_id`.
- Não importar automaticamente os 105 lançamentos atuais: eles não possuem `account_id` e o ID textual curto não é evidência suficiente para associar contas.
- Nenhuma transação legada é alterada até o usuário associar uma conta ou confirmar uma revisão.

## Modelo
- `financial_accounts`: contas do usuário e confirmação explícita de titularidade.
- `financial_transaction_links`: referência ao ID do lançamento JSON, conta, origem, idempotência e estado de duplicidade.
- `financial_transfer_pairs`: associação de uma saída com uma entrada, com pontuação e evidências.
- `financial_reconciliation_audit`: eventos antes/depois para permitir desfazer sem apagar histórico.

CPF/CNPJ não é armazenado em texto puro. A primeira versão usa confirmação explícita do usuário. Uma futura validação documental deve usar hash/HMAC gerado exclusivamente no servidor, após definir gestão de segredo e consentimento.

## Regras de duplicidade
1. Escopo obrigatório: mesmo usuário, mesma conta, mesma direção e mesmo valor absoluto.
2. Identificador externo idêntico (FITID/NSU/ID do provedor), mesma conta e origem: duplicidade de alta confiança; marcar como candidata e só confirmar automaticamente após implementar transação atômica de importação.
3. Sem identificador externo: data próxima + descrição normalizada + valor/direção gera apenas revisão manual.
4. Mesmo valor e data, sem conta e sem descrição compatível, nunca basta para exclusão automática.
5. Não apagar lançamentos: marcar `confirmed_duplicate`, preservar referência original e registrar auditoria.

## Matching de transferências
Candidatos devem ser do mesmo usuário, de contas distintas, com uma saída e uma entrada liquidadas, mesmo valor em centavos e titularidade própria confirmada nas duas contas. Nunca parear duas saídas ou duas entradas.

Pontuação sugerida (0–100):
- Valor exato em centavos: 35.
- Direções opostas (saída/entrada): 20.
- Duas contas distintas e ambas confirmadas como próprias: 20.
- Janela de tempo e método de pagamento compatíveis: 15.
- Identificador externo/referência compatível ou descrição indicativa: 10.

Política:
- 95–100: elegível a confirmação automática somente quando existir referência externa forte e única, ambas as contas estiverem confirmadas como próprias e não houver outro candidato concorrente.
- 75–94: fila de revisão.
- Abaixo de 75: não sugerir par.
- Pix: janela inicial de até 6 horas para sugestão; TED/DOC: até 72 horas. São janelas de busca, não prova de titularidade.
- Conta externa não cadastrada: revisão manual; não neutralizar automaticamente.
- Estorno/chargeback, Pix agendado, parcelas repetidas e importação OFX sobreposta precisam de regras específicas antes de confirmação automática.

## Cálculos
- Resultado (receitas/despesas): transferência interna confirmada é neutra.
- Saldo consolidado: as duas pernas confirmadas também são neutras em conjunto.
- Saldo por conta: a saída reduz a conta de origem e a entrada aumenta a conta de destino.
- Enquanto não houver conta associada, manter comportamento legado e não inferir conta.
- Não usar o saldo consolidado para bloquear pagamentos individuais enquanto o usuário não tiver saldos iniciais e contas reconciliadas.

## Reversão
- Rejeitar/desfazer um par muda seu estado para `reversed` e grava before/after no audit.
- Remover `transfer_pair_id` dos links correspondentes; restaurar a classificação original das transações no JSON somente numa operação explícita e transacional.
- Nunca apagar eventos de auditoria.

## Próxima integração na aplicação
1. Tela de contas (criar/editar/arquivar e confirmar titularidade).
2. Campo de conta em transações e importações.
3. Fila de revisão de duplicidades e pares sugeridos.
4. Adaptar o motor `flow/calc` para excluir somente duplicidades e transferências confirmadas; manter o saldo por conta por perna.
5. Implementar importação idempotente transacional e testes para concorrência, Pix agendado, estorno, parcelamento e OFX sobreposto.
