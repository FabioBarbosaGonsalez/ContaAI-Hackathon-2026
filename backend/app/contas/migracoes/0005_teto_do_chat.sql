-- Revisão por funcionalidade, Fase 2, S2: o teto do dia para a IA real, somado de todo mundo.
--
-- A cota por conta (uso_do_chat) não segura o gasto sozinha: criar uma conta é grátis, e cada conta nova ganha a cota
-- inteira. Esta linha soma toda pergunta à IA real no dia (contas, demonstração e espaços), e o teto dela vale para
-- todos. Uma linha por dia de Brasília (AAAA-MM-DD); só o número, nada do texto da conversa. As linhas de dias
-- passados saem na limpeza (app/agente/cota.py).
--
-- SQL portável para o PostgreSQL (plano v2.1, decisão 5).

CREATE TABLE uso_do_chat_total (
    dia TEXT PRIMARY KEY CHECK (length(dia) = 10),
    perguntas INTEGER NOT NULL CHECK (perguntas >= 0)
);
