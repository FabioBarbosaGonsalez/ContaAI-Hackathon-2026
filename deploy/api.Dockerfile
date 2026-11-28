# Imagem da API (E6a): o backend no modo real, sem root, para rodar com o sistema de arquivos só de leitura.
# Contexto: a raiz do repositório (a API lê as sementes de data/demo). Montada por deploy/compose.yml.

FROM ghcr.io/astral-sh/uv:0.12.20 AS uv

FROM python:3.12.16-slim AS dependencias
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /srv/backend
# Só as dependências travadas no uv.lock, sem as de desenvolvimento. O app não é instalado no .venv: o uvicorn o
# importa da pasta de trabalho, e os caminhos de app/dados_demo.py e app/api/registro.py contam a partir dela.
COPY backend/pyproject.toml backend/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

FROM python:3.12.16-slim
RUN groupadd --system contaai \
 && useradd --system --gid contaai --no-create-home --shell /usr/sbin/nologin contaai \
 && mkdir /dados && chown contaai:contaai /dados
WORKDIR /srv/backend
COPY --from=dependencias /srv/backend/.venv ./.venv
COPY backend/app ./app
COPY data/demo /srv/data/demo
# O estado (contaai.db, contas.db, organizacoes/ e espacos/) fica no volume /dados. A documentação (/docs) carrega o
# Swagger de uma CDN e fica desligada (docs/seguranca.md).
ENV PATH=/srv/backend/.venv/bin:$PATH \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    CONTAAI_MODO=real \
    CONTAAI_BANCO_CAMINHO=/dados/contaai.db \
    CONTAAI_DOCS_PUBLICA=false
USER contaai
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/saude', timeout=4)"]
# --proxy-headers: o IP de quem chega vem do X-Forwarded-For só quando a conexão vem de FORWARDED_ALLOW_IPS (a rede
# do proxy, no compose). De qualquer outro endereço, o cabeçalho é ignorado.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
