# Financeiro fase 2 · Caixa — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** tela Caixa no módulo Financeiro, com movimentações (transferência e avulso) que passam a compor extrato e saldos em todo o módulo.

**Architecture:** regras puras em `packages/lib/src/financeiro` (portadas do protótipo com os mesmos nomes, provadas por fixture de paridade); coleção nova `fin-movimentos` no Payload com auditoria e bloqueios no padrão da fase 1; escrita por Server Actions em transação; tela client em `app/(painel)/financeiro/caixa/`, alimentada pelo livro recortado por tela.

**Tech Stack:** TypeScript strict, Payload 3.90 (Postgres), Next 16 (cms), Vitest, Chart.js 4.4.0 (já aprovado), Playwright só no gerador da fixture.

**Spec:** `docs/superpowers/specs/2026-11-30-financeiro-fase-2-caixa-design.md` (leia antes; protótipo `docs/prototipos/financeiro-fin05-v0.2.2.html`: `Views.caixa`, `openMovimentoDrawer`, `Service.saveMovimento`, `Rules.extrato`/`saldosPorConta`/`projecaoCaixa`, `corpAlerts`).

## Global Constraints

- Trabalhar no worktree `/Users/joao/Documents/portal-ntc-caixa`, branch `feat/financeiro-caixa`. Nunca rodar dev server contra o banco, nunca gravar no banco, nunca `payload:push:schema` (é do PO), nunca `git push`.
- Rótulos, ajudas, notas e mensagens **literais do protótipo**.
- Dinheiro em centavos inteiros; datas `AAAA-MM-DD`; nenhuma função pura chama `new Date()` (recebe `hoje`).
- Permissão nova `fin.caixa`, rótulo "Caixa", **no fim** de `IDS_TELAS_GRAVADOS` e de `TELAS`.
- Coleção `fin-movimentos`, interface `FinMovimento`; REST `create`/`update` = `() => false`, `delete` administrador, `read` pelo mapa de `telasDeLeitura.ts`.
- `NOT NULL` só em `data`, `tipo`, `descricao` (e timestamps): os demais campos sem `required: true`.
- CSS só em `financeiro.css`, sob `.fin05`. Nenhuma dependência nova.
- Commits em português, Conventional Commits, com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Antes de qualquer `pnpm build`, confirmar que não há dev server rodando neste worktree; apagar `.next` depois.

## Review Focus

1. **Editar uma transferência** que já saiu da conta: a checagem de saldo da origem deve desconsiderar o próprio movimento (senão uma edição de descrição é recusada por "saldo negativo"). Teste na Task 2.
2. **Trocar o tipo de Transferência para Ajuste/avulso** numa edição: `contaDestino` tem de ser gravado vazio e a linha de entrada no destino sumir do extrato. Teste na Task 4.
3. **Conta usada só como destino** de transferência não pode ser excluída (no `podeExcluirConta` e no `beforeDelete`). Teste nas Tasks 2 e 3.
4. **Usuário só com Receber**: o saldo por conta que ele recebe já inclui transferências e avulsos (calculado sobre o livro inteiro), sem ele receber a lista de movimentações. Teste na Task 3.
5. **Livro vazio / conta sem movimento**: projeção, resumo do extrato e série do gráfico sem `NaN` e sem quebrar com lista vazia. Testes nas Tasks 1 e 5.

---

### Task 1: Movimentações no núcleo puro (extrato, saldos, projeção) + paridade

**Files:**
- Modify: `packages/lib/src/financeiro/tipos.ts`, `packages/lib/src/financeiro/consolidado.ts`
- Modify: `scripts/financeiro/gerar-paridade-fin05.mjs`, `packages/lib/src/financeiro/__fixtures__/paridade-fin05.json` (regenerada), `packages/lib/src/financeiro/paridade.test.ts`
- Modify: todo lugar que constrói `LivroFinanceiro` literal (tests e `recortarLivroPorTela`) — acrescentar `movimentos`
- Test: `packages/lib/src/financeiro/caixa.test.ts` (novo)

