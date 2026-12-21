import { beforeEach, describe, expect, it, vi } from "vitest";

const find = vi.hoisted(() => vi.fn());
vi.mock("@/lib/payloadClient", () => ({ obterPayload: async () => ({ find }) }));

import { fetchEvento, listarEventosSoDoCms } from "./eventos";
import { buscarOverride } from "./overrideEventoOnline";

const SO_PUBLICADO = { _status: { equals: "published" } };

describe("leitura de eventos pelo site", () => {
  beforeEach(() => {
    find.mockReset();
  });

  it("fetchEvento consulta só eventos publicados e devolve null se não houver", async () => {
    find.mockResolvedValue({ docs: [] });
    await expect(fetchEvento("novo-evento-rascunho-abc")).resolves.toBeNull();
    const args = find.mock.calls[0]?.[0];
    expect(args.collection).toBe("eventos");
    expect(args.where.and).toContainEqual(SO_PUBLICADO);
    expect(args.where.and).toContainEqual({ slug: { equals: "novo-evento-rascunho-abc" } });
    expect(args.draft).toBeUndefined();
  });

  it("listarEventosSoDoCms lê só publicados, fora dos estáticos, e monta o card", async () => {
    find.mockResolvedValue({
      docs: [
        {
          id: 14,
          nome: "SICX e Compras Expressas",
          slug: "sicx-e-compras-expressas",
          area: { id: 2, nome: "NTC Gestão Pública", sigla: "gestao-publica" },
          imagemCapa: 120,
          dataInicio: "2027-01-27T00:00:00.000Z",
          modalidade: "online",
          cargaHoraria: "8 horas",
          resumo: "Resumo",
        },
        {
          id: 15,
          nome: "Sem data",
          slug: "sem-data",
          area: 1,
          dataInicio: "",
          modalidade: "online",
        },
      ],
    });
    const lista = await listarEventosSoDoCms(["edutec-m01-2026"]);
    const args = find.mock.calls[0]?.[0];
    expect(args.where.and).toContainEqual(SO_PUBLICADO);
    expect(args.where.and).toContainEqual({ slug: { not_in: ["edutec-m01-2026"] } });
    expect(args.draft).toBeUndefined();
    expect(lista.map((e) => e.slug)).toEqual(["sicx-e-compras-expressas"]);
    expect(lista[0]?.area).toBe("gov");
    expect(lista[0]?.card?.deadlineIso).toBe("2027-01-27");
  });

  it("listarEventosSoDoCms deixa fora a inscrição fechada, salvo se pedido", async () => {
    const FECHADA = { inscricaoAberta: { not_equals: false } };
    find.mockResolvedValue({ docs: [] });
    await listarEventosSoDoCms([]);
    expect(find.mock.calls[0]?.[0].where.and).toContainEqual(FECHADA);
    await listarEventosSoDoCms([], { incluirInscricoesFechadas: true });
    expect(find.mock.calls[1]?.[0].where.and).not.toContainEqual(FECHADA);
  });

  it("listarEventosSoDoCms devolve [] se o CMS falhar", async () => {
    find.mockRejectedValue(new Error("fora do ar"));
    await expect(listarEventosSoDoCms([])).resolves.toEqual([]);
  });

  it("buscarOverride consulta só eventos publicados", async () => {
    find.mockResolvedValue({ docs: [] });
    await expect(buscarOverride("edutec-m01-2026")).resolves.toBeNull();
    const args = find.mock.calls[0]?.[0];
    expect(args.where.and).toContainEqual(SO_PUBLICADO);
    expect(args.draft).toBeUndefined();
  });
});
