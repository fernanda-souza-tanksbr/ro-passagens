import { adicionarDiasIso } from "./folgaCampoRegimes.ts";
import type { Status } from "./types";

export const statusPrioridadeAtendimento: Status[] = ["solicitada", "em_analise", "em_andamento"];

const dataSaoPaulo = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function janelaPrioridadeAtendimento(agora: Date) {
  const inicio = dataSaoPaulo.format(agora);
  return { inicio, fim: adicionarDiasIso(inicio, 5) };
}

export function avisoSaidaProxima(dataIda: string, inicio: string) {
  const dias = (Date.parse(dataIda) - Date.parse(inicio)) / 86_400_000;
  if (dias === 0) return "Sai hoje";
  if (dias === 1) return "Sai amanhã";
  return `Sai em ${dias} dias`;
}
