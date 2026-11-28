"""Cifra do segredo do segundo fator no contas.db (E6b, revisão do ADR 0020).

O segredo do TOTP precisa ser lido de volta para conferir o código, então não pode virar hash como a senha. Sem
cifra, quem copia o contas.db (um backup vazado, por exemplo) gera os códigos de todo mundo. Com a cifra, o arquivo
sozinho não basta: falta a chave, que fica fora do banco (CONTAAI_CHAVE_TOTP, no deploy/.env).

- AES-256-GCM (a `cryptography`, Apache-2.0 ou BSD-3-Clause): cifra e confere a integridade.
- Nonce aleatório de 96 bits por segredo, o tamanho que o GCM recomenda (NIST SP 800-38D, 5.2.1.1).
- O id da pessoa vai como dado associado: o segredo de uma linha copiado para outra não decifra.
- A chave de 256 bits sai da variável pelo HKDF-SHA256 (RFC 5869), com um rótulo próprio deste uso.
- O valor gravado leva o prefixo "v1:" (a versão do formato). Sem o prefixo, é um segredo antigo, em texto, que
  `Contas` cifra na subida.
"""

from __future__ import annotations

import base64
import secrets

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from pydantic import SecretStr

PREFIXO = "v1:"
BYTES_NONCE = 12
ROTULO = b"contaai: segredo do segundo fator, v1"
TAMANHO_MIN_CHAVE = 32  # caracteres; `secrets.token_urlsafe(32)` gera 43


class ChaveDoSegundoFatorAusente(RuntimeError):
    """O contas.db tem segredos cifrados e a chave não foi configurada."""


class ChaveDoSegundoFatorErrada(RuntimeError):
    """A chave configurada não decifra os segredos do contas.db."""


def cifrado(valor: str) -> bool:
    return valor.startswith(PREFIXO)


class Cifra:
    """Sem chave, os segredos novos ficam em texto (o desenvolvimento e os testes); com ela, cifrados."""

    def __init__(self, chave: SecretStr | None) -> None:
        self._aead: AESGCM | None = None
        if chave is not None:
            texto = chave.get_secret_value()
            if len(texto) < TAMANHO_MIN_CHAVE:
                raise ValueError(f"CONTAAI_CHAVE_TOTP precisa de pelo menos {TAMANHO_MIN_CHAVE} caracteres.")
            derivada = HKDF(algorithm=hashes.SHA256(), length=32, salt=None, info=ROTULO).derive(texto.encode())
            self._aead = AESGCM(derivada)

    @property
    def ligada(self) -> bool:
        return self._aead is not None

    def cifrar(self, segredo: str, usuario_id: str) -> str:
        if self._aead is None:
            return segredo
        nonce = secrets.token_bytes(BYTES_NONCE)
        dados = self._aead.encrypt(nonce, segredo.encode("ascii"), usuario_id.encode())
        return PREFIXO + base64.urlsafe_b64encode(nonce + dados).decode("ascii")

    def decifrar(self, valor: str, usuario_id: str) -> str:
        if not cifrado(valor):
            return valor
        if self._aead is None:
            raise ChaveDoSegundoFatorAusente(
                "O contas.db tem segredos do segundo fator cifrados: configure CONTAAI_CHAVE_TOTP."
            )
        bruto = base64.urlsafe_b64decode(valor[len(PREFIXO) :])
        try:
            texto = self._aead.decrypt(bruto[:BYTES_NONCE], bruto[BYTES_NONCE:], usuario_id.encode())
        except InvalidTag:
            raise ChaveDoSegundoFatorErrada(
                "CONTAAI_CHAVE_TOTP não decifra os segredos do segundo fator deste contas.db."
            ) from None
        return texto.decode("ascii")
