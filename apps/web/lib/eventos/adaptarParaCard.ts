import type {
  CartaoEvento,
  ProgramaSlug,
} from "@/app/(capacitacao)/agenda/conteudoAgenda";
import type {
  Evento,
} from "@/app/(capacitacao)/agenda/[slug]/conteudoEventos";
import type {
  EventoCard,
  EventoCardSecundario,
} from "@/app/(home)/conteudoFallback";

/**
 * Adapters: derivam os shapes de card (Home e Agenda) a partir dos eventos
 * reais de EVENTOS_AGENDA. Fonte única — adicionar/editar evento mexe num lugar.
 * Eventos sem bloco `card` retornam null (não entram nas listagens).
 */

function areaLabel(a: "edu" | "gov" | "sau"): string {
  return a === "edu"
    ? "NTC Educação"
    : a === "gov"
      ? "NTC Gestão Pública"
      : "NTC Saúde";
}

type CardEvento = NonNullable<Evento["card"]>;

/** Página do programa do card ("" quando o evento não tem programa vinculado). */
function hrefPrograma(c: CardEvento): string {
  if (!c.programaSlug) return "";
  return c.programaHref ?? `/programas/${c.programaSlug.toLowerCase()}`;
}

const PROGRAMAS_DO_FILTRO: readonly string[] = [
  "EDUTEC", "PEAR", "PEI", "PROGE", "PROGIR", "EGIDE", "VIVAESCOLA", "PINEI", "FUTURA",
  "AGIP", "LIDERA", "SIGA", "SIGS", "PROAPS", "PROSUS",
] satisfies readonly ProgramaSlug[];

/** Sigla do card como valor do filtro de programa da agenda ("" se não estiver no filtro). */
function programaDoFiltro(sigla: string): ProgramaSlug | "" {
  return PROGRAMAS_DO_FILTRO.includes(sigla) ? (sigla as ProgramaSlug) : "";
}

/** Bloco de data dos cards da Home: intervalo quando o evento tem mais de um dia. */
function dataCardHome(c: CardEvento): EventoCard["data"] {
  return c.diaFimDataBloco
    ? { variante: "range", diasInicio: c.diaDataBloco, diasFim: c.diaFimDataBloco, monYr: c.mesAnoDataBloco }
    : { variante: "single", dia: c.diaDataBloco, monYr: c.mesAnoDataBloco };
}

export function paraCardHomePrincipal(e: Evento): EventoCard | null {
  const c = e.card;
  if (!c) return null;
  return {
    area: e.area,
    destaque: c.flags.includes("destaque_editorial"),
    statusTag: { rotulo: "Inscrições abertas", tipo: "open" },
    imagemSrc: c.imagemUrl,
    data: dataCardHome(c),
    modalidade: { texto: c.modalidadeLabel },
    programLink: [c.formatoLabel, areaLabel(e.area)].filter(Boolean).join(" · "),
    titulo: e.titulo,
    coordenacao: { label: "Coordenação", nomes: c.coordenacaoNomes },
    meta: { ch: c.metaEssenciais[0], local: c.metaEssenciais[1] },
    programaBinding: {
      sigla: c.programaSlug,
      href: hrefPrograma(c),
    },
    precoIndividual: c.precoIndividualLabel,
    precoInstitucional: c.precoEquipesLabel,
    ctas: {
      principal: { rotulo: "Inscrever-se", href: `/agenda/${e.slug}` },
      detalhes: { rotulo: "Ver detalhes", href: `/agenda/${e.slug}` },
      grupo: {
        rotulo: "Proposta para grupo",
        href: `/contato?evento=${encodeURIComponent(e.titulo)}`,
      },
    },
  };
}

export function paraCardHomeSecundario(e: Evento): EventoCardSecundario | null {
  const c = e.card;
  if (!c) return null;
  return {
    area: e.area,
    imagemSrc: c.imagemUrl,
    data: dataCardHome(c),
    programa: [c.formatoLabel, areaLabel(e.area)].filter(Boolean).join(" · "),
    titulo: e.titulo,
    bindingSigla: c.programaSlug,
    metaCompleto: `${c.modalidadeLabel} · ${c.metaEssenciais[0]} · ${c.precoIndividualLabel}`,
    preco: c.precoIndividualLabel,
    ctaRotulo: "Ver detalhes",
    ctaHref: `/agenda/${e.slug}`,
  };
}

export function paraCartaoAgenda(e: Evento, ordem: number): CartaoEvento | null {
  const c = e.card;
  if (!c) return null;
  return {
    ordem,
    area: e.area,
    programa: c.programaFiltro ?? programaDoFiltro(c.programaSlug),
    formato: c.formatoCard,
    modalidade: e.formato,
    cidade: c.cidade,
    mes: c.deadlineIso.slice(0, 7),
    cargaHorariaHoras: c.cargaHorariaHoras ?? 8,
    valorReais: c.valorReais,
    dataIso: c.deadlineIso,
    deadlineIso: c.deadlineIso,
    tab: c.inscricoesFechadas ? "em-breve" : "abertas",
    flags: [],
    keywords: c.keywords,
    status: c.inscricoesFechadas ? "em-breve" : "abertas",
    selo: c.inscricoesFechadas
      ? { texto: "Em breve", classe: "status-soon" }
      : { texto: "Inscrições abertas", classe: "status-open" },
    imagemUrl: c.imagemUrl,
    dataBloco: c.diaFimDataBloco
      ? { tipo: "range", diaInicio: c.diaDataBloco, diaFim: c.diaFimDataBloco, mesAno: c.mesAnoDataBloco }
      : { tipo: "single", dia: c.diaDataBloco, mesAno: c.mesAnoDataBloco },
    modalidadeLabel: c.modalidadeLabel,
    ...(e.formato !== "online" ? { modalidadeClasseExtra: e.formato } : {}),
    formatoLabel: c.formatoLabel,
    areaLabel: areaLabel(e.area),
    tituloHtml: c.tituloHtml ?? e.titulo,
    coordenacaoNomes: c.coordenacaoNomes,
    metaEssenciais: c.metaEssenciais,
    precoIndividualLabel: c.precoIndividualLabel,
    precoEquipesLabel: c.precoEquipesLabel,
    programaBinding: {
      sigla: c.programaSlug,
      href: hrefPrograma(c),
      cmsLink: `programa-${c.programaSlug}`,
    },
    ctaInscrever: {
      texto: "Inscrever-se",
      href: `/agenda/${e.slug}`,
      cmsLink: `inscricao-${e.slug}`,
      track: "cta_inscrever",
    },
    linkDetalhes: {
      texto: "Ver detalhes",
      href: `/agenda/${e.slug}`,
      cmsLink: `detalhes-${e.slug}`,
      track: "event_card_detail",
    },
    linkInscreverEquipe: {
      texto: "Inscrever equipe",
      href: `/contato?evento=${encodeURIComponent(e.titulo)}`,
      cmsLink: `proposta-grupo-${e.slug}`,
      track: "cta_proposta_grupo",
    },
  };
}
