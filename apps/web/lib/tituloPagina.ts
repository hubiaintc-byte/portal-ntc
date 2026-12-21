/**
 * Título da aba com a marca no fim, sem repeti-la.
 *
 * O layout raiz não usa mais `template: "%s · Grupo NTC"`: quase toda página
 * já escreve o título completo, e o modelo gerava "… · Grupo NTC · Grupo NTC".
 * As páginas cujo título vem sem a marca (programa, agenda, SEO do CMS)
 * passam por aqui.
 */
export const MARCA_TITULO = "Grupo NTC";

export function comMarca(titulo: string): string {
  const limpo = titulo.trim();
  if (!limpo) return MARCA_TITULO;
  return limpo.includes(MARCA_TITULO) ? limpo : `${limpo} · ${MARCA_TITULO}`;
}
