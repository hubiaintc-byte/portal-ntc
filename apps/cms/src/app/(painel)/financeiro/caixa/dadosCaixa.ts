import {
  extrato,
  formatarReais,
  gerarCsv,
  inPeriod,
  rotuloMes,
  type Centavos,
  type ColunaCsv,
  type ContaFin,
  type DadosMovimentoFin,
  type LinhaExtrato,
  type LivroFinanceiro,
  type MovimentoFin,
  type Periodo,
  type SerieGrafico,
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

/**
 * `Charts.combo` de "Evolução do saldo consolidado": barras = movimentação do
 * mês, linha = saldo acumulado (só os meses com lançamento, como no protótipo).
 */
export function graficoSaldoMensal(livro: LivroFinanceiro): SerieGrafico {
  const { meses, saldos } = serieSaldoMensal(livro);
  const ini = soma(livro.contas, (c) => n(c.saldoInicial));
  return {
    labels: meses.map(rotuloMes),
    series: [
      { nome: "Movimentação do mês", valores: saldos.map((s, i) => s - (i ? saldos[i - 1]! : ini)), tipo: "barra" },
      { nome: "Saldo acumulado", valores: saldos, tipo: "linha" },
    ],
  };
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

// ---------------------------------------------------------- gaveta de movimentação

export type TipoMovimento = MovimentoFin["tipo"];

/** Valores do formulário (`openMovimentoDrawer`); o valor é `null` enquanto vazio/inválido. */
export interface FormMovimento {
  tipo: TipoMovimento;
  data: string;
  valor: Centavos | null;
  contaId: string;
  contaDestinoId: string;
  descricao: string;
  classificado: boolean;
  centroCusto: string;
  categoria: string;
  observacao: string;
}

/** Nova: hoje, "Transferência", primeira conta, classificada (o `v` do protótipo). */
export function formMovimento(m: MovimentoFin | null, contas: readonly ContaFin[], hoje: string): FormMovimento {
  if (m)
    return {
      tipo: m.tipo,
      data: m.data,
      valor: n(m.valor),
      contaId: m.contaId,
      contaDestinoId: m.contaDestinoId,
      descricao: m.descricao,
      classificado: m.classificado !== false,
      centroCusto: m.centroCusto,
      categoria: m.categoria,
      observacao: m.observacao,
    };
  return {
    tipo: "Transferência",
    data: hoje,
    valor: 0,
    contaId: contas[0]?.id ?? "",
    contaDestinoId: "",
    descricao: "",
    classificado: true,
    centroCusto: "",
    categoria: "",
    observacao: "",
  };
}

/** Trocar o tipo: avulso nunca leva destino (o protótipo zera `contaDestinoId`). */
export function comTipoMovimento(f: FormMovimento, tipo: TipoMovimento): FormMovimento {
  return { ...f, tipo, contaDestinoId: tipo === "Transferência" ? f.contaDestinoId : "" };
}

export function dadosDoMovimento(f: FormMovimento): DadosMovimentoFin {
  const transferencia = f.tipo === "Transferência";
  return {
    data: f.data,
    tipo: f.tipo,
    contaId: f.contaId,
    contaDestinoId: transferencia ? f.contaDestinoId : "",
    valor: f.valor ?? 0,
    descricao: f.descricao.trim(),
    classificado: transferencia ? true : f.classificado,
    centroCusto: transferencia ? "" : f.centroCusto,
    categoria: transferencia ? "" : f.categoria.trim(),
    observacao: f.observacao,
  };
}

/** `okDesc` do protótipo: `id · descrição · |valor|`. */
export const descricaoMovimentoSalvo = (id: string, d: DadosMovimentoFin): string =>
  `${id} · ${d.descricao} · ${formatarReais(Math.abs(n(d.valor)))}`;

/** Coluna do saldo do extrato: "Saldo acumulado" só sem filtro de tipo. */
export const rotuloSaldoExtrato = (tipoMov: string): string =>
  tipoMov === "all" ? "Saldo acumulado" : "Acumulado parcial";

/** Saldo corrido de cada linha a partir do saldo inicial do recorte. */
export function saldosCorridos(saldoInicial: Centavos, linhas: readonly LinhaExtrato[]): Centavos[] {
  let s = saldoInicial;
  return linhas.map((m) => (s += m.valor));
}

export const algumFiltroCaixa = (f: FiltrosCaixa): boolean =>
  f.conta !== "all" || f.periodo !== "all" || f.tipoMov !== "all";

/** Opções do filtro "Tipo" (`FILTER_DEFS.tipoMov`). */
export const OPCOES_TIPO_MOV: readonly (readonly [string, string])[] = [
  ["Recebimento", "Recebimentos"],
  ["Pagamento", "Pagamentos"],
  ["Transferência", "Transferências"],
  ["avulso", "Avulsos"],
];
