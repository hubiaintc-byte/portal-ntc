import "server-only";

import { ValidationError } from "payload";
import type { Payload, PayloadRequest, RequiredDataFromCollectionSlug } from "payload";
import slugify from "slugify";

import type { Rodape } from "@ntc/types";

import type { UsuarioAutenticado } from "@/lib/cms/autenticacao";
import { executarEmTransacao } from "@/lib/crm/transacao";
import { casarOuCriarPalestrantes } from "@/lib/importacaoPdf/casarOuCriarPalestrantes";
import { textoParaLexical } from "@/lib/lexicalBuilders";
import { extrairCapaDoFolder } from "@/lib/importacaoPdf/extrairCapa";
import { extrairTextoPdf } from "@/lib/importacaoPdf/extrairTextoPdf";
import { areaDaVertical } from "@/lib/importacaoPdf/verticalFolder";
import { markdownParaLexical } from "@/lib/markdownLexical";
import { montarCamposEvento } from "@/lib/importacaoPdf/montarCamposEvento";
import { ehMolde2027, parsearFolderEvento } from "@/lib/importacaoPdf/parsearFolderEvento";
import { obterPayload } from "@/lib/payloadClient";

import {
  aplicarCardDe,
  type CardDesejado,
  ctaHrefPermitido,
  type CardGlobal,
  ListaDesatualizadaError,
  reordenarCards,
} from "./cardsCorpoDocente";
import { ehErroSlugDuplicado } from "./erroSlugDuplicado";
import { contarPropostasDoEvento, motivoBloqueioExclusaoEvento } from "./exclusaoEvento";
import { paginasDosProgramasDoEvento, pedirRevalidacao, type PedidoRevalidacao } from "./revalidarSite";
import { NOME_EVENTO_EM_BRANCO, slugLivre, slugParaSalvar, slugProvisorio } from "./slugEvento";

/**
 * Escrita de eventos para o Painel Admin — via Local API do
 * Payload (mesmo motor do admin). Edita campos de texto e faz upload de capa
 * e folder PDF, que passam pela coleção Media (variantes Sharp + Supabase
 * Storage + registro), preservando o serviço de upload existente.
 *
 * server-only: nunca vaza ao browser. Escopo restrito: nome/data/resumo +
 * imagemCapa/folderPdf. Não toca schema, não apaga nada.
 */

export interface ResultadoEscrita {
  ok: boolean;
  erro?: string;
  /** Escrita OK, mas algo posterior (ex.: revalidação do site) falhou. */
  aviso?: string;
}

export interface CamposEventoCompletos {
  nome: string;
  slug: string;
  /** Id da Área (vertical); "" ⇒ não altera a gravada. Obrigatória para publicar. */
  areaId: string;
  /** Id do programa que o evento integra; "" ⇒ evento avulso (sem programa). */
  programaId: string;
  dataInicio: string;
  dataFim: string;
  resumo: string;
  modalidade: string;
  cargaHoraria: string;
  valor: string;
  linkInscricaoExterna: string;
  localNome: string;
  localEndereco: string;
  localCidade: string;
  localEstado: string;
  replayDisponivel: boolean;
  prazoReplay: string;
  /** Textos planos do editor: linhas viram parágrafos, "- " vira lista. */
  publicoAlvoTexto: string;
  objetivosTexto: string;
  conteudoProgramaticoTexto: string;
  programacaoDetalhada: { horario: string; titulo: string; descricao: string }[];
  diferenciais: { titulo: string; descricao: string }[];
  faq: { pergunta: string; respostaTexto: string }[];
}

/** "" ⇒ null (limpa o campo no Payload em vez de gravar string vazia). */
function ouNulo(valor: string): string | null {
  const v = valor.trim();
  return v.length > 0 ? v : null;
}

/**
 * Valida as linhas repetíveis antes do update: linha totalmente vazia é
 * descartada, mas linha parcialmente preenchida sem os campos mínimos vira
 * erro — filtrar em silêncio apagava conteúdo digitado sem aviso.
 */
function validarLinhas(campos: CamposEventoCompletos): string | null {
  const progIncompleta = campos.programacaoDetalhada.findIndex(
    (p) =>
      [p.horario, p.titulo, p.descricao].some((v) => v.trim().length > 0) &&
      (p.horario.trim().length === 0 || p.titulo.trim().length === 0),
  );
  if (progIncompleta >= 0) {
    return `Programação detalhada: a sessão ${progIncompleta + 1} precisa de horário e título — complete ou remova a linha.`;
  }
  const faqIncompleta = campos.faq.findIndex(
    (f) => f.respostaTexto.trim().length > 0 && f.pergunta.trim().length === 0,
  );
  if (faqIncompleta >= 0) {
    return `Perguntas frequentes: a linha ${faqIncompleta + 1} tem resposta sem pergunta — complete ou remova a linha.`;
  }
  return null;
}

