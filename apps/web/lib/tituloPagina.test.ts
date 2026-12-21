import { describe, expect, it } from "vitest";

import { comMarca } from "./tituloPagina";

describe("comMarca", () => {
  it("acrescenta a marca quando falta", () => {
    expect(comMarca("EDUTEC · Programa")).toBe("EDUTEC · Programa · Grupo NTC");
  });
  it("não repete a marca", () => {
    expect(comMarca("Contato · Grupo NTC")).toBe("Contato · Grupo NTC");
    expect(comMarca("Grupo NTC · Inteligência institucional.")).toBe(
      "Grupo NTC · Inteligência institucional.",
    );
  });
  it("título vazio vira só a marca", () => {
    expect(comMarca("  ")).toBe("Grupo NTC");
  });
});
