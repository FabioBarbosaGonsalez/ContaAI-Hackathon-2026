-- 3c-B (ADR 0019): o chat com a IA real. A cota (decisão D6: 10 perguntas por dia por conta) e o consentimento.
--
-- dia: a data em Brasília (UTC−3 o ano todo: o Decreto 9.772/2019, art. 1º, encerrou a hora de verão), no formato
-- AAAA-MM-DD. Só o número de perguntas do dia: nada do texto da conversa fica aqui.
--
-- A conta: uma linha por pessoa e dia, que sai junto com a pessoa (ON DELETE CASCADE). A demonstração e os espaços
-- de avaliação (sem conta): uma linha por dia, somada. As linhas de dias passados saem na limpeza (app/agente/cota.py).
--
-- SQL portável para o PostgreSQL (plano v2.1, decisão 5).

CREATE TABLE uso_do_chat (
    usuario_id TEXT NOT NULL REFERENCES usuarios (id) ON DELETE CASCADE,
    dia TEXT NOT NULL CHECK (length(dia) = 10),
    perguntas INTEGER NOT NULL CHECK (perguntas >= 0),
    PRIMARY KEY (usuario_id, dia)
);

CREATE TABLE uso_do_chat_demo (
    dia TEXT PRIMARY KEY CHECK (length(dia) = 10),
    perguntas INTEGER NOT NULL CHECK (perguntas >= 0)
);

-- O consentimento para o chat com a IA real (3c-B, decisão 1): a pergunta e os dados da empresa vão a um provedor nos
-- EUA, e a LGPD, art. 33, VIII, pede o consentimento "específico e em destaque" para a transferência internacional. O
-- art. 8º, § 2º, põe no controlador o ônus da prova: fica a versão do aviso aceito e quando. O § 5º deixa revogar a
-- qualquer momento: as duas colunas voltam a vazio. Saem junto com a pessoa (a linha de usuarios).
ALTER TABLE usuarios ADD COLUMN ia_aviso_versao TEXT;
ALTER TABLE usuarios ADD COLUMN ia_aceita_em TEXT;
