/**
 * Loader + adapter da coleção `eventos`.
 *
 * Faz fetch de um evento por slug via Payload Local API (depth=2 para popular
 * `area`, `palestrantes` → especialistas e `imagemCapa`) e transforma o shape
 * do Payload para o tipo `Evento` local (union discriminada que o layout de
 * `/agenda/[slug]` já consome).
 *
 * O tipo local é editorialmente rico (porta do protótipo HTML); o CMS preenche
 * hoje um subconjunto. Seções sem equivalente no CMS são devolvidas como
 * estrutura válida vazia — o layout (outra task) as oculta quando vazias.
 *
 * Server-only — não importe no client.
 */

import type {
  Area,
  Especialista,
  Evento as EventoCMS,
  Media,
  Programa,
} from "@ntc/types/payload-types";

import { FOTO_DA_VERTICAL, montarCardDoCms, rotuloModalidade } from "@/lib/eventos/cardDoCms";
import { imagemOtimizada } from "@/lib/imagemOtimizada";
import { obterPayload } from "../payloadClient";
import { derivarDatasEvento, type DatasDerivadasEvento } from "./derivarDatasEvento";

import type {
  AreaVertical,
  Diferencial,
  Evento,
  EventoBase,
  EventoMeta,
  FormatoEvento,
  LinkInterno,
  ItemFaqEvento,
  Palestrante,
  SecaoConteudoProgramatico,
  SecaoCtaFinal,
  SecaoDiferenciais,
  SecaoFaq,
  SecaoInvestimento,
  SecaoLocal,
  SecaoObjetivos,
  SecaoPalestrantes,
  SecaoProgramacao,
  SecaoPublico,
  SecaoRelatedEvents,
  SecaoReplayCert,
  SecaoVisaoGeral,
  HeroEvento,
  SidebarCard,
} from "../../app/(capacitacao)/agenda/[slug]/conteudoEventos";

import { lexicalParaBlocos, lexicalToHtml } from "./lexical";

// ============================================================
// Loader
// ============================================================

export async function fetchEvento(slug: string): Promise<Evento | null> {
  const payload = await obterPayload();
  const res = await payload.find({
    collection: "eventos",
    where: { and: [{ slug: { equals: slug } }, { _status: { equals: "published" } }] },
    depth: 2,
    limit: 1,
  });
  const doc = res.docs[0];
  if (!doc) return null;
  return adaptarEvento(doc);
}

/**
 * Eventos publicados que existem SÓ no CMS (sem versão estática), já com o
 * `card` de listagem montado — para a Home e a Agenda listarem evento criado
 * no painel sem deploy. `excluirSlugs` = os slugs com versão estática (esses
 * seguem o caminho estático + override). Evento com "inscrição aberta"
 * desmarcada fica fora (a Home só mostra "Inscrições abertas"), salvo com
 * `incluirInscricoesFechadas` — a Agenda o lista na aba "Em breve".
 * Ordem: data de início. CMS fora do ar → [] (as listas ficam só com o estático).
 */
export async function listarEventosSoDoCms(
  excluirSlugs: readonly string[],
  opcoes: { incluirInscricoesFechadas?: boolean } = {},
): Promise<Evento[]> {
  try {
    const payload = await obterPayload();
    const res = await payload.find({
      collection: "eventos",
      where: {
        and: [
          { _status: { equals: "published" } },
          { slug: { not_in: [...excluirSlugs] } },
          ...(opcoes.incluirInscricoesFechadas ? [] : [{ inscricaoAberta: { not_equals: false } }]),
        ],
      },
      sort: "dataInicio",
      depth: 1,
      limit: 200,
    });
    return res.docs.flatMap((doc) => {
      const card = montarCardDoCms(doc);
      return card ? [{ ...adaptarEvento(doc), card }] : [];
    });
  } catch (err) {
    console.error("[agenda] listarEventosSoDoCms falhou, listas só com o estático:", err);
    return [];
  }
}

// ============================================================
// Helpers
// ============================================================

function urlDaFoto(foto: Especialista["foto"] | EventoCMS["imagemCapa"]): string {
  if (typeof foto === "object" && foto !== null) {
    return imagemOtimizada((foto as Media).url ?? "", 640);
  }
  return "";
}

function adaptarPalestrantes(doc: EventoCMS): Palestrante[] {
  const lista = doc.palestrantes ?? [];
  return lista
    .filter((esp): esp is Especialista => typeof esp === "object" && esp !== null)
    .map((esp) => ({
      foto: urlDaFoto(esp.foto),
      role: esp.instituicao ?? "",
      nome: esp.nome ?? "",
      credenciais: lexicalToHtml(esp.curriculoCurto),
    }));
}