**Interfaces:**
- Produces:
  - `interface MovimentoFin { id: string; data: string; tipo: "Transferência" | "Ajuste/avulso"; contaId: string; contaDestinoId: string; valor: Centavos; descricao: string; categoria: string; centroCusto: string; classificado: boolean; observacao: string }`
  - `LivroFinanceiro.movimentos: MovimentoFin[]`
  - `LinhaExtrato` ganha `origem: "fatrec" | "pagamento" | "movimento"`, `transferencia?: true`, `classificado?: boolean`; `tipo` passa a aceitar `"Transferência" | "Entrada avulsa" | "Saída avulsa"`.
  - `extrato(livro, recorte?)`: movimentações entram **somente quando `recorte` é `undefined`** (equivale ao `!o.escopoAtivo` do protótipo — conferir que os chamadores da Visão Executiva só passam `recorte` com escopo ativo; se algum passa sempre, ajustar o chamador, não a regra).
  - `interface ProjecaoCaixa { dias: number; limite: string; entra: Centavos; sai: Centavos; entraVencido: Centavos; saiVencido: Centavos; atual: Centavos; projetado: Centavos }`
  - `projecaoCaixa(livro: LivroFinanceiro, dias: number, hoje: string): ProjecaoCaixa`

- [ ] **Step 1: Estender a fixture.** No gerador, parar de zerar `db.movimentos` (manter o corte de comissões/orçamentos/fechamentos) e acrescentar ao objeto exportado `projecaoCaixa: [30,60,90].map(d => copia(Rules.projecaoCaixa(db, d)))`. Mapear os movimentos do seed para o formato `MovimentoFin` como o gerador já faz com as outras entidades. Rodar `node scripts/financeiro/gerar-paridade-fin05.mjs` e conferir no diff do JSON que entraram movimentos e que as transferências aparecem duas vezes no extrato.
- [ ] **Step 2: Escrever os testes que falham.** Em `paridade.test.ts`: o extrato, `saldosPorConta` e `projecaoCaixa(30|60|90)` calculados pela lib batem com a fixture (data de referência a mesma do gerador, `2026-07-15`). Em `caixa.test.ts`:
  ```ts
  it("transferência vira duas linhas com efeito líquido zero", () => {
    const l = extrato(livroCom([transf("MV-1", "C1", "C2", 50000)]));
    expect(l.map((x) => [x.id, x.contaId, x.valor])).toEqual([["MV-1-S", "C1", -50000], ["MV-1-E", "C2", 50000]]);
    expect(l.every((x) => x.transferencia)).toBe(true);
  });
  it("avulso negativo é 'Saída avulsa' e carrega classificado", () => { /* tipo e classificado:false */ });
  it("com recorte, movimentações ficam de fora", () => { /* extrato(livro, { receitaIds: new Set() }) sem origem 'movimento' */ });
  it("saldosPorConta soma transferências na origem e no destino", () => { /* C1 −500, C2 +500 */ });
  it("projeção com livro vazio não tem NaN", () => {
    expect(projecaoCaixa(LIVRO_VAZIO, 30, "2026-07-15")).toEqual({ dias: 30, limite: "2026-08-14", entra: 0, sai: 0, entraVencido: 0, saiVencido: 0, atual: 0, projetado: 0 });
  });
  it("projeção: vencido fica de fora da janela e é informado à parte", () => { /* um título vencido e um a vencer dentro de 30 dias */ });
  ```
- [ ] **Step 3: Rodar e ver falhar** — `pnpm --filter @ntc/lib test -- caixa paridade` → FAIL.
- [ ] **Step 4: Implementar.** Tipos; `extrato` com o bloco de movimentações do protótipo (ver spec §6); `projecaoCaixa` portada literalmente de `Rules.projecaoCaixa`, trocando `todayISO()` por `hoje` e usando `faturamentoFin(f, hoje).exigivel`/`pagamentoFin(p, hoje).saldo`; `addDias` de `periodos.ts` se existir (senão criar ali, com teste). Atualizar o comentário de `LinhaExtrato` ("sem movimentos avulsos na Fase 1") e acrescentar `movimentos: []` onde livros são montados.
- [ ] **Step 5: Rodar** `pnpm --filter @ntc/lib test` e `pnpm typecheck` → verdes.
- [ ] **Step 6: Commit** `feat(financeiro): movimentações no extrato, nos saldos e na projeção de caixa`.