export async function salvarCamposEvento(
  id: string,
  campos: CamposEventoCompletos,
): Promise<ResultadoEscrita> {
  try {
    const erroLinhas = validarLinhas(campos);
    if (erroLinhas) return { ok: false, erro: erroLinhas };
    if (campos.programaId.trim().length > 0 && !/^\d+$/.test(campos.programaId.trim())) {
      return { ok: false, erro: "Programa inválido. Recarregue a página e escolha de novo." };
    }

    const payload = await obterPayload();
    const atual = (await payload.findByID({ collection: "eventos", id, draft: true, depth: 0 })) as {
      slug?: string | null;
    };
    const slug = slugParaSalvar({
      slugDigitado: campos.slug,
      slugAtual: atual.slug ?? "",
      nome: campos.nome,
    });
    // Salvar é `draft: true`, que grava só a versão (as tabelas de versão não
    // têm o índice único): a colisão só estouraria no Publicar. Conferida
    // aqui, contra rascunhos inclusive, para o editor saber já no salvar.
    const outro = await payload.find({
      collection: "eventos",
      where: { and: [{ slug: { equals: slug } }, { id: { not_equals: id } }] },
      draft: true,
      limit: 1,
      depth: 0,
      overrideAccess: true,
    });
    if (outro.docs.length > 0) return { ok: false, erro: ERRO_SLUG_EVENTO };
    // Os builders de lexicalBuilders.ts tipam `children` como `unknown[]`
    // (nós heterogêneos: parágrafo/heading/lista); o Payload aceita qualquer
    // array de nós JSON em runtime (validação é do editor Lexical
    // configurado na coleção, não deste shape estreito de TS) — cast pontual
    // nos três campos richText e no array de FAQ que os contém.
    type EventoRichText = RequiredDataFromCollectionSlug<"eventos">["publicoAlvo"];
    type EventoFaq = RequiredDataFromCollectionSlug<"eventos">["faq"];
    type EventoModalidade = RequiredDataFromCollectionSlug<"eventos">["modalidade"];
    await payload.update({
      collection: "eventos",
      id,
      data: {
        nome: campos.nome,
        slug,
        // Campo required no schema: import sem data parseada chega como "" e a
        // chave é omitida (string vazia estoura no timestamptz do Postgres);
        // o rascunho segue sem data até o editor preencher.
        ...(campos.dataInicio.trim().length > 0 ? { dataInicio: campos.dataInicio } : {}),
        // Required: "" (placeholder "— selecionar —") não sobrescreve.
        ...(campos.areaId.trim().length > 0 ? { area: Number(campos.areaId) } : {}),
        // Vínculo opcional: "" desvincula (evento avulso).
        programa: campos.programaId.trim().length > 0 ? Number(campos.programaId) : null,
        dataFim: ouNulo(campos.dataFim),
        resumo: campos.resumo,
        // Também required: "" (placeholder "— selecionar —") não sobrescreve.
        // O <select> do formulário só oferece as opções válidas da coleção
        // (online/presencial/hibrido) — cast reflete essa garantia da UI.
        ...(campos.modalidade
          ? { modalidade: campos.modalidade as EventoModalidade }
          : {}),
        cargaHoraria: campos.cargaHoraria,
        valor: ouNulo(campos.valor),
        linkInscricaoExterna: ouNulo(campos.linkInscricaoExterna),
        local: {
          nomeLocal: ouNulo(campos.localNome),
          endereco: ouNulo(campos.localEndereco),
          cidade: ouNulo(campos.localCidade),
          estado: ouNulo(campos.localEstado),
        },
        replayDisponivel: campos.replayDisponivel,
        prazoReplay: ouNulo(campos.prazoReplay),
        publicoAlvo: textoParaLexical(campos.publicoAlvoTexto) as EventoRichText,
        objetivos: textoParaLexical(campos.objetivosTexto) as EventoRichText,
        conteudoProgramatico: textoParaLexical(campos.conteudoProgramaticoTexto) as EventoRichText,
        programacaoDetalhada: campos.programacaoDetalhada
          .filter((p) => p.horario.trim().length > 0 && p.titulo.trim().length > 0)
          .map((p) => ({ horario: p.horario, titulo: p.titulo, descricao: ouNulo(p.descricao) })),
        diferenciais: campos.diferenciais
          .filter((d) => d.titulo.trim().length > 0 || d.descricao.trim().length > 0)
          .map((d) => ({ titulo: ouNulo(d.titulo), descricao: ouNulo(d.descricao) })),
        faq: campos.faq
          .filter((f) => f.pergunta.trim().length > 0)
          .map((f) => ({ pergunta: f.pergunta, resposta: textoParaLexical(f.respostaTexto) })) as EventoFaq,
      },
      // draft: true mantém o documento no mesmo estado de publicação (rascunho
      // continua rascunho); não força publish.
      draft: true,
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: traduzirErroEvento(e) };
  }
}

const ERRO_SLUG_EVENTO = "Já existe um evento com este endereço (slug).";

const AVISO_EXCLUSAO_SITE = "Evento excluído, mas a atualização no site pode levar alguns minutos.";

/**
 * Exclui o evento (rascunho ou publicado). Bloqueia se estiver em proposta do
 * CRM (`motivoBloqueioExclusaoEvento`; o `beforeDelete` da coleção repete a
 * regra). Evento publicado: a página some do site, então revalida Home,
 * agenda, a página dele e as páginas de programa que o mostravam — estas
 * lidas ANTES do delete. Mídias (capa, folder) ficam na biblioteca.
 */
export async function excluirEventoCms(id: string): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    const evento = await payload.findByID({ collection: "eventos", id, depth: 0, draft: false, overrideAccess: true });
    const motivo = motivoBloqueioExclusaoEvento(await contarPropostasDoEvento(payload, evento.id));
    if (motivo) return { ok: false, erro: motivo };

    const publicado = evento._status === "published";
    let paginasDeProgramas: PedidoRevalidacao[] = [];
    let leuProgramas = true;
    if (publicado) {
      try {
        paginasDeProgramas = await paginasDosProgramasDoEvento(payload, String(evento.id));
      } catch (e) {
        console.error("[excluirEvento] Falha ao ler os programas do evento.", e);
        leuProgramas = false;
      }
    }

    await payload.delete({ collection: "eventos", id: evento.id, overrideAccess: true });

    if (!publicado) return { ok: true };
    const revalidou = await pedirRevalidacao([
      { path: "/" },
      { path: "/agenda" },
      ...(evento.slug ? [{ path: `/agenda/${evento.slug}` }] : []),
      ...paginasDeProgramas,
    ]);
    return revalidou && leuProgramas ? { ok: true } : { ok: true, aviso: AVISO_EXCLUSAO_SITE };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Não foi possível excluir o evento." };
  }
}

/** Rótulos do painel para os campos obrigatórios que o Payload só cobra ao publicar. */
const ROTULOS_CAMPOS_EVENTO: Record<string, string> = {
  nome: "Nome",
  slug: "Endereço (slug)",
  area: "Área",
  imagemCapa: "Capa do evento",
  dataInicio: "Data de início",
  modalidade: "Modalidade",
  cargaHoraria: "Carga horária",
  resumo: "Resumo",
  programacaoDetalhada: "Programação detalhada",
  faq: "Perguntas frequentes",
};

/**
 * Rascunho (`draft: true`) não passa pelos `required` da coleção; o Publicar
 * passa. A ValidationError traz os caminhos em `data.errors[].path`
 * ("area", "programacaoDetalhada.0.horario"); vira a lista do que falta.
 */
function camposFaltandoParaPublicar(e: unknown): string | null {
  if (!(e instanceof ValidationError)) return null;
  const erros = (e.data as { errors?: { path?: unknown }[] } | null)?.errors;
  if (!Array.isArray(erros) || erros.length === 0) return null;
  const rotulos = [
    ...new Set(
      erros
        .map((x) => (typeof x.path === "string" ? (x.path.split(".")[0] ?? "") : ""))
        .filter((raiz) => raiz.length > 0)
        .map((raiz) => ROTULOS_CAMPOS_EVENTO[raiz] ?? raiz),
    ),
  ];
  return rotulos.length > 0 ? `Para publicar, preencha: ${rotulos.join(", ")}.` : null;
}

function traduzirErroEvento(e: unknown, padrao = "Erro ao salvar."): string {
  if (ehErroSlugDuplicado(e)) return ERRO_SLUG_EVENTO;
  const msg = e instanceof Error ? e.message : String(e);
  return msg || padrao;
}

/**
 * Cria um evento EM RASCUNHO, em branco, só com nome e slug provisórios (o
 * slug é regerado do nome no primeiro salvar — ver `slugParaSalvar`).
 */
