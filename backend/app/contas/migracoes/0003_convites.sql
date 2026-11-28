-- 3c-B (ADR 0019): o papel do contador e os convites.
--
-- 1. O papel `contador` (decisão 3 do plano v2.1: o contador só sugere). A tabela `membros` é reconstruída para o
--    CHECK novo, pelo procedimento da documentação do SQLite (lang_altertable.html, "Making Other Kinds Of Table
--    Schema Changes"): tabela nova com nome próprio, cópia, DROP da antiga, RENAME da nova e o índice de volta.
--    Banco.migrar desliga as chaves estrangeiras antes e roda PRAGMA foreign_key_check antes do COMMIT. No
--    PostgreSQL, o mesmo é um `ALTER TABLE membros DROP CONSTRAINT ... , ADD CONSTRAINT ... CHECK (...)`.
--
-- 2. Convites (decisão D2 da 3c): o link vale uma vez, vence em 7 dias e só a conta com o e-mail convidado aceita.
--    Só o SHA-256 do token vai ao banco, como nas sessões. Um convite novo para o mesmo e-mail na mesma organização
--    substitui o anterior (UNIQUE). O convite sai junto com a organização ou com quem convidou (ON DELETE CASCADE).
--
-- SQL portável para o PostgreSQL (plano v2.1, decisão 5): ids em texto, datas ISO 8601 em UTC, sem STRICT nem GLOB.

CREATE TABLE membros_0003 (
    organizacao_id TEXT NOT NULL REFERENCES organizacoes (id) ON DELETE CASCADE,
    usuario_id TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    papel TEXT NOT NULL CHECK (papel IN ('dono', 'membro', 'contador')),
    desde TEXT NOT NULL,
    PRIMARY KEY (organizacao_id, usuario_id)
);

INSERT INTO membros_0003 (organizacao_id, usuario_id, papel, desde)
    SELECT organizacao_id, usuario_id, papel, desde FROM membros;

DROP TABLE membros;

ALTER TABLE membros_0003 RENAME TO membros;

CREATE INDEX membros_usuario ON membros (usuario_id);

CREATE TABLE convites (
    id TEXT PRIMARY KEY,
    organizacao_id TEXT NOT NULL REFERENCES organizacoes (id) ON DELETE CASCADE,
    hash TEXT NOT NULL UNIQUE,
    email TEXT NOT NULL,
    papel TEXT NOT NULL CHECK (papel IN ('membro', 'contador')),
    criado_por TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    criado_em TEXT NOT NULL,
    expira_em TEXT NOT NULL,
    UNIQUE (organizacao_id, email)
);
CREATE INDEX convites_email ON convites (email);
