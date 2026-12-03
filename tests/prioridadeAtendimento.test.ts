import assert from "node:assert/strict";
import test from "node:test";
import { avisoSaidaProxima, janelaPrioridadeAtendimento } from "../src/prioridadeAtendimento.ts";

test("janela vai de hoje até cinco dias corridos no horário de Brasília", () => {
  assert.deepEqual(janelaPrioridadeAtendimento(new Date("2026-12-04T02:59:59Z")), {
    inicio: "2026-12-03",
    fim: "2026-12-08",
  });
  assert.deepEqual(janelaPrioridadeAtendimento(new Date("2026-12-04T03:00:00Z")), {
    inicio: "2026-12-04",
    fim: "2026-12-09",
  });
});

test("rótulos contam dias corridos, inclusive na virada do ano", () => {
  const { inicio, fim } = janelaPrioridadeAtendimento(new Date("2026-12-30T13:00:00Z"));
  assert.equal(fim, "2027-01-04");
  assert.equal(avisoSaidaProxima("2026-12-30", inicio), "Sai hoje");
  assert.equal(avisoSaidaProxima("2026-12-31", inicio), "Sai amanhã");
  assert.equal(avisoSaidaProxima("2027-01-01", inicio), "Sai em 2 dias");
  assert.equal(avisoSaidaProxima(fim, inicio), "Sai em 5 dias");
});