function derivarArea(area: EventoCMS["area"]): AreaVertical {
  const sigla =
    typeof area === "object" && area !== null ? (area as Area).sigla : undefined;
  switch (sigla) {
    case "saude":
      return "sau";
    case "gestao-publica":
      return "gov";
    case "educacao":
      return "edu";
    default:
      return "edu";
  }
}

function derivarFormato(modalidade: EventoCMS["modalidade"]): FormatoEvento {
  if (modalidade === "online") return "online";
  if (modalidade === "hibrido") return "hibrido";
  return "presencial";
}

function juntarLocal(local: EventoCMS["local"]): string {
  if (!local) return "";
  return [local.nomeLocal, local.endereco, local.cidade, local.estado]
    .filter((p): p is string => Boolean(p))
    .join(", ");
}

// ------------------ Seções editoriais ------------------

function adaptarPalestrantesSecao(doc: EventoCMS): SecaoPalestrantes {
  return {
    eyebrow: "Quem conduz",
    h2: "Palestrantes",
    intro: "",
    palestrantes: adaptarPalestrantes(doc),
    nota: "",
  };
}

function adaptarVisaoGeral(doc: EventoCMS): SecaoVisaoGeral {
  return {
    eyebrow: "Visão geral",
    h2: "Sobre o evento",
    lede: doc.resumo ?? "",
    paragrafos: [],
  };
}

function adaptarPublico(doc: EventoCMS): SecaoPublico {
  // O layout renderiza intro/chips como texto escapado — usa a estrutura do
  // documento (parágrafos → intro, itens de lista → chips), não HTML.
  const blocos = lexicalParaBlocos(doc.publicoAlvo);
  return {
    eyebrow: "Para quem",
    h2: "Público-alvo",
    intro: blocos.paragrafos.join(" "),
    chips: blocos.itens.map((texto) => ({ texto })),
  };
}

function adaptarObjetivos(doc: EventoCMS): SecaoObjetivos {
  const blocos = lexicalParaBlocos(doc.objetivos);
  const entradas = blocos.itens.length > 0 ? blocos.itens : blocos.paragrafos;
  return {
    eyebrow: "Objetivos",
    h2: "O que você desenvolve",
    objetivos: entradas.map((texto) => ({ texto })),
  };
}

function adaptarConteudoProgramatico(doc: EventoCMS): SecaoConteudoProgramatico {
  const blocos = lexicalParaBlocos(doc.conteudoProgramatico);
  return {
    eyebrow: "Conteúdo",
    h2: "Conteúdo programático",
    intro: blocos.paragrafos.join(" "),
    itens: blocos.itens.map((texto, i) => ({
      num: String(i + 1).padStart(2, "0"),
      texto,
    })),
  };
}

function adaptarProgramacao(doc: EventoCMS, datas: DatasDerivadasEvento | null): SecaoProgramacao {
  const rows = (doc.programacaoDetalhada ?? []).map((item) => ({
    time: item.horario,
    titulo: item.titulo,
    descricao: item.descricao ?? "",
  }));
  return {
    eyebrow: "Programação",
    h2: "Programação detalhada",
    intro: "",
    // O cadastro não diz em que dia cai cada sessão: um bloco só, com a data do evento.
    dias:
      rows.length > 0
        ? [{ dateBig: datas?.dataEvento ?? "", dateSub: datas?.metaSub ?? "", dayTag: "", rows }]
        : [],
  };
}

function adaptarDiferenciais(doc: EventoCMS): SecaoDiferenciais {
  const diferenciais: Diferencial[] = (doc.diferenciais ?? []).map((d, i) => ({
    num: String(i + 1).padStart(2, "0"),
    titulo: d.titulo ?? "",
    descricao: d.descricao ?? "",
  }));
  return {
    eyebrow: "Diferenciais",
    h2: "Por que participar",
    diferenciais,
  };
}

function adaptarReplayCert(): SecaoReplayCert {
  return {
    eyebrow: "Replay e certificado",
    h2: "Acesso pós-evento",
    cards: [],
  };
}

function adaptarInvestimento(doc: EventoCMS): SecaoInvestimento {
  return {
    eyebrow: "Investimento",
    h2: "Investimento",
    rules: doc.valor ? [doc.valor] : [],
  };
}

function adaptarFaq(doc: EventoCMS): SecaoFaq {
  const faqs: ItemFaqEvento[] = (doc.faq ?? []).map((item, i) => ({
    id: item.id ?? `faq-${i + 1}`,
    pergunta: item.pergunta,
    respostaHtml: lexicalToHtml(item.resposta),
  }));
  return {
    eyebrow: "Dúvidas",
    h2: "Perguntas frequentes",
    faqs,
  };
}

