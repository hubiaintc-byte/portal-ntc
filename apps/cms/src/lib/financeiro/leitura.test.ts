import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const obterPayloadMock = vi.fn();
vi.mock("@/lib/payloadClient", () => ({ obterPayload: obterPayloadMock }));

const { mesclarEventos, lerLivroFinanceiro, recortarLivroPorTela, prepararLivroPorTela, lerHistoricoFin, lancamentoCorporativoFin } = await import("./leitura");

const fin = { id: 5, eventoComercial: 12, nome: "Reserva", dataInicio: "2026-10-01", dataFim: "2026-10-03", modalidade: "Presencial", cliente: "Antigo", refContratual: "" };
const crm = {
  id: 12,
  titulo: "Turma EDUTEC",
  dataInicio: "2026-11-02T00:00:00.000Z",
  dataFim: null,
  modalidade: "online" as const,
  local: "Brasília",
  cliente: { orgao: "SME Teste" },
  status: "agendado" as const,
  contratoEmpenho: { numero: "2026NE1" },
};

const um = <T,>(l: T[]): T => {
  const x = l[0];
  if (x === undefined) throw new Error("lista vazia");
  return x;
};

describe("mesclarEventos", () => {
  it("evento do CRM sem dataFim usa a do financeiro", () => {
    const e = um(mesclarEventos([fin], [crm]));
    expect(e.dataInicio).toBe("2026-11-02");
    expect(e.dataFim).toBe("2026-10-03");
    expect(e.id).toBe("5");
    expect(e.origem).toBe("crm");
    expect(e.cliente).toBe("SME Teste");
  });
  it("modalidade online do CRM vira \"Online ao vivo\"", () => {
    expect(um(mesclarEventos([fin], [crm])).modalidade).toBe("Online ao vivo");
    expect(um(mesclarEventos([fin], [{ ...crm, modalidade: "hibrido" }])).modalidade).toBe("Híbrido");
  });
  it("evento cancelado no CRM fica com canceladoNoCrm", () => {
    expect(um(mesclarEventos([fin], [{ ...crm, status: "cancelado" }])).canceladoNoCrm).toBe(true);
    expect(um(mesclarEventos([fin], [crm])).canceladoNoCrm).toBe(false);
  });
  it("evento comercial sem cadastro financeiro aparece pendente com id crm-<id>", () => {
    const r = mesclarEventos([], [crm]);
    expect(r).toHaveLength(1);
    expect(um(r)).toMatchObject({ id: "crm-12", cadastroPendente: true, origem: "crm", eventoComercialId: "12", nome: "Turma EDUTEC", cargaHoraria: 0 });
  });
  it("refContratual cai no número do contrato", () => {
    expect(um(mesclarEventos([fin], [crm])).refContratual).toBe("2026NE1");
    expect(um(mesclarEventos([{ ...fin, refContratual: "X" }], [crm])).refContratual).toBe("X");
  });
  it("camposDoCrm lista só os campos que o CRM preencheu", () => {
    expect(um(mesclarEventos([fin], [crm])).camposDoCrm).toEqual(["nome", "modalidade", "local", "dataInicio", "cliente"]);
    const semNada = { id: 13, titulo: "", dataInicio: null, dataFim: null, modalidade: null, local: "", cliente: null, status: "agendado" as const };
    expect(um(mesclarEventos([], [semNada])).camposDoCrm).toEqual([]);
    expect(um(mesclarEventos([{ id: 9, nome: "Próprio" }], [])).camposDoCrm).toEqual([]);
  });
  it("evento só do financeiro tem origem financeiro", () => {
    const r = mesclarEventos([{ id: 9, nome: "Próprio" }], []);
    expect(um(r)).toMatchObject({ origem: "financeiro", eventoComercialId: null, cadastroPendente: false });
  });
});

function payloadFalso(extra: Record<string, Record<string, unknown>[]> = {}) {
  const dados: Record<string, Record<string, unknown>[]> = {
    "fin-eventos": [{ id: 1, nome: "E" }],
    "fin-receitas": [{ id: 3, evento: 1, valorUnit: 100 }],
    "fin-faturamentos": [{ id: 4, receita: 3, conta: 2, valorFaturado: 100 }],
    "fin-custos": [{ id: 6, evento: 1 }],
    "fin-pagamentos": [{ id: 7, custo: 6, valor: 50 }],
    "fin-contas": [{ id: 10, nome: "B" }, { id: 2, nome: "A" }],
    "fin-movimentos": [{ id: 20, data: "2026-11-02", tipo: "Transferência", conta: 2, contaDestino: 10, valor: 500, descricao: "T" }, { id: 21, data: "2026-11-03", tipo: "Ajuste/avulso", conta: 2, contaDestino: null, valor: -30, descricao: "A", classificado: false }],
    "eventos-comerciais": [],
    ...extra,
  };
  const find = vi.fn(async ({ collection }: { collection: string }) => ({ docs: dados[collection] ?? [] }));
  obterPayloadMock.mockResolvedValue({ find });
  return { find };
}