### Task 2: Validação de movimentação, conta em uso e alerta de não classificadas

**Files:**
- Modify: `packages/lib/src/financeiro/validacao.ts`, `packages/lib/src/financeiro/tipos.ts`, `packages/lib/src/financeiro/consolidado.ts` (`corpAlerts`)
- Test: `packages/lib/src/financeiro/validacao.test.ts`, `packages/lib/src/financeiro/caixa.test.ts`

**Interfaces:**
- Consumes: `MovimentoFin`, `saldosPorConta` (Task 1).
- Produces:
  - `type DadosMovimentoFin = Omit<MovimentoFin, "id">`
  - `validarMovimento(d: DadosMovimentoFin, livro: LivroFinanceiro, idAtual: string | null): ResultadoValidacao`
  - `podeExcluirConta` passa a contar movimentações com `contaId` **ou** `contaDestinoId` igual à conta (mesma mensagem, contagem somada).
  - `AlertaCorporativo.destino` ganha `"caixa"`.

- [ ] **Step 1: Testes que falham**, com as mensagens literais de `saveMovimento`, cada uma com o `campo` do protótipo: sem data → "Informe a data da movimentação." (`data`); sem tipo → "Selecione o tipo de movimentação." (`tipo`); sem origem → "Selecione a conta de origem." (`contaId`); origem inexistente → "Conta de origem inexistente." (`contaId`); descrição só espaços → "Informe a descrição." (`descricao`); transferência com valor 0 → "Informe um valor positivo para a transferência." (`valor`); sem destino → "Selecione a conta de destino." (`contaDestinoId`); destino = origem → "A conta de destino deve ser diferente da origem."; destino inexistente → "Conta de destino inexistente."; transferência maior que o saldo → "A transferência deixaria a conta de origem com saldo negativo." (`valor`); **editar a mesma transferência (idAtual = id dela) com saldo que só fecha sem ela → ok** (Review Focus 1); avulso com valor 0 → "Informe o valor (positivo para entrada, negativo para saída)."; avulso com destino → "Conta de destino só se aplica a transferências." (`contaDestinoId`). `podeExcluirConta`: conta usada só como destino de transferência → recusa com "Esta conta possui 1 movimentação(ões) vinculada(s). Inative-a em vez de excluí-la." (Review Focus 3). `corpAlerts`: dois avulsos não classificados de −10000 e +30000 → um alerta `{ severidade: "Atenção", titulo: "Movimentação de caixa sem classificação econômica", detalhe: "2 lançamento(s) a identificar", valor: 40000, destino: "caixa" }`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar.** Saldo da origem = `saldosPorConta` sobre o livro **sem** o movimento `idAtual`. Ordem das checagens igual ao protótipo. Atualizar o comentário de `corpAlerts` (não é mais "sem movimentos").
- [ ] **Step 4: Rodar** `pnpm --filter @ntc/lib test` → verde.
- [ ] **Step 5: Commit** `feat(financeiro): validação de movimentação e conta usada em transferência`.

### Task 3: Permissão `fin.caixa`, leitura mínima e coleção `fin-movimentos`

**Files:**
- Modify: `apps/cms/src/lib/cms/telas.ts` (+ `telas.test.ts`), `apps/cms/src/lib/cms/navegacao.ts` (+ teste), `apps/cms/src/lib/financeiro/telasDeLeitura.ts` (+ teste), `apps/cms/src/lib/financeiro/leitura.ts` (+ teste), `apps/cms/src/lib/financeiro/exclusao.ts` (+ teste)
- Create: `apps/cms/src/collections/financeiro/FinMovimentos.ts`
- Modify: registro das coleções no `payload.config.ts` (onde as seis `Fin*` já estão), `packages/types/src/payload-types.ts` (via `pnpm --filter @ntc/cms payload:generate`)

