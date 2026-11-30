# Financeiro fase 2 · Bloco 1 — Caixa (desenho)

**Data:** 30/11/2026 · **Origem:** pedido do PO para seguir com a fase 2 do Financeiro, na ordem proposta pelo agente (Caixa → Comissões → Resultado e Orçamento → Relatórios → Administração). Este documento cobre só o **Caixa**.

**Fonte de verdade visual e de regra:** o protótipo `docs/prototipos/financeiro-fin05-v0.2.2.html` — `Views.caixa` (ambiente 05), `openMovimentoDrawer`, `Service.saveMovimento`/`deleteMovimento`, `Rules.extrato`/`saldoGeral`/`saldosPorConta`/`projecaoCaixa` e o trecho de `corpAlerts` sobre movimentações sem classificação. Rótulos, ordem, ajudas, mensagens e notas copiados literalmente, como na fase 1. Mapa do protótipo: `docs/superpowers/specs/2026-11-04-financeiro-mapa-prototipo-fin05.md` §1.7, §2 (movimentos) e §3.3. Spec da fase 1 (padrões a seguir): `docs/superpowers/specs/2026-11-04-modulo-financeiro-fase-1-design.md`.

## 1. Por quê

Na fase 1 o saldo de cada conta só soma recebimentos e pagamentos. Quem passa dinheiro de uma conta para outra, ou registra uma entrada/saída que ainda não sabe classificar, não tem onde lançar — e o saldo por conta deixa de bater com o banco. A tela Caixa é onde a equipe confere a disponibilidade real: saldo por conta, extrato único, projeção para os próximos 30/60/90 dias.

## 2. Objetivos

1. Tela **Caixa** no módulo Financeiro (rota no mesmo padrão das telas da fase 1), item do menu "Ambientes" **depois de Pagar** (no protótipo vem depois de Comissões, que ainda não existe; quando Comissões entrar, fica entre Pagar e Caixa).
2. **Movimentações**: transferência entre contas e entrada/saída avulsa, com criar, editar e excluir (excluir só administrador).
3. O **extrato unificado** e os **saldos por conta** passam a incluir as movimentações, em todo o módulo (Caixa, contas de Receber/Pagar, Visão Executiva), exatamente como no protótipo.
4. **Projeção 30/60/90 dias**, gráfico de evolução do saldo, filtros, busca e CSV do extrato.
5. Contas criadas e editadas também a partir do Caixa ("Nova conta", "Editar" no cartão).
6. O alerta corporativo **"Movimentação de caixa sem classificação econômica"** passa a existir (hoje `corpAlerts` não o emite).

## 3. Não-objetivos

- Fechamento mensal e o aviso de competência fechada (`avisoCompetencia`) — bloco Resultado e Orçamento.
- Comissões, orçamento, relatórios, administração.
- Conciliação bancária, importação de OFX/extrato, integração com banco.
- Classificar uma movimentação avulsa como receita/despesa (o protótipo só marca "A identificar" × "Classificada"; não converte em lançamento).

**Anti-objetivos:** transferência alterar resultado econômico; faturar ou incorrer despesa alterar caixa; qualquer número da Visão Executiva mudar além do que a entrada das movimentações explica.

## 4. Decisões

**Do PO (30/11):** abordagem A — modelar as movimentações como no protótipo (coleção nova, exige `payload:push:schema`), em vez de uma tela só de leitura.

**Do agente (calls que o PO pode corrigir):**