export async function criarEventoEmBrancoCms(): Promise<ResultadoEscrita & { id?: string }> {
  try {
    const payload = await obterPayload();
    const criado = await payload.create({
      collection: "eventos",
      data: { nome: NOME_EVENTO_EM_BRANCO, slug: slugProvisorio() },
      draft: true,
      overrideAccess: true,
    });
    return { ok: true, id: String(criado.id) };
  } catch (e) {
    return { ok: false, erro: traduzirErroEvento(e) };
  }
}

/**
 * Publica o evento: promove o rascunho atual a publicado (_status: published,
 * sem draft:true). Faz a versão editada/com capa nova ir ao ar no site.
 */
export async function publicarEvento(id: string): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    await payload.update({
      collection: "eventos",
      id,
      data: { _status: "published" },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    if (ehErroSlugDuplicado(e)) return { ok: false, erro: ERRO_SLUG_EVENTO };
    return { ok: false, erro: camposFaltandoParaPublicar(e) ?? traduzirErroEvento(e, "Erro ao publicar.") };
  }
}

/**
 * Vincula a lista de palestrantes (ids de especialistas) ao evento. Substitui
 * a lista atual do campo `palestrantes`. draft:true mantém o estado de
 * publicação (não força publish).
 */
export async function vincularPalestrantesEvento(
  id: string,
  idsEspecialistas: string[],
): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    // O campo `palestrantes` é relação por id numérico; converte os ids string.
    const ids = idsEspecialistas.map((s) => Number(s)).filter((n) => !Number.isNaN(n));
    await payload.update({
      collection: "eventos",
      id,
      data: { palestrantes: ids },
      draft: true,
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro ao vincular palestrantes." };
  }
}

/**
 * Define os eventos em destaque na Home (Global home → eventosAgendaDestaque).
 * Recebe ids string; converte para number (relação por id).
 */
export async function salvarEventosHome(idsEventos: string[]): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    const ids = idsEventos.map((s) => Number(s)).filter((n) => !Number.isNaN(n));
    await payload.updateGlobal({
      slug: "home",
      data: { eventosAgendaDestaque: ids },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro ao salvar eventos da Home." };
  }
}

/** Despublica o evento (volta a rascunho): some do site público. */
export async function despublicarEvento(id: string): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    await payload.update({
      collection: "eventos",
      id,
      data: { _status: "draft" },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro ao despublicar." };
  }
}

/**
 * Define se um especialista fica oculto do site público (campo
 * `ocultarDoSite`). Oculto → não aparece no Corpo Docente nem como palestrante
 * de eventos. Usado para tirar do ar quem ainda está com foto genérica, sem
 * precisar deletar o cadastro.
 *
 * O site lê o REGISTRO PUBLICADO do especialista (find/findGlobal sem
 * draft:true). A coleção tem drafts habilitados, então gravar com draft:true
 * deixaria o flag só na versão de rascunho — e o site nunca o veria. Por isso
 * grava no registro principal SEM draft:true, mas reenviando o `_status`
 * atual para NÃO publicar sem querer um especialista que está em rascunho.
 */
export async function definirOcultarPalestrante(
  id: string,
  oculto: boolean,
): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    // Lê o estado de publicação atual para preservá-lo na escrita.
    const atual = (await payload.findByID({
      collection: "especialistas",
      id,
      draft: true,
      overrideAccess: true,
    })) as { _status?: "draft" | "published" | null };
    const status = atual._status === "published" ? "published" : "draft";

    await payload.update({
      collection: "especialistas",
      id,
      data: { ocultarDoSite: oculto, _status: status },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro ao atualizar visibilidade." };
  }
}

/**
 * Recebe um File do client (via FormData), cria um registro Media pela Local
 * API (gera variantes + sobe ao Supabase Storage) e aponta o campo do evento
 * (`imagemCapa` ou `folderPdf`) para a nova Media.
 *
 * O site lê o REGISTRO PUBLICADO do evento (overrideEventoOnline na main),
 * então gravar com draft:true deixaria a mídia presa no rascunho e o botão
 * "Baixar folder" nunca mudaria. Grava sem draft:true reenviando o `_status`
 * atual — mesma regra de definirOcultarPalestrante. Atenção: num evento
 * publicado com edições de texto pendentes no rascunho, elas vão ao ar junto.
 */
export async function enviarMidiaEvento(
  id: string,
  campo: "imagemCapa" | "folderPdf",
  arquivo: File,
): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const media = await payload.create({
      collection: "media",
      data: {
        alt: arquivo.name,
      },
      file: {
        data: buffer,
        name: arquivo.name,
        mimetype: arquivo.type,
        size: arquivo.size,
      },
      overrideAccess: true,
    });

    // Preserva o estado de publicação atual (não publica evento em rascunho).
    const atual = (await payload.findByID({
      collection: "eventos",
      id,
      draft: true,
      overrideAccess: true,
    })) as { _status?: "draft" | "published" | null };
    const status = atual._status === "published" ? "published" : "draft";

    await payload.update({
      collection: "eventos",
      id,
      data: { [campo]: media.id, _status: status },
      overrideAccess: true,
    });

    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro no upload." };
  }
}

export interface RelatorioImportacao {
  /** Rótulos dos campos preenchidos a partir do PDF. */
  preenchidos: string[];
  /** Rótulos dos campos que ficaram vazios para preenchimento manual. */
  vazios: string[];
  palestrantesVinculados: string[];
  /** Especialistas criados agora (ocultos do site até revisão). */
  palestrantesCriados: string[];
  avisos: string[];
}

export interface ResultadoImportacao extends ResultadoEscrita {
  /** Id do rascunho de evento criado, para abrir no detalhe. */
  eventoId?: string;
  /** Nome do rascunho (extraído do PDF ou derivado do arquivo). */
  nome?: string;
  relatorio?: RelatorioImportacao;
}

