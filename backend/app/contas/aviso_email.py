"""O aviso do alerta de margem por e-mail e o consentimento (L6, #116; ADR 0023).

LGPD (Lei 13.709/2018): o consentimento é livre, informado e para uma finalidade determinada (arts. 5º, XII, e 8º,
§ 4º); o ônus da prova é do controlador (art. 8º, § 2º), por isso a versão e a data ficam gravadas; e a revogação é
gratuita e facilitada (art. 8º, § 5º): em Sua conta ou pelo link de cada e-mail, sem entrar.

O serviço que entrega os e-mails ainda não foi escolhido. Ao escolher, o texto precisa dizer quem é e, se ele ficar
fora do Brasil, que há transferência internacional (art. 33). Mudar o texto pede uma versão nova, aqui e na tela, no
mesmo PR; com a versão nova, o envio para até a pessoa aceitar de novo.
"""

VERSAO_AVISO_EMAIL = "2026-12-22"

# O texto que a tela mostra ao lado da caixa (o mesmo do aceite gravado); ela o recebe no GET /conta.
TEXTO_AVISO_EMAIL = (
    "O ContaAI manda um e-mail quando uma nota de compra deixa a margem de um produto abaixo da meta, nas empresas "
    "das suas organizações. O e-mail diz só quantos alertas novos há, sem o nome da empresa, os produtos nem os "
    "valores, no máximo uma vez por hora para cada organização. Para a entrega, o seu endereço passa pelo serviço de "
    "envio de e-mail que o ContaAI usa. Você pode parar quando quiser, em Sua conta ou pelo link de cada e-mail."
)

MENSAGEM_VERSAO_ANTIGA = (
    "O aviso do alerta por e-mail mudou. Recarregue a página, leia a versão atual e aceite de novo."
)


def conferir_versao(versao: str) -> str:
    if versao != VERSAO_AVISO_EMAIL:
        raise ValueError(MENSAGEM_VERSAO_ANTIGA)
    return versao
