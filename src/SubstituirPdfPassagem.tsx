import { useRef, useState } from "react";
import { dinheiro } from "./lib";
import { parseOperationalCostValue } from "./operationalCostRules";
import { extractTicketDataFromPdf, type PurchaseData } from "./pdfPassagem";
import { validatePdfFile, validatePdfSignature } from "./pdfFileValidation";
import { isExistingDeterministicUpload, sha256Hex } from "./postPurchasePassage";
import { supabase } from "./supabase";
import type { Anexo, Custo } from "./types";

const erros: Record<string, string> = {
  ANEXO_MODIFICADO_ATUALIZE_A_SOLICITACAO: "O PDF já foi alterado. Atualize a solicitação antes de tentar novamente.",
  CUSTO_MODIFICADO_ATUALIZE_A_SOLICITACAO: "O custo ou seus documentos mudaram. Atualize a solicitação e confira o valor.",
  CUSTO_PASSAGEM_NAO_IDENTIFICADO: "Não foi possível identificar com segurança o custo desta passagem.",
  SUBSTITUICAO_JA_REGISTRADA: "Este PDF já foi substituído. Atualize a solicitação e confira o valor gravado.",
  ARQUIVO_JA_ANEXADO: "Este PDF já está anexado à solicitação.",
  ANEXO_NAO_PERMITE_SUBSTITUICAO_PDF: "Este anexo não está mais disponível para substituição.",
  SOLICITACAO_NAO_PERMITE_SUBSTITUICAO_PDF: "A situação atual da solicitação não permite substituir o PDF.",
  SUBSTITUICAO_PDF_NAO_AUTORIZADA: "Seu perfil não tem permissão para substituir este PDF.",
  "Centro de custo financeiro é obrigatório para custos com valor": "Este lançamento precisa de um centro de custo válido para receber o novo valor.",
  "Centro de custo financeiro indisponível": "O centro de custo deste lançamento está indisponível.",
  VALOR_PASSAGEM_INVALIDO: "Informe um valor maior que zero, com até duas casas decimais.",
};

const erroConfirmacao = "Não foi possível confirmar a substituição. Confira a solicitação ou tente novamente com o mesmo PDF.";
const valorValido = (texto: string) => {
  const valor = parseOperationalCostValue(texto);
  return valor !== null && valor <= 9999999999.99 ? valor : null;
};

