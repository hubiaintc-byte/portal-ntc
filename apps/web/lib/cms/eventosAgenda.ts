/**
 * Eventos do CMS na listagem da /agenda.
 *
 * A agenda nasceu com os eventos escritos em `conteudoEventos.ts` (que têm um
 * bloco `card` próprio). Evento criado no painel não tem esse bloco, então
 * ficava fora da lista mesmo publicado. Aqui o card é montado a partir do
 * próprio cadastro do CMS. O que o cadastro não informa (formato, coordenação,
 * programa) fica vazio e o card esconde o trecho — nada é inventado.
 *
 * Server-only — não importe no client.
 */

import type { Area, Especialista, Evento as EventoCMS, Media, Programa } from "@ntc/types/payload-types";

import {
  type AreaSlug,
  type CartaoEvento,
  type CidadeSlug,
  type FormatoEvento,
  FILTRO_PROGRAMA_GROUPS,
  type ProgramaSlug,
} from "@/app/(capacitacao)/agenda/conteudoAgenda";
import { imagemOtimizada } from "@/lib/imagemOtimizada";

import { obterPayload } from "../payloadClient";
import { derivarDatasEvento } from "./derivarDatasEvento";

const ROTULO_AREA: Record<AreaSlug, string> = {
  edu: "NTC Educação",
  gov: "NTC Gestão Pública",
  sau: "NTC Saúde",
};

function areaDoEvento(area: EventoCMS["area"]): AreaSlug {
  const sigla = typeof area === "object" && area !== null ? (area as Area).sigla : undefined;
  if (sigla === "saude") return "sau";
  if (sigla === "gestao-publica") return "gov";
  return "edu";
}

const PROGRAMAS_DO_FILTRO = new Set<string>(
  FILTRO_PROGRAMA_GROUPS.flatMap((g) => g.opcoes.map((o) => o.value)),
);

/** Valor do filtro "Programa" a partir do endereço do programa ("proaps-plus" → "PROAPS"). */
function programaDoFiltro(p: Programa | null): ProgramaSlug | "" {
  if (!p?.slug) return "";
  const valor = p.slug.replace(/-plus$/, "").toUpperCase();
  return PROGRAMAS_DO_FILTRO.has(valor) ? (valor as ProgramaSlug) : "";
}

const FORMATOS: { formato: FormatoEvento; rotulo: string; padrao: RegExp }[] = [
  { formato: "seminario", rotulo: "Seminário", padrao: /semin[aá]rio/i },
  { formato: "oficina", rotulo: "Oficina", padrao: /oficina/i },
  { formato: "curso", rotulo: "Curso", padrao: /curso/i },
  { formato: "jornada", rotulo: "Jornada", padrao: /jornada/i },
  { formato: "simposio", rotulo: "Simpósio", padrao: /simp[oó]sio/i },
  { formato: "congresso", rotulo: "Congresso", padrao: /congresso/i },
];

/** Formato só quando o cadastro o nomeia (sobretítulo ou nome do evento). */
function formatoDoEvento(doc: EventoCMS): { formato: FormatoEvento | ""; rotulo: string } {
  const texto = `${doc.eyebrow ?? ""} ${doc.nome}`;
  const achado = FORMATOS.find((f) => f.padrao.test(texto));
  return achado ? { formato: achado.formato, rotulo: achado.rotulo } : { formato: "", rotulo: "" };
}

const CIDADES: { slug: Exclude<CidadeSlug, "">; padrao: RegExp }[] = [
  { slug: "brasilia", padrao: /bras[ií]lia/i },
  { slug: "sp", padrao: /s[aã]o paulo/i },
  { slug: "recife", padrao: /recife/i },
  { slug: "salvador", padrao: /salvador/i },
  { slug: "fortaleza", padrao: /fortaleza/i },
];

function cidadeDoFiltro(cidade: string | null | undefined): CidadeSlug {
  if (!cidade) return "";
  return CIDADES.find((c) => c.padrao.test(cidade))?.slug ?? "";
}

