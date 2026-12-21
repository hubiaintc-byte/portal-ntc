import type { Evento as EventoCMS } from "@ntc/types/payload-types";
import { beforeEach, describe, expect, it, vi } from "vitest";

const find = vi.hoisted(() => vi.fn());
vi.mock("@/lib/payloadClient", () => ({ obterPayload: async () => ({ find }) }));

import { cartaoAgendaDoCms, listarCartoesAgendaDoCms } from "./eventosAgenda";

function evento(parcial: Partial<EventoCMS>): EventoCMS {
  return {
    id: 1,
    nome: "SICX e Compras Expressas",
    slug: "sicx-e-compras-expressas",
    eyebrow: "AGIR · SEMINÁRIO NACIONAL · 2027",
    area: { id: 2, sigla: "gestao-publica" },
    imagemCapa: { id: 3, url: "/api/media/file/capa.jpg" },
    dataInicio: "2027-01-27T11:00:00.000Z",
    dataFim: "2027-01-27T11:00:00.000Z",
    modalidade: "online",
    cargaHoraria: "8 horas · quatro sessões",
    resumo: "Resumo",
    valor: "R$ 1.670",
    inscricaoAberta: true,
    replayDisponivel: true,
    updatedAt: "",
    createdAt: "",
    ...parcial,
  } as EventoCMS;
}

describe("cartaoAgendaDoCms", () => {
  it("monta o card com o que o cadastro informa", () => {
    const c = cartaoAgendaDoCms(evento({}), 6);
    expect(c.ordem).toBe(6);
    expect(c.area).toBe("gov");
    expect(c.mes).toBe("2027-01");
    expect(c.dataIso).toBe("2027-01-27");
    expect(c.formato).toBe("seminario");
    expect(c.formatoLabel).toBe("Seminário");
    expect(c.modalidadeLabel).toBe("Online ao vivo + replay");
    expect(c.valorReais).toBe(1670);
    expect(c.precoIndividualLabel).toBe("R$ 1.670");
    expect(c.cargaHorariaHoras).toBe(8);
    expect(c.tab).toBe("abertas");
    expect(c.linkDetalhes.href).toBe("/agenda/sicx-e-compras-expressas");
    expect(c.dataBloco).toEqual({ tipo: "single", dia: "27", mesAno: "Jan · 2027" });
  });

  it("deixa vazio o que o cadastro não informa", () => {
    const c = cartaoAgendaDoCms(evento({ eyebrow: null, nome: "Integridade", valor: null }), 1);
    expect(c.formato).toBe("");
    expect(c.formatoLabel).toBe("");
    expect(c.programa).toBe("");
    expect(c.programaBinding.sigla).toBe("");
    expect(c.coordenacaoNomes).toBe("");
    expect(c.precoIndividualLabel).toBe("Sob consulta");
  });

  it("programa e cidade viram valores dos filtros", () => {
    const c = cartaoAgendaDoCms(
      evento({
        modalidade: "hibrido",
        local: { cidade: "São Paulo", estado: "SP" },
        programa: { id: 9, sigla: "PROAPS+", slug: "proaps-plus" } as EventoCMS["programa"],
        dataFim: "2027-03-12T11:00:00.000Z",
        dataInicio: "2027-03-10T11:00:00.000Z",
      }),
      1,
    );
    expect(c.programa).toBe("PROAPS");
    expect(c.programaBinding.href).toBe("/programas/proaps-plus");
    expect(c.cidade).toBe("sp");
    expect(c.modalidadeClasseExtra).toBe("hibrido");
    expect(c.metaEssenciais[1]).toBe("São Paulo · SP");
    expect(c.dataBloco.tipo).toBe("range");
  });

  it("inscrição fechada vai para Em breve e o título é escapado", () => {
    const c = cartaoAgendaDoCms(evento({ inscricaoAberta: false, nome: "A <b>&</b>" }), 1);
    expect(c.tab).toBe("em-breve");
    expect(c.tituloHtml).toBe("A &lt;b&gt;&amp;&lt;/b&gt;");
  });
});

describe("listarCartoesAgendaDoCms", () => {
  beforeEach(() => {
    find.mockReset();
  });

  it("lê só publicados e pula os slugs já listados", async () => {
    find.mockResolvedValue({ docs: [evento({ slug: "edutec-m01-2026" }), evento({})] });
    const cards = await listarCartoesAgendaDoCms(new Set(["edutec-m01-2026"]), 6);
    expect(find.mock.calls[0]?.[0].where).toEqual({ _status: { equals: "published" } });
    expect(cards.map((c) => c.linkDetalhes.href)).toEqual(["/agenda/sicx-e-compras-expressas"]);
    expect(cards[0]?.ordem).toBe(6);
  });

  it("CMS fora do ar devolve lista vazia", async () => {
    find.mockImplementation(async () => {
      throw new Error("sem banco");
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cards = await listarCartoesAgendaDoCms(new Set(), 1);
    expect(cards).toEqual([]);
  });
});