describe("lerLivroFinanceiro", () => {
  it("faturamento referencia receita por id string e herda o evento", async () => {
    payloadFalso();
    const l = await lerLivroFinanceiro();
    expect(um(l.faturamentos)).toMatchObject({ receitaId: "3", eventoId: "1", contaId: "2" });
    expect(um(l.pagamentos)).toMatchObject({ custoId: "6", eventoId: "1" });
    expect(um(l.receitas).eventoId).toBe("1");
  });
  it("quitado gravado passa direto e ausente vira false", async () => {
    payloadFalso({ "fin-faturamentos": [{ id: 4, receita: 3, quitado: true }, { id: 5, receita: 3 }] });
    const l = await lerLivroFinanceiro();
    expect(l.faturamentos.map((f) => f.quitado)).toEqual([true, false]);
  });
  it("contas ordenadas por id numérico crescente", async () => {
    payloadFalso();
    expect((await lerLivroFinanceiro()).contas.map((c) => c.id)).toEqual(["2", "10"]);
  });
  it("movimentos: ids viram texto, contaDestino nula vira vazio, classificado ausente é true", async () => {
    payloadFalso({ "fin-movimentos": [{ id: 20, tipo: "Transferência", conta: 2, contaDestino: { id: 10 }, valor: 500 }, { id: 21, tipo: "Ajuste/avulso", conta: 2, contaDestino: null, valor: -30, classificado: false }] });
    const l = await lerLivroFinanceiro();
    expect(l.movimentos[0]).toMatchObject({ id: "20", contaId: "2", contaDestinoId: "10", valor: 500, classificado: true });
    expect(l.movimentos[1]).toMatchObject({ id: "21", contaDestinoId: "", valor: -30, classificado: false });
  });
  it("lê sem paginação e com depth 0 (eventos comerciais com depth 1)", async () => {
    const { find } = payloadFalso();
    await lerLivroFinanceiro();
    const chamadas = find.mock.calls.map((c) => c[0] as Record<string, unknown>);
    expect(chamadas.every((c) => c.pagination === false)).toBe(true);
    expect(chamadas.find((c) => c.collection === "eventos-comerciais")?.depth).toBe(1);
    expect(chamadas.find((c) => c.collection === "fin-receitas")?.depth).toBe(0);
  });
});

describe("recortarLivroPorTela", () => {
  const livro = {
    eventos: [{ id: "1" }], contas: [{ id: "1" }], receitas: [{ id: "1" }], faturamentos: [{ id: "1" }],
    custos: [{ id: "1" }], pagamentos: [{ id: "1" }], movimentos: [{ id: "1" }],
  } as never as Parameters<typeof recortarLivroPorTela>[0];
  it("quem só tem fin.receber não recebe custos nem pagamentos", () => {
    const r = recortarLivroPorTela(livro, { administrador: false, telas: ["fin.receber"] });
    expect(r.custos).toEqual([]);
    expect(r.pagamentos).toEqual([]);
    expect(r.receitas).toHaveLength(1);
    expect(r.eventos).toHaveLength(1);
    expect(r.contas).toHaveLength(1);
  });
  it("quem só tem fin.pagar não recebe receitas nem faturamentos", () => {
    const r = recortarLivroPorTela(livro, { administrador: false, telas: ["fin.pagar"] });
    expect(r.receitas).toEqual([]);
    expect(r.faturamentos).toEqual([]);
    expect(r.custos).toHaveLength(1);
  });
  it("visão executiva e administrador recebem tudo", () => {
    for (const a of [{ administrador: true, telas: [] }, { administrador: false, telas: ["fin.visao-executiva" as const] }])
      expect(recortarLivroPorTela(livro, a)).toBe(livro);
  });
  it("quem só tem fin.eventos recebe tudo menos movimentos", () => {
    const r = recortarLivroPorTela(livro, { administrador: false, telas: ["fin.eventos"] });
    expect(r.movimentos).toEqual([]);
    expect(r.receitas).toHaveLength(1);
    expect(r.custos).toHaveLength(1);
  });
  it("quem só tem fin.receber ou fin.pagar não recebe movimentos", () => {
    for (const t of ["fin.receber", "fin.pagar"] as const)
      expect(recortarLivroPorTela(livro, { administrador: false, telas: [t] }).movimentos).toEqual([]);
  });
  it("quem só tem fin.caixa não recebe receitas nem custos, mas mantém faturamentos, pagamentos e movimentos", () => {
    const r = recortarLivroPorTela(livro, { administrador: false, telas: ["fin.caixa"] });
    expect(r.receitas).toEqual([]);
    expect(r.custos).toEqual([]);
    expect(r.faturamentos).toHaveLength(1);
    expect(r.pagamentos).toHaveLength(1);
    expect(r.movimentos).toHaveLength(1);
    expect(r.eventos).toHaveLength(1);
    expect(r.contas).toHaveLength(1);
  });
});

