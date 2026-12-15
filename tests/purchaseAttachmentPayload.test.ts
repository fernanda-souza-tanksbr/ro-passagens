import assert from "node:assert/strict";
import test from "node:test";
import { buildPurchaseAttachmentInsert } from "../src/purchaseAttachmentPayload.ts";
import { buildPurchaseCosts, custoDaSubstituicao } from "../src/purchaseCosts.ts";

test("NMZGIE mantém identidade financeira sem enviá-la ao anexo", () => {
  const attachment = buildPurchaseAttachmentInsert("solicitacao", "usuario", {
    nome_arquivo: "reserva_NMZGIE.pdf",
    storage_path: "solicitacao/uuid-reserva_NMZGIE.pdf",
    mime_type: "application/pdf",
    tamanho_bytes: 1234,
    partida_em: null,
    valor: 3080.14,
    observacao: "Grupo 1",
  });
  assert.equal("compra_chave" in attachment, false);

  const costs = buildPurchaseCosts("solicitacao", [{
    id: "pdf-nmzgie",
    nome_arquivo: "reserva_NMZGIE.pdf",
    valor: 3080.14,
    localizador: "NMZGIE",
    tipo_documento: "voucher",
  }], { uber: "", refeicao: "", outros: "" }, "centro-custo");

  assert.equal(costs.length, 1);
  assert.equal(costs[0].tipo, "passagem");
  assert.equal(costs[0].valor, 3080.14);
  assert.equal(costs[0].compra_chave, "LOC:NMZGIE");
});

test("a substituição usa o custo vinculado ou identifica uma única compra antiga pelo PDF", () => {
  const anexo = { id: "pdf-1", nome_arquivo: "reserva.pdf" };
  const custo = {
    id: "custo-1", tipo: "passagem" as const, valor: 4780.04, centro_custo_id: "centro-custo",
    descricao: "Passagem agrupada (1 documento(s)): reserva.pdf",
  };
  const outroCusto = { ...custo, id: "custo-2" };
  const outroAnexo = { ...anexo, id: "pdf-2" };

  assert.equal(custoDaSubstituicao(anexo, [anexo], [custo]), custo);
  assert.equal(custoDaSubstituicao({ ...anexo, custo_id: custo.id }, [anexo], [outroCusto, custo]), custo);
  assert.equal(custoDaSubstituicao(anexo, [anexo], [custo, outroCusto]), undefined);
  assert.equal(custoDaSubstituicao(anexo, [anexo, outroAnexo], [custo]), undefined);
  assert.equal(custoDaSubstituicao(anexo, [anexo, { ...outroAnexo, nome_arquivo: "outra.pdf", custo_id: custo.id }], [custo]), undefined);
  assert.equal(custoDaSubstituicao(anexo, [anexo], [{ ...custo, passagem_complementar: true }]), undefined);
});