1. **Permissão nova `fin.caixa`** ("Caixa"), anexada **no fim** de `IDS_TELAS_GRAVADOS` (ordem do enum `enum_users_telas`) e de `TELAS`. O extrato mistura recebimentos e pagamentos, então quem tem só Receber ou só Pagar não vê a tela.
2. **Leitura (fonte única `lib/financeiro/telasDeLeitura.ts`), no mínimo necessário:** `fin.caixa` lê **`fin-faturamentos` e `fin-pagamentos`** (o extrato e a projeção só usam essas duas), mas **não** `fin-receitas` nem `fin-custos` (valores contratados, orçados e realizados de cada evento, que o Caixa não mostra). Isso separa o mapa atual em quatro listas (receitas, faturamentos, custos, pagamentos) em vez de reaproveitar `TELAS_RECEBER`/`TELAS_PAGAR`; `recortarLivroPorTela`, a guarda do histórico e os testes de acesso acompanham. A coleção nova `fin-movimentos` é lida por `fin.visao-executiva` e `fin.caixa`. `fin-eventos`/`fin-contas` já são de qualquer `fin.*`. Conferir no plano que `faturamentoFin`/`pagamentoFin` e `projecaoCaixa` não dependem de receita/custo carregados; se dependerem, o servidor calcula a projeção sobre o livro inteiro e entrega só os números (como R11).
3. **Escrita:** criar/editar movimentação exige `fin.caixa`; excluir, administrador (`obterAdministradorAutenticado`, como o resto). Criar/editar conta passa a aceitar `fin.caixa` além de `fin.receber`/`fin.pagar` (`TELAS_CONTA`).
4. **REST:** `create`/`update` de `fin-movimentos` fechados (`() => false`); `delete` administrador; `read` pelo mapa acima — igual às seis coleções da fase 1 (R16).
5. **Transferência não deixa a origem negativa**, como o protótipo (o flag `permitirNegativo` existe no `saveMovimento` mas o drawer nunca o envia — não portar o flag). O saldo da origem é **relido dentro da transação** antes de gravar, como o saldo a faturar na fase 1. Na edição, o saldo considerado exclui o próprio movimento que está sendo editado.
6. **Conta usada por movimentação não se exclui**: `bloquearContaEmUso` (e a action) passam a contar `fin-movimentos` (origem ou destino).
7. **Auditoria**: `fin-movimentos` usa `hooksAuditoriaFin` (grava em `audit-log` na mesma transação).
8. **Saldo por conta continua calculado no servidor sobre o livro inteiro** (R11) — agora com movimentações. Quem não lê movimentações recebe o saldo certo sem receber a lista.
9. **Escopo (filtros da Visão Executiva):** com escopo ativo, o extrato **não** inclui movimentações (protótipo: `if (!o.escopoAtivo)`); sem escopo, inclui. Manter literal.
10. **Data das movimentações** como texto `AAAA-MM-DD`, valor em centavos inteiros (avulso com sinal: + entrada, − saída; transferência sempre positiva), como o resto do livro.
11. **Quem recebe a tela nova:** ninguém automaticamente — hoje há um único usuário, administrador, e `users_telas` está vazia (conferido em 13/11), então não há migração de permissões; o administrador concede `fin.caixa` à mão a quem precisar.
12. **Saldo da transferência:** validado pelo saldo **atual** da conta de origem (literal do protótipo), não pelo saldo na data da movimentação.
13. **Gráfico** "Evolução do saldo consolidado": Chart.js já aprovado; mesmo componente `Grafico` da fase 1.

## 5. Modelo de dados

Coleção nova **`fin-movimentos`** (`typescript.interface: "FinMovimento"`), campos do protótipo (`movimentos`, mapa §2):

| Campo | Tipo | Regra |
|---|---|---|
| `data` | texto `AAAA-MM-DD` | obrigatório |
| `tipo` | lista `Transferência` \| `Ajuste/avulso` | obrigatório |
| `conta` | relação `fin-contas` | obrigatório (origem) |
| `contaDestino` | relação `fin-contas` | só transferência; diferente da origem |
| `valor` | centavos com sinal | transferência > 0; avulso ≠ 0 |
| `descricao` | texto | obrigatório |
| `classificado` | checkbox, default `true` | só avulso |
| `centroCusto` | lista dos centros | opcional, só avulso |
| `categoria` | texto | opcional, só avulso |
| `observacao` | texto longo | opcional |

**`NOT NULL` no banco só em `data`, `tipo`, `descricao` e nos timestamps** — o resto valida na action, como na fase 1 (lição da v3.1: `required: true` vira `NOT NULL`). Gravar `contaDestino` vazio quando o tipo não é transferência (o protótipo zera `contaDestinoId`).

`@ntc/lib` ganha `MovimentoFin` em `tipos.ts`, `movimentos` em `LivroFinanceiro`, e a leitura do livro (`lerLivroFinanceiro`) passa a carregar a coleção.

## 6. Regras (portar para `@ntc/lib`, mesmos nomes do protótipo)

- `extrato(livro, recorte?)`: acrescentar as movimentações, **depois** de recebimentos e pagamentos, só quando não há recorte de escopo. Transferência vira **duas linhas** (`<id>-S` saída na origem, `<id>-E` entrada no destino, `transferencia: true`, descrições "… · saída"/"… · entrada"); avulso vira uma linha "Entrada avulsa"/"Saída avulsa" com `classificado`. `origem` ganha `"movimento"`. Ordenação estável por data.
- `saldoGeral`, `saldosPorConta`, `resumoSaldosPorConta`: sem mudança de fórmula; passam a refletir as movimentações por usarem `extrato`.
- **`projecaoCaixa(livro, dias, hoje)`** (nova): saldo atual + exigível **a vencer** em [hoje, hoje+dias] − saldo de títulos **a vencer** no mesmo intervalo; vencidos à parte (`entraVencido`, `saiVencido`); devolve `{ dias, limite, entra, sai, entraVencido, saiVencido, atual, projetado }`. `hoje` é parâmetro (regra da fase 1: nenhuma função pura chama `new Date()`).
- **`validarMovimento`** em `validacao.ts`, com as mensagens literais de `saveMovimento` (data, tipo, conta de origem, conta inexistente, descrição; transferência: valor positivo, destino obrigatório, destino ≠ origem, destino inexistente, saldo negativo; avulso: valor ≠ 0, destino só em transferência).
- `corpAlerts`: acrescentar "Movimentação de caixa sem classificação econômica" (severidade Atenção, `n lançamento(s) a identificar`, valor = soma dos módulos), com `destino: "caixa"`.
- Cálculos da tela (saldo inicial do recorte, entradas/saídas sem transferências, efeito líquido das transferências, série mensal do saldo acumulado, filtros conta/período/tipo/busca): portar de `Views.caixa` como funções puras testáveis (no padrão de `dadosReceber.ts`/`dadosPagar.ts`).