/** Tira ".pdf", troca separadores por espaço e capitaliza para um título legível. */
function nomeProvisorioDePdf(nomeArquivo: string): string {
  const base = nomeArquivo
    .replace(/\.pdf$/i, "")
    .replace(/[_·]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return base.length > 0 ? base : "Evento importado (rascunho)";
}

/**
 * Cria um Evento EM RASCUNHO a partir do folder PDF: sobe o PDF para a Media e
 * grava um evento `draft` com `folderPdf` vinculado e um nome provisório vindo
 * do arquivo. Os demais campos (modalidade, datas, programação, palestrantes)
 * ficam para a etapa de "porta do PDF" + revisão humana no detalhe.
 *
 * `versions.drafts: true` em Eventos faz o Payload relaxar os campos required
 * quando `draft: true` — então o rascunho é criado sem capa/área/etc. O `slug`
 * vem do nome, com sufixo se já estiver em uso (`slugLivre`).
 */
export async function criarEventoDePdf(arquivo: File): Promise<ResultadoImportacao> {
  try {
    const payload = await obterPayload();

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const media = await payload.create({
      collection: "media",
      data: { alt: arquivo.name },
      file: {
        data: buffer,
        name: arquivo.name,
        mimetype: arquivo.type,
        size: arquivo.size,
      },
      overrideAccess: true,
    });

    // Extração + parse do template. Qualquer falha aqui NÃO bloqueia a
    // importação: cai no rascunho vazio de antes, com aviso no relatório.
    const relatorio: RelatorioImportacao = {
      preenchidos: [],
      vazios: [],
      palestrantesVinculados: [],
      palestrantesCriados: [],
      avisos: [],
    };
    let camposDoPdf: Record<string, unknown> = {};
    let nome = nomeProvisorioDePdf(arquivo.name);
    try {
      const paginas = await extrairTextoPdf(new Uint8Array(buffer));
      if (paginas.join("").trim().length === 0) {
        relatorio.avisos.push(
          "O PDF não tem camada de texto (provável digitalização) — preencha os campos manualmente.",
        );
      } else {
        const dados = parsearFolderEvento(paginas);
        const montagem = montarCamposEvento(dados);
        camposDoPdf = montagem.data;
        relatorio.preenchidos = montagem.preenchidos;
        relatorio.vazios = montagem.vazios;
        if (dados.nome) nome = dados.nome;

        // Área pela marca da vertical na capa ("NTC Gestão Pública"…).
        try {
          const areas = await payload.find({
            collection: "areas",
            limit: 50,
            depth: 0,
            overrideAccess: true,
          });
          const areaId = areaDaVertical(
            dados.vertical,
            areas.docs.map((a) => ({ id: String(a.id), nome: typeof a.nome === "string" ? a.nome : "" })),
          );
          if (areaId) {
            camposDoPdf.area = Number(areaId);
            relatorio.preenchidos.push("Área");
          } else {
            relatorio.vazios.push("Área");
          }
        } catch {
          relatorio.vazios.push("Área");
        }

        // Capa: no molde 2027 a foto da capa vem limpa (o filtro escuro é
        // desenhado por cima); no de 2026 ela já vem escurecida e não serve.
        if (ehMolde2027(paginas)) {
          try {
            const capa = await extrairCapaDoFolder(new Uint8Array(buffer));
            if (capa) {
              const midiaCapa = await payload.create({
                collection: "media",
                data: { alt: `Capa do evento ${nome}` },
                file: {
                  data: Buffer.from(capa),
                  name: `capa-${slugify(nome, { lower: true, strict: true }).slice(0, 60) || "evento"}.jpg`,
                  mimetype: "image/jpeg",
                  size: capa.length,
                },
                overrideAccess: true,
              });
              camposDoPdf.imagemCapa = midiaCapa.id;
              relatorio.preenchidos.push("Capa do evento");
              relatorio.vazios = relatorio.vazios.filter((v) => v !== "Capa do evento");
            }
          } catch {
            relatorio.avisos.push("Não foi possível extrair a capa do PDF — envie a capa manualmente.");
          }
        }

        // Adapta a Local API à superfície mínima tipada (interface mockável).
        const palestrantes = await casarOuCriarPalestrantes(
          {
            async find(args) {
              // pagination:false ⇒ todos os docs (o teto fixo criava
              // duplicatas silenciosas ao passar de N especialistas); select
              // busca só o nome — o casamento não precisa do doc inteiro.
              const r = await payload.find({
                collection: "especialistas",
                limit: args.limit,
                pagination: false,
                depth: 0,
                select: { nome: true },
                overrideAccess: true,
              });
              // Com select, o tipo projetado do Payload não estreita nome —
              // narrowing explícito em vez de cast.
              return {
                docs: r.docs.map((d) => ({
                  id: d.id,
                  nome: typeof d.nome === "string" ? d.nome : "",
                })),
              };
            },
            async create(args) {
              // O objeto vem completo do casarOuCriarPalestrantes (campos
              // obrigatórios da coleção); o cast pontual evita replicar o
              // tipo gerado do Payload na interface mockável. draft:true é
              // obrigatório: sem ele a foto required derruba toda criação.
              // Fixado no slug literal "especialistas" (em vez de extrair de
              // Parameters<typeof payload.create>) para que o tipo narrow
              // para Especialista, não para a união de todas as coleções.
              const r = await payload.create({
                collection: "especialistas",
                data: args.data as unknown as RequiredDataFromCollectionSlug<"especialistas">,
                draft: args.draft,
                overrideAccess: true,
              });
              return { id: r.id };
            },
          },
          dados.palestrantes,
        );
        relatorio.palestrantesVinculados = palestrantes.vinculados;
        relatorio.palestrantesCriados = palestrantes.criados;
        if (palestrantes.pendentes.length > 0) {
          relatorio.avisos.push(
            `Não foi possível cadastrar: ${palestrantes.pendentes.join(", ")}. Vincule manualmente.`,
          );
        }
        if (palestrantes.ids.length > 0) camposDoPdf.palestrantes = palestrantes.ids;
      }
    } catch (e) {
      relatorio.avisos.push(
        `A leitura automática do PDF falhou (${e instanceof Error ? e.message : "erro desconhecido"}) — o rascunho foi criado vazio.`,
      );
      camposDoPdf = {};
    }

    // O mesmo folder pode ser importado de novo com o rascunho anterior ainda
    // no painel; o slug é único, então o novo ganha sufixo (-2, -3…) em vez
    // de a importação inteira falhar.
    const slugDoNome = slugLivre(nome, []);
    const parecidos = await payload.find({
      collection: "eventos",
      where: { slug: { like: slugDoNome } },
      pagination: false,
      depth: 0,
      select: { slug: true },
      overrideAccess: true,
    });
    const slug = slugLivre(
      nome,
      parecidos.docs.map((d) => (typeof d.slug === "string" ? d.slug : "")),
    );
    if (slug !== slugDoNome) {
      relatorio.avisos.push(
        `Já existe um evento com o endereço "${slugDoNome}" (provavelmente uma importação anterior deste folder). Este rascunho ficou com "${slug}"; ajuste o Endereço (slug) antes de publicar, se for o caso.`,
      );
    }

    const evento = await payload.create({
      collection: "eventos",
      // `camposDoPdf` é Record<string, unknown> (vindo do parser do PDF,
      // campos variáveis) e o rascunho é criado propositalmente sem
      // area/dataInicio/modalidade — ver comentário da função acima:
      // `versions.drafts: true` na coleção faz o Payload relaxar os campos
      // required quando `draft: true`, então o cast reflete uma garantia de
      // runtime que o tipo gerado (pensado para o registro completo) não
      // expressa.
      data: {
        ...camposDoPdf,
        nome,
        slug,
        folderPdf: media.id,
        _status: "draft",
      } as RequiredDataFromCollectionSlug<"eventos">,
      draft: true,
      overrideAccess: true,
    });

    return { ok: true, eventoId: String(evento.id), nome, relatorio };
  } catch (e) {
    if (ehErroSlugDuplicado(e)) return { ok: false, erro: ERRO_SLUG_EVENTO };
    return { ok: false, erro: e instanceof Error ? e.message : "Erro ao importar o PDF." };
  }
}

/* ---------------- Conteúdos editoriais ---------------- */

export interface CamposConteudo {
  titulo: string;
  slug: string;
  categoria: string;
  areaId: string;
  lide: string;
  corpoMarkdown: string;
  assinatura: string;
  autorIds: string[];
  dataPublicacao: string;
  destaque: boolean;
  anunciarEmPreparacao: boolean;
  linkExterno: string;
  seoTitulo: string;
  seoDescricao: string;
}

/** Erros do Postgres/Payload que têm tradução legível para o editor. */
function traduzirErroConteudo(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (/duplicate key|unique constraint/i.test(msg)) {
    return "Já existe um conteúdo com este endereço (slug).";
  }
  return msg || "Erro ao salvar o conteúdo.";
}

function validarConteudo(campos: CamposConteudo): string | null {
  if (campos.titulo.trim().length === 0) return "Informe o título do conteúdo.";
  if (campos.lide.trim().length === 0) return "Informe a lide (resumo de abertura).";
  if (campos.lide.trim().length > 280) return "A lide deve ter no máximo 280 caracteres.";
  if (campos.categoria.trim().length === 0) return "Escolha a categoria.";
  return null;
}

export async function salvarConteudoCms(
  id: string | null,
  campos: CamposConteudo,
): Promise<ResultadoEscrita & { id?: string }> {
  const erro = validarConteudo(campos);
  if (erro) return { ok: false, erro };

  const data: Record<string, unknown> = {
    titulo: campos.titulo.trim(),
    categoria: campos.categoria,
    area: campos.areaId.trim().length > 0 ? Number(campos.areaId) : null,
    lide: campos.lide.trim(),
    corpo: markdownParaLexical(campos.corpoMarkdown),
    assinatura: ouNulo(campos.assinatura),
    autor: campos.autorIds.map((v) => Number(v)).filter((n) => !Number.isNaN(n)),
    dataPublicacao: campos.dataPublicacao,
    destaque: campos.destaque,
    anunciarEmPreparacao: campos.anunciarEmPreparacao,
    linkExterno: ouNulo(campos.linkExterno),
    seo: {
      tituloSeo: ouNulo(campos.seoTitulo),
      descricaoSeo: ouNulo(campos.seoDescricao),
    },
  };
  // Slug vazio deixa o hook autoSlug("titulo") gerar a partir do título.
  if (campos.slug.trim().length > 0) data.slug = campos.slug.trim();
  // `data` é montado como Record (categoria/áreas/ids em runtime, validados
  // pelo formulário) e convertido ao tipo gerado só no limite da Local API —
  // mesmo padrão de criarEventoDePdf acima (o tipo gerado descreve o
  // documento completo; aqui o rascunho pode nascer parcial, coberto por
  // `versions.drafts: true` na coleção).
  const dadosConteudo = data as unknown as RequiredDataFromCollectionSlug<"conteudos">;

  try {
    const payload = await obterPayload();
    if (id) {
      // draft: true preserva o estado de publicação — salvar não publica.
      await payload.update({
        collection: "conteudos",
        id,
        data: dadosConteudo,
        draft: true,
        overrideAccess: true,
      });
      return { ok: true, id };
    }
    const criado = await payload.create({
      collection: "conteudos",
      data: dadosConteudo,
      draft: true,
      overrideAccess: true,
    });
    return { ok: true, id: String((criado as { id: string | number }).id) };
  } catch (e) {
    return { ok: false, erro: traduzirErroConteudo(e) };
  }
}

export async function publicarConteudoCms(id: string): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    await payload.update({
      collection: "conteudos",
      id,
      data: { _status: "published" },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: traduzirErroConteudo(e) };
  }
}