function adaptarCtaFinal(): SecaoCtaFinal {
  return {
    eyebrowGold: "",
    h2: "",
    paragrafo: "",
    ctas: [],
  };
}

function adaptarRelatedEvents(): SecaoRelatedEvents {
  return {
    eyebrowGold: "",
    h2: "",
    intro: "",
    cards: [],
    footerCtas: [],
  };
}

function adaptarLocal(doc: EventoCMS): SecaoLocal {
  const local = doc.local;
  const enderecoLinhas = local
    ? [local.endereco, [local.cidade, local.estado].filter(Boolean).join(" · ")].filter(
        (l): l is string => Boolean(l),
      )
    : [];
  return {
    eyebrow: "Onde",
    h2: "Local",
    venueInfo: {
      titulo: local?.nomeLocal ?? "",
      enderecoLinhas,
      meta: "",
      hospedagemHtml: "",
    },
    mapLabel: "",
    pinLabel: local?.cidade ?? "",
  };
}

// ------------------ Inscrição, barra e card lateral ------------------

function urlDoUpload(v: EventoCMS["imagemCapa"] | EventoCMS["folderPdf"]): string | undefined {
  return typeof v === "object" && v !== null && v.url ? v.url : undefined;
}

/** Inscrição: link externo do cadastro, se houver; senão o formulário de contato. */
function linksDeInscricao(doc: EventoCMS): { individual: string; equipe: string } {
  const contato = `/contato?${new URLSearchParams({
    evento: doc.nome,
    evento_url: `/agenda/${doc.slug}`,
  }).toString()}`;
  return {
    individual: doc.linkInscricaoExterna?.trim() || contato,
    equipe: `${contato}#tab-equipe`,
  };
}

/** "8 horas · quatro sessões" → ["8 horas", "quatro sessões"]. */
function partirCarga(carga: string | null | undefined): [string, string] {
  const [principal = "", ...resto] = (carga ?? "").split(" · ");
  return [principal.trim(), resto.join(" · ").trim()];
}

function cidadeUf(doc: EventoCMS): string {
  return [doc.local?.cidade, doc.local?.estado].filter(Boolean).join(" · ");
}

function precoIndividual(doc: EventoCMS): string {
  return doc.valor?.trim() || "Sob consulta";
}

function adaptarMetas(doc: EventoCMS, datas: DatasDerivadasEvento | null): EventoMeta[] {
  const [carga, cargaSub] = partirCarga(doc.cargaHoraria);
  const ondeSub =
    doc.modalidade === "online" ? (doc.local?.nomeLocal ?? "") : cidadeUf(doc) || (doc.local?.nomeLocal ?? "");
  const metas: EventoMeta[] = [];
  if (datas) metas.push({ label: "Quando", value: datas.metaValue, valueSub: datas.metaSub });
  metas.push({ label: "Modalidade", value: rotuloModalidade(doc), valueSub: ondeSub });
  if (carga) metas.push({ label: "Carga horária", value: carga, valueSub: cargaSub });
  metas.push({ label: "Inscrição individual", value: precoIndividual(doc), valueSub: "" });
  metas.push({ label: "Equipes / órgãos", value: "Sob consulta", valueSub: "" });
  return metas;
}

function adaptarSidebar(
  doc: EventoCMS,
  datas: DatasDerivadasEvento | null,
  capa: string | undefined,
): SidebarCard {
  const sigla =
    typeof doc.area === "object" && doc.area !== null ? (doc.area as Area).sigla : "educacao";
  const links = linksDeInscricao(doc);
  const onde =
    doc.modalidade === "online"
      ? doc.local?.nomeLocal
        ? { label: "Plataforma", value: doc.local.nomeLocal }
        : null
      : cidadeUf(doc) || doc.local?.nomeLocal
        ? { label: "Onde", value: cidadeUf(doc) || (doc.local?.nomeLocal ?? "") }
        : null;
  const rows: SidebarCard["rows"] = [];
  if (datas) rows.push({ label: "Quando", value: datas.sidebarValue });
  rows.push({ label: "Modalidade", value: rotuloModalidade(doc) });
  if (doc.cargaHoraria) rows.push({ label: "Carga horária", value: doc.cargaHoraria });
  if (onde) rows.push(onde);
  rows.push({ label: "Individual", value: precoIndividual(doc), price: true });
  rows.push({ label: "Equipes / órgãos", value: "Sob consulta" });

  return {
    coverImg: capa ? imagemOtimizada(capa, 828) : FOTO_DA_VERTICAL[sigla],
    status: doc.inscricaoAberta === false ? "" : "Inscrições abertas",
    tituloCard: "",
    rows,
    includes: { titulo: "", items: [] },
    countdown: datas
      ? {
          label: "Prazo de inscrição",
          dateText: datas.countdownDateText,
          deadline: datas.deadlineISO,
          tipo: "numerico",
        }
      : { label: "", dateText: "", deadline: "", tipo: "textual" },
    acoes: [
      { texto: "Inscrever-se", href: links.individual, cmsLink: "inscricao", classe: "btn btn--gold", arrow: true },
      {
        texto: "Inscrever equipe ou grupo institucional",
        href: links.equipe,
        cmsLink: "inscricao-equipe",
        classe: "btn btn--secondary",
      },
    ],
    share: { label: "", links: [] },
  };
}

