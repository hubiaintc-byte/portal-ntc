import type { Area, Especialista, Evento as EventoCMS, Programa } from "@ntc/types/payload-types";

import type { CardEvento } from "@/app/(capacitacao)/agenda/[slug]/conteudoEventos";
import {
  type CidadeSlug,
  FILTRO_PROGRAMA_GROUPS,
  type ProgramaSlug,
} from "@/app/(capacitacao)/agenda/conteudoAgenda";
import { derivarDatasEvento } from "@/lib/cms/derivarDatasEvento";
import { imagemOtimizada } from "@/lib/imagemOtimizada";

/**
 * Card de listagem de um evento que existe só no CMS — sem versão estática em
 * EVENTOS_AGENDA. Fonte única: a Home e a Agenda montam o card daqui e o
 * convertem com os adaptadores de `adaptarParaCard.ts`. Tudo vem dos campos
 * do evento; o que o cadastro não informa (formato, programa) fica vazio e o
 * card esconde o trecho — nada de texto institucional inventado. Sem data de
 * início → null (não lista).
 */

export const FOTO_DA_VERTICAL: Record<Area["sigla"], string> = {
  educacao: "/img/fotos/_optimized/area-educacao.1920.webp",
  "gestao-publica": "/img/fotos/_optimized/area-gestao-publica.1920.webp",
  saude: "/img/fotos/_optimized/area-saude.1920.webp",
};

const FORMATOS: Array<{ chave: Exclude<CardEvento["formatoCard"], "">; rotulo: string; padrao: RegExp }> = [
  { chave: "seminario", rotulo: "Seminário", padrao: /semin[aá]rio/i },
  { chave: "oficina", rotulo: "Oficina", padrao: /oficina/i },
  { chave: "curso", rotulo: "Curso", padrao: /curso/i },
  { chave: "jornada", rotulo: "Jornada", padrao: /jornada/i },
  { chave: "simposio", rotulo: "Simpósio", padrao: /simp[oó]sio/i },
  { chave: "congresso", rotulo: "Congresso", padrao: /congresso/i },
];

const CIDADES: Array<{ slug: Exclude<CidadeSlug, "">; padrao: RegExp }> = [
  { slug: "brasilia", padrao: /bras[ií]lia/i },
  { slug: "sp", padrao: /s[aã]o paulo/i },
  { slug: "recife", padrao: /recife/i },
  { slug: "salvador", padrao: /salvador/i },
  { slug: "fortaleza", padrao: /fortaleza/i },
];

/** Cidade do cadastro como valor do filtro da agenda ("" se não estiver no filtro). */
function cidadeDoFiltro(cidade: string | null | undefined): CidadeSlug {
  if (!cidade) return "";
  return CIDADES.find((c) => c.padrao.test(cidade))?.slug ?? "";
}

const PROGRAMAS_DO_FILTRO = new Set<string>(
  FILTRO_PROGRAMA_GROUPS.flatMap((g) => g.opcoes.map((o) => o.value)),
);

/**
 * Valor do filtro "Programa" a partir do endereço do programa, não da sigla
 * ("proaps-plus" → "PROAPS"; o endereço é estável, a sigla é texto livre).
 */
function programaDoFiltro(p: Programa | null): ProgramaSlug | "" {
  if (!p?.slug) return "";
  const valor = p.slug.replace(/-plus$/, "").toUpperCase();
  return PROGRAMAS_DO_FILTRO.has(valor) ? (valor as ProgramaSlug) : "";
}

/** Primeiro número do texto ("8 horas · quatro sessões" → 8); 0 se não houver. */
function primeiroNumero(texto: string | null | undefined): number {
  const m = /\d+(?:,\d+)?/.exec(texto ?? "");
  return m ? Number(m[0].replace(",", ".")) : 0;
}

