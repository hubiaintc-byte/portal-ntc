import { describe, expect, it } from "vitest";
import { consolidado, corpAlerts, extrato, projecaoCaixa, saldosPorConta } from "./consolidado";
import { addDias } from "./periodos";
import type { ContaFin, FaturamentoFin, LivroFinanceiro, MovimentoFin, PagamentoFin } from "./tipos";

const LIVRO_VAZIO: LivroFinanceiro = { eventos: [], receitas: [], faturamentos: [], custos: [], pagamentos: [], contas: [], movimentos: [] };
const conta = (id: string): ContaFin => ({ id, nome: id, tipo: "", banco: "", agencia: "", numero: "", saldoInicial: 0, dataSaldoInicial: "", ativa: true, observacao: "" });
const mov = (p: Partial<MovimentoFin>): MovimentoFin => ({
  id: "MV-1", data: "2026-07-01", tipo: "Ajuste/avulso", contaId: "C1", contaDestinoId: "", valor: 0,
  descricao: "x", categoria: "", centroCusto: "", classificado: true, observacao: "", ...p,
});
const transf = (id: string, de: string, para: string, valor: number) => mov({ id, tipo: "Transferência", contaId: de, contaDestinoId: para, valor });
const livroCom = (movimentos: MovimentoFin[]): LivroFinanceiro => ({ ...LIVRO_VAZIO, contas: [conta("C1"), conta("C2")], movimentos });

describe("movimentações no extrato e nos saldos", () => {
  it("transferência vira duas linhas com efeito líquido zero", () => {
    const l = extrato(livroCom([transf("MV-1", "C1", "C2", 50000)]));
    expect(l.map((x) => [x.id, x.contaId, x.valor])).toEqual([["MV-1-S", "C1", -50000], ["MV-1-E", "C2", 50000]]);
    expect(l.every((x) => x.transferencia)).toBe(true);
    expect(l.reduce((a, x) => a + x.valor, 0)).toBe(0);
  });

  it("avulso negativo é 'Saída avulsa' e carrega classificado", () => {
    const [l] = extrato(livroCom([mov({ valor: -700, classificado: false })]));
    expect(l).toMatchObject({ tipo: "Saída avulsa", valor: -700, classificado: false, origem: "movimento" });
    const [e] = extrato(livroCom([mov({ valor: 700 })]));
    expect(e).toMatchObject({ tipo: "Entrada avulsa", classificado: true });
  });

  it("com recorte, movimentações ficam de fora (salvo escopoAtivo false)", () => {
    const livro = livroCom([transf("MV-1", "C1", "C2", 100), mov({ id: "MV-2", valor: 5 })]);
    expect(extrato(livro, { receitaIds: new Set() }).some((x) => x.origem === "movimento")).toBe(false);
    expect(extrato(livro, { receitaIds: new Set(), escopoAtivo: true })).toEqual([]);
    expect(extrato(livro, { receitaIds: new Set(), escopoAtivo: false })).toHaveLength(3);
  });

  it("saldosPorConta soma transferências na origem e no destino", () => {
    const s = saldosPorConta(livroCom([transf("MV-1", "C1", "C2", 500)]));
    expect(s.map((x) => [x.conta.id, x.saldo])).toEqual([["C1", -500], ["C2", 500]]);
  });
});

describe("projecaoCaixa", () => {
  it("livro vazio não tem NaN", () => {
    expect(projecaoCaixa(LIVRO_VAZIO, 30, "2026-07-15")).toEqual({ dias: 30, limite: "2026-08-14", entra: 0, sai: 0, entraVencido: 0, saiVencido: 0, atual: 0, projetado: 0 });
  });

  it("vencido fica de fora da janela e é informado à parte", () => {
    const fat = (id: string, vencimento: string): FaturamentoFin => ({
      id, receitaId: "R", eventoId: "", parcela: "", nf: "", dataFaturamento: "2026-06-01", valorFaturado: 1000, vencimento,
      retencaoTributaria: 0, retencaoContratual: 0, retencaoContratualLiberada: 0, dataRecebimento: "", valorRecebido: 0,
      contaId: "C1", quitado: false, observacao: "",
    });
    const pag = (id: string, vencimento: string): PagamentoFin => ({
      id, custoId: "K", eventoId: "", documento: "", vencimento, valor: 300, dataPagamento: "", valorPago: 0, contaId: "C1", observacao: "",
    });
    const livro: LivroFinanceiro = {
      ...LIVRO_VAZIO, contas: [conta("C1")],
      faturamentos: [fat("F1", "2026-07-01"), fat("F2", "2026-07-20"), fat("F3", "2026-09-30")],
      pagamentos: [pag("P1", "2026-07-02"), pag("P2", "2026-07-30")],
    };
    expect(projecaoCaixa(livro, 30, "2026-07-15")).toEqual({
      dias: 30, limite: "2026-08-14", entra: 1000, sai: 300, entraVencido: 1000, saiVencido: 300, atual: 0, projetado: 700,
    });
  });
});

describe("addDias", () => {
  it("atravessa mês e ano", () => {
    expect(addDias("2026-12-25", 10)).toBe("2027-01-04");
    expect(addDias("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("consolidado e movimentações", () => {
  const livro = livroCom([transf("MV-1", "C1", "C2", 500), mov({ id: "MV-2", valor: 300 }), mov({ id: "MV-3", valor: -100 })]);
  const filtro = (escopo: string) => ({ periodo: "all", escopo }) as never;

  it("entradas/saídas do período excluem transferências", () => {
    const c = consolidado(filtro("all"), livro, "2026-07-15");
    expect(c.entradas).toBe(300);
    expect(c.saidas).toBe(100);
  });

  it("filtro com escopo ≠ all deixa os movimentos de fora; all os inclui", () => {
    const c = consolidado(filtro("corporativo"), livro, "2026-07-15");
    expect(c.entradas).toBe(0);
    expect(c.saidas).toBe(0);
  });
});

describe("corpAlerts: movimentação sem classificação", () => {
  it("soma o módulo dos avulsos não classificados", () => {
    const l = livroCom([mov({ id: "A", valor: -10000, classificado: false }), mov({ id: "B", valor: 30000, classificado: false }), mov({ id: "C", valor: 5, classificado: true })]);
    expect(corpAlerts(l, "2026-07-15")).toEqual([
      { severidade: "Atenção", titulo: "Movimentação de caixa sem classificação econômica", detalhe: "2 lançamento(s) a identificar", valor: 40000, destino: "caixa", corporativo: true },
    ]);
  });
});
