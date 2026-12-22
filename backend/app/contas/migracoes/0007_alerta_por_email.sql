-- O alerta de margem por e-mail (L6, #116; ADR 0023): o consentimento, o código do descadastro e a fila.
--
-- O consentimento (LGPD, art. 7º, I, e art. 8º, § 2º): a versão do aviso aceito e quando. Vazio até a pessoa optar,
-- também para quem já tinha conta. Retirar (art. 8º, § 5º) volta as duas a vazio.
--
-- alerta_email_codigo: o código do link de descadastro, 256 bits sorteados no primeiro aceite. Fica em texto, e não só
-- o resumo, porque vai em todo e-mail; ele só serve para parar os avisos. Não muda ao retirar nem ao aceitar de novo,
-- para o link de um e-mail antigo continuar servindo.
--
-- avisos_de_margem: uma linha por pessoa e organização. alertas: quantos ainda não foram avisados (0: nada a enviar).
-- proxima_em: antes disso, nada sai (a espera depois de uma falha e o intervalo entre dois e-mails). Sem item, valor,
-- CNPJ nem endereço. A linha sai com a participação da pessoa na organização (ON DELETE CASCADE).
--
-- SQL portável para o PostgreSQL (plano v2.1, decisão 5).

ALTER TABLE usuarios ADD COLUMN alerta_email_versao TEXT;
ALTER TABLE usuarios ADD COLUMN alerta_email_aceito_em TEXT;
ALTER TABLE usuarios ADD COLUMN alerta_email_codigo TEXT;
CREATE UNIQUE INDEX usuarios_alerta_email_codigo ON usuarios (alerta_email_codigo);

CREATE TABLE avisos_de_margem (
    organizacao_id TEXT NOT NULL,
    usuario_id TEXT NOT NULL,
    alertas INTEGER NOT NULL CHECK (alertas >= 0),
    tentativas INTEGER NOT NULL DEFAULT 0 CHECK (tentativas >= 0),
    proxima_em TEXT NOT NULL,
    PRIMARY KEY (organizacao_id, usuario_id),
    FOREIGN KEY (organizacao_id, usuario_id) REFERENCES membros (organizacao_id, usuario_id) ON DELETE CASCADE
);
CREATE INDEX avisos_de_margem_proxima ON avisos_de_margem (proxima_em);