/** O título vai ao card por innerHTML (os estáticos têm tags); o do CMS é texto puro. */
function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** "R$ 1.670" → 1670 · "R$ 1.470,50" → 1470.5 · "Gratuito"/vazio → 0. */
export function valorEmReais(valor: string | null | undefined): number {
  const numero = (valor ?? "").replace(/[^\d,]/g, "").replace(",", ".");
  const lido = Number.parseFloat(numero);
  return Number.isFinite(lido) ? lido : 0;
}

function juntarNomes(nomes: string[]): string {
  if (nomes.length <= 1) return nomes.join("");
  return `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
}

function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** "Online ao vivo + replay" · "Online ao vivo" · "Híbrido" · "Presencial". */
export function rotuloModalidade(doc: Pick<EventoCMS, "modalidade" | "replayDisponivel">): string {
  if (doc.modalidade === "online") {
    return doc.replayDisponivel ? "Online ao vivo + replay" : "Online ao vivo";
  }
  return doc.modalidade === "hibrido" ? "Híbrido" : "Presencial";
}

export function montarCardDoCms(doc: EventoCMS): CardEvento | null {
  if (!doc.dataInicio) return null;

  const area = typeof doc.area === "object" && doc.area !== null ? doc.area : null;
  const programa =
    typeof doc.programa === "object" && doc.programa !== null ? (doc.programa as Programa) : null;
  const capa =
    typeof doc.imagemCapa === "object" && doc.imagemCapa !== null ? doc.imagemCapa.url : null;

  // Formato só quando o cadastro o nomeia (sobretítulo ou nome); senão fica
  // vazio e o card mostra só a área — não se presume "Seminário".
  const formato = FORMATOS.find((f) => f.padrao.test(`${doc.eyebrow ?? ""} ${doc.nome}`)) ?? {
    chave: "" as const,
    rotulo: "",
  };
  const datas = derivarDatasEvento(doc.dataInicio, doc.dataFim ?? undefined);

  const palestrantes = (doc.palestrantes ?? [])
    .filter((p): p is Especialista => typeof p === "object" && p !== null && !p.ocultarDoSite)
    .map((p) => p.nome)
    .filter(Boolean);
  const coordenacaoNomes = [area?.nome, juntarNomes(palestrantes)].filter(Boolean).join(" · ");

  const modalidadeLabel = rotuloModalidade(doc);

  const cidadeUf = [doc.local?.cidade, doc.local?.estado].filter(Boolean).join("/");
  const ondeAcontece =
    doc.modalidade === "online" ? "Online" : cidadeUf || doc.local?.nomeLocal || "";

  return {
    programaSlug: programa?.sigla ?? "",
    programaHref: programa?.slug ? `/programas/${programa.slug}` : undefined,
    programaFiltro: programaDoFiltro(programa),
    formatoCard: formato.chave,
    cidade: doc.modalidade === "online" ? "" : cidadeDoFiltro(doc.local?.cidade),
    cargaHorariaHoras: primeiroNumero(doc.cargaHoraria),
    inscricoesFechadas: doc.inscricaoAberta === false,
    tituloHtml: escaparHtml(doc.nome),
    valorReais: valorEmReais(doc.valor),
    deadlineIso: datas.deadlineISO.slice(0, 10),
    keywords: semAcento(
      [doc.nome, doc.resumo, doc.eyebrow, programa?.sigla, doc.local?.cidade].filter(Boolean).join(" "),
    ),
    flags: [],
    imagemUrl: capa ? imagemOtimizada(capa, 828) : FOTO_DA_VERTICAL[area?.sigla ?? "educacao"],
    modalidadeLabel,
    formatoLabel: formato.rotulo,
    coordenacaoNomes,
    metaEssenciais: [doc.cargaHoraria ?? "", ondeAcontece],
    precoIndividualLabel: doc.valor?.trim() || "Sob consulta",
    precoEquipesLabel: "Sob consulta",
    destaqueHome: false,
    diaDataBloco: datas.cardDia,
    diaFimDataBloco: datas.cardDiaFim,
    mesAnoDataBloco: datas.cardMesAno,
  };
}