describe("prepararLivroPorTela (saldo sobre o livro inteiro, antes do recorte)", () => {
  const conta = (id: string) => ({ id, nome: id, tipo: "", banco: "", agencia: "", numero: "", saldoInicial: 0, dataSaldoInicial: "", ativa: true, observacao: "" });
  const completo = {
    eventos: [], receitas: [], faturamentos: [], custos: [], pagamentos: [],
    contas: [conta("1"), conta("2")],
    movimentos: [{ id: "9", data: "2026-11-02", tipo: "Transferência", contaId: "1", contaDestinoId: "2", valor: 1000, descricao: "T", categoria: "", centroCusto: "", classificado: true, observacao: "" }],
  } as never as Parameters<typeof prepararLivroPorTela>[0];
  it("transferência C1→C2 aparece no resumo de quem só tem fin.receber, e o livro dele não traz movimentos", () => {
    const { livro, saldosContas } = prepararLivroPorTela(completo, { administrador: false, telas: ["fin.receber"] });
    expect(livro.movimentos).toEqual([]);
    expect(saldosContas.find((s) => s.contaId === "1")).toMatchObject({ saldo: -1000, saidas: 1000 });
    expect(saldosContas.find((s) => s.contaId === "2")).toMatchObject({ saldo: 1000, entradas: 1000 });
  });
});

describe("lerHistoricoFin", () => {
  it("resolve o nome e lista as mudanças", async () => {
    const find = vi.fn(async () => ({
      docs: [{ createdAt: "2026-11-04T10:00:00Z", descricao: "Receita RC-0003 alterada", usuario: { id: 1, nome: "Ana" }, metadata: { mudancas: { qtde: { antes: 1, depois: 2 } } } }],
    }));
    obterPayloadMock.mockResolvedValue({ find });
    const h = await lerHistoricoFin("fin-receitas", "3");
    expect(h).toEqual([{ quando: "2026-11-04T10:00:00Z", quem: "Ana", acao: "Receita RC-0003 alterada", mudancas: [{ campo: "qtde", antes: 1, depois: 2 }] }]);
    expect((find.mock.calls[0] as unknown as [{ sort: string }])[0].sort).toBe("-createdAt");
  });
});

describe("lancamentoCorporativoFin", () => {
  type Args = { collection: string; where: { id: { equals: number } } };
  const banco: Record<string, Record<number, Record<string, unknown>>> = {
    "fin-receitas": { 1: { id: 1, evento: 7 }, 2: { id: 2, evento: null } },
    "fin-faturamentos": { 10: { id: 10, receita: 1 }, 11: { id: 11, receita: 2 } },
    "fin-custos": { 3: { id: 3, evento: { id: 7 } }, 4: { id: 4 } },
    "fin-pagamentos": { 20: { id: 20, custo: 3 }, 21: { id: 21, custo: { id: 4 } } },
  };
  const find = vi.fn(async ({ collection, where }: Args) => {
    const d = banco[collection]?.[where.id.equals];
    return { docs: d ? [d] : [] };
  });
  it("receita/custo sem evento é corporativo; com evento não", async () => {
    obterPayloadMock.mockResolvedValue({ find });
    expect(await lancamentoCorporativoFin("fin-receitas", "1")).toBe(false);
    expect(await lancamentoCorporativoFin("fin-receitas", "2")).toBe(true);
    expect(await lancamentoCorporativoFin("fin-custos", "3")).toBe(false);
    expect(await lancamentoCorporativoFin("fin-custos", "4")).toBe(true);
  });
  it("faturamento e pagamento seguem a receita e o custo", async () => {
    obterPayloadMock.mockResolvedValue({ find });
    expect(await lancamentoCorporativoFin("fin-faturamentos", "10")).toBe(false);
    expect(await lancamentoCorporativoFin("fin-faturamentos", "11")).toBe(true);
    expect(await lancamentoCorporativoFin("fin-pagamentos", "20")).toBe(false);
    expect(await lancamentoCorporativoFin("fin-pagamentos", "21")).toBe(true);
  });
  it("registro que não existe mais é tratado como corporativo (falha fechado)", async () => {
    obterPayloadMock.mockResolvedValue({ find });
    expect(await lancamentoCorporativoFin("fin-receitas", "99")).toBe(true);
    expect(await lancamentoCorporativoFin("fin-pagamentos", "99")).toBe(true);
  });
  it("eventos e contas nunca são corporativos e não consultam o banco", async () => {
    find.mockClear();
    obterPayloadMock.mockResolvedValue({ find });
    expect(await lancamentoCorporativoFin("fin-eventos", "1")).toBe(false);
    expect(await lancamentoCorporativoFin("fin-contas", "1")).toBe(false);
    expect(find).not.toHaveBeenCalled();
  });
});