**Interfaces:**
- Consumes: `MovimentoFin` (Task 1), `podeExcluirConta` (Task 2).
- Produces:
  - `TelaPainel` ganha `"fin.caixa"`; `TELAS` ganha `{ id: "fin.caixa", modulo: "financeiro", rotulo: "Caixa" }` no fim; `IDS_TELAS_GRAVADOS` ganha `"fin.caixa"` no fim (teste existente da ordem atualizado).
  - `TelaFinId` ganha `"caixa"`; `NAV_FIN` ganha `{ id: "caixa", tela: "fin.caixa" }` **depois de** `pagar`.
  - `SLUGS_FIN` ganha `"fin-movimentos"`. Mapa de leitura: `fin-receitas` = [visao, eventos, receber]; `fin-faturamentos` = [visao, eventos, receber, **caixa**]; `fin-custos` = [visao, eventos, pagar]; `fin-pagamentos` = [visao, eventos, pagar, **caixa**]; `fin-movimentos` = [visao, caixa]; eventos/contas = `TELAS_FIN` (já inclui caixa). Histórico de movimentação: as telas de leitura dela (não é "corporativo" no sentido de `temCorporativo`).
  - `recortarLivroPorTela` recorta também `movimentos`.
  - `lerLivroFinanceiro` carrega `fin-movimentos` (`movimentoDoDoc`, `contaId`/`contaDestinoId` como id em texto, vazio quando nulo).
  - `bloquearContaEmUso` conta `fin-movimentos` por `conta` ou `contaDestino`.

- [ ] **Step 1: Testes que falham.** `telas.test.ts`: 19 telas, `"fin.caixa"` último em `TELAS` e em `IDS_TELAS_GRAVADOS` (os 19 valores na ordem). `navegacao`: usuário só com `fin.caixa` vê `["caixa"]` e cai nele como tela inicial. `telasDeLeitura`: só `fin.caixa` lê faturamentos, pagamentos, movimentos, eventos e contas, e **não** lê receitas nem custos. `leitura.test.ts`: `recortarLivroPorTela` para só `fin.receber` zera `movimentos`; para só `fin.caixa` zera receitas e custos e mantém faturamentos/pagamentos/movimentos. Saldo de quem só tem Receber (Review Focus 4): no teste do cálculo de saldos que o servidor faz antes do recorte (o mesmo usado hoje por `ShellFinanceiro`/page — localizar onde `resumoSaldosPorConta` é chamado), uma transferência C1→C2 aparece no resumo entregue a um usuário só com `fin.receber`. `exclusao.test.ts`: `bloquearContaEmUso` recusa conta usada só como `contaDestino`.
- [ ] **Step 2: Rodar e ver falhar** — `pnpm --filter @ntc/cms test -- telas navegacao telasDeLeitura leitura exclusao`.
- [ ] **Step 3: Implementar** a coleção `FinMovimentos` com os helpers de `campos.ts` (`data`, `lista("tipo", ["Transferência","Ajuste/avulso"])`, relações `conta`/`contaDestino` para `fin-contas`, `centavosComSinal("valor")`, `texto("descricao")` com `required: true` só em `data`/`tipo`/`descricao`, `{ name: "classificado", type: "checkbox", defaultValue: true }`, `lista("centroCusto", CENTROS_CUSTO)`, `texto("categoria")`, `textoLongo("observacao")`), `access: acessoFin("fin-movimentos")`, `hooks: hooksAuditoriaFin`, `labels` "Movimentação"/"Movimentações". Depois o resto da lista de Interfaces. Rodar `pnpm --filter @ntc/cms payload:generate` e conferir que o diff de `payload-types.ts` só acrescenta `FinMovimento`, o slug e `'fin.caixa'`.
- [ ] **Step 4: Rodar** `pnpm --filter @ntc/cms test` e `pnpm typecheck` → verdes.
- [ ] **Step 5: Commit** `feat(financeiro): permissão Caixa, leitura mínima e coleção de movimentações`.