export async function despublicarConteudoCms(id: string): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    await payload.update({
      collection: "conteudos",
      id,
      data: { _status: "draft" },
      overrideAccess: true,
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: traduzirErroConteudo(e) };
  }
}

export async function excluirConteudoCms(id: string): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();
    await payload.delete({ collection: "conteudos", id, overrideAccess: true });
    return { ok: true };
  } catch (e) {
    return { ok: false, erro: traduzirErroConteudo(e) };
  }
}

/**
 * Upload da imagem de destaque ou do anexo de download de um conteúdo.
 *
 * O <CampoUpload> do painel é específico do evento — coleção e par de campos
 * são fixos em `enviarMidiaEvento` —, então o conteúdo precisa do seu próprio
 * caminho de escrita. Mesma mecânica: cria a Media pela Local API (variantes
 * + Supabase Storage) e aponta o campo.
 *
 * Grava com `draft: true`, como `salvarConteudoCms`: o arquivo entra no
 * rascunho e vai ao ar no próximo "Publicar", junto com o texto. Escrever
 * direto no publicado levaria ao ar, de carona, as edições de texto ainda
 * pendentes no rascunho.
 *
 * `alt` é o texto alternativo escrito pelo editor no painel — a página de
 * leitura do site o publica como o `alt` da capa (WCAG 2.1 AA, §10). Vazio
 * só acontece no anexo de download, que não tem campo de alt na tela (é um
 * PDF, nunca renderizado como imagem) e cai no nome do arquivo, porque
 * `media.alt` é obrigatório na coleção.
 */
export async function enviarMidiaConteudo(
  id: string,
  campo: "imagemDestaque" | "anexoDownload",
  arquivo: File,
  alt: string,
): Promise<ResultadoEscrita> {
  try {
    const payload = await obterPayload();

    const buffer = Buffer.from(await arquivo.arrayBuffer());
    const media = await payload.create({
      collection: "media",
      data: { alt: alt.trim().length > 0 ? alt.trim() : arquivo.name },
      file: {
        data: buffer,
        name: arquivo.name,
        mimetype: arquivo.type,
        size: arquivo.size,
      },
      overrideAccess: true,
    });

    // Chave literal, não computada: `campo` chega como argumento de Server
    // Action, então a união só existe em tempo de compilação. O ternário
    // fecha a porta para um campo arbitrário chegar ao `data` em runtime — e
    // de quebra o objeto se tipa sozinho, sem o cast duplo (§4.4).
    const dados =
      campo === "imagemDestaque"
        ? { imagemDestaque: media.id }
        : { anexoDownload: media.id };

    await payload.update({
      collection: "conteudos",
      id,
      data: dados,
      draft: true,
      overrideAccess: true,
    });

    return { ok: true };
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro no upload." };
  }
}

