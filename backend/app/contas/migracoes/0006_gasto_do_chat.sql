-- O gasto do dia com a IA real, somado de todo mundo, em microdólares (2026-11-30).
--
-- O custo de uma pergunta varia muito (as rodadas, o raciocínio e os resultados das ferramentas), e a contagem de
-- perguntas sozinha não segura o crédito. Cada pergunta soma aqui o custo dos tokens que a resposta da IA informou
-- (app/agente/custo.py), também quando a IA falhou no meio; o teto é `cota_chat_orcamento_dia_usd`. Só o número, na
-- linha do dia de Brasília que já existe; as linhas de dias passados saem na limpeza (app/agente/cota.py).
--
-- SQL portável para o PostgreSQL (plano v2.1, decisão 5).

ALTER TABLE uso_do_chat_total ADD COLUMN microdolares INTEGER NOT NULL DEFAULT 0 CHECK (microdolares >= 0);
