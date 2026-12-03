import type { Solicitacao, Status } from "./types";

export const solicitacaoStatusOptions = [
  { value: "solicitada", label: "Solicitada" },
  { value: "em_andamento", label: "Em andamento" },
  { value: "finalizada", label: "Finalizada" },
  { value: "cancelada", label: "Cancelada" },
  { value: "recusada", label: "Recusada" },
] as const;

export type SolicitacaoStatusFilter = (typeof solicitacaoStatusOptions)[number]["value"];
export const todosStatusSolicitacao = solicitacaoStatusOptions.map(({ value }) => value);

export function statusPertenceAoFiltro(status: Status, selecionados: readonly SolicitacaoStatusFilter[]) {
  if (selecionados.length === solicitacaoStatusOptions.length) return true;
  if (selecionados.includes("em_andamento") && ["em_analise", "em_andamento", "passagem_comprada"].includes(status)) return true;
  return selecionados.includes(status as SolicitacaoStatusFilter);
}

export function resumoStatusSolicitacao(selecionados: readonly SolicitacaoStatusFilter[]) {
  if (selecionados.length === solicitacaoStatusOptions.length) return "Todos os status";
  if (selecionados.length === 0) return "Nenhum status";
  if (selecionados.length === 1) return solicitacaoStatusOptions.find(({ value }) => value === selecionados[0])?.label || "1 status";
  return `${selecionados.length} status`;
}

export function responsavelRoCorrespondeFiltro(
  responsavelRoId: string | null | undefined,
  filtro: string,
  usuarioId: string,
  podeVerTodos: boolean,
): boolean {
  if (!podeVerTodos || !filtro) return true;
  if (filtro === "minhas") return responsavelRoId === usuarioId;
  if (filtro === "sem_responsavel") return !responsavelRoId;
  return responsavelRoId === filtro;
}

export function ordenarPorDataDeIda<T extends Pick<Solicitacao, "data_ida" | "ida_a_partir_horario">>(
  solicitacoes: readonly T[],
  hoje: string,
) {
  return [...solicitacoes].sort((a, b) => {
    const aPassou = a.data_ida < hoje;
    const bPassou = b.data_ida < hoje;
    if (aPassou !== bPassou) return aPassou ? 1 : -1;
    const porData = a.data_ida.localeCompare(b.data_ida);
    if (porData) return aPassou ? -porData : porData;
    return (a.ida_a_partir_horario || "24:00").localeCompare(b.ida_a_partir_horario || "24:00");
  });
}
