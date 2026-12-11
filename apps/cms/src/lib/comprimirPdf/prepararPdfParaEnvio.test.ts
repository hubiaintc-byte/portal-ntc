import { describe, expect, it } from "vitest";

import { LIMITE_ENVIO_BYTES, prepararPdfParaEnvio } from "./prepararPdfParaEnvio";

function pdf(tamanho: number, nome = "folder.pdf"): File {
  return new File([new Uint8Array(tamanho).fill(1)], nome, { type: "application/pdf" });
}

describe("prepararPdfParaEnvio", () => {
  it("usa o comprimido quando ele é menor, preservando nome e tipo", async () => {
    const r = await prepararPdfParaEnvio(pdf(10_000_000, "AGIR.pdf"), async () => new Uint8Array(2_000_000));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.arquivo.size).toBe(2_000_000);
    expect(r.arquivo.name).toBe("AGIR.pdf");
    expect(r.arquivo.type).toBe("application/pdf");
  });

  it("usa o original quando a compressão lança", async () => {
    const original = pdf(1_000_000);
    const r = await prepararPdfParaEnvio(original, async () => {
      throw new Error("PDF inválido");
    });
    expect(r).toEqual({ ok: true, arquivo: original });
  });

  it("usa o original quando o comprimido não é menor", async () => {
    const original = pdf(500_000);
    const r = await prepararPdfParaEnvio(original, async () => new Uint8Array(600_000));
    expect(r).toEqual({ ok: true, arquivo: original });
  });

  it("aceita exatamente no limite", async () => {
    const r = await prepararPdfParaEnvio(pdf(9_000_000), async () => new Uint8Array(LIMITE_ENVIO_BYTES));
    expect(r.ok).toBe(true);
  });

  it("recusa acima de 4,3 MB mesmo depois de comprimido", async () => {
    const r = await prepararPdfParaEnvio(pdf(12_000_000), async () => new Uint8Array(5 * 1024 * 1024));
    expect(r).toEqual({
      ok: false,
      erro: "O PDF tem 5,0 MB mesmo depois de comprimido; o limite de envio é 4,5 MB.",
    });
  });

  it("recusa o original grande quando a compressão falha", async () => {
    const r = await prepararPdfParaEnvio(pdf(11 * 1024 * 1024), async () => {
      throw new Error("falhou");
    });
    expect(r).toEqual({
      ok: false,
      erro: "O PDF tem 11,0 MB mesmo depois de comprimido; o limite de envio é 4,5 MB.",
    });
  });
});
