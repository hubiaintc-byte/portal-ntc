import { ValidationError } from "payload";
import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.fn();
const update = vi.fn();
const findByID = vi.fn();
const find = vi.fn();
const count = vi.fn();
const remover = vi.fn();
const pedirRevalidacao = vi.fn();
const paginasDosProgramasDoEvento = vi.fn();

vi.mock("@/lib/payloadClient", () => ({
  obterPayload: async () => ({ create, update, findByID, find, count, delete: remover }),
}));

vi.mock("./revalidarSite", async (original) => ({
  ...(await original<typeof import("./revalidarSite")>()),
  pedirRevalidacao: (...a: unknown[]) => pedirRevalidacao(...a),
  paginasDosProgramasDoEvento: (...a: unknown[]) => paginasDosProgramasDoEvento(...a),
}));

import {
  criarEventoEmBrancoCms,
  excluirEventoCms,
  publicarEvento,
  salvarCamposEvento,
  type CamposEventoCompletos,
} from "./painelCmsEscrita";

/** O que o adapter drizzle 3.90 lança numa violação de unicidade (23505). */
const slugDuplicado = () =>
  new ValidationError({ collection: "eventos", errors: [{ message: "Value must be unique", path: "slug" }] });
const ERRO_SLUG = "Já existe um evento com este endereço (slug).";
import { ehSlugProvisorio } from "./slugEvento";

const campos: CamposEventoCompletos = {
  nome: "Seminário de Gestão Escolar",
  slug: "novo-evento-rascunho-abc",
  areaId: "",
  programaId: "",
  dataInicio: "",
  dataFim: "",
  resumo: "",
  modalidade: "",
  cargaHoraria: "",
  valor: "",
  linkInscricaoExterna: "",
  localNome: "",
  localEndereco: "",
  localCidade: "",
  localEstado: "",
  replayDisponivel: false,
  prazoReplay: "",
  publicoAlvoTexto: "",
  objetivosTexto: "",
  conteudoProgramaticoTexto: "",
  programacaoDetalhada: [],
  diferenciais: [],
  faq: [],
};

beforeEach(() => {
  create.mockReset();
  update.mockReset();
  findByID.mockReset();
  find.mockReset();
  find.mockResolvedValue({ docs: [] });
  count.mockReset();
  count.mockResolvedValue({ totalDocs: 0 });
  remover.mockReset();
  remover.mockResolvedValue({});
  pedirRevalidacao.mockReset();
  pedirRevalidacao.mockResolvedValue(true);
  paginasDosProgramasDoEvento.mockReset();
  paginasDosProgramasDoEvento.mockResolvedValue([]);
});

describe("criarEventoEmBrancoCms", () => {
  it("cria rascunho com nome e slug provisórios e devolve o id", async () => {
    create.mockResolvedValue({ id: 31 });
    const r = await criarEventoEmBrancoCms();
    expect(r).toEqual({ ok: true, id: "31" });
    const enviado = create.mock.calls[0]![0];
    expect(enviado.collection).toBe("eventos");
    expect(enviado.draft).toBe(true);
    expect(enviado.data.nome).toBe("Novo evento");
    expect(ehSlugProvisorio(enviado.data.slug)).toBe(true);
  });

  it("devolve o erro quando a criação falha", async () => {
    create.mockRejectedValue(new Error("falhou"));
    expect(await criarEventoEmBrancoCms()).toEqual({ ok: false, erro: "falhou" });
  });
});

describe("salvarCamposEvento (slug)", () => {
  it("lê o slug atual e grava o slug derivado do nome quando era provisório", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    update.mockResolvedValue({});
    const r = await salvarCamposEvento("9", campos);
    expect(r).toEqual({ ok: true });
    expect(findByID.mock.calls[0]![0]).toMatchObject({ collection: "eventos", id: "9", draft: true, depth: 0 });
    expect(update.mock.calls[0]![0].data.slug).toBe("seminario-de-gestao-escolar");
  });

  it("confere antes de salvar se outro evento (inclusive rascunho) já usa o slug", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    find.mockResolvedValue({ docs: [{ id: 4 }] });
    expect(await salvarCamposEvento("9", campos)).toEqual({ ok: false, erro: ERRO_SLUG });
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({
        collection: "eventos",
        where: { and: [{ slug: { equals: "seminario-de-gestao-escolar" } }, { id: { not_equals: "9" } }] },
        draft: true,
        limit: 1,
        depth: 0,
      }),
    );
    expect(update).not.toHaveBeenCalled();
  });

  it("traduz a ValidationError de unicidade do slug lançada pelo Payload", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    update.mockRejectedValue(slugDuplicado());
    expect(await salvarCamposEvento("9", campos)).toEqual({ ok: false, erro: ERRO_SLUG });
  });
});

describe("área do evento", () => {
  it("grava a área escolhida como relação numérica", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    update.mockResolvedValue({});
    await salvarCamposEvento("9", { ...campos, areaId: "2" });
    expect(update.mock.calls[0]?.[0].data.area).toBe(2);
  });

  it("sem área escolhida não sobrescreve a gravada", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    update.mockResolvedValue({});
    await salvarCamposEvento("9", campos);
    expect(update.mock.calls[0]?.[0].data).not.toHaveProperty("area");
  });
});

