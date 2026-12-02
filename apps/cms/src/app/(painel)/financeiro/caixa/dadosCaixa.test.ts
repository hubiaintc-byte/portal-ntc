import { describe, expect, it } from "vitest";

import type { ContaFin, LivroFinanceiro, MovimentoFin, PagamentoFin, FaturamentoFin } from "@ntc/lib";

import {
  algumFiltroCaixa,
  colunasCsvExtrato,
  comTipoMovimento,
  dadosDoMovimento,
  descricaoMovimentoSalvo,
  formMovimento,
  graficoSaldoMensal,
  rotuloSaldoExtrato,
  saldosCorridos,
  inicioPeriodo,
  linhasExtratoCaixa,
  naoClassificadas,
  resumoExtrato,
  serieSaldoMensal,
  type FiltrosCaixa,
} from "./dadosCaixa";

const conta = (o: Partial<ContaFin>): ContaFin =>
  ({ id: "CT-1", nome: "Corrente", tipo: "Conta corrente", banco: "", agencia: "", numero: "", saldoInicial: 100000, dataSaldoInicial: "2026-01-01", ativa: true, observacao: "", ...o }) as ContaFin;
const mov = (o: Partial<MovimentoFin>): MovimentoFin =>
  ({ id: "MV-1", data: "2026-01-10", tipo: "Ajuste/avulso", contaId: "CT-1", contaDestinoId: "", valor: 5000, descricao: "Avulso", categoria: "", centroCusto: "", classificado: true, observacao: "", ...o }) as MovimentoFin;

const vazio: LivroFinanceiro = { eventos: [], receitas: [], faturamentos: [], custos: [], pagamentos: [], contas: [], movimentos: [] };
const F0: FiltrosCaixa = { conta: "all", periodo: "all", tipoMov: "all", q: "" };

const livro: LivroFinanceiro = {
  ...vazio,
  contas: [conta({}), conta({ id: "CT-2", nome: "Aplicação", saldoInicial: 50000 })],
  faturamentos: [
    { id: "FT-1", receitaId: "R1", eventoId: "EV-1", contaId: "CT-1", valorRecebido: 20000, dataRecebimento: "2026-02-05", nf: "NF 9", parcela: "1/1" } as FaturamentoFin,
  ],
  pagamentos: [
    { id: "PG-1", custoId: "C1", eventoId: "", contaId: "CT-1", valorPago: 3000, dataPagamento: "2026-08-05", documento: "Boleto" } as PagamentoFin,
  ],
  movimentos: [
    mov({ id: "MV-1", data: "2026-01-10", valor: 5000, classificado: false }),
    mov({ id: "MV-2", data: "2026-03-01", tipo: "Transferência", contaId: "CT-1", contaDestinoId: "CT-2", valor: 7000, descricao: "Aplicar" }),
  ],
};

describe("linhasExtratoCaixa", () => {
  it("avulso mostra só movimentações não transferência", () => {
    const l = linhasExtratoCaixa(livro, { ...F0, tipoMov: "avulso" });
    expect(l.map((x) => x.id)).toEqual(["MV-1"]);
  });
  it("filtra por tipo, conta e período", () => {
    expect(linhasExtratoCaixa(livro, { ...F0, tipoMov: "Transferência" })).toHaveLength(2);
    expect(linhasExtratoCaixa(livro, { ...F0, conta: "CT-2" })).toHaveLength(1);
    expect(linhasExtratoCaixa(livro, { ...F0, periodo: "2026-Q3" }).map((x) => x.id)).toEqual(["PG-1"]);
  });
  it("busca por id, descrição, tipo e evento, sem acento/caixa", () => {
    expect(linhasExtratoCaixa(livro, { ...F0, q: "mv-1" }).map((x) => x.id)).toEqual(["MV-1"]);
    expect(linhasExtratoCaixa(livro, { ...F0, q: "BOLETO" })).toHaveLength(1);
    expect(linhasExtratoCaixa(livro, { ...F0, q: "transferencia" })).toHaveLength(2);
    expect(linhasExtratoCaixa(livro, { ...F0, q: "ev-1" }).map((x) => x.id)).toEqual(["FT-1"]);
  });
});

describe("inicioPeriodo", () => {
  it("all, ano e trimestre", () => {
    expect(inicioPeriodo("all")).toBe("0000-01-01");
    expect(inicioPeriodo("2026")).toBe("2026-01-01");
    expect(inicioPeriodo("2026-Q3")).toBe("2026-07-01");
  });
});