### Task 4: Escrita — salvar e excluir movimentação

**Files:**
- Modify: `apps/cms/src/lib/financeiro/escrita.ts` (+ teste), `apps/cms/src/app/(painel)/acoesFinanceiro.ts` (+ `acoesFinanceiro.test.ts`)

**Interfaces:**
- Consumes: `validarMovimento`, `DadosMovimentoFin` (Task 2); coleção (Task 3).
- Produces:
  - `salvarMovimentoFin(id: string | null, dados: DadosMovimentoFin, usuario: UsuarioAutenticado): Promise<ResultadoFin>`
  - `excluirMovimentoFin(id: string, usuario: UsuarioAutenticado): Promise<ResultadoFin>`
  - Actions `salvarMovimentoFinAcao(id, dados)` (tela `fin.caixa`) e `excluirMovimentoFinAcao(id)` (administrador); `TELAS_CONTA` = `["fin.receber", "fin.pagar", "fin.caixa"]`.

- [ ] **Step 1: Testes que falham** (no padrão dos testes de `salvarContaFin`/`salvarPagamentoFin`): grava dentro de `naTransacao` relendo o livro; recusa com a mensagem de `validarMovimento` sem gravar; **avulso grava `contaDestino: null` mesmo se veio preenchido de uma transferência editada** (Review Focus 2 — o validador recusa destino em avulso, então o teste é: editar uma transferência para avulso enviando `contaDestinoId: ""` grava `null`); `id` inválido → `DADOS_INVALIDOS`; `salvarMovimentoFinAcao` sem `fin.caixa` → "Sessão expirada ou sem permissão para esta ação."; `excluirMovimentoFinAcao` de não administrador → mesma recusa; `salvarContaFinAcao` aceita usuário só com `fin.caixa`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar** espelhando `salvarContaFin`/`excluirContaFin` (sem regra de bloqueio na exclusão de movimentação).
- [ ] **Step 4: Rodar** `pnpm --filter @ntc/cms test` → verde.
- [ ] **Step 5: Commit** `feat(financeiro): gravar e excluir movimentações de caixa`.

### Task 5: Dados da tela Caixa (puros)

**Files:**
- Create: `apps/cms/src/app/(painel)/financeiro/caixa/dadosCaixa.ts`, `dadosCaixa.test.ts`

**Interfaces:**
- Consumes: `extrato`, `saldosPorConta`, `saldoGeral`, `projecaoCaixa` (Task 1); o tipo de saldo resumido já usado por Receber (`dadosReceber.ts`).
- Produces:
  - `interface FiltrosCaixa { conta: string; periodo: string; tipoMov: string; q: string }` (`"all"` = todos; `tipoMov` ∈ `all | avulso | Recebimento | Pagamento | Transferência`, como `CAIXA_KEYS`/`finFilterBar` do protótipo)
  - `linhasExtratoCaixa(livro, f: FiltrosCaixa): LinhaExtrato[]`
  - `resumoExtrato(livro, f, linhas): { saldoInicial; entradas; saidas; efeitoTransferencias; movimentacaoLiquida; saldoFinal }` (fórmulas de `Views.caixa`: entradas/saídas sem transferências; saldo inicial do recorte = saldo inicial da(s) conta(s) + extrato anterior ao início do período)
  - `serieSaldoMensal(livro): { meses: string[]; saldos: Centavos[] }`
  - `naoClassificadas(livro): MovimentoFin[]`
  - `COLUNAS_CSV_EXTRATO` com as colunas do protótipo (Data, Tipo, Descrição, Conta, Origem — evento, `INTERNA` ou `CORPORATIVO` —, Referência, Valor)

