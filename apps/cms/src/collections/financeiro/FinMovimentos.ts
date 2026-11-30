import type { CollectionConfig } from "payload";

import {
  CENTROS_CUSTO,
  acessoFin,
  centavosComSinal,
  hooksAuditoriaFin,
  lista,
  texto,
  textoLongo,
  validarData,
  validarNaLista,
} from "./campos";

/**
 * Movimentação de caixa sem recebimento nem pagamento: transferência entre
 * contas ou ajuste/avulso (spec da fase 2, §5). `required` só em `data`,
 * `tipo` e `descricao` — `required: true` vira `NOT NULL` no banco; o resto
 * valida na Server Action (`validarMovimento`).
 */
export const FinMovimentos: CollectionConfig = {
  slug: "fin-movimentos",
  labels: { singular: "Movimentação", plural: "Movimentações" },
  typescript: { interface: "FinMovimento" },
  admin: { useAsTitle: "descricao", group: "Financeiro" },
  access: acessoFin("fin-movimentos"),
  hooks: hooksAuditoriaFin,
  fields: [
    { name: "data", type: "text", required: true, validate: validarData },
    {
      name: "tipo",
      type: "text",
      required: true,
      validate: validarNaLista(["Transferência", "Ajuste/avulso"]),
    },
    { name: "conta", type: "relationship", relationTo: "fin-contas", index: true },
    { name: "contaDestino", type: "relationship", relationTo: "fin-contas", index: true },
    centavosComSinal("valor"),
    { name: "descricao", type: "text", required: true },
    texto("categoria"),
    lista("centroCusto", CENTROS_CUSTO),
    { name: "classificado", type: "checkbox", defaultValue: true },
    textoLongo("observacao"),
  ],
};
