import type { Evento as EventoCMS } from "@ntc/types/payload-types";
import { describe, expect, it } from "vitest";

import { montarCardDoCms, valorEmReais } from "./cardDoCms";

const CAPA =
  "https://irekejunwknguzdfszyi.supabase.co/storage/v1/object/public/ntc-portal-media/capa.png";

function evento(parcial: Partial<EventoCMS>): EventoCMS {
  return {
    id: 14,
    nome: "SICX e Compras Expressas",
    slug: "sicx-e-compras-expressas",
    eyebrow: "AGIR · SEMINÁRIO NACIONAL · 2027",
    area: { id: 2, nome: "NTC Gestão Pública", sigla: "gestao-publica" },
    imagemCapa: { id: 120, url: CAPA },
    dataInicio: "2027-01-27T00:00:00.000Z",
    dataFim: "2027-01-27T00:00:00.000Z",
    modalidade: "online",
    cargaHoraria: "8 horas · quatro sessões",
    resumo: "Preparação, governança e segurança no novo ambiente das contratações públicas",
    valor: "R$ 1.670",
    palestrantes: [
      { id: 1, nome: "José Anacleto Abduch Santos" },
      { id: 2, nome: "Benjamin Zymler" },
      { id: 3, nome: "Tatiana Camarão" },
    ],
    ...parcial,
  } as unknown as EventoCMS;
}

describe("valorEmReais", () => {
  it("lê o texto do CMS em reais", () => {
    expect(valorEmReais("R$ 1.670")).toBe(1670);
    expect(valorEmReais("R$ 1.470,50")).toBe(1470.5);
    expect(valorEmReais("Gratuito")).toBe(0);
    expect(valorEmReais(null)).toBe(0);
  });
});

describe("montarCardDoCms", () => {
  it("monta o card do SICX só com dados do CMS", () => {
    const card = montarCardDoCms(evento({}));
    expect(card).not.toBeNull();
    expect(card).toMatchObject({
      programaSlug: "",
      formatoCard: "seminario",
      formatoLabel: "Seminário",
      cidade: "",
      valorReais: 1670,
      deadlineIso: "2027-01-27",
      precoIndividualLabel: "R$ 1.670",
      precoEquipesLabel: "Sob consulta",
      modalidadeLabel: "Online ao vivo",
      metaEssenciais: ["8 horas · quatro sessões", "Online"],
      coordenacaoNomes:
        "NTC Gestão Pública · José Anacleto Abduch Santos, Benjamin Zymler e Tatiana Camarão",
      destaqueHome: false,
      diaDataBloco: "27",
      mesAnoDataBloco: "Jan · 2027",
    });
    expect(card?.diaFimDataBloco).toBeUndefined();
    expect(card?.imagemUrl).toContain("/_next/image?url=");
    expect(card?.keywords).toContain("sicx");
  });

  it("usa a sigla e o endereço do programa quando há programa vinculado", () => {
    const card = montarCardDoCms(
      evento({ programa: { id: 11, sigla: "AGIP", slug: "agip" } as EventoCMS["programa"] }),
    );
    expect(card?.programaSlug).toBe("AGIP");
    expect(card?.programaHref).toBe("/programas/agip");
  });

  it("sem capa cai na foto da vertical", () => {
    const card = montarCardDoCms(evento({ imagemCapa: 120 }));
    expect(card?.imagemUrl).toBe("/img/fotos/_optimized/area-gestao-publica.1920.webp");
  });

  it("sem valor mostra 'Sob consulta' e replay entra no rótulo", () => {
    const card = montarCardDoCms(evento({ valor: null, replayDisponivel: true }));
    expect(card?.precoIndividualLabel).toBe("Sob consulta");
    expect(card?.modalidadeLabel).toBe("Online ao vivo + replay");
  });

  it("presencial mostra cidade/UF e evento de dois dias tem intervalo", () => {
    const card = montarCardDoCms(
      evento({
        modalidade: "presencial",
        local: { cidade: "Brasília", estado: "DF" },
        dataFim: "2027-01-28T00:00:00.000Z",
        eyebrow: "Oficina",
      }),
    );
    expect(card?.modalidadeLabel).toBe("Presencial");
    expect(card?.metaEssenciais[1]).toBe("Brasília/DF");
    expect(card?.diaFimDataBloco).toBe("28");
    expect(card?.formatoCard).toBe("oficina");
  });

  it("sem formato no cadastro o card fica sem formato (não presume Seminário)", () => {
    const card = montarCardDoCms(evento({ eyebrow: "AGIP · São Paulo", nome: "Integridade nas contratações" }));
    expect(card?.formatoCard).toBe("");
    expect(card?.formatoLabel).toBe("");
  });

  it("sem data de início não gera card", () => {
    expect(montarCardDoCms(evento({ dataInicio: "" }))).toBeNull();
  });
});
