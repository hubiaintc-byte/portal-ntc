import { describe, expect, it } from "vitest";

import { abaInicial, opcoesDeMes, rotuloDoMes } from "./filtrosAgenda";

describe("rotuloDoMes", () => {
  it("formata AAAA-MM", () => {
    expect(rotuloDoMes("2026-12")).toBe("Dez 2026");
    expect(rotuloDoMes("2027-01")).toBe("Jan 2027");
  });
  it("devolve o valor fora do formato", () => {
    expect(rotuloDoMes("")).toBe("");
    expect(rotuloDoMes("2026-13")).toBe("2026-13");
  });
});

describe("opcoesDeMes", () => {
  it("lista só os meses com evento, sem repetir, em ordem", () => {
    const opcoes = opcoesDeMes([{ mes: "2027-02" }, { mes: "2026-12" }, { mes: "2026-12" }, { mes: "" }]);
    expect(opcoes).toEqual([
      { value: "", label: "Todos" },
      { value: "2026-12", label: "Dez 2026" },
      { value: "2027-02", label: "Fev 2027" },
    ]);
  });
  it("sem eventos fica só Todos", () => {
    expect(opcoesDeMes([])).toEqual([{ value: "", label: "Todos" }]);
  });
});

describe("abaInicial", () => {
  it("abre em Inscrições abertas quando há evento aberto", () => {
    expect(abaInicial([{ tab: "realizados" }, { tab: "abertas" }])).toBe("abertas");
  });
  it("abre na primeira aba com evento quando não há aberto", () => {
    expect(abaInicial([{ tab: "realizados" }, { tab: "replay" }])).toBe("replay");
    expect(abaInicial([{ tab: "realizados" }])).toBe("realizados");
  });
  it("sem eventos fica na aba padrão", () => {
    expect(abaInicial([])).toBe("abertas");
  });
});
