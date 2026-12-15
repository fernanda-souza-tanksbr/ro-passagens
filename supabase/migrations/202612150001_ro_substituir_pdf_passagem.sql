begin;

create function public.ro_substituir_pdf_passagem(
  p_solicitacao_id uuid,
  p_anexo_id uuid,
  p_caminho_anterior text,
  p_novo_caminho text,
  p_nome_arquivo text,
  p_tamanho_bytes bigint,
  p_sha256 text,
  p_partida_em timestamptz,
  p_justificativa text,
  p_custo_id uuid,
  p_valor_anterior numeric,
  p_total_documentos integer,
  p_valor_extraido numeric,
  p_novo_valor numeric
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario uuid := auth.uid();
  v_solicitacao public.ro_passagem_solicitacoes%rowtype;
  v_anexo public.ro_passagem_anexos%rowtype;
  v_custo public.ro_passagem_custos%rowtype;
  v_custo_id uuid;
  v_total_documentos integer;
  v_permissao_edicao_anterior text;
  v_justificativa text := btrim(coalesce(p_justificativa, ''));
  v_descricao_antiga text;
begin
  if v_usuario is null or not coalesce(public.ro_can_operate(v_usuario), false)
    or not coalesce(public.ro_desligamento_autorizado(p_solicitacao_id), false) then
    raise exception using errcode = '42501', message = 'SUBSTITUICAO_PDF_NAO_AUTORIZADA';
  end if;

  if char_length(v_justificativa) not between 10 and 500
    or p_nome_arquivo is null or char_length(p_nome_arquivo) > 255
    or lower(p_nome_arquivo) !~ '[.]pdf$'
    or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or p_tamanho_bytes is null or p_tamanho_bytes not between 5 and 10485760
    or p_novo_caminho is null
    or split_part(p_novo_caminho, '/', 1) is distinct from p_solicitacao_id::text
    or split_part(p_novo_caminho, '/', 2) <> 'substituicoes'
    or split_part(p_novo_caminho, '/', 3) !~ ('^[0-9a-f-]{36}-' || p_sha256 || '[.]pdf$')
    or p_novo_caminho like '%/%/%/%' then
    raise exception 'SUBSTITUICAO_PDF_DADOS_INVALIDOS';
  end if;

  if p_novo_valor is null or p_novo_valor not between 0.01 and 9999999999.99
    or p_novo_valor <> round(p_novo_valor, 2)
    or (p_valor_extraido is not null and (
      p_valor_extraido not between 0.01 and 9999999999.99
      or p_valor_extraido <> round(p_valor_extraido, 2)
    )) then
    raise exception 'VALOR_PASSAGEM_INVALIDO';
  end if;

  select * into v_solicitacao
  from public.ro_passagem_solicitacoes
  where id = p_solicitacao_id
  for update;
  if not found or v_solicitacao.excluida_em is not null
    or v_solicitacao.status not in ('passagem_comprada', 'finalizada')
    or v_solicitacao.aprovacao_status in ('pendente', 'reprovada')
    or v_solicitacao.folga_antecipacao_status = 'pendente' then
    raise exception 'SOLICITACAO_NAO_PERMITE_SUBSTITUICAO_PDF';
  end if;

  select * into v_anexo
  from public.ro_passagem_anexos
  where id = p_anexo_id and solicitacao_id = p_solicitacao_id
    and tipo = 'passagem_pdf' and not coalesce(complementar, false)
    and not coalesce(imprevisto, false) and complemento_id is null
  for update;
  if not found then
    raise exception 'ANEXO_NAO_PERMITE_SUBSTITUICAO_PDF';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'ro-passagem-anexos' and name = p_novo_caminho
      and owner_id::text = v_usuario::text and metadata->>'size' = p_tamanho_bytes::text
      and metadata->>'mimetype' = 'application/pdf'
  ) then
    raise exception 'NOVO_PDF_INEXISTENTE_OU_INVALIDO';
  end if;
  if v_anexo.storage_path = p_novo_caminho and v_anexo.conteudo_sha256 = p_sha256 then
    if exists (
      select 1 from public.ro_auditoria_interna
      where solicitacao_id = p_solicitacao_id and evento = 'pdf_passagem_substituido'
        and criado_por = v_usuario
        and detalhes @> jsonb_build_object(
          'anexo_anterior', jsonb_build_object('id', p_anexo_id, 'storage_path', p_caminho_anterior),
          'novo_caminho', p_novo_caminho, 'novo_nome', p_nome_arquivo, 'nova_partida', p_partida_em,
          'custo_id', p_custo_id, 'valor_anterior', p_valor_anterior, 'total_documentos', p_total_documentos,
          'valor_extraido', p_valor_extraido, 'valor_confirmado', p_novo_valor, 'justificativa', v_justificativa
        )
    ) then
      return;
    end if;
    raise exception 'SUBSTITUICAO_JA_REGISTRADA';
  end if;
  if v_anexo.storage_path is distinct from p_caminho_anterior then
    raise exception 'ANEXO_MODIFICADO_ATUALIZE_A_SOLICITACAO';
  end if;
  if exists (
    select 1 from public.ro_passagem_anexos
    where solicitacao_id = p_solicitacao_id
      and (conteudo_sha256 = p_sha256 or storage_path = p_novo_caminho)
  ) then
    raise exception 'ARQUIVO_JA_ANEXADO';
  end if;

  v_custo_id := v_anexo.custo_id;
  v_descricao_antiga := 'Passagem agrupada (1 documento(s)): ' || v_anexo.nome_arquivo;
  if v_custo_id is null then
    -- Compras antigas podem ter somente o nome do PDF na descrição financeira.
    -- Reconhece o vínculo apenas quando ambos os lados são inequívocos.
    select (array_agg(c.id))[1] into v_custo_id
    from public.ro_passagem_custos c
    where c.solicitacao_id = p_solicitacao_id and c.tipo = 'passagem'
      and not coalesce(c.passagem_complementar, false)
      and c.descricao = v_descricao_antiga
      and not exists (select 1 from public.ro_passagem_anexos a where a.custo_id = c.id)
      and not exists (
        select 1 from public.ro_passagem_anexos a
        where a.solicitacao_id = p_solicitacao_id and a.id <> v_anexo.id
          and a.nome_arquivo = v_anexo.nome_arquivo
      )
    having count(*) = 1;
  end if;

  select * into v_custo
  from public.ro_passagem_custos
  where id = v_custo_id and solicitacao_id = p_solicitacao_id and tipo = 'passagem'
    and not coalesce(passagem_complementar, false)
  for update;
  if not found then
    raise exception 'CUSTO_PASSAGEM_NAO_IDENTIFICADO';
  end if;

  select greatest(1, count(*)) into v_total_documentos
  from public.ro_passagem_anexos
  where solicitacao_id = p_solicitacao_id and custo_id = v_custo.id;
  if v_custo.id is distinct from p_custo_id
    or v_custo.valor is distinct from p_valor_anterior
    or v_total_documentos is distinct from p_total_documentos then
    raise exception 'CUSTO_MODIFICADO_ATUALIZE_A_SOLICITACAO';
  end if;

  update public.ro_passagem_anexos
  set storage_path = p_novo_caminho, nome_arquivo = p_nome_arquivo,
      mime_type = 'application/pdf', tamanho_bytes = p_tamanho_bytes,
      conteudo_sha256 = p_sha256, partida_em = p_partida_em,
      valor = p_valor_extraido, custo_id = v_custo.id, uploaded_by = v_usuario,
      criado_por = v_usuario, criado_em = now()
  where id = v_anexo.id;

  if v_custo.valor is distinct from p_novo_valor then
    -- Autoriza somente o UPDATE do custo já bloqueado e validado nesta substituição.
    v_permissao_edicao_anterior := current_setting('ro.edicao_passagem_denise', true);
    perform set_config('ro.edicao_passagem_denise', '1', true);
    update public.ro_passagem_custos set valor = p_novo_valor where id = v_custo.id;
    perform set_config('ro.edicao_passagem_denise', coalesce(v_permissao_edicao_anterior, ''), true);
  end if;

  if v_total_documentos = 1 and v_custo.descricao = v_descricao_antiga then
    update public.ro_passagem_custos
    set descricao = 'Passagem agrupada (1 documento(s)): ' || p_nome_arquivo
    where id = v_custo.id;
  end if;

  insert into public.ro_passagem_historico
    (solicitacao_id, status_anterior, status_novo, descricao, criado_por)
  values (p_solicitacao_id, v_solicitacao.status, v_solicitacao.status,
    format('PDF da passagem substituído: %s → %s. Valor anterior: R$ %s. Valor confirmado: R$ %s. Justificativa: %s',
      v_anexo.nome_arquivo, p_nome_arquivo, v_custo.valor, p_novo_valor, v_justificativa), v_usuario);

  insert into public.ro_auditoria_interna (evento, solicitacao_id, detalhes, criado_por)
  values ('pdf_passagem_substituido', p_solicitacao_id,
    jsonb_build_object('anexo_anterior', to_jsonb(v_anexo), 'novo_caminho', p_novo_caminho,
      'novo_sha256', p_sha256, 'novo_nome', p_nome_arquivo, 'nova_partida', p_partida_em,
      'custo_id', v_custo.id, 'valor_anterior', v_custo.valor, 'total_documentos', v_total_documentos,
      'valor_extraido', p_valor_extraido, 'valor_confirmado', p_novo_valor, 'justificativa', v_justificativa),
    v_usuario);
end;
$$;

revoke all on function public.ro_substituir_pdf_passagem(uuid, uuid, text, text, text, bigint, text, timestamptz, text, uuid, numeric, integer, numeric, numeric)
  from public, anon, authenticated;
grant execute on function public.ro_substituir_pdf_passagem(uuid, uuid, text, text, text, bigint, text, timestamptz, text, uuid, numeric, integer, numeric, numeric)
  to authenticated;

commit;