export function SubstituirPdfPassagem({ anexo, custo, totalDocumentos, onCancel, onDone }: {
  anexo: Anexo; custo: Custo; totalDocumentos: number; onCancel: () => void; onDone: () => void;
}) {
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [dados, setDados] = useState<Partial<PurchaseData> | null>(null);
  const [operacaoId, setOperacaoId] = useState("");
  const [valor, setValor] = useState("");
  const [confirmado, setConfirmado] = useState(false);
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState("");
  const [lendo, setLendo] = useState(false);
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const agrupado = totalDocumentos > 1;
  const valorExtraido = valorValido(dados?.valor_passagem || "");

  async function lerArquivo(novoArquivo: File | null) {
    setArquivo(null);
    setDados(null);
    setValor("");
    setConfirmado(false);
    setErro("");
    if (!novoArquivo) return;
    setLendo(true);
    try {
      const invalid = validatePdfFile(novoArquivo) || await validatePdfSignature(novoArquivo);
      if (invalid) { setErro(invalid); return; }
      if (novoArquivo.name.length > 255) { setErro("O nome do PDF deve ter até 255 caracteres."); return; }
      const extraido = await extractTicketDataFromPdf(novoArquivo).catch(() => null);
      if (extraido?.tipo_documento === "hospedagem") {
        setErro("Selecione o PDF da passagem.");
        return;
      }
      setDados(extraido);
      setArquivo(novoArquivo);
      setOperacaoId(crypto.randomUUID());
      if (!agrupado && !extraido?.valores_financeiros_divergentes) {
        setValor(valorValido(extraido?.valor_passagem || "")?.toFixed(2).replace(".", ",") || "");
      }
    } catch {
      setErro("Não foi possível validar o PDF. Selecione o arquivo novamente.");
    } finally {
      setLendo(false);
    }
  }

  async function salvar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!arquivo || !confirmado || saving.current) return;
    const motivo = justificativa.trim();
    const valorConfirmado = valorValido(valor);
    if (motivo.length < 10 || valorConfirmado === null) {
      setErro(motivo.length < 10 ? "Informe uma justificativa com pelo menos 10 caracteres." : erros.VALOR_PASSAGEM_INVALIDO);
      return;
    }
    saving.current = true;
    setBusy(true);
    setErro("");
    const storage = supabase.storage.from("ro-passagem-anexos");
    try {
      const partida = dados?.partida_em ? Date.parse(dados.partida_em) : NaN;
      const sha256 = await sha256Hex(arquivo);
      const caminho = `${anexo.solicitacao_id}/substituicoes/${operacaoId}-${sha256}.pdf`;
      const { error: uploadError } = await storage.upload(caminho, arquivo, {
        contentType: "application/pdf", upsert: false,
      });
      if (uploadError && !isExistingDeterministicUpload(uploadError)) {
        setErro("Não foi possível enviar o novo PDF. Tente novamente.");
        return;
      }
      const { error } = await supabase.rpc("ro_substituir_pdf_passagem", {
        p_solicitacao_id: anexo.solicitacao_id,
        p_anexo_id: anexo.id,
        p_caminho_anterior: anexo.storage_path,
        p_novo_caminho: caminho,
        p_nome_arquivo: arquivo.name,
        p_tamanho_bytes: arquivo.size,
        p_sha256: sha256,
        p_partida_em: Number.isFinite(partida) ? new Date(partida).toISOString() : null,
        p_justificativa: motivo,
        p_custo_id: custo.id,
        p_valor_anterior: Number(custo.valor),
        p_total_documentos: totalDocumentos,
        p_valor_extraido: valorExtraido,
        p_novo_valor: valorConfirmado,
      });
      if (error) {
        if (error.message === "ARQUIVO_JA_ANEXADO") await storage.remove([caminho]);
        setErro(erros[error.message] || erroConfirmacao);
        return;
      }
      onDone();
    } catch {
      setErro(erroConfirmacao);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <form className="additional-cost-form" onSubmit={salvar}>
    <h4 className="wide">Substituir {anexo.nome_arquivo}</h4>
    <p className="wide">Valor registrado {dinheiro(Number(custo.valor))}</p>
    <label>Novo PDF *<input type="file" accept=".pdf,application/pdf" required disabled={busy || lendo}
      onChange={(event) => void lerArquivo(event.target.files?.[0] ?? null)} /></label>
    {lendo && <p className="wide" role="status">Lendo o valor no PDF...</p>}
    {arquivo && <>
      <p className="wide" role="status">
        {valorExtraido === null ? "O PDF não apresentou um valor legível. Informe o valor conferido."
          : dados?.valores_financeiros_divergentes ? "O PDF apresentou valores divergentes. Informe o valor conferido."
          : `Valor lido no PDF ${dinheiro(valorExtraido)}.`}
        {agrupado && ` Este custo reúne ${totalDocumentos} documentos. Informe o novo total do grupo.`}
      </p>
      <label>{agrupado ? "Novo total do grupo (R$) *" : "Novo valor da passagem (R$) *"}
        <input type="text" inputMode="decimal" placeholder="0,00" required disabled={busy} value={valor}
          onChange={(event) => { setValor(event.target.value); setConfirmado(false); }} />
      </label>
      <label>Justificativa *<textarea required minLength={10} maxLength={500} disabled={busy}
        value={justificativa} onChange={(event) => setJustificativa(event.target.value)} /></label>
      <label className="wide checkbox">
        <input type="checkbox" required checked={confirmado} disabled={busy || valorValido(valor) === null}
          onChange={(event) => setConfirmado(event.target.checked)} />
        Conferi o PDF e confirmo o novo valor.
      </label>
    </>}
    {erro && <p className="error wide" role="alert">{erro}</p>}
    <div className="actions wide">
      <button className="btn secondary" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button className="btn primary" type="submit" disabled={busy || !arquivo || !confirmado}>
        {busy ? "Salvando..." : "Substituir PDF e atualizar valor"}
      </button>
    </div>
  </form>;
}
