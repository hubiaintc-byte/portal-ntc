// Regras puras da agenda que dependem dos eventos publicados: a aba em que a
// página abre e as opções do filtro de mês. Antes eram fixas (aba "abertas",
// meses de mai a out/2026) e ficavam desatualizadas com a agenda real.

import { DEFAULTS, type OpcaoSelect, TABS_AGENDA, type TabSlug } from "./conteudoAgenda";

const MESES_CURTOS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

/** "2026-12" → "Dez 2026"; valor fora do formato volta como veio. */
export function rotuloDoMes(mes: string): string {
  const m = /^(\d{4})-(\d{2})$/.exec(mes);
  const nome = m ? MESES_CURTOS[Number(m[2]) - 1] : undefined;
  return m && nome ? `${nome} ${m[1]}` : mes;
}

/** "Todos" + um item por mês que tem evento, em ordem cronológica. */
export function opcoesDeMes(eventos: readonly { mes: string }[]): OpcaoSelect[] {
  const meses = [...new Set(eventos.map((e) => e.mes).filter((m) => /^\d{4}-\d{2}$/.test(m)))].sort();
  return [{ value: "", label: "Todos" }, ...meses.map((m) => ({ value: m, label: rotuloDoMes(m) }))];
}

/**
 * A aba padrão ("Inscrições abertas") quando tem evento; senão a primeira aba,
 * na ordem das abas, que tenha algum — para a página nunca abrir vazia (nem
 * para o visitante nem para o Google) havendo eventos em outra aba.
 */
export function abaInicial(eventos: readonly { tab: TabSlug }[]): TabSlug {
  if (eventos.some((e) => e.tab === DEFAULTS.tab)) return DEFAULTS.tab;
  const comEvento = TABS_AGENDA.find((t) => eventos.some((e) => e.tab === t.slug));
  return comEvento?.slug ?? DEFAULTS.tab;
}
