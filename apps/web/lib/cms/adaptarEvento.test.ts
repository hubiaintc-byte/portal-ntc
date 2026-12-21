import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/payloadClient", () => ({ obterPayload: async () => ({ find: vi.fn() }) }));

import type { Evento as EventoCMS } from "@ntc/types/payload-types";

import { adaptarEvento } from "./eventos";

const CAPA =
  "https://irekejunwknguzdfszyi.supabase.co/storage/v1/object/public/ntc-portal-media/media/sicx-capa.jpg";
const FOLDER =
  "https://irekejunwknguzdfszyi.supabase.co/storage/v1/object/public/ntc-portal-media/media/folder-sicx.pdf";

/** Os campos do SICX como estão no banco (evento só do CMS, online). */
function sicx(extra: Partial<EventoCMS> = {}): EventoCMS {
  return {
    id: 14,
    nome: "SICX e Compras Expressas",
    eyebrow: "AGIR · SEMINÁRIO NACIONAL · 2027",
    slug: "sicx-e-compras-expressas",
    area: { id: 2, nome: "NTC Gestão Pública", sigla: "gestao-publica" },
    imagemCapa: { id: 120, url: CAPA },
    folderPdf: { id: 116, url: FOLDER },
    dataInicio: "2027-01-27T00:00:00.000Z",
    dataFim: "2027-01-27T00:00:00.000Z",
    modalidade: "online",
    local: { nomeLocal: "EventON NTC", endereco: "", cidade: "", estado: "" },
    cargaHoraria: "8 horas · quatro sessões",
    resumo: "Preparação, governança e segurança no novo ambiente das contratações públicas",
    valor: "R$ 1.670",
    inscricaoAberta: true,
    replayDisponivel: true,
    programacaoDetalhada: [
      { horario: "Sessão 01", titulo: "Governança e riscos", descricao: "com Benjamin Zymler" },
      { horario: "Sessão 02", titulo: "Estrutura jurídica", descricao: "com José Anacleto" },
    ],
    ...extra,
  } as unknown as EventoCMS;
}

const urlOtimizada = (w: number) => `/_next/image?url=${encodeURIComponent(CAPA)}&w=${w}&q=75`;

describe("adaptarEvento — evento cadastrado só no CMS", () => {
  it("usa a capa do cadastro no topo e no card lateral", () => {
    const e = adaptarEvento(sicx());
    expect(e.hero.bgUrl).toBe(urlOtimizada(1920));
    expect(e.sidebar.coverImg).toBe(urlOtimizada(828));
  });

  it("sem capa, o topo fica com a foto padrão e o card lateral com a foto da vertical", () => {
    const e = adaptarEvento(sicx({ imagemCapa: 120 }));
    expect(e.hero.bgUrl).toBeUndefined();
    expect(e.sidebar.coverImg).toBe("/img/fotos/_optimized/area-gestao-publica.1920.webp");
  });

  it("monta a barra de informações com data, modalidade, carga horária e valor do cadastro", () => {
    const e = adaptarEvento(sicx());
    expect(e.metas).toEqual([
      { label: "Quando", value: "27 · Janeiro", valueSub: "2027 · Quarta-feira" },
      { label: "Modalidade", value: "Online ao vivo + replay", valueSub: "EventON NTC" },
      { label: "Carga horária", value: "8 horas", valueSub: "quatro sessões" },
      { label: "Inscrição individual", value: "R$ 1.670", valueSub: "" },
      { label: "Equipes / órgãos", value: "Sob consulta", valueSub: "" },
    ]);
  });

  it("data legível e calendário vêm da data do cadastro", () => {
    const e = adaptarEvento(sicx());
    expect(e.dataEvento).toBe("27 de janeiro de 2027");
    expect(e.agendaIcs.startISO).toBe("20270127T080000");
    expect(e.agendaIcs.endISO).toBe("20270127T180000");
  });

  it("card lateral com as linhas, o prazo e os botões de inscrição", () => {
    const e = adaptarEvento(sicx());
    expect(e.sidebar.status).toBe("Inscrições abertas");
    expect(e.sidebar.rows).toEqual([
      { label: "Quando", value: "27 · Jan · 2027" },
      { label: "Modalidade", value: "Online ao vivo + replay" },
      { label: "Carga horária", value: "8 horas · quatro sessões" },
      { label: "Plataforma", value: "EventON NTC" },
      { label: "Individual", value: "R$ 1.670", price: true },
      { label: "Equipes / órgãos", value: "Sob consulta" },
    ]);
    expect(e.sidebar.countdown.deadline).toBe("2027-01-27T08:00:00-03:00");
    expect(e.sidebar.acoes.map((a) => a.texto)).toEqual([
      "Inscrever-se",
      "Inscrever equipe ou grupo institucional",
    ]);
  });

  it("botões do topo: inscrição pelo contato, folder do cadastro e equipe", () => {
    const e = adaptarEvento(sicx());
    expect(e.hero.ctas.map((c) => [c.texto, c.href])).toEqual([
      [
        "Inscrever-se",
        "/contato?evento=SICX+e+Compras+Expressas&evento_url=%2Fagenda%2Fsicx-e-compras-expressas",
      ],
      ["Baixar folder", FOLDER],
      [
        "Inscrever equipe ou grupo",
        "/contato?evento=SICX+e+Compras+Expressas&evento_url=%2Fagenda%2Fsicx-e-compras-expressas#tab-equipe",
      ],
    ]);
  });

  it("link de inscrição externa, quando há, vence o contato", () => {
    const e = adaptarEvento(sicx({ linkInscricaoExterna: "https://sympla.com.br/sicx" }));
    expect(e.hero.ctas[0]?.href).toBe("https://sympla.com.br/sicx");
    expect(e.sidebar.acoes[0]?.href).toBe("https://sympla.com.br/sicx");
  });

  it("sem valor, o investimento sai como sob consulta", () => {
    const e = adaptarEvento(sicx({ valor: "" }));
    expect(e.metas[3]).toEqual({ label: "Inscrição individual", value: "Sob consulta", valueSub: "" });
  });

  it("programação detalhada do cadastro vira as sessões da página", () => {
    const e = adaptarEvento(sicx());
    expect(e.programacao.dias).toHaveLength(1);
    expect(e.programacao.dias[0]?.rows).toEqual([
      { time: "Sessão 01", titulo: "Governança e riscos", descricao: "com Benjamin Zymler" },
      { time: "Sessão 02", titulo: "Estrutura jurídica", descricao: "com José Anacleto" },
    ]);
  });

  it("presencial: a barra mostra cidade/UF e o card lateral, Onde", () => {
    const e = adaptarEvento(
      sicx({
        modalidade: "presencial",
        local: { nomeLocal: "Hotel X", endereco: "Rua 1", cidade: "Brasília", estado: "DF" },
      }),
    );
    expect(e.metas[1]).toEqual({ label: "Modalidade", value: "Presencial", valueSub: "Brasília · DF" });
    expect(e.sidebar.rows[3]).toEqual({ label: "Onde", value: "Brasília · DF" });
  });
});
