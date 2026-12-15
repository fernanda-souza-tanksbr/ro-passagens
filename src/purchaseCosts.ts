import type { Anexo, Custo } from "./types.ts";
import {
  calcularCustosSemDuplicidade,
  type PassagemDocument,
} from "./passagemGrouping.ts";

export type TicketCostInput = PassagemDocument;
export type ManualCostInput = {
  uber: string | number;
  refeicao: string | number;
  outros: string | number;
};

export function buildPurchaseCosts(
  solicitacaoId: string,
  pdfs: TicketCostInput[],
  manual: ManualCostInput,
  centroCustoId: string,
) {
  return [
    ...calcularCustosSemDuplicidade(pdfs)
      .filter((group) => group.value > 0 && !group.needsReview)
      .map((group) => ({
        solicitacao_id: solicitacaoId,
        tipo: "passagem" as const,
        descricao: `Passagem agrupada (${group.documents.length} documento(s)): ${group.documents.map((pdf) => pdf.nome_arquivo).join(", ")}`,
        valor: group.value,
        compra_chave: group.key,
        centro_custo_id: centroCustoId,
      })),
    ...(["uber", "refeicao", "outros"] as const)
      .filter((tipo) => Number(manual[tipo]) > 0)
      .map((tipo) => ({
        solicitacao_id: solicitacaoId,
        tipo,
        valor: Number(manual[tipo]),
        centro_custo_id: centroCustoId,
      })),
  ];
}

export function totalTicketValues(pdfs: TicketCostInput[]) {
  return calcularCustosSemDuplicidade(pdfs).reduce(
    (total, group) =>
      total + (group.conflictingValues ? 0 : Number(group.value)),
    0,
  );
}

type DocumentoDaCompra = Pick<Anexo, "id" | "nome_arquivo" | "custo_id">;

export function custoDaSubstituicao(anexo: DocumentoDaCompra, anexos: DocumentoDaCompra[], custos: Custo[]) {
  const custosPassagem = custos.filter((custo) => custo.tipo === "passagem" && !custo.passagem_complementar);
  if (anexo.custo_id) return custosPassagem.find((custo) => custo.id === anexo.custo_id);
  if (anexos.some((outro) => outro.id !== anexo.id && outro.nome_arquivo === anexo.nome_arquivo)) return;

  const descricao = `Passagem agrupada (1 documento(s)): ${anexo.nome_arquivo}`;
  const candidatos = custosPassagem.filter((custo) => custo.descricao === descricao &&
    !anexos.some((outro) => outro.custo_id === custo.id));
  if (candidatos.length === 1) return candidatos[0];
}
