"""Um servidor SMTP mínimo, em 127.0.0.1, para os testes do correio: o envio passa pelo smtplib de verdade, e nada
sai da máquina. Fala só o que o smtplib usa (EHLO, AUTH, MAIL, RCPT, DATA, QUIT)."""

from __future__ import annotations

import base64
import socketserver
import ssl
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field


@dataclass
class ServidorFalso:
    porta: int = 0
    comandos: list[str] = field(default_factory=list)
    destinatarios: list[str] = field(default_factory=list)
    mensagens: list[bytes] = field(default_factory=list)
    credenciais: list[str] = field(default_factory=list)
    # O que o servidor responde ao RCPT: 250 aceita; 550 recusa o endereço de vez; 451 recusa por enquanto.
    resposta_rcpt: str = "250 ok"
    resposta_quit: str = "221 tchau"
    extensoes: tuple[str, ...] = ("AUTH PLAIN",)


@contextmanager
def servidor_smtp(tls: ssl.SSLContext | None = None) -> Iterator[ServidorFalso]:
    estado = ServidorFalso()

    class Conversa(socketserver.StreamRequestHandler):
        def _diz(self, texto: str) -> None:
            self.wfile.write(texto.encode() + b"\r\n")

        def handle(self) -> None:
            self._diz("220 falso")
            while linha := self.rfile.readline():
                comando = linha.decode().strip()
                estado.comandos.append(comando.split(" ")[0].upper())
                match estado.comandos[-1]:
                    case "EHLO":
                        linhas = ["falso", *estado.extensoes]
                        for i, texto in enumerate(linhas):
                            self._diz(f"250{'-' if i < len(linhas) - 1 else ' '}{texto}")
                    case "AUTH":
                        estado.credenciais.append(base64.b64decode(comando.split(" ")[2]).decode())
                        self._diz("235 ok")
                    case "RCPT":
                        if estado.resposta_rcpt.startswith("250"):
                            estado.destinatarios.append(comando)
                        self._diz(estado.resposta_rcpt)
                    case "DATA":
                        self._diz("354 manda")
                        corpo = b""
                        while (parte := self.rfile.readline()) != b".\r\n":
                            corpo += parte
                        estado.mensagens.append(corpo)
                        self._diz("250 ok")
                    case "QUIT":
                        self._diz(estado.resposta_quit)
                        return
                    case _:
                        self._diz("250 ok")

    class Servidor(socketserver.ThreadingTCPServer):
        daemon_threads = True

        def get_request(self):  # type: ignore[no-untyped-def]
            conexao, endereco = super().get_request()
            return (tls.wrap_socket(conexao, server_side=True) if tls else conexao), endereco

        def handle_error(self, request, client_address) -> None:  # type: ignore[no-untyped-def]
            pass  # a conexão que o cliente recusou (certificado, sem STARTTLS)

    with Servidor(("127.0.0.1", 0), Conversa) as servidor:
        estado.porta = servidor.server_address[1]
        threading.Thread(target=servidor.serve_forever, kwargs={"poll_interval": 0.02}, daemon=True).start()
        try:
            yield estado
        finally:
            servidor.shutdown()