/* ---------------- Contatos institucionais (Global Rodapé) ---------------- */

export interface CamposContatos {
  telefoneInstitucional: string;
  whatsappInstitucional: string;
  emailInstitucional: string;
  emailImprensa: string;
  emailParcerias: string;
  emailDpo: string;
  emailSuporte: string;
  emailEventos: string;
  enderecoCompleto: string;
  razaoSocial: string;
  cnpj: string;
  verticais: { vertical: string; email: string; opcaoTelefone: string }[];
}

const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validarEmailObrigatorio(valor: string, rotulo: string): string | null {
  if (valor.trim().length === 0) return `Informe o e-mail (${rotulo}).`;
  if (!REGEX_EMAIL.test(valor.trim())) return `E-mail inválido (${rotulo}).`;
  return null;
}

function validarEmailOpcional(valor: string, rotulo: string): string | null {
  if (valor.trim().length === 0) return null;
  if (!REGEX_EMAIL.test(valor.trim())) return `E-mail inválido (${rotulo}).`;
  return null;
}

/** Ao menos 10 dígitos (DDD + número), descartando parênteses/traços/espaços. */
function validarTelefone(valor: string, rotulo: string): string | null {
  const digitos = valor.replace(/\D/g, "");
  if (digitos.length < 10) return `${rotulo}: informe o número com DDD (mínimo 10 dígitos).`;
  return null;
}

function validarContatos(campos: CamposContatos): string | null {
  const validacoes = [
    validarEmailObrigatorio(campos.emailInstitucional, "institucional"),
    validarEmailOpcional(campos.emailImprensa, "imprensa"),
    validarEmailOpcional(campos.emailParcerias, "parcerias"),
    validarEmailOpcional(campos.emailDpo, "DPO"),
    validarEmailOpcional(campos.emailSuporte, "suporte"),
    validarEmailOpcional(campos.emailEventos, "eventos"),
    ...campos.verticais.map((v) => validarEmailOpcional(v.email, `vertical ${v.vertical}`)),
    validarTelefone(campos.telefoneInstitucional, "Telefone institucional"),
    validarTelefone(campos.whatsappInstitucional, "WhatsApp institucional"),
  ];
  if (campos.enderecoCompleto.trim().length === 0) {
    validacoes.push("Informe o endereço completo.");
  }
  return validacoes.find((e): e is string => e !== null) ?? null;
}

const AVISO_REVALIDACAO =
  "Os contatos foram salvos, mas a atualização no site pode levar alguns minutos.";

/**
 * Melhor esforço: pede ao front que revalide o layout inteiro (o rodapé
 * aparece em toda página, não só em "/"). Nunca lança — falha vira `aviso`
 * no retorno de `salvarContatosCms`, não `erro` (o dado já está salvo).
 */
async function revalidarLayoutDoSite(): Promise<boolean> {
  const frontUrl = process.env.PAYLOAD_PUBLIC_FRONT_URL ?? "http://localhost:3000";
  const secret = process.env.REVALIDATE_SECRET ?? "";
  try {
    const resposta = await fetch(`${frontUrl}/api/revalidate`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Revalidate-Secret": secret },
      body: JSON.stringify({ path: "/", escopo: "layout" }),
    });
    return resposta.ok;
  } catch (e) {
    console.error("[salvarContatosCms] Falha ao revalidar o site.", e);
    return false;
  }
}

/**
 * Grava os contatos institucionais no Global `rodape` — o rodapé (presente
 * em todas as páginas do site) e as páginas de Contato/O Grupo/legais leem
 * daqui (Task 13, `apps/web/lib/contatos.ts`). Depois de salvar, pede a
 * revalidação do layout inteiro do site (não só um path) — falha nessa
 * segunda etapa vira `aviso`, o dado já está persistido.
 */
export async function salvarContatosCms(campos: CamposContatos): Promise<ResultadoEscrita> {
  const erro = validarContatos(campos);
  if (erro) return { ok: false, erro };

  try {
    const payload = await obterPayload();
    await payload.updateGlobal({
      slug: "rodape",
      data: {
        telefoneInstitucional: campos.telefoneInstitucional.trim(),
        whatsappInstitucional: campos.whatsappInstitucional.trim(),
        emailInstitucional: campos.emailInstitucional.trim(),
        emailImprensa: ouNulo(campos.emailImprensa),
        emailParcerias: ouNulo(campos.emailParcerias),
        emailDpo: ouNulo(campos.emailDpo),
        emailSuporte: ouNulo(campos.emailSuporte),
        emailEventos: ouNulo(campos.emailEventos),
        enderecoCompleto: campos.enderecoCompleto.trim(),
        razaoSocial: ouNulo(campos.razaoSocial),
        cnpj: ouNulo(campos.cnpj),
        // `vertical` chega como string do formulário; o schema do Global
        // tipa a coluna como union literal ("educacao"/"gestao-publica"/
        // "saude") — a tela de Configurações renderiza as 3 linhas fixas de
        // VERTICAIS_CONTATO e não deixa editar a chave `vertical` em si, só
        // e-mail/opção de telefone, então o cast reflete uma garantia da UI,
        // não uma checagem nova.
        verticais: campos.verticais.map((v) => ({
          vertical: v.vertical as NonNullable<Rodape["verticais"]>[number]["vertical"],
          email: v.email.trim(),
          opcaoTelefone: v.opcaoTelefone.trim(),
        })),
      },
      overrideAccess: true,
    });
  } catch (e) {
    return { ok: false, erro: e instanceof Error ? e.message : "Erro ao salvar os contatos." };
  }

  const revalidou = await revalidarLayoutDoSite();
  return revalidou ? { ok: true } : { ok: true, aviso: AVISO_REVALIDACAO };
}

/* ---------------- Palestrantes (coleção especialistas) + Corpo Docente ---------------- */

export interface CamposPalestrante {
  nome: string;
  titulacao: string;
  instituicao: string;
  cargoAtual: string;
  /** undefined = não mudou (não reenviar). Obrigatório e não vazio na criação. */
  curriculoCurtoMarkdown?: string;
  /** undefined = não mudou (não reenviar). */
  curriculoCompletoMarkdown?: string;
  linkLattes: string;
  linkLinkedin: string;
  vertical: string;
  tipo: string;
  frente: string;
  formacao: string;
  atuacao: string[];
  linhasAtuacaoIds: string[];
  programasIds: string[];
  ocultarDoSite: boolean;
  /**
   * Ausente = não mexer no card do Corpo Docente; null = remover o card;
   * objeto = criar/atualizar o card.
   */
  corpoDocente?: CardDesejado | null;
}

