import { useRef, useState } from "react";
import { extractTicketDataFromPdf } from "./pdfPassagem";
import { validatePdfFile, validatePdfSignature } from "./pdfFileValidation";
import { isExistingDeterministicUpload, sha256Hex } from "./postPurchasePassage";
import { supabase } from "./supabase";
import type { Anexo } from "./types";

const erros: Record<string, string> = {
  ANEXO_MODIFICADO_ATUALIZE_A_SOLICITACAO: "O PDF já foi alterado. Atualize a solicitação antes de tentar novamente.",
  ARQUIVO_JA_ANEXADO: "Este PDF já está anexado à solicitação.",
  ANEXO_NAO_PERMITE_SUBSTITUICAO_PDF: "Este anexo não está mais disponível para substituição.",
  SOLICITACAO_NAO_PERMITE_SUBSTITUICAO_PDF: "A situação atual da solicitação não permite substituir o PDF.",
  SUBSTITUICAO_PDF_NAO_AUTORIZADA: "Seu perfil não tem permissão para substituir este PDF.",
};

export function SubstituirPdfPassagem({ anexo, onCancel, onDone }: {
  anexo: Anexo; onCancel: () => void; onDone: () => void;
}) {
  const [operacaoId, setOperacaoId] = useState(() => crypto.randomUUID());
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [erro, setErro] = useState("");
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);

  async function salvar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!arquivo || saving.current) return;
    const motivo = justificativa.trim();
    if (motivo.length < 10) {
      setErro("Informe uma justificativa com pelo menos 10 caracteres.");
      return;
    }
    saving.current = true;
    setBusy(true);
    setErro("");
    const storage = supabase.storage.from("ro-passagem-anexos");
    try {
      const invalid = validatePdfFile(arquivo) || await validatePdfSignature(arquivo);
      if (invalid) { setErro(invalid); return; }
      if (arquivo.name.length > 255) { setErro("O nome do PDF deve ter até 255 caracteres."); return; }
      const [sha256, dados] = await Promise.all([
        sha256Hex(arquivo),
        extractTicketDataFromPdf(arquivo).catch(() => null),
      ]);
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
        p_partida_em: dados?.partida_em ? new Date(dados.partida_em).toISOString() : null,
        p_justificativa: motivo,
      });
      if (error) {
        if (error.message === "ARQUIVO_JA_ANEXADO") await storage.remove([caminho]);
        setErro(erros[error.message] || "Não foi possível confirmar a substituição. Confira a solicitação ou tente novamente com o mesmo PDF.");
        return;
      }
      onDone();
    } catch {
      setErro("Não foi possível confirmar a substituição. Confira a solicitação ou tente novamente com o mesmo PDF.");
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  return <form className="additional-cost-form" onSubmit={salvar}>
    <h4 className="wide">Substituir {anexo.nome_arquivo}</h4>
    <p className="wide">O novo PDF ocupará o lugar do atual. O valor registrado será mantido.</p>
    <label>Novo PDF *<input type="file" accept=".pdf,application/pdf" required disabled={busy}
      onChange={(event) => { setArquivo(event.target.files?.[0] ?? null); setOperacaoId(crypto.randomUUID()); }} /></label>
    <label>Justificativa *<textarea required minLength={10} maxLength={500} disabled={busy}
      value={justificativa} onChange={(event) => setJustificativa(event.target.value)} /></label>
    {erro && <p className="error wide" role="alert">{erro}</p>}
    <div className="actions wide">
      <button className="btn secondary" type="button" disabled={busy} onClick={onCancel}>Cancelar</button>
      <button className="btn primary" type="submit" disabled={busy || !arquivo}>{busy ? "Substituindo..." : "Confirmar substituição"}</button>
    </div>
  </form>;
}
