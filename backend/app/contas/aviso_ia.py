"""O aviso do chat com a IA real e o consentimento (3c-B, decisão 1; ADR 0019).

A pergunta e os dados da empresa que o chat consulta vão a um provedor de IA nos EUA (a Anthropic). A LGPD
(Lei 13.709/2018, texto do Planalto lido em 2026-11-28) pede, para essa transferência internacional:
- art. 33, VIII: o "consentimento específico e em destaque para a transferência, com informação prévia sobre o caráter
  internacional da operação, distinguindo claramente esta de outras finalidades";
- art. 8º, § 2º: o ônus da prova do consentimento é do controlador (por isso a versão e a data ficam gravadas);
- art. 8º, § 4º: finalidade determinada; § 5º: revogação a qualquer momento, por procedimento gratuito e facilitado.

Sem o consentimento, o chat responde pelo roteiro (sem IA, e nada sai do ContaAI). Mudar o texto pede uma versão nova,
aqui e na tela, no mesmo PR, como os termos de uso.
"""

VERSAO_AVISO_IA = "2026-11-28"

# O texto que a tela mostra ao lado da caixa (o mesmo do aceite gravado). A tela o lê do contrato (o enum do OpenAPI
# fixa a versão) e o teste legal.test.ts confere a cópia da tela com esta.
TEXTO_AVISO_IA = (
    "Para responder com a IA, o ContaAI envia a sua pergunta e os dados da empresa que o chat consulta (itens, custos, "
    "preços, margens e alertas) à Anthropic, nos Estados Unidos. É uma transferência internacional de dados. A "
    "Anthropic não usa esses dados para treinar modelos sem permissão. Sem este aceite, o chat responde pelo roteiro "
    "do ContaAI, sem IA, e nada sai do ContaAI. Você pode retirar o aceite quando quiser, em Sua conta."
)

MENSAGEM_VERSAO_ANTIGA = "O aviso do chat com IA mudou. Recarregue a página, leia a versão atual e aceite de novo."


def conferir_versao(versao: str) -> str:
    if versao != VERSAO_AVISO_IA:
        raise ValueError(MENSAGEM_VERSAO_ANTIGA)
    return versao
