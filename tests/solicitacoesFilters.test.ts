import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { ordenarPorDataDeIda, resumoStatusSolicitacao, solicitacaoStatusOptions, statusPertenceAoFiltro, todosStatusSolicitacao } from "../src/solicitacoesFilters.ts";
import { solicitacaoCorrespondeBuscaPessoa } from "../src/solicitacaoColaborador.ts";

const page = fs.readFileSync("src/pages.tsx", "utf8");
const styles = fs.readFileSync("src/styles.css", "utf8");

test("status começa com todas as opções e resume a seleção", () => {
  assert.equal(resumoStatusSolicitacao(todosStatusSolicitacao), "Todos os status");
  assert.equal(resumoStatusSolicitacao(["finalizada"]), "Finalizada");
  assert.equal(resumoStatusSolicitacao(["solicitada", "cancelada"]), "2 status");
});

test("multisseleção permite excluir Finalizada e manter os demais status", () => {
  const semFinalizada = todosStatusSolicitacao.filter((status) => status !== "finalizada");
  assert.equal(statusPertenceAoFiltro("finalizada", semFinalizada), false);
  for (const status of ["solicitada", "em_andamento", "cancelada", "recusada"] as const) {
    assert.equal(statusPertenceAoFiltro(status, semFinalizada), true);
  }
});

test("Passagem comprada pertence a Em andamento sem ser opção própria", () => {
  assert.equal(statusPertenceAoFiltro("passagem_comprada", ["em_andamento"]), true);
  assert.equal(statusPertenceAoFiltro("em_analise", ["em_andamento"]), true);
  assert.equal(solicitacaoStatusOptions.some(({ value }) => (value as string) === "passagem_comprada"), false);
});

test("barra remove Registros e Funcionários e preserva Motivo, Aprovação e Obra", () => {
  assert.doesNotMatch(page, /Todos os registros/);
  assert.doesNotMatch(page, /Todos os funcionários/);
  assert.match(page, /Todos os motivos/);
  assert.match(page, /Todas as aprovações/);
  assert.match(page, /Todas as obras/);
});

test("busca continua localizando funcionário e combina com os demais filtros", () => {
  const solicitacao = { funcionario_id: "1", colaborador_id: null, funcionario: { id: "1", nome: "José da Silva" }, colaborador: null };
  assert.equal(solicitacaoCorrespondeBuscaPessoa(solicitacao, "jose"), true);
  assert.match(page, /solicitacaoCorrespondeBuscaPessoa\(r, filters\.busca, nomesFuncionarios\[r\.id\]\)/);
  assert.match(page, /statusPertenceAoFiltro\(r\.status, filters\.status\)[\s\S]*filters\.motivo[\s\S]*matchesApprovalFilter[\s\S]*filters\.obra[\s\S]*filters\.busca/);
});

test("busca maior e seletor com ações de multisseleção estão presentes", () => {
  assert.match(page, /placeholder="Buscar solicitações\.\.\."/);
  assert.match(page, /Selecionar todos/);
  assert.match(page, />Limpar<\/button>/);
  assert.match(styles, /filter-search\{flex:1 1 320px;min-width:280px\}/);
});

test("ordena saídas a partir de hoje por data e horário e mantém datas passadas ao fim", () => {
  const registros = [
    { id: "passada", data_ida: "2026-12-01", ida_a_partir_horario: null },
    { id: "sem horário", data_ida: "2026-12-05", ida_a_partir_horario: null },
    { id: "hoje", data_ida: "2026-12-03", ida_a_partir_horario: null },
    { id: "mais antiga", data_ida: "2026-11-30", ida_a_partir_horario: null },
    { id: "com horário", data_ida: "2026-12-05", ida_a_partir_horario: "07:00" },
    { id: "mesmo horário", data_ida: "2026-12-05", ida_a_partir_horario: "07:00" },
    { id: "futura", data_ida: "2027-01-02", ida_a_partir_horario: null },
  ];
  const original = registros.map(({ id }) => id);
  const ordenadas = ordenarPorDataDeIda(registros, "2026-12-03");
  assert.deepEqual(ordenadas.map(({ id }) => id), [
    "hoje", "com horário", "mesmo horário", "sem horário", "futura", "passada", "mais antiga",
  ]);
  assert.deepEqual(registros.map(({ id }) => id), original);
});
