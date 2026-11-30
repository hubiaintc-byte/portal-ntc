import {
  extrato,
  gerarCsv,
  inPeriod,
  type Centavos,
  type ColunaCsv,
  type ContaFin,
  type LinhaExtrato,
  type LivroFinanceiro,
  type MovimentoFin,
  type Periodo,
} from "@ntc/lib";

import { dataCurta } from "../ui/formato";

/**
 * Derivação pura da tela Caixa (`Views.caixa` do protótipo FIN-05): recorte do
 * extrato, resumo do recorte, série mensal e CSV. Sem `new Date()`.
 */

const n = (v: unknown): number => Number(v) || 0;
const soma = <T>(xs: T[], f: (x: T) => number): number => xs.reduce((a, x) => a + f(x), 0);
const norm = (s: unknown): string =>
  String(s || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** `"all"` = todos. `tipoMov`: all | avulso | Recebimento | Pagamento | Transferência. */
export interface FiltrosCaixa {
  conta: string;
  periodo: string;
  tipoMov: string;
  q: string;
}

export const FILTROS_CAIXA_INICIAIS: FiltrosCaixa = { conta: "all", periodo: "all", tipoMov: "all", q: "" };

export function linhasExtratoCaixa(livro: LivroFinanceiro, f: FiltrosCaixa): LinhaExtrato[] {
  let ext = extrato(livro);
  if (f.conta !== "all") ext = ext.filter((m) => m.contaId === f.conta);
  if (f.periodo !== "all") ext = ext.filter((m) => inPeriod(m.data, f.periodo as Periodo));
  if (f.tipoMov !== "all") {
    ext = ext.filter((m) =>
      f.tipoMov === "avulso" ? m.origem === "movimento" && !m.transferencia : m.tipo === f.tipoMov,
    );
  }
  if (f.q) {
    const q = norm(f.q);
    ext = ext.filter((m) => norm([m.id, m.descricao, m.tipo, m.eventoId].join(" ")).includes(q));
  }
  return ext;
}

/** Primeiro dia do período. Nosso formato é `2026` ou `2026-Q3` (o protótipo usa `Q3` sem hífen no id, mesma ideia). */
export function inicioPeriodo(periodo: string): string {
  if (!periodo || periodo === "all") return "0000-01-01";
  const [y, q] = periodo.split("-");
  return q ? `${y}-${String((Number(q.slice(1)) - 1) * 3 + 1).padStart(2, "0")}-01` : `${y}-01-01`;
}

export interface ResumoExtrato {
  saldoInicial: Centavos;
  entradas: Centavos;
  saidas: Centavos;
  efeitoTransferencias: Centavos;
  movimentacaoLiquida: Centavos;
  saldoFinal: Centavos;
}

export function resumoExtrato(livro: LivroFinanceiro, f: FiltrosCaixa, linhas: LinhaExtrato[]): ResumoExtrato {
  const entradas = soma(linhas.filter((m) => m.valor > 0 && !m.transferencia), (m) => m.valor);
  const saidas = 0 - soma(linhas.filter((m) => m.valor < 0 && !m.transferencia), (m) => m.valor);
  const efeitoTransferencias = soma(linhas.filter((m) => m.transferencia), (m) => m.valor);
  const ini0 = inicioPeriodo(f.periodo);
  const base =
    f.conta === "all"
      ? soma(livro.contas, (c) => n(c.saldoInicial))
      : n(livro.contas.find((c) => c.id === f.conta)?.saldoInicial);
  const saldoInicial =
    base +
    soma(
      extrato(livro).filter((m) => (f.conta === "all" || m.contaId === f.conta) && m.data < ini0),
      (m) => m.valor,
    );
  const movimentacaoLiquida = entradas - saidas;
  return { saldoInicial, entradas, saidas, efeitoTransferencias, movimentacaoLiquida, saldoFinal: saldoInicial + movimentacaoLiquida };
}

/** Saldo acumulado ao fim de cada mês, todas as contas, extrato inteiro (sem filtros). */
export function serieSaldoMensal(livro: LivroFinanceiro): { meses: string[]; saldos: Centavos[] } {
  const porMes: Record<string, number> = {};
  for (const m of extrato(livro)) {
    const k = m.data.slice(0, 7);
    porMes[k] = (porMes[k] ?? 0) + m.valor;
  }
  const meses = Object.keys(porMes).sort();
  let acc = soma(livro.contas, (c) => n(c.saldoInicial));
  return { meses, saldos: meses.map((k) => (acc += porMes[k] ?? 0)) };
}

export const naoClassificadas = (livro: LivroFinanceiro): MovimentoFin[] =>
  livro.movimentos.filter((m) => m.classificado === false);

/** Colunas do `csvDownload('extrato_caixa', …)`; a conta sai pelo nome (precisa da lista de contas). */
export function colunasCsvExtrato(contas: ContaFin[]): ColunaCsv<LinhaExtrato>[] {
  const nomeConta = (id: string): string => contas.find((c) => c.id === id)?.nome ?? id;
  return [
    { titulo: "Data", valor: (m) => dataCurta(m.data) },
    { titulo: "Tipo", valor: (m) => m.tipo },
    { titulo: "Descrição", valor: (m) => m.descricao },
    { titulo: "Conta", valor: (m) => nomeConta(m.contaId) },
    { titulo: "Origem", valor: (m) => m.eventoId || (m.transferencia ? "INTERNA" : "CORPORATIVO") },
    { titulo: "Referência", valor: (m) => m.ref },
    { titulo: "Valor", valor: (m) => m.valor, dinheiro: true },
  ];
}

export const csvExtrato = (contas: ContaFin[], linhas: LinhaExtrato[]): string =>
  gerarCsv(colunasCsvExtrato(contas), linhas);

export const NOME_CSV_EXTRATO = "NTC_FIN05_extrato_caixa.csv";
