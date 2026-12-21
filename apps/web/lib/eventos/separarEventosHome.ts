/** Quantos cards grandes a grade principal da Home mostra (grade 3+3). */
export const CARDS_PRINCIPAIS_HOME = 3;

/**
 * Divide os eventos abertos da Home entre a grade principal (cards grandes) e
 * "Outros eventos" (cards menores). Os marcados com `destaqueHome` vão para a
 * principal; se forem menos de três, ela é completada com os próximos eventos
 * abertos, por data — assim um evento publicado só no painel não fica nos
 * menores com a grade de cima vazia. O resto vai para os menores, por data.
 */
interface ComCardHome {
  card?: { deadlineIso: string; destaqueHome: boolean };
}

export function separarEventosHome<T extends ComCardHome>(
  eventos: readonly T[],
): { principais: T[]; secundarios: T[] } {
  const porData = (a: T, b: T) =>
    (a.card?.deadlineIso ?? "").localeCompare(b.card?.deadlineIso ?? "");
  const destacados = eventos.filter((e) => e.card?.destaqueHome);
  const demais = eventos.filter((e) => !e.card?.destaqueHome).sort(porData);
  const vagas = Math.max(0, CARDS_PRINCIPAIS_HOME - destacados.length);
  return {
    principais: [...destacados, ...demais.slice(0, vagas)],
    secundarios: demais.slice(vagas),
  };
}