- [ ] **Step 1: Testes que falham:** filtro `avulso` mostra só movimentações não transferência; busca acha por id, descrição, tipo e evento; período `2026-T3` usa saldo inicial a partir de `2026-07-01`; uma transferência no recorte dá `efeitoTransferencias: 0` e não entra em entradas/saídas; livro vazio → resumo todo zero e série vazia, sem `NaN` (Review Focus 5); série acumula a partir do saldo inicial consolidado.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar**, reusando `inPeriod` da lib (o mesmo de Receber/Pagar).
- [ ] **Step 4: Rodar** → verde.
- [ ] **Step 5: Commit** `feat(financeiro): cálculos da tela Caixa`.

### Task 6: Tela Caixa, gaveta de movimentação e ligações

**Files:**
- Create: `apps/cms/src/app/(painel)/financeiro/caixa/TelaCaixa.tsx`, `GavetaMovimento.tsx` (e cartões em arquivo próprio se passar de ~300 linhas)
- Modify: `ShellFinanceiro.tsx` (item, ícone, rótulo "Caixa", roteamento interno), `financeiro/page.tsx` (o que a tela precisa, já recortado), `visao/TelaVisaoExecutiva.tsx` (`destinoDe` para `"caixa"` só se o usuário vê a tela; senão sem link), `financeiro.css`
- Move (se ajudar o reuso): `receber/GavetaConta.tsx` → `ui/GavetaConta.tsx`, atualizando imports

**Interfaces:**
- Consumes: tudo das Tasks 1–5; componentes `Gaveta`, `Kpi`, `Grafico` (`tipo` combo), `Tabela`, `Selo`, `CampoDinheiro` (aceitando negativo no avulso), `Historico`, `Confirmacao`, `MenuContexto`; `avisar` do shell; `GavetaConta` (`GavetaContaProps`).

- [ ] **Step 1:** Montar a tela na ordem do spec §7 com os textos literais de `Views.caixa`; extrato com saldo acumulado ("Acumulado parcial" quando `tipoMov` ≠ all); botão editar só nas linhas `origem === "movimento"` (abre pela `ref`); CSV com `COLUNAS_CSV_EXTRATO` e a neutralização de fórmula da fase 1.
- [ ] **Step 2:** `GavetaMovimento` com os campos, chips, notas e rótulos de `openMovimentoDrawer` (eyebrow "Caixa · Movimentações", títulos "Nova movimentação"/"Editar movimentação", botões "Registrar movimentação"/"Salvar alterações", avisos "Movimentação registrada"/"Movimentação atualizada" com `id · descrição · valor`); destino, classificação, centro e categoria aparecem conforme o tipo; trocar para avulso limpa o destino; Excluir só para administrador, com confirmação; Histórico ao editar.
- [ ] **Step 3:** Ligações no shell e na página; item "Caixa" depois de Pagar; o alerta de não classificadas abre o Caixa.
- [ ] **Step 4:** `pnpm typecheck`, `pnpm --filter @ntc/cms lint` (0 erros), `pnpm --filter @ntc/cms test` → verdes.
- [ ] **Step 5: Commit** `feat(financeiro): tela Caixa com extrato, projeção e movimentações`.

### Task 7: Documentação e verificação final

**Files:**
- Modify: `CLAUDE.md` (entrada **v4.2** no histórico, cabeçalho e rodapé; §19.1 coleções 30 e módulo Financeiro; §19.2; §19.3 item 20 com a ordem do PO)

- [ ] **Step 1:** Entrada v4.2 no padrão das anteriores: o que entrega, decisões (as do spec §4), **ordem obrigatória do PO** (merge na `main` → dev parado → `payload:push:schema` com o diff esperado do spec §9, qualquer `DROP`/`DISABLE ROW LEVEL SECURITY` = `N` → RLS conferido em `BEGIN READ ONLY` → `git push` da `main` → dar `fin.caixa` a quem precisar), efeitos fora da tela (spec §8), dívidas, verificação com números reais.
- [ ] **Step 2:** Gates com o dev parado: `pnpm typecheck` (5/5), `pnpm test` (anotar contagens), `pnpm --filter @ntc/cms lint`, `pnpm build --force` (2/2), apagar os `.next`.
- [ ] **Step 3: Commit** `docs: registra o Caixa do Financeiro (v4.2) no CLAUDE.md`.