const CHAVES_TEXTO_PALESTRANTE = [
  "nome",
  "titulacao",
  "instituicao",
  "cargoAtual",
  "linkLattes",
  "linkLinkedin",
  "vertical",
  "tipo",
  "frente",
  "formacao",
] as const;

const CHAVES_TEXTO_CARD = [
  "tag",
  "axisBadge",
  "credencialCard",
  "metaAtuacao",
  "metaEixos",
  "programasTexto",
  "programasStrong",
  "sufixoPrograma",
  "ctaHref",
  "ctaRotulo",
] as const;

const ehListaDeTextos = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === "string");

function ehCardDesejado(v: unknown): v is CardDesejado {
  if (typeof v !== "object" || v === null) return false;
  const c = v as { formato?: unknown; textos?: unknown };
  if (c.formato !== "featured" && c.formato !== "expert") return false;
  if (typeof c.textos !== "object" || c.textos === null) return false;
  const t = c.textos as Record<string, unknown>;
  return CHAVES_TEXTO_CARD.every((k) => typeof t[k] === "string");
}

/**
 * O JSON que chega da Server Action tem o formato de `CamposPalestrante`?
 * Server Action é endpoint público: o `FormData` pode vir forjado.
 */
export function ehCamposPalestrante(v: unknown): v is CamposPalestrante {
  if (typeof v !== "object" || v === null) return false;
  const c = v as Record<string, unknown>;
  const opcional = (x: unknown) => x === undefined || typeof x === "string";
  return (
    CHAVES_TEXTO_PALESTRANTE.every((k) => typeof c[k] === "string") &&
    opcional(c.curriculoCurtoMarkdown) &&
    opcional(c.curriculoCompletoMarkdown) &&
    ehListaDeTextos(c.atuacao) &&
    ehListaDeTextos(c.linhasAtuacaoIds) &&
    ehListaDeTextos(c.programasIds) &&
    typeof c.ocultarDoSite === "boolean" &&
    (c.corpoDocente === undefined || c.corpoDocente === null || ehCardDesejado(c.corpoDocente))
  );
}

const ERRO_DADOS_INVALIDOS = "Dados do formulário inválidos.";
const ERRO_FOTO_OBRIGATORIA = "Envie a foto do palestrante.";
const ERRO_CURRICULO_CURTO = "Informe o currículo curto.";
const ERRO_ULTIMO_CARD =
  "O Corpo Docente precisa de ao menos um nome — inclua outro antes de tirar este.";

const ehIdNumerico = (v: string) => /^\d+$/.test(v);

/**
 * Falha do Global `corpo-docente` numa escrita de card. A mensagem diz que o
 * problema está no Global (hero, quicklinks, métricas… validados inteiros ao
 * gravar publicado), não no palestrante que o PO acabou de editar.
 */
export class ErroCorpoDocente extends Error {
  constructor(causa: unknown) {
    const detalhe = causa instanceof Error ? causa.message : String(causa);
    super(
      `Não foi possível atualizar o Corpo Docente (${detalhe || "erro desconhecido"}) — o problema está nos dados da página Corpo Docente, não neste palestrante.`,
    );
    this.name = "ErroCorpoDocente";
  }
}

/** Cards do Global, da versão mais recente (`draft: true`). */
export async function lerCardsCorpoDocente(payload: Payload, req?: PayloadRequest): Promise<CardGlobal[]> {
  const global = await payload.findGlobal({ slug: "corpo-docente", depth: 0, draft: true, req });
  return global.cards ?? [];
}

/**
 * Troca só `cards` e grava o Global PUBLICADO (o resto vai intacto). Chamada
 * provada contra o banco real na Task 1 do plano. Lança `ErroCorpoDocente`.
 */
export async function gravarCardsCorpoDocente(
  payload: Payload,
  req: PayloadRequest,
  cards: CardGlobal[],
): Promise<void> {
  try {
    await payload.updateGlobal({
      slug: "corpo-docente",
      data: { cards, _status: "published" },
      depth: 0,
      overrideAccess: true,
      req,
    });
  } catch (e) {
    throw new ErroCorpoDocente(e);
  }
}

const temPessoa = (cards: CardGlobal[]) => cards.some((c) => c.formato !== "axis");
const mudou = (antes: CardGlobal[], depois: CardGlobal[]) => JSON.stringify(antes) !== JSON.stringify(depois);

function validarPalestrante(
  id: string | null,
  campos: CamposPalestrante,
  foto: { arquivo: File; alt: string } | null,
): string | null {
  if (id !== null && !ehIdNumerico(id)) return ERRO_DADOS_INVALIDOS;
  if (![...campos.linhasAtuacaoIds, ...campos.programasIds].every(ehIdNumerico)) return ERRO_DADOS_INVALIDOS;
  if (campos.nome.trim() === "") return "Informe o nome do palestrante.";
  if (campos.titulacao.trim() === "") return "Informe a titulação.";
  if (campos.instituicao.trim() === "") return "Informe a instituição.";
  if (id === null && foto === null) return ERRO_FOTO_OBRIGATORIA;
  if (foto !== null && !foto.arquivo.type.startsWith("image/")) return "A foto precisa ser uma imagem.";
  if (campos.corpoDocente && !ctaHrefPermitido(campos.corpoDocente.textos.ctaHref)) {
    return "Link do botão do card: use um endereço que comece com /, #, http://, https:// ou mailto:.";
  }
  const curto = campos.curriculoCurtoMarkdown;
  if ((id === null && curto === undefined) || (curto !== undefined && curto.trim() === "")) {
    return ERRO_CURRICULO_CURTO;
  }
  return null;
}

const ERRO_NOME_REPETIDO =
  "Já existe um palestrante com este nome. Diferencie o nome (ex.: inclua o sobrenome).";

function traduzirErroPalestrante(e: unknown): string {
  if (e instanceof ErroCorpoDocente) return e.message;
  if (ehErroSlugDuplicado(e)) return ERRO_NOME_REPETIDO;
  const msg = e instanceof Error ? e.message : String(e);
  return msg || "Erro ao salvar o palestrante.";
}