describe("resumoExtrato", () => {
  it("saldo inicial do recorte usa extrato anterior ao período (2026-Q3)", () => {
    const f = { ...F0, periodo: "2026-Q3" };
    const r = resumoExtrato(livro, f, linhasExtratoCaixa(livro, f));
    // 150000 + 5000 + 20000 (transferência soma zero)
    expect(r.saldoInicial).toBe(175000);
    expect(r.saidas).toBe(3000);
    expect(r.entradas).toBe(0);
    expect(r.movimentacaoLiquida).toBe(-3000);
    expect(r.saldoFinal).toBe(172000);
  });
  it("transferência no recorte tem efeito 0 e fora de entradas/saídas", () => {
    const f = { ...F0, tipoMov: "Transferência" };
    const r = resumoExtrato(livro, f, linhasExtratoCaixa(livro, f));
    expect(r.efeitoTransferencias).toBe(0);
    expect(r.entradas).toBe(0);
    expect(r.saidas).toBe(0);
  });
  it("conta única usa o saldo inicial dela", () => {
    const f = { ...F0, conta: "CT-2" };
    expect(resumoExtrato(livro, f, linhasExtratoCaixa(livro, f)).saldoInicial).toBe(50000);
  });
  it("livro vazio: tudo zero, sem NaN", () => {
    const r = resumoExtrato(vazio, F0, linhasExtratoCaixa(vazio, F0));
    expect(Object.values(r)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(serieSaldoMensal(vazio)).toEqual({ meses: [], saldos: [] });
  });
});

describe("serieSaldoMensal / naoClassificadas / CSV", () => {
  it("acumula a partir do saldo inicial consolidado", () => {
    const s = serieSaldoMensal(livro);
    expect(s.meses).toEqual(["2026-01", "2026-02", "2026-03", "2026-08"]);
    expect(s.saldos).toEqual([155000, 175000, 175000, 172000]);
  });
  it("naoClassificadas", () => {
    expect(naoClassificadas(livro).map((m) => m.id)).toEqual(["MV-1"]);
  });
  it("colunas do CSV", () => {
    const cols = colunasCsvExtrato(livro.contas);
    expect(cols.map((c) => c.titulo)).toEqual(["Data", "Tipo", "Descrição", "Conta", "Origem", "Referência", "Valor"]);
    const ls = linhasExtratoCaixa(livro, F0);
    expect(ls.map((l) => cols[4]!.valor(l))).toEqual(["CORPORATIVO", "EV-1", "INTERNA", "INTERNA", "CORPORATIVO"]);
    expect(cols[3]!.valor(ls[0]!)).toBe("Corrente");
  });
});

describe("gaveta de movimentação", () => {
  it("nova: hoje, transferência, primeira conta, classificada", () => {
    const f = formMovimento(null, livro.contas, "2026-11-30");
    expect(f).toMatchObject({ tipo: "Transferência", data: "2026-11-30", contaId: "CT-1", contaDestinoId: "", classificado: true, valor: 0 });
  });
  it("sem contas, origem vazia", () => {
    expect(formMovimento(null, [], "2026-11-30").contaId).toBe("");
  });
  it("trocar para avulso limpa o destino; voltar para transferência não inventa", () => {
    const f = { ...formMovimento(null, livro.contas, "2026-11-30"), contaDestinoId: "CT-2" };
    expect(comTipoMovimento(f, "Ajuste/avulso").contaDestinoId).toBe("");
    expect(comTipoMovimento(f, "Transferência").contaDestinoId).toBe("CT-2");
  });
  it("transferência não leva classificação, centro nem categoria; avulso não leva destino", () => {
    const base = formMovimento(mov({ classificado: false, centroCusto: "ADM", categoria: " Tarifa ", contaDestinoId: "CT-2", descricao: " x " }), livro.contas, "2026-11-30");
    expect(dadosDoMovimento(base)).toMatchObject({ tipo: "Ajuste/avulso", contaDestinoId: "", classificado: false, centroCusto: "ADM", categoria: "Tarifa", descricao: "x" });
    expect(dadosDoMovimento({ ...base, tipo: "Transferência", contaDestinoId: "CT-2" })).toMatchObject({
      contaDestinoId: "CT-2", classificado: true, centroCusto: "", categoria: "",
    });
    expect(dadosDoMovimento({ ...base, valor: null }).valor).toBe(0);
  });
  it("aviso com o valor absoluto", () => {
    const d = dadosDoMovimento(formMovimento(mov({ valor: -123456, descricao: "Tarifa" }), livro.contas, "2026-11-30"));
    expect(descricaoMovimentoSalvo("7", d)).toBe("7 · Tarifa · R$ 1.234,56");
  });
});

describe("extrato na tela", () => {
  it("rótulo da coluna de saldo", () => {
    expect(rotuloSaldoExtrato("all")).toBe("Saldo acumulado");
    expect(rotuloSaldoExtrato("avulso")).toBe("Acumulado parcial");
  });
  it("saldo corrido parte do saldo inicial do recorte", () => {
    const l = linhasExtratoCaixa(livro, F0);
    const r = resumoExtrato(livro, F0, l);
    const s = saldosCorridos(r.saldoInicial, l);
    expect(s[s.length - 1]).toBe(r.saldoFinal);
    expect(saldosCorridos(10, [])).toEqual([]);
  });
  it("algum filtro ignora a busca", () => {
    expect(algumFiltroCaixa(F0)).toBe(false);
    expect(algumFiltroCaixa({ ...F0, q: "x" })).toBe(false);
    expect(algumFiltroCaixa({ ...F0, conta: "CT-1" })).toBe(true);
  });
});

describe("graficoSaldoMensal", () => {
  it("barras somam a diferença entre saldos; linha é o acumulado", () => {
    const g = graficoSaldoMensal(livro);
    const { saldos } = serieSaldoMensal(livro);
    expect(g.series[1]!.valores).toEqual(saldos);
    const somaBarras = g.series[0]!.valores.reduce((a, b) => a + b, 0);
    expect(150000 + somaBarras).toBe(saldos[saldos.length - 1]);
    expect(graficoSaldoMensal(vazio).labels).toEqual([]);
  });
});
