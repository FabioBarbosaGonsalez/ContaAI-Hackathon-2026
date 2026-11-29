-- Revisão por funcionalidade, Fase 2, E1: a sugestão pendente de um item arquivado.
--
-- Arquivar o item não fechava as sugestões dele: sem o item no catálogo, ninguém tinha como aceitá-las ou recusá-las
-- na tela, e elas seguiam contando no Painel e no teto de 50 pendentes (app/sugestoes.py). Desde esta etapa, arquivar
-- as fecha como recusadas na mesma transação (app/persistencia/repositorio.py, arquivar_item). Esta migração fecha as
-- que já estavam assim, com a data do arquivamento.

UPDATE sugestoes
SET situacao = 'recusada',
    decidida_em = (
        SELECT i.arquivado_em FROM itens AS i WHERE i.cnpj = sugestoes.cnpj AND i.item_id = sugestoes.item_id
    )
WHERE situacao = 'pendente'
  AND EXISTS (
      SELECT 1 FROM itens AS i
      WHERE i.cnpj = sugestoes.cnpj AND i.item_id = sugestoes.item_id AND i.arquivado_em IS NOT NULL
  );