function dadosDoEspecialista(campos: CamposPalestrante, fotoId: number | string | null): Record<string, unknown> {
  return {
    nome: campos.nome.trim(),
    titulacao: campos.titulacao,
    instituicao: campos.instituicao.trim(),
    cargoAtual: ouNulo(campos.cargoAtual),
    // Markdown só é reenviado se mudou: reescrever um campo intocado
    // degradaria o Lexical importado (mesma regra do catálogo, v3.4).
    ...(campos.curriculoCurtoMarkdown !== undefined
      ? { curriculoCurto: markdownParaLexical(campos.curriculoCurtoMarkdown) }
      : {}),
    ...(campos.curriculoCompletoMarkdown !== undefined
      ? {
          curriculoCompleto:
            campos.curriculoCompletoMarkdown.trim() === ""
              ? null
              : markdownParaLexical(campos.curriculoCompletoMarkdown),
        }
      : {}),
    linkLattes: ouNulo(campos.linkLattes),
    linkLinkedin: ouNulo(campos.linkLinkedin),
    vertical: ouNulo(campos.vertical),
    tipo: ouNulo(campos.tipo),
    frente: ouNulo(campos.frente),
    formacao: ouNulo(campos.formacao),
    atuacao: campos.atuacao,
    linhasAtuacao: campos.linhasAtuacaoIds.map(Number),
    programasRelacionados: campos.programasIds.map(Number),
    ocultarDoSite: campos.ocultarDoSite,
    ...(fotoId !== null ? { foto: fotoId } : {}),
    // Sem rascunho para palestrante (spec §4.1): salvar já manda para o site.
    _status: "published",
  };
}

/**
 * Cria ou atualiza um palestrante PUBLICADO e inclui/atualiza/remove o card
 * dele no Global `corpo-docente`, as duas escritas na mesma transação.
 *
 * Toda recusa de validação acontece antes de qualquer escrita (inclusive a
 * da foto). A `media` da foto é criada ANTES da transação: upload em storage
 * não é transacional, e uma media órfã numa falha é aceitável (já acontece no
 * import de PDF).
 */
export async function salvarPalestranteCms(
  usuario: UsuarioAutenticado,
  id: string | null,
  campos: CamposPalestrante,
  foto: { arquivo: File; alt: string } | null,
): Promise<ResultadoEscrita & { id?: string }> {
  const erro = validarPalestrante(id, campos, foto);
  if (erro) return { ok: false, erro };

  try {
    const payload = await obterPayload();

    if (id === null) {
      // Mesmo cálculo do hook `autoSlug` da coleção, que gera o slug do nome
      // na criação; conferido antes de subir a foto para não deixar media órfã.
      const slug = slugify(campos.nome.trim(), { lower: true, strict: true, locale: "pt" });
      const existente = await payload.find({
        collection: "especialistas",
        where: { slug: { equals: slug } },
        draft: true,
        limit: 1,
        depth: 0,
        overrideAccess: true,
      });
      if (existente.docs.length > 0) return { ok: false, erro: ERRO_NOME_REPETIDO };
    } else {
      // Publicar exige foto e currículo curto: um especialista criado em
      // rascunho pelo import de PDF pode não ter nenhum dos dois.
      const atual = (await payload.findByID({
        collection: "especialistas",
        id,
        depth: 0,
        draft: true,
        overrideAccess: true,
      })) as { foto?: unknown; curriculoCurto?: unknown };
      if (foto === null && (atual.foto === null || atual.foto === undefined)) {
        return { ok: false, erro: ERRO_FOTO_OBRIGATORIA };
      }
      if (campos.curriculoCurtoMarkdown === undefined && !atual.curriculoCurto) {
        return { ok: false, erro: ERRO_CURRICULO_CURTO };
      }
      if (campos.corpoDocente !== undefined) {
        const lidos = await lerCardsCorpoDocente(payload);
        const novos = aplicarCardDe(lidos, id, campos.corpoDocente);
        if (mudou(lidos, novos) && !temPessoa(novos)) return { ok: false, erro: ERRO_ULTIMO_CARD };
      }
    }

    let fotoId: number | string | null = null;
    if (foto !== null) {
      const alt = foto.alt.trim();
      const media = await payload.create({
        collection: "media",
        data: { alt: alt.length > 0 ? alt : campos.nome.trim() },
        file: {
          data: Buffer.from(await foto.arquivo.arrayBuffer()),
          name: foto.arquivo.name,
          mimetype: foto.arquivo.type,
          size: foto.arquivo.size,
        },
        overrideAccess: true,
      });
      fotoId = media.id;
    }

    // O tipo gerado descreve o documento completo e não admite `null` nem o
    // Lexical do conversor (`children: unknown[]`); os selects chegam como
    // string validada pelo próprio Payload. Conversão uma vez, no limite da
    // Local API — mesmo padrão de `salvarConteudoCms`.
    const data = dadosDoEspecialista(campos, fotoId) as unknown as RequiredDataFromCollectionSlug<"especialistas">;

    const idFinal = await executarEmTransacao(payload, usuario, async (req) => {
      let salvoId: string;
      if (id === null) {
        const criado = await payload.create({ collection: "especialistas", data, overrideAccess: true, req });
        salvoId = String(criado.id);
      } else {
        await payload.update({ collection: "especialistas", id, data, overrideAccess: true, req });
        salvoId = id;
      }
      if (campos.corpoDocente !== undefined) {
        // Relido dentro da transação: a lista pode ter mudado desde a checagem.
        const lidos = await lerCardsCorpoDocente(payload, req);
        const novos = aplicarCardDe(lidos, salvoId, campos.corpoDocente);
        if (mudou(lidos, novos)) {
          // Lançar (não retornar) para reverter a escrita do especialista.
          if (!temPessoa(novos)) throw new Error(ERRO_ULTIMO_CARD);
          await gravarCardsCorpoDocente(payload, req, novos);
        }
      }
      return salvoId;
    });
    return { ok: true, id: idFinal };
  } catch (e) {
    return { ok: false, erro: traduzirErroPalestrante(e) };
  }
}

/**
 * Grava a nova ordem dos cards de pessoa do Corpo Docente (os de eixo ficam
 * onde estão). O Global é relido dentro da transação e `reordenarCards`
 * recusa se a lista mudou desde que a tela foi aberta.
 */
export async function salvarOrdemCorpoDocenteCms(
  usuario: UsuarioAutenticado,
  idsNaOrdem: string[],
): Promise<ResultadoEscrita> {
  if (!idsNaOrdem.every(ehIdNumerico)) return { ok: false, erro: ERRO_DADOS_INVALIDOS };
  try {
    const payload = await obterPayload();
    await executarEmTransacao(payload, usuario, async (req) => {
      const lidos = await lerCardsCorpoDocente(payload, req);
      await gravarCardsCorpoDocente(payload, req, reordenarCards(lidos, idsNaOrdem));
    });
    return { ok: true };
  } catch (e) {
    if (e instanceof ListaDesatualizadaError) {
      return {
        ok: false,
        erro: "A lista do Corpo Docente mudou desde que a tela foi aberta — recarregue e tente de novo.",
      };
    }
    return { ok: false, erro: traduzirErroPalestrante(e) };
  }
}