**Teste de paridade:** estender a fixture gerada do protótipo (`scripts/financeiro/gerar-paridade-fin05.mjs` → `__fixtures__/paridade-fin05.json`) com as movimentações do seed, o extrato completo, `saldosPorConta` e `projecaoCaixa(30|60|90)`; o teste de paridade compara. Teste de livro vazio sem `NaN`.

## 7. Tela

Seguir `Views.caixa` na ordem:

1. Cabeçalho: eyebrow "Ambiente 05 · Disponibilidade financeira", título "Caixa", subtítulo literal; botões "Nova conta" (secundário) e "Transferência / avulso" (primário).
2. "Contas financeiras": um cartão por conta (saldo, saldo inicial, entradas, saídas, tipo · banco, "Editar") + cartão "Saldo consolidado". Conta inativa esmaecida.
3. "Projeção de disponibilidade": saldo atual + três células 30/60/90 com as ajudas literais; projeção negativa em vermelho.
4. Gráfico "Evolução do saldo consolidado".
5. Aviso dourado das movimentações sem classificação, quando houver.
6. Barra de filtros (conta, período, tipo de movimentação) + busca.
7. "Extrato unificado": quadro-resumo (saldo inicial do recorte, entradas, saídas, transferências internas, movimentação líquida, saldo final) e tabela (data, movimentação com tipo · ref e "a identificar", conta, origem — link do evento, selo "Interna" ou "Corporativo" —, entrada, saída, saldo acumulado/acumulado parcial, editar só para movimentações); "Exportar CSV" (com a neutralização de fórmula da fase 1).
8. Nota final dourada literal sobre transferência/faturar/incorrer.

**Gaveta "Nova movimentação"/"Editar movimentação"**: campos e notas de `openMovimentoDrawer` (tipo em chips; data; valor com `CampoDinheiro`, aceitando negativo no avulso; conta de origem; destino só em transferência; descrição; classificação em chips, centro de custo e categoria só no avulso; observação); histórico ao editar; botão Excluir só para administrador (o protótipo tem `deleteMovimento`; a gaveta mostra o botão como as demais da fase 1).

**Gaveta de conta**: reusar `receber/GavetaConta.tsx` (mover para `ui/` ou para um lugar compartilhado, se ajudar).

## 8. Efeitos fora da tela Caixa (esperados)

- Saldos por conta em Receber e Pagar e o cartão de caixa/saldo da Visão Executiva passam a somar as movimentações.
- A Visão Executiva ganha o alerta de movimentação sem classificação, com link para o Caixa.
- Nenhum número de resultado econômico, receita ou custo muda.

## 9. Restrições

- Mesmo banco em dev e produção: **ordem obrigatória** — merge na `main` → `payload:push:schema` pelo PO com o dev parado (diff esperado: tabela `fin_movimentos` + índices/FKs de `conta`/`conta_destino`, uma coluna `fin_movimentos_id` em `payload_locked_documents_rels`, o valor `fin.caixa` no fim de `enum_users_telas`, mais o drift recorrente; **qualquer `DROP` ou `DISABLE ROW LEVEL SECURITY` é `N`**) → conferir RLS na tabela nova (`BEGIN READ ONLY`) → só então `git push` da `main` (o código novo lê a tabela; deploy antes do push quebra `/financeiro`).
- Antes do push, `git worktree list` e conferir que nenhuma outra branch viva pushou schema (regra da v1.9). Há outra sessão do Claude trabalhando nesta mesma pasta — trabalhar numa branch/worktree própria.
- CSS escopado em `.fin05`; nenhuma dependência nova.
- Nada de dev server contra o banco nem gravação de registros pelos agentes.

## 10. Deixado ao construtor

Nome da rota/arquivos dentro de `app/(painel)/financeiro/caixa/`, divisão em componentes, onde mora a gaveta de conta compartilhada, como estender a fixture, e os ícones (os da fase 1).
