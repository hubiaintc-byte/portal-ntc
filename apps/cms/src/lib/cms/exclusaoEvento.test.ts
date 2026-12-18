import { describe, expect, it, vi } from "vitest";

import { bloquearEventoEmProposta, motivoBloqueioExclusaoEvento } from "./exclusaoEvento";

describe("motivoBloqueioExclusaoEvento", () => {
  it("sem proposta: pode excluir", () => {
    expect(motivoBloqueioExclusaoEvento(0)).toBeNull();
  });

  it("uma proposta: singular", () => {
    expect(motivoBloqueioExclusaoEvento(1)).toBe(
      "Este evento está em 1 proposta do CRM. Tire-o da proposta antes de excluir.",
    );
  });

  it("várias propostas: plural", () => {
    expect(motivoBloqueioExclusaoEvento(3)).toBe(
      "Este evento está em 3 propostas do CRM. Tire-o das propostas antes de excluir.",
    );
  });
});

describe("bloquearEventoEmProposta", () => {
  it("lança quando há proposta e conta pelo campo eventos", async () => {
    const count = vi.fn().mockResolvedValue({ totalDocs: 2 });
    const req = { payload: { count } };
    await expect(
      bloquearEventoEmProposta({ id: 7, req } as never),
    ).rejects.toThrow("2 propostas");
    expect(count).toHaveBeenCalledWith(
      expect.objectContaining({ collection: "propostas", where: { eventos: { equals: 7 } } }),
    );
  });

  it("passa quando não há proposta", async () => {
    const req = { payload: { count: vi.fn().mockResolvedValue({ totalDocs: 0 }) } };
    await expect(bloquearEventoEmProposta({ id: 7, req } as never)).resolves.toBeUndefined();
  });
});
