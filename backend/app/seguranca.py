"""Proteção da demo pública (E2-08, ADR 0006): limite de requisições por IP, a pessoa da cota do chat e o token da
demonstração.

Sem dependência nova: janela deslizante de 60 s em memória, por processo. A tabela de IPs tem
tamanho máximo (os mais antigos saem), para que muitos IPs diferentes não esgotem a memória.

O IP é o da conexão (request.client.host). No deploy (ADR 0020), o uvicorn roda com --proxy-headers e troca esse IP
pelo do X-Forwarded-For só quando a conexão vem da rede do nosso proxy (FORWARDED_ALLOW_IPS), que descarta o
cabeçalho de quem chega. Atrás de um proxy que não é nosso, todos chegam com o IP dele e o limite vira global, o que
ainda protege o crédito de IA.
"""

from __future__ import annotations

import ipaddress
import secrets
import time
from collections import OrderedDict, deque

from pydantic import SecretStr

JANELA_S = 60.0
MAX_IPS = 10_000
# Métodos que mudam o estado: passam pela defesa contra CSRF (app.api.middlewares) e o OpenAPI declara o 403 dela
# (app.api.problemas.ajustar_openapi).
METODOS_INSEGUROS = ("POST", "PUT", "PATCH", "DELETE")


class LimitadorPorIp:
    def __init__(self, por_minuto: int, max_ips: int = MAX_IPS) -> None:
        self.por_minuto = por_minuto
        self.max_ips = max_ips
        self._vistos: OrderedDict[str, deque[float]] = OrderedDict()

    def permitir(self, ip: str, agora: float | None = None) -> tuple[bool, int]:
        """(permitido, segundos até liberar). por_minuto ≤ 0 desliga o limite."""
        if self.por_minuto <= 0:
            return True, 0
        agora = time.monotonic() if agora is None else agora
        fila = self._vistos.get(ip)
        if fila is None:
            fila = deque()
            self._vistos[ip] = fila
            while len(self._vistos) > self.max_ips:
                self._vistos.popitem(last=False)
        self._vistos.move_to_end(ip)
        while fila and agora - fila[0] >= JANELA_S:
            fila.popleft()
        if len(fila) >= self.por_minuto:
            return False, max(1, int(JANELA_S - (agora - fila[0])) + 1)
        fila.append(agora)
        return True, 0


def pessoa_do_ip(ip: str) -> str:
    """Quem pergunta, para a cota do chat sem conta (app/agente/cota.py).

    No IPv4, o endereço. No IPv6, o bloco /64: um provedor costuma dar a cada cliente um bloco inteiro (no mínimo um
    /64), e cada aparelho pode trocar de endereço dentro dele à vontade; contar por endereço daria uma cota nova a cada
    troca. O IPv4 escrito como IPv6 (::ffff:a.b.c.d) vale como o IPv4. O que não for um IP (o "desconhecido" de uma
    conexão sem endereço) vale como está: todos esses dividem uma cota só."""
    try:
        endereco = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if isinstance(endereco, ipaddress.IPv6Address):
        if endereco.ipv4_mapped is not None:
            return str(endereco.ipv4_mapped)
        return str(ipaddress.IPv6Network((endereco, 64), strict=False))
    return str(endereco)


def origem_da_conexao(ip: str | None) -> str | None:
    """De onde a pessoa chega, para a espera das tentativas de entrada (#180, app.contas.servico): o IP pela mesma
    regra de `pessoa_do_ip` (no IPv6, o bloco /64). Sem um IP de verdade (conexão sem endereço, ou o cliente de teste),
    None: aí vale a espera da conta inteira, a mais rígida."""
    if ip is None:
        return None
    try:
        ipaddress.ip_address(ip)
    except ValueError:
        return None
    return pessoa_do_ip(ip)


def token_confere(esperado: SecretStr | None, recebido: str | None) -> bool:
    """Sem token configurado, a demonstração compartilhada fica aberta (desenvolvimento). Comparação em tempo
    constante."""
    if esperado is None:
        return True
    if not recebido:
        return False
    return secrets.compare_digest(esperado.get_secret_value().encode(), recebido.encode())
