/**
 * Prepara um PDF de folder para envio por Server Action: comprime no
 * navegador e confere o limite de 4,5 MB de requisição da Vercel (acima dele
 * a plataforma responde 413 antes de chegar ao Next). Nunca lança: se a
 * compressão falhar, segue com o original quando ele couber.
 */

/** Margem sob os 4,5 MB da Vercel (o multipart acrescenta alguns bytes). */
export const LIMITE_ENVIO_BYTES = Math.floor(4.3 * 1024 * 1024);

export type ResultadoPreparo = { ok: true; arquivo: File } | { ok: false; erro: string };

/** Carrega pdf-lib e o codec só quando há um PDF para comprimir. */
async function comprimirNoNavegador(bytes: Uint8Array): Promise<Uint8Array> {
  const [{ comprimirPdf }, { codecNavegador }] = await Promise.all([
    import("./comprimirPdf"),
    import("./codecNavegador"),
  ]);
  return (await comprimirPdf(bytes, codecNavegador)).bytes;
}

function emMB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1).replace(".", ",");
}

export async function prepararPdfParaEnvio(
  arquivo: File,
  comprimir: (bytes: Uint8Array) => Promise<Uint8Array> = comprimirNoNavegador,
): Promise<ResultadoPreparo> {
  let final: File = arquivo;
  try {
    const original = new Uint8Array(await arquivo.arrayBuffer());
    const comprimido = await comprimir(original);
    if (comprimido.length < original.length) {
      final = new File([comprimido.slice()], arquivo.name, { type: "application/pdf" });
    }
  } catch {
    // PDF fora do padrão: segue com o original (o limite abaixo ainda vale).
  }
  if (final.size > LIMITE_ENVIO_BYTES) {
    return {
      ok: false,
      erro: `O PDF tem ${emMB(final.size)} MB mesmo depois de comprimido; o limite de envio é 4,5 MB.`,
    };
  }
  return { ok: true, arquivo: final };
}
