"""Configuração do backend por variáveis de ambiente (ou backend/.env, que fica fora do git)."""

from __future__ import annotations

import re
from decimal import Decimal
from email.headerregistry import AddressHeader, HeaderRegistry
from functools import lru_cache
from pathlib import Path
from typing import Literal, Self
from urllib.parse import urlsplit

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.dados_demo import PASTA_DEMO

LOCAIS = frozenset({"127.0.0.1", "localhost", "::1"})
# "Nome <conta@dominio>" ou só "conta@dominio", numa linha só (uma quebra de linha criaria outro cabeçalho).
_REMETENTE = re.compile(r"(?:[^<>\r\n]+ <[^<>@\s]+@[^<>@\s]+>|[^<>@\s]+@[^<>@\s]+)")


class Configuracao(BaseSettings):
    # hide_input_in_errors: o erro de validação do Pydantic repete o que recebeu, e a API que não sobe por uma linha
    # errada do .env gravaria no log a senha ou a chave que está na linha ao lado.
    model_config = SettingsConfigDict(env_prefix="CONTAAI_", env_file=".env", extra="ignore", hide_input_in_errors=True)

    modo: Literal["mock", "real"] = Field(
        default="mock",
        description="mock: rotas respondem com app/mocks (as que mudam o estado respondem 501). real: as rotas "
        "calculam pelos motores (E1: carrinho e preço-alvo; E2: busca de NCM, explicação, erros e chat; E3: "
        "comparação de regimes; E4: NF-e, alertas, catálogo e painel, com o estado no SQLite).",
    )
    motor_rr_url: str = Field(
        default="http://127.0.0.1:8080/api", validation_alias=AliasChoices("CONTAAI_MOTOR_RR_URL", "MOTOR_RR_URL")
    )
    motor_sn_url: str = Field(
        default="http://127.0.0.1:8082/api", validation_alias=AliasChoices("CONTAAI_MOTOR_SN_URL", "MOTOR_SN_URL")
    )
    # Versões fixadas (P5): os testes conferem que são as mesmas dos Dockerfiles.
    versao_rr: str = "1.7.2"
    versao_sn: str = "1.0.2"
    # Origens do frontend (CORS e checagem de Origin nos POST, ADR 0011). A tela da E5 roda na porta 3000.
    cors_origens: list[str] = ["http://localhost:3000", "http://127.0.0.1:3000"]
    # Hosts aceitos no header Host (contra DNS rebinding, ADR 0011). No deploy, o domínio público (deploy/compose.yml)
    hosts_permitidos: list[str] = ["127.0.0.1", "localhost"]
    # /docs, /redoc e /openapi.json. O Swagger carrega scripts de uma CDN: no deploy, false (deploy/api.Dockerfile).
    docs_publica: bool = True
    tamanho_max_json_bytes: int = Field(default=1_000_000, gt=0, description="Corpo máximo das rotas JSON.")
    timeout_motores_s: float = 3.0  # /saude
    timeout_calculo_s: float = 20.0  # chamadas de cálculo (a primeira depois da subida é mais lenta)
    cache_motores_itens: int = 512  # respostas dos motores guardadas em memória (0 desliga)
    tamanho_max_nfe_bytes: int = 1_000_000
    # Estado (E4, ADR 0008). Fora do git (.gitignore: .dados/ e *.db). No deploy, um volume do container.
    banco_caminho: Path = Field(default=Path(__file__).resolve().parents[1] / ".dados" / "contaai.db")
    semear_ao_subir: bool = True  # modo real com o banco vazio: carrega as sementes de data/demo na subida
    # Pasta com sementes.json, as empresas e as notas. No container do deploy, a pasta montada ou copiada.
    pasta_demo: Path = PASTA_DEMO
    # Espaços de avaliação (D2, ADR 0010): um SQLite por visitante, na pasta "espacos" ao lado do banco.
    espacos_max: int = Field(default=50, gt=0, description="Espaços válidos ao mesmo tempo (teto de disco).")
    espaco_validade_min: int = Field(default=120, gt=0, description="Minutos de vida de um espaço, desde a criação.")

    # Agente (E2, ADR 0006). "roteiro" não usa IA nem chave: é o padrão gratuito e o dublê dos testes.
    llm_provedor: str = Field(default="roteiro", description="Nome registrado em app/agente/provedor.py.")
    llm_modelo: str | None = None
    llm_chave: SecretStr | None = Field(default=None, description="Só no backend/.env (fora do git). Nunca vai a log.")
    llm_url: str | None = Field(default=None, description="URL base da API, para provedores que precisam.")
    llm_timeout_s: float = 30.0  # cada chamada ao provedor
    llm_tempo_total_s: float = 90.0  # uma mensagem do chat inteira (todas as rodadas e ferramentas)
    llm_max_rodadas: int = 6  # respostas do provedor por mensagem (a última sem ferramentas)
    llm_max_chamadas: int = 16  # chamadas de ferramenta por mensagem
    # Teto de tokens de saída por resposta do provedor. No Claude 5.5 o raciocínio conta neste teto: com 1024, a
    # resposta podia ser cortada antes do texto (3c-B).
    llm_max_tokens: int = 4096
    # Teto de caracteres da conversa que vai à IA (revisão por funcionalidade, S2). O pedido aceita até 50 mensagens de
    # 4000 caracteres (200 mil, uns 50 mil tokens de entrada em cada rodada); passou do teto, as mensagens mais antigas
    # ficam de fora. Número nosso; a última mensagem do usuário vai sempre.
    llm_max_caracteres_conversa: int = Field(default=16000, ge=4000)
    # Claude (3c-B, ADR 0019). O esforço controla o quanto o modelo pensa (e gasta); "medium" é o ponto de partida da
    # documentação para tool use em várias etapas. Os fallbacks do servidor só entram numa recusa do modelo e podem
    # cobrar a tarifa de outro modelo: desligados (decisão do usuário, 2026-11-28). O cache do prompt fica ligado.
    llm_esforco: Literal["low", "medium", "high", "xhigh", "max"] = "medium"
    llm_fallbacks: bool = False
    llm_cache: bool = True
    # Cota do chat com a IA real (3c-B, decisão D6), por dia de Brasília. A conta: por pessoa. A demonstração e os
    # espaços de avaliação (sem conta): um teto só, somado. Os dois são números nossos. Acabou a cota ou o crédito,
    # o chat responde pelo roteiro (sem IA e sem custo). 0 desliga a IA real nesse grupo.
    cota_chat_por_dia: int = Field(default=10, ge=0)
    cota_chat_demo_por_dia: int = Field(default=10, ge=0)  # 10 até medir o custo por pergunta (2026-11-28)
    # Sem conta, cada pessoa (o IP; no IPv6, o bloco /64) tem também a sua cota do dia, dentro da cota somada acima
    # (2026-11-30: o chat da demonstração deixou de pedir o token). Fica só na memória do processo (app/agente/cota.py).
    cota_chat_por_pessoa_por_dia: int = Field(default=3, ge=0)
    # O teto do dia de todo mundo junto (contas, demonstração e espaços; revisão por funcionalidade, S2): criar conta é
    # grátis, e a cota por conta sozinha não segura o gasto. Número nosso, até medir o custo por pergunta (P10).
    cota_chat_total_por_dia: int = Field(default=50, ge=0)
    # O gasto do dia com a IA, de todo mundo junto, em dólares (2026-11-30). O custo de cada pergunta é o dos tokens que
    # a resposta da IA informa, pelo preço da tabela de app/agente/custo.py, e varia muito de uma pergunta para outra:
    # este teto segura o crédito, que a contagem de perguntas sozinha não segura. Conta (deploy/LEIA-ME.md): o crédito
    # dividido pelos dias em que a demonstração precisa da IA (US$ 1,29 em 3 dias: US$ 0,40). 0 desliga a IA real.
    cota_chat_orcamento_dia_usd: Decimal = Field(default=Decimal("0.40"), ge=0, max_digits=8, decimal_places=4)

    # Proteção da demo pública (ADR 0006): cada pergunta chama os motores. O chat não pede o token (2026-11-30): sem
    # conta, a cota por pessoa, a cota somada, o gasto do dia e o limite por minuto protegem o crédito.
    token_demo: SecretStr | None = Field(
        default=None,
        description="Se definido, as rotas que mudam a demonstração compartilhada exigem o header X-ContaAI-Token.",
    )
    limite_chat_por_minuto: int = 10  # por IP; 0 desliga
    limite_geral_por_minuto: int = 120  # por IP, nas rotas que chamam os motores; 0 desliga
    # Uma busca de NCM nova faz até ~430 consultas ao motor (3 NCMs × ~144 classificações): limite próprio.
    limite_busca_por_minuto: int = 20  # por IP, em GET /busca/ncm; 0 desliga
    limite_espacos_por_minuto: int = 5  # por IP, em POST /espacos; 0 desliga
    # Contas (C1, ADR 0015): cadastro, entrada e código, por IP. Soma-se ao contador de falhas de cada conta.
    limite_entrada_por_minuto: int = 10  # 0 desliga
    # Chave que cifra o segredo do segundo fator no contas.db (E6b, app/contas/cifra.py). Sem ela, os segredos ficam em
    # texto (o desenvolvimento); no deploy é obrigatória (deploy/compose.yml). Só no .env, fora do git.
    chave_totp: SecretStr | None = Field(default=None, description="Pelo menos 32 caracteres. Nunca vai a log.")

    # Envio de e-mail (L6, #116; ADR 0023), por SMTP: serve a qualquer serviço. Sem smtp_host, desligado (o padrão).
    # Antes de ligar, conferir o preço e os limites do serviço, e verificar o e-mail no cadastro (deploy/LEIA-ME.md).
    smtp_host: str | None = None
    smtp_porta: int = Field(default=587, gt=0, le=65535)
    # starttls (porta 587) e tls (porta 465) conferem o certificado. "nenhuma": só com o servidor na própria máquina.
    smtp_seguranca: Literal["starttls", "tls", "nenhuma"] = "starttls"
    smtp_usuario: str | None = None
    smtp_senha: SecretStr | None = Field(default=None, description="Só no .env (fora do git). Nunca vai a log.")
    smtp_remetente: str | None = Field(default=None, description='"ContaAI <avisos@dominio>" ou só o endereço.')
    # A origem da tela, para os links dos e-mails (a API não a deduz do pedido: o Host vem de quem chama).
    endereco_publico: str | None = None

    @property
    def email_ligado(self) -> bool:
        return self.smtp_host is not None

    @property
    def contas_caminho(self) -> Path:
        """contas.db, ao lado do banco da demo e fora dele: restaurar a demo não toca nas contas (ADR 0015)."""
        return self.banco_caminho.parent / "contas.db"

    @property
    def pasta_organizacoes(self) -> Path:
        """Um SQLite de estado por organização, como os espaços de avaliação (ADR 0015)."""
        return self.banco_caminho.parent / "organizacoes"

    @field_validator("banco_caminho", "pasta_demo", mode="before")
    @classmethod
    def caminho_do_banco(cls, valor: object) -> object:
        if isinstance(valor, str) and not valor.strip():
            raise ValueError("Caminho vazio: remova a linha do .env para usar o padrão.")
        return valor

    @field_validator(
        "llm_modelo",
        "llm_chave",
        "llm_url",
        "token_demo",
        "chave_totp",
        "smtp_host",
        "smtp_usuario",
        "smtp_senha",
        "smtp_remetente",
        "endereco_publico",
        mode="before",
    )
    @classmethod
    def vazio_e_nao_definido(cls, valor: object) -> object:
        """CONTAAI_TOKEN_DEMO= (vazio, como no .env.example) vale como não definido, e não como token ''."""
        return None if isinstance(valor, str) and not valor.strip() else valor

    @field_validator("smtp_remetente")
    @classmethod
    def remetente_valido(cls, valor: str | None) -> str | None:
        if valor is None:
            return None
        if _REMETENTE.fullmatch(valor):
            # O que o envio vai ler: 'ContaAI, Ltda <a@b.c>' sem aspas seriam dois remetentes, o primeiro "ContaAI".
            lidos = HeaderRegistry()("From", valor)
            enderecos = lidos.addresses if isinstance(lidos, AddressHeader) else ()
            if len(enderecos) == 1 and enderecos[0].addr_spec == valor.rpartition("<")[2].removesuffix(">"):
                return valor
        raise ValueError(
            'Use "Nome <conta@dominio>" ou "conta@dominio", numa linha só (nome com vírgula, entre aspas).'
        )

    @field_validator("endereco_publico")
    @classmethod
    def endereco_valido(cls, valor: str | None) -> str | None:
        """Só a origem, e por HTTPS fora da própria máquina: o link do descadastro leva um código."""
        if valor is None:
            return None
        partes = urlsplit(valor)
        seguro = partes.scheme == "https" or (partes.scheme == "http" and partes.hostname in LOCAIS)
        origem = f"{partes.scheme}://{partes.netloc}"
        if not seguro or not partes.hostname or "@" in partes.netloc or valor.rstrip("/") != origem:
            raise ValueError("Use só a origem, com https:// (http:// só na própria máquina), sem caminho.")
        return origem

    @model_validator(mode="after")
    def email_completo(self) -> Self:
        """O envio pela metade não sobe: melhor parar aqui do que falhar em cada e-mail."""
        if (self.smtp_usuario is None) != (self.smtp_senha is None):
            raise ValueError("CONTAAI_SMTP_USUARIO e CONTAAI_SMTP_SENHA vão juntos.")
        if self.smtp_host is None:
            return self
        if self.smtp_remetente is None or self.endereco_publico is None:
            raise ValueError("Com CONTAAI_SMTP_HOST, defina CONTAAI_SMTP_REMETENTE e CONTAAI_ENDERECO_PUBLICO.")
        if self.smtp_seguranca == "nenhuma" and self.smtp_host not in LOCAIS:
            raise ValueError("CONTAAI_SMTP_SEGURANCA=nenhuma só vale com o servidor na própria máquina.")
        return self


@lru_cache
def configuracao() -> Configuracao:
    return Configuracao()
