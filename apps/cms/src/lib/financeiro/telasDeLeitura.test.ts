import { describe, expect, it } from "vitest";

import type { TelaPainel } from "../cms/telas";

import { SLUGS_FIN, TELAS_LEITURA_FIN, telasDoHistoricoFin, temCorporativo } from "./telasDeLeitura";

const le = (slug: (typeof SLUGS_FIN)[number], tela: TelaPainel) => TELAS_LEITURA_FIN[slug].includes(tela);

describe("telasDeLeitura (Caixa)", () => {
  it("fin-movimentos é um slug financeiro", () => {
    expect(SLUGS_FIN).toContain("fin-movimentos");
  });
  it("só fin.caixa lê faturamentos, pagamentos, movimentos, eventos e contas, e não lê receitas nem custos", () => {
    for (const s of ["fin-faturamentos", "fin-pagamentos", "fin-movimentos", "fin-eventos", "fin-contas"] as const)
      expect(le(s, "fin.caixa")).toBe(true);
    expect(le("fin-receitas", "fin.caixa")).toBe(false);
    expect(le("fin-custos", "fin.caixa")).toBe(false);
  });
  it("movimentos: só Visão Executiva e Caixa", () => {
    expect([...TELAS_LEITURA_FIN["fin-movimentos"]]).toEqual(["fin.visao-executiva", "fin.caixa"]);
  });
  it("movimentação não é corporativa e o histórico usa as telas de leitura", () => {
    expect(temCorporativo("fin-movimentos")).toBe(false);
    expect(telasDoHistoricoFin("fin-movimentos", true)).toEqual(TELAS_LEITURA_FIN["fin-movimentos"]);
  });
});