describe("programa do evento (vínculo opcional)", () => {
  it("grava o programa escolhido como relação numérica", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    update.mockResolvedValue({});
    await salvarCamposEvento("9", { ...campos, programaId: "7" });
    expect(update.mock.calls[0]?.[0].data.programa).toBe(7);
  });

  it("sem programa grava o evento como avulso (desvincula)", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    update.mockResolvedValue({});
    await salvarCamposEvento("9", campos);
    expect(update.mock.calls[0]?.[0].data.programa).toBeNull();
  });

  it("recusa id de programa que não é número, sem gravar", async () => {
    findByID.mockResolvedValue({ slug: "novo-evento-rascunho-abc" });
    const r = await salvarCamposEvento("9", { ...campos, programaId: "abc" });
    expect(r.ok).toBe(false);
    expect(update).not.toHaveBeenCalled();
  });
});

describe("publicarEvento", () => {
  it("diz quais campos obrigatórios faltam para publicar", async () => {
    update.mockRejectedValue(
      new ValidationError({
        collection: "eventos",
        errors: [
          { message: "This field is required.", path: "area" },
          { message: "This field is required.", path: "imagemCapa" },
        ],
      }),
    );
    expect(await publicarEvento("9")).toEqual({
      ok: false,
      erro: "Para publicar, preencha: Área, Capa do evento.",
    });
  });

  it("campo de linha repetível aparece pelo nome da seção, sem repetir", async () => {
    update.mockRejectedValue(
      new ValidationError({
        collection: "eventos",
        errors: [
          { message: "x", path: "programacaoDetalhada.0.horario" },
          { message: "x", path: "programacaoDetalhada.1.horario" },
        ],
      }),
    );
    expect(await publicarEvento("9")).toEqual({
      ok: false,
      erro: "Para publicar, preencha: Programação detalhada.",
    });
  });

  it("traduz a colisão de slug que só aparece ao publicar", async () => {
    update.mockRejectedValue(slugDuplicado());
    expect(await publicarEvento("9")).toEqual({ ok: false, erro: ERRO_SLUG });
  });

  it("outros erros seguem com a mensagem original", async () => {
    update.mockRejectedValue(new Error("falhou"));
    expect(await publicarEvento("9")).toEqual({ ok: false, erro: "falhou" });
  });
});

describe("excluirEventoCms", () => {
  it("recusa evento que está em proposta do CRM, sem apagar", async () => {
    findByID.mockResolvedValue({ id: 9, slug: "sicx", _status: "draft" });
    count.mockResolvedValue({ totalDocs: 1 });
    const r = await excluirEventoCms("9");
    expect(r).toEqual({
      ok: false,
      erro: "Este evento está em 1 proposta do CRM. Tire-o da proposta antes de excluir.",
    });
    expect(remover).not.toHaveBeenCalled();
  });

  it("exclui rascunho sem pedir revalidação do site", async () => {
    findByID.mockResolvedValue({ id: 9, slug: "sicx", _status: "draft" });
    const r = await excluirEventoCms("9");
    expect(r).toEqual({ ok: true });
    expect(remover).toHaveBeenCalledWith(expect.objectContaining({ collection: "eventos", id: 9 }));
    expect(pedirRevalidacao).not.toHaveBeenCalled();
  });

  it("exclui publicado e revalida Home, agenda, a página do evento e os programas", async () => {
    findByID.mockResolvedValue({ id: 9, slug: "sicx", _status: "published" });
    paginasDosProgramasDoEvento.mockResolvedValue([{ path: "/programas/agip" }]);
    const r = await excluirEventoCms("9");
    expect(r).toEqual({ ok: true });
    // Páginas lidas antes do delete: depois não há evento para ler.
    expect(Number(paginasDosProgramasDoEvento.mock.invocationCallOrder[0])).toBeLessThan(
      Number(remover.mock.invocationCallOrder[0]),
    );
    expect(pedirRevalidacao).toHaveBeenCalledWith([
      { path: "/" },
      { path: "/agenda" },
      { path: "/agenda/sicx" },
      { path: "/programas/agip" },
    ]);
  });

  it("revalidação que falha vira aviso, não erro", async () => {
    findByID.mockResolvedValue({ id: 9, slug: "sicx", _status: "published" });
    pedirRevalidacao.mockResolvedValue(false);
    const r = await excluirEventoCms("9");
    expect(r.ok).toBe(true);
    expect(r.aviso).toBe("Evento excluído, mas a atualização no site pode levar alguns minutos.");
  });

  it("falha do delete volta como erro", async () => {
    findByID.mockResolvedValue({ id: 9, slug: "sicx", _status: "draft" });
    remover.mockRejectedValue(new Error("falhou"));
    expect(await excluirEventoCms("9")).toEqual({ ok: false, erro: "falhou" });
  });
});
