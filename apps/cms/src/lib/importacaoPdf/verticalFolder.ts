/**
 * Vertical do evento pela marca impressa na capa do folder ("NTC Educação",
 * "NTC Gestão Pública", "NTC Saúde"), nos dois moldes. Procura a marca com o
 * "NTC" na frente: o subtítulo de um seminário de Gestão Pública pode falar
 * em "saúde pública" sem ser da vertical Saúde.
 */

export type VerticalFolder = "educacao" | "gestao-publica" | "saude";

/** Maiúsculas, sem acento e só letras/dígitos (letras espaçadas do PDF se juntam). */
function chave(texto: string): string {
  return texto
    .toUpperCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Z0-9]/g, "");
}

const MARCAS: [VerticalFolder, string][] = [
  ["educacao", "EDUCACAO"],
  ["gestao-publica", "GESTAOPUBLICA"],
  ["saude", "SAUDE"],
];

/** Vertical cuja marca "NTC <vertical>" aparece primeiro na capa, ou null. */
export function verticalDaCapa(pagina: string): VerticalFolder | null {
  const texto = chave(pagina);
  let melhor: { vertical: VerticalFolder; posicao: number } | null = null;
  for (const [vertical, marca] of MARCAS) {
    const posicao = texto.indexOf(`NTC${marca}`);
    if (posicao >= 0 && (!melhor || posicao < melhor.posicao)) melhor = { vertical, posicao };
  }
  return melhor?.vertical ?? null;
}

/** Id da Área cadastrada cujo nome corresponde à vertical, ou null. */
export function areaDaVertical(
  vertical: VerticalFolder | null,
  areas: { id: string; nome: string }[],
): string | null {
  if (!vertical) return null;
  const marca = MARCAS.find(([v]) => v === vertical)?.[1] ?? "";
  return areas.find((a) => chave(a.nome).includes(marca))?.id ?? null;
}
