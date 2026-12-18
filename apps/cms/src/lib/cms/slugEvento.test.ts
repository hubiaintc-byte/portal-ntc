import { describe, expect, it } from "vitest";

import { ehSlugProvisorio, slugLivre, slugParaSalvar, slugProvisorio } from "./slugEvento";

describe("slugParaSalvar", () => {
  it("provisório + digitado igual ao atual: gera a partir do nome", () => {
    const atual = slugProvisorio(new Date(1000));
    expect(
      slugParaSalvar({ slugDigitado: atual, slugAtual: atual, nome: "Seminário de Gestão Escolar" }),
    ).toBe("seminario-de-gestao-escolar");
  });

  it("provisório + nome ainda 'Novo evento': mantém o provisório", () => {
    const atual = slugProvisorio(new Date(1000));
    expect(slugParaSalvar({ slugDigitado: atual, slugAtual: atual, nome: "Novo evento" })).toBe(atual);
  });

  it("slug definitivo + digitado igual + nome mudou: mantém o definitivo", () => {
    expect(
      slugParaSalvar({ slugDigitado: "seminario-x", slugAtual: "seminario-x", nome: "Outro nome" }),
    ).toBe("seminario-x");
  });

  it("digitado diferente do atual: normaliza o digitado", () => {
    expect(
      slugParaSalvar({ slugDigitado: "Meu Evento SP", slugAtual: "seminario-x", nome: "Qualquer" }),
    ).toBe("meu-evento-sp");
  });

  it("digitado vazio segue a regra de 'igual ao atual'", () => {
    expect(slugParaSalvar({ slugDigitado: "  ", slugAtual: "seminario-x", nome: "Outro" })).toBe("seminario-x");
    const prov = slugProvisorio(new Date(5));
    expect(slugParaSalvar({ slugDigitado: "", slugAtual: prov, nome: "Jornada Nova" })).toBe("jornada-nova");
  });
});

describe("slugProvisorio", () => {
  it("datas diferentes dão valores diferentes, ambos provisórios", () => {
    const a = slugProvisorio(new Date(1_000_000));
    const b = slugProvisorio(new Date(2_000_000));
    expect(a).not.toBe(b);
    expect(ehSlugProvisorio(a)).toBe(true);
    expect(ehSlugProvisorio(b)).toBe(true);
    expect(ehSlugProvisorio("seminario-x")).toBe(false);
  });

  it("tem o marcador de rascunho e o reconhecimento exige o formato exato", () => {
    expect(slugProvisorio(new Date(1_000_000))).toBe("novo-evento-rascunho-" + (1_000_000).toString(36));
    // Slugs que um editor poderia escolher não são confundidos com provisório.
    expect(ehSlugProvisorio("novo-evento-abc")).toBe(false);
    expect(ehSlugProvisorio("novo-evento-rascunho-")).toBe(false);
    expect(ehSlugProvisorio("novo-evento-rascunho-abc-sp")).toBe(false);
    expect(ehSlugProvisorio("x-novo-evento-rascunho-abc")).toBe(false);
  });

  it("slug escolhido parecido com o antigo prefixo não é regerado do nome", () => {
    expect(
      slugParaSalvar({ slugDigitado: "novo-evento-abc", slugAtual: "novo-evento-abc", nome: "Outro nome" }),
    ).toBe("novo-evento-abc");
  });
});

describe("slugLivre", () => {
  it("devolve o slug do nome quando ninguém o usa", () => {
    expect(slugLivre("Contratar para Não Faltar", [])).toBe("contratar-para-nao-faltar");
  });

  it("acrescenta -2 quando o slug do nome já existe", () => {
    expect(slugLivre("SICX e Compras Expressas", ["sicx-e-compras-expressas"])).toBe(
      "sicx-e-compras-expressas-2",
    );
  });

  it("pula os sufixos já usados", () => {
    expect(
      slugLivre("SICX e Compras Expressas", [
        "sicx-e-compras-expressas",
        "sicx-e-compras-expressas-2",
        "sicx-e-compras-expressas-3",
      ]),
    ).toBe("sicx-e-compras-expressas-4");
  });

  it("ignora slugs que só começam parecido", () => {
    expect(slugLivre("SICX", ["sicx-e-compras-expressas"])).toBe("sicx");
  });

  it("cai em evento quando o nome não gera slug", () => {
    expect(slugLivre("···", [])).toBe("evento");
  });
});
