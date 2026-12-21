import type { Evento as EventoCMS } from "@ntc/types/payload-types";
import { describe, expect, it } from "vitest";

import type { Evento } from "@/app/(capacitacao)/agenda/[slug]/conteudoEventos";

import { paraCartaoAgenda } from "./adaptarParaCard";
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

  it("programa e cidade viram valores dos filtros da agenda", () => {
    const card = montarCardDoCms(
      evento({
        modalidade: "hibrido",
        local: { cidade: "São Paulo", estado: "SP" },
        programa: { id: 9, sigla: "PROAPS+", slug: "proaps-plus" } as EventoCMS["programa"],
      }),
    );
    expect(card?.programaSlug).toBe("PROAPS+");
    expect(card?.programaFiltro).toBe("PROAPS");
    expect(card?.programaHref).toBe("/programas/proaps-plus");
    expect(card?.cidade).toBe("sp");
  });

  it("filtro de programa segue o endereço, não a sigla digitada", () => {
    const card = montarCardDoCms(
      evento({ programa: { id: 11, sigla: "AGIR", slug: "agip" } as EventoCMS["programa"] }),
    );
    expect(card?.programaFiltro).toBe("AGIP");
  });

  it("online não tem cidade no filtro; carga horária vem do texto", () => {
    const card = montarCardDoCms(evento({ local: { cidade: "Brasília" } }));
    expect(card?.cidade).toBe("");
    expect(card?.cargaHorariaHoras).toBe(8);
  });

  it("formatos além de seminário, oficina e curso", () => {
    expect(montarCardDoCms(evento({ eyebrow: "Jornada nacional" }))?.formatoCard).toBe("jornada");
    expect(montarCardDoCms(evento({ eyebrow: "Simpósio" }))?.formatoLabel).toBe("Simpósio");
  });

  it("palestrante oculto do site fica fora da coordenação", () => {
    const card = montarCardDoCms(
      evento({
        palestrantes: [
          { id: 1, nome: "Visível" },
          { id: 2, nome: "Oculto", ocultarDoSite: true },
        ] as EventoCMS["palestrantes"],
      }),
    );
    expect(card?.coordenacaoNomes).toBe("NTC Gestão Pública · Visível");
  });

  it("título vai escapado e inscrição fechada é marcada", () => {
    const card = montarCardDoCms(evento({ nome: "A <b>&</b>", inscricaoAberta: false }));
    expect(card?.tituloHtml).toBe("A &lt;b&gt;&amp;&lt;/b&gt;");
    expect(card?.inscricoesFechadas).toBe(true);
  });

  it("sem data de início não gera card", () => {
    expect(montarCardDoCms(evento({ dataInicio: "" }))).toBeNull();
  });
});

describe("paraCartaoAgenda com card do CMS", () => {
  function eventoComCard(parcial: Partial<EventoCMS>): Evento {
    const card = montarCardDoCms(evento(parcial));
    return {
      slug: "sicx-e-compras-expressas",
      titulo: parcial.nome ?? "SICX e Compras Expressas",
      area: "gov",
      formato: parcial.modalidade ?? "online",
      card: card ?? undefined,
    } as unknown as Evento;
  }

  it("leva filtros, carga horária e título escapado para o cartão", () => {
    const c = paraCartaoAgenda(
      eventoComCard({
        nome: "A & B",
        modalidade: "presencial",
        local: { cidade: "Recife", estado: "PE" },
        cargaHoraria: "16 horas",
        programa: { id: 11, sigla: "AGIR", slug: "agip" } as EventoCMS["programa"],
      }),
      7,
    );
    expect(c).toMatchObject({
      ordem: 7,
      programa: "AGIP",
      cidade: "recife",
      cargaHorariaHoras: 16,
      tituloHtml: "A &amp; B",
      tab: "abertas",
      modalidadeClasseExtra: "presencial",
    });
    expect(c?.programaBinding.href).toBe("/programas/agip");
  });

  it("inscrição fechada vai para Em breve", () => {
    const c = paraCartaoAgenda(eventoComCard({ inscricaoAberta: false }), 1);
    expect(c?.tab).toBe("em-breve");
    expect(c?.status).toBe("em-breve");
    expect(c?.selo).toEqual({ texto: "Em breve", classe: "status-soon" });
  });
});
