import type { Evento as EventoCMS } from "@ntc/types/payload-types";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/payloadClient", () => ({ obterPayload: async () => ({}) }));

import { vinculoComPrograma } from "./eventos";

describe("vinculoComPrograma", () => {
  it("evento vinculado mostra sigla e nome com link para o programa", () => {
    const programa = { id: 3, sigla: "AGIP", slug: "agip", nomeCompleto: "Governança e Integridade" };
    expect(vinculoComPrograma(programa as EventoCMS["programa"])).toEqual({
      texto: "Integra o programa",
      href: "/programas/agip",
      cmsLink: "programa-AGIP",
      nomePrograma: "AGIP — Governança e Integridade",
    });
  });

  it("evento avulso (ou programa não carregado) fica sem vínculo", () => {
    const vazio = { texto: "", href: "", nomePrograma: "" };
    expect(vinculoComPrograma(null)).toEqual(vazio);
    expect(vinculoComPrograma(undefined)).toEqual(vazio);
    expect(vinculoComPrograma(3)).toEqual(vazio);
  });
});
