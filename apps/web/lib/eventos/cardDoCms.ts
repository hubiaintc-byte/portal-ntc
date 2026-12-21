import type { Area, Especialista, Evento as EventoCMS, Programa } from "@ntc/types/payload-types";

import type { CardEvento } from "@/app/(capacitacao)/agenda/[slug]/conteudoEventos";
import { derivarDatasEvento } from "@/lib/cms/derivarDatasEvento";
import { imagemOtimizada } from "@/lib/imagemOtimizada";

/**
 * Card de listagem (Home e Agenda) de um evento que existe só no CMS — sem
 * versão estática em EVENTOS_AGENDA. Tudo vem dos campos do evento; nada de
 * texto institucional inventado. Sem data de início → null (não lista).
 */

const FOTO_DA_VERTICAL: Record<Area["sigla"], string> = {
  educacao: "/img/fotos/_optimized/area-educacao.1920.webp",
  "gestao-publica": "/img/fotos/_optimized/area-gestao-publica.1920.webp",
  saude: "/img/fotos/_optimized/area-saude.1920.webp",
};

const FORMATOS: Array<{ chave: Exclude<CardEvento["formatoCard"], "">; rotulo: string; padrao: RegExp }> = [
  { chave: "oficina", rotulo: "Oficina", padrao: /oficina/i },
  { chave: "curso", rotulo: "Curso", padrao: /curso/i },
  { chave: "seminario", rotulo: "Seminário", padrao: /semin[aá]rio/i },
];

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
    .filter((p): p is Especialista => typeof p === "object" && p !== null)
    .map((p) => p.nome)
    .filter(Boolean);
  const coordenacaoNomes = [area?.nome, juntarNomes(palestrantes)].filter(Boolean).join(" · ");

  const modalidadeLabel =
    doc.modalidade === "online"
      ? doc.replayDisponivel
        ? "Online ao vivo + replay"
        : "Online ao vivo"
      : doc.modalidade === "hibrido"
        ? "Híbrido"
        : "Presencial";

  const cidadeUf = [doc.local?.cidade, doc.local?.estado].filter(Boolean).join("/");
  const ondeAcontece =
    doc.modalidade === "online" ? "Online" : cidadeUf || doc.local?.nomeLocal || "";

  return {
    programaSlug: programa?.sigla ?? "",
    programaHref: programa?.slug ? `/programas/${programa.slug}` : undefined,
    formatoCard: formato.chave,
    cidade: "",
    valorReais: valorEmReais(doc.valor),
    deadlineIso: doc.dataInicio.slice(0, 10),
    keywords: semAcento([doc.nome, doc.resumo, doc.eyebrow].filter(Boolean).join(" ")),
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
