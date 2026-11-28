-- 3c-B (ADR 0019): as sugestões do contador.
--
-- O contador só sugere (decisão 3 do plano v2.1): um preço de venda ou uma classificação para um item. A sugestão
-- não muda nada; quem edita (o dono ou o membro) aceita ou recusa. Aceitar lança o preço ou a classificação como a
-- tela lança (origem 'tela'), na mesma transação que marca a sugestão; o registro de quem sugeriu fica aqui.
--
-- autor_id: o id da pessoa no contas.db (sorteado), e não o e-mail: este banco é do cliente, e o e-mail do contador
-- é lido do contas.db na hora de mostrar. Quando o contador exclui a conta, o id deixa de apontar para alguém e a
-- tela mostra "contador que saiu"; nenhum dado pessoal dele fica aqui.
--
-- A sugestão sai junto com a empresa ou com o item (ON DELETE CASCADE). O item arquivado continua com elas
-- (o arquivo não apaga histórico, migração 0003).

CREATE TABLE sugestoes (
    id              TEXT PRIMARY KEY,
    cnpj            TEXT NOT NULL,
    item_id         TEXT NOT NULL,
    tipo            TEXT NOT NULL CHECK (tipo IN ('preco', 'classificacao')),
    valor_unitario  TEXT,  -- o preço sugerido (vUnCom), só no tipo 'preco'
    cclasstrib      TEXT CHECK (cclasstrib IS NULL OR (length(cclasstrib) = 6 AND cclasstrib NOT GLOB '*[^0-9]*')),
    motivo          TEXT NOT NULL CHECK (length(motivo) BETWEEN 1 AND 500),
    autor_id        TEXT NOT NULL,
    criada_em       TEXT NOT NULL CHECK (julianday(criada_em) IS NOT NULL),  -- UTC
    situacao        TEXT NOT NULL CHECK (situacao IN ('pendente', 'aceita', 'recusada')),
    decidida_em     TEXT CHECK (decidida_em IS NULL OR julianday(decidida_em) IS NOT NULL),
    CHECK ((tipo = 'preco') = (valor_unitario IS NOT NULL)),
    CHECK ((tipo = 'classificacao') = (cclasstrib IS NOT NULL)),
    CHECK ((situacao = 'pendente') = (decidida_em IS NULL)),
    FOREIGN KEY (cnpj, item_id) REFERENCES itens (cnpj, item_id) ON DELETE CASCADE
) STRICT;
CREATE INDEX sugestoes_por_empresa ON sugestoes (cnpj, situacao, criada_em);