function adaptarHero(doc: EventoCMS, formato: FormatoEvento): HeroEvento {
  const tags: HeroEvento["tags"] = [];
  if (doc.eyebrow) {
    tags.push({ texto: doc.eyebrow, classe: "event-hero-format" });
  }
  const labelFormato =
    formato === "online" ? "Online" : formato === "hibrido" ? "Híbrido" : "Presencial";
  tags.push({ texto: labelFormato, classe: "event-hero-format" });

  const capa = urlDoUpload(doc.imagemCapa);
  const links = linksDeInscricao(doc);
  const ctas: LinkInterno[] = [
    { texto: "Inscrever-se", href: links.individual, cmsLink: "inscricao", classe: "btn btn--gold", arrow: true },
    // Sem folder, o href "#" faz a barra esconder o botão.
    { texto: "Baixar folder", href: urlDoUpload(doc.folderPdf) ?? "#", cmsLink: "folder", classe: "btn btn--ghost-light" },
    { texto: "Inscrever equipe ou grupo", href: links.equipe, cmsLink: "proposta-grupo", classe: "btn btn--ghost-light" },
  ];

  return {
    tags,
    h1: doc.nome ?? "",
    sub: doc.resumo ?? "",
    bgUrl: capa && imagemOtimizada(capa, 1920),
    programBinding: vinculoComPrograma(doc.programa),
    ctas,
  };
}

/**
 * "Integra o programa SIGLA — Nome", quando o evento está vinculado a um
 * programa. O vínculo é opcional: evento avulso devolve tudo vazio e o
 * layout esconde o bloco.
 */
export function vinculoComPrograma(programa: EventoCMS["programa"]): HeroEvento["programBinding"] {
  if (typeof programa !== "object" || programa === null || !programa.slug) {
    return { texto: "", href: "", nomePrograma: "" };
  }
  const p = programa as Programa;
  return {
    texto: "Integra o programa",
    href: `/programas/${p.slug}`,
    cmsLink: `programa-${p.sigla ?? p.slug}`,
    nomePrograma: p.nomeCompleto ? `${p.sigla} — ${p.nomeCompleto}` : (p.sigla ?? ""),
  };
}

// ============================================================
// Adapter principal
// ============================================================

export function adaptarEvento(doc: EventoCMS): Evento {
  const formato = derivarFormato(doc.modalidade);
  const area = derivarArea(doc.area);
  const datas = doc.dataInicio ? derivarDatasEvento(doc.dataInicio, doc.dataFim) : null;

  const base: Omit<EventoBase, "formato"> = {
    slug: doc.slug,
    titulo: doc.nome,
    subtitulo: doc.resumo ?? "",
    dataEvento: datas?.dataEvento ?? doc.dataInicio,
    area,
    crumb: [],
    hero: adaptarHero(doc, formato),
    metas: adaptarMetas(doc, datas),
    navLinks: [],
    visaoGeral: adaptarVisaoGeral(doc),
    publico: adaptarPublico(doc),
    objetivos: adaptarObjetivos(doc),
    conteudoProgramatico: adaptarConteudoProgramatico(doc),
    programacao: adaptarProgramacao(doc, datas),
    palestrantes: adaptarPalestrantesSecao(doc),
    diferenciais: adaptarDiferenciais(doc),
    replayCert: adaptarReplayCert(),
    investimento: adaptarInvestimento(doc),
    faq: adaptarFaq(doc),
    ctaFinal: adaptarCtaFinal(),
    sidebar: adaptarSidebar(doc, datas, urlDoUpload(doc.imagemCapa)),
    relatedEvents: adaptarRelatedEvents(),
    agendaIcs: {
      titulo: doc.nome,
      descricao: doc.resumo ?? "",
      location: juntarLocal(doc.local),
      startISO: datas?.icsStart ?? doc.dataInicio,
      endISO: datas?.icsEnd ?? doc.dataFim ?? doc.dataInicio,
      filename: `${doc.slug}.ics`,
    },
  };

  if (formato === "online") {
    return { ...base, formato: "online" };
  }

  return {
    ...base,
    formato,
    local: adaptarLocal(doc),
  };
}
