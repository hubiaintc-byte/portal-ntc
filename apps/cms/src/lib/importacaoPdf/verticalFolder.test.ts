import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parsearFolderEvento } from "./parsearFolderEvento";
import { areaDaVertical, verticalDaCapa } from "./verticalFolder";

function capa(slug: string): string {
  const bruto = readFileSync(join(__dirname, "__fixtures__", `${slug}.json`), "utf8");
  return (JSON.parse(bruto) as { paginas: string[] }).paginas[0] ?? "";
}

const AREAS = [
  { id: "1", nome: "NTC Educação" },
  { id: "2", nome: "NTC Gestão Pública" },
  { id: "3", nome: "NTC Saúde" },
];

describe("verticalDaCapa", () => {
  it("lê a marca da vertical nos dois moldes", () => {
    expect(verticalDaCapa(capa("edutec-m01"))).toBe("educacao");
    expect(verticalDaCapa(capa("proge-m01"))).toBe("educacao");
    expect(verticalDaCapa(capa("agir-sicx"))).toBe("gestao-publica");
  });

  it("não confunde 'saúde pública' do subtítulo com a marca NTC Saúde", () => {
    expect(verticalDaCapa(capa("agir-contratar"))).toBe("gestao-publica");
  });

  it("capa sem marca devolve null", () => {
    expect(verticalDaCapa("")).toBeNull();
    expect(verticalDaCapa("Seminário sobre saúde e educação")).toBeNull();
  });

  it("o parser expõe a vertical", () => {
    expect(parsearFolderEvento([capa("agir-sicx")]).vertical).toBe("gestao-publica");
    expect(parsearFolderEvento([capa("edutec-m01")]).vertical).toBe("educacao");
  });
});

describe("areaDaVertical", () => {
  it("acha a área pelo nome cadastrado", () => {
    expect(areaDaVertical("gestao-publica", AREAS)).toBe("2");
    expect(areaDaVertical("saude", AREAS)).toBe("3");
  });

  it("sem vertical ou sem área correspondente devolve null", () => {
    expect(areaDaVertical(null, AREAS)).toBeNull();
    expect(areaDaVertical("educacao", [{ id: "9", nome: "Outra" }])).toBeNull();
  });
});
