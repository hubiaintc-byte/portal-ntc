import type { CollectionBeforeDeleteHook, Payload, PayloadRequest } from "payload";

/**
 * Exclusão de evento do site. Só bloqueia proposta do CRM: `propostas.eventos`
 * é hasMany em `_rels`, e o banco apagaria a linha em silêncio, tirando o
 * evento de um documento contratual. Módulo (`eventosVinculados`), destaques
 * da Home e eventos relacionados também são `_rels`, mas ali sumir junto é o
 * esperado.
 */
export function motivoBloqueioExclusaoEvento(propostas: number): string | null {
  if (propostas <= 0) return null;
  return propostas === 1
    ? "Este evento está em 1 proposta do CRM. Tire-o da proposta antes de excluir."
    : `Este evento está em ${propostas} propostas do CRM. Tire-o das propostas antes de excluir.`;
}

export async function contarPropostasDoEvento(
  payload: Pick<Payload, "count">,
  id: string | number,
  req?: PayloadRequest,
): Promise<number> {
  const r = await payload.count({ collection: "propostas", where: { eventos: { equals: id } }, req });
  return r.totalDocs;
}

/** `beforeDelete` de `eventos`: falha fechado se a tela for contornada. */
export const bloquearEventoEmProposta: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const motivo = motivoBloqueioExclusaoEvento(await contarPropostasDoEvento(req.payload, id, req));
  if (motivo) throw new Error(motivo);
};