/** Primeiro número do texto ("R$ 1.670" → 1670, "8 horas" → 8); 0 se não houver. */
function primeiroNumero(texto: string | null | undefined): number {
  const m = /\d[\d.]*(?:,\d+)?/.exec(texto ?? "");
  if (!m) return 0;
  const n = Number(m[0].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function urlDaCapa(capa: EventoCMS["imagemCapa"]): string {
  const url = typeof capa === "object" && capa !== null ? (capa as Media).url : undefined;
  return url ? imagemOtimizada(url, 828) : "";
}

function nomesDosPalestrantes(lista: EventoCMS["palestrantes"]): string {
  return (lista ?? [])
    .filter((p): p is Especialista => typeof p === "object" && p !== null && !p.ocultarDoSite)
    .map((p) => p.nome)
    .filter(Boolean)
    .join(", ");
}

function localDoEvento(doc: EventoCMS): string {
  const { cidade, estado, nomeLocal } = doc.local ?? {};
  if (cidade) return estado ? `${cidade} · ${estado}` : cidade;
  return nomeLocal ?? "";
}

/** Card da agenda montado a partir de um evento publicado no CMS (depth ≥ 1). */
export function cartaoAgendaDoCms(doc: EventoCMS, ordem: number): CartaoEvento {
  const area = areaDoEvento(doc.area);
  const programa = typeof doc.programa === "object" ? doc.programa : null;
  const { formato, rotulo: formatoLabel } = formatoDoEvento(doc);
  const datas = derivarDatasEvento(doc.dataInicio, doc.dataFim);
  const dataIso = datas.deadlineISO.slice(0, 10);
  const online = doc.modalidade === "online";
  const emBreve = doc.inscricaoAberta === false;
  const nomes = nomesDosPalestrantes(doc.palestrantes);

  return {
    ordem,
    area,
    programa: programaDoFiltro(programa),
    formato,
    modalidade: doc.modalidade,
    cidade: online ? "" : cidadeDoFiltro(doc.local?.cidade),
    mes: dataIso.slice(0, 7),
    cargaHorariaHoras: primeiroNumero(doc.cargaHoraria),
    valorReais: primeiroNumero(doc.valor),
    dataIso,
    deadlineIso: dataIso,
    tab: emBreve ? "em-breve" : "abertas",
    flags: [],
    keywords: [doc.nome, doc.eyebrow, doc.resumo, programa?.sigla, doc.local?.cidade]
      .filter(Boolean)
      .join(" ")
      .toLowerCase(),
    status: emBreve ? "em-breve" : "abertas",
    selo: emBreve
      ? { texto: "Em breve", classe: "status-soon" }
      : { texto: "Inscrições abertas", classe: "status-open" },
    imagemUrl: urlDaCapa(doc.imagemCapa),
    dataBloco: datas.cardDiaFim
      ? { tipo: "range", diaInicio: datas.cardDia, diaFim: datas.cardDiaFim, mesAno: datas.cardMesAno }
      : { tipo: "single", dia: datas.cardDia, mesAno: datas.cardMesAno },
    modalidadeLabel:
      doc.modalidade === "online"
        ? doc.replayDisponivel
          ? "Online ao vivo + replay"
          : "Online ao vivo"
        : doc.modalidade === "hibrido"
          ? "Híbrido"
          : "Presencial",
    modalidadeClasseExtra: online ? undefined : doc.modalidade === "hibrido" ? "hibrido" : "presencial",
    formatoLabel,
    areaLabel: ROTULO_AREA[area],
    tituloHtml: escaparHtml(doc.nome),
    coordenacaoNomes: nomes,
    metaEssenciais: [doc.cargaHoraria ?? "", online ? "Plataforma EventOn" : localDoEvento(doc)],
    precoIndividualLabel: doc.valor?.trim() || "Sob consulta",
    precoEquipesLabel: "Sob consulta",
    programaBinding: {
      sigla: programa?.sigla ?? "",
      href: programa?.slug ? `/programas/${programa.slug}` : "",
      cmsLink: programa?.slug ? `programa-${programa.slug}` : "",
    },
    ctaInscrever: {
      texto: "Inscrever-se",
      href: `/agenda/${doc.slug}`,
      cmsLink: `inscricao-${doc.slug}`,
      track: "cta_inscrever",
    },
    linkDetalhes: {
      texto: "Ver detalhes",
      href: `/agenda/${doc.slug}`,
      cmsLink: `detalhes-${doc.slug}`,
      track: "event_card_detail",
    },
    linkInscreverEquipe: {
      texto: "Inscrever equipe",
      href: `/contato?evento=${encodeURIComponent(doc.nome)}`,
      cmsLink: `proposta-grupo-${doc.slug}`,
      track: "cta_proposta_grupo",
    },
  };
}

/** O título vai ao card por innerHTML (os estáticos têm tags); o do CMS é texto puro. */
function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Eventos publicados no CMS que ainda não estão na agenda (por slug), já como
 * card. CMS fora do ar → lista vazia (a agenda segue com os estáticos).
 */
export async function listarCartoesAgendaDoCms(
  slugsJaListados: ReadonlySet<string>,
  primeiraOrdem: number,
): Promise<CartaoEvento[]> {
  try {
    const payload = await obterPayload();
    const res = await payload.find({
      collection: "eventos",
      where: { _status: { equals: "published" } },
      depth: 1,
      limit: 200,
      sort: "dataInicio",
    });
    return res.docs
      .filter((doc) => doc.slug && doc.dataInicio && !slugsJaListados.has(doc.slug))
      .map((doc, i) => cartaoAgendaDoCms(doc, primeiraOrdem + i));
  } catch (erro) {
    console.error("[agenda] eventos do CMS indisponíveis, só os estáticos:", erro);
    return [];
  }
}
