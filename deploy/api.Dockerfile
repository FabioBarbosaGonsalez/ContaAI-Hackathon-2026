# Imagem da API (E6a): o backend no modo real, sem root, para rodar com o sistema de arquivos só de leitura.
# Contexto: a raiz do repositório (a API lê as sementes de data/demo). Montada por deploy/compose.yml.
# As imagens base ficam fixadas pelo digest (#176): a tag diz a versão, e o digest (o do índice, que vale para amd64 e
# arm64) garante os bytes, mesmo que a tag seja republicada. O Dependabot (bloco docker de /deploy) atualiza os dois
# juntos.

FROM ghcr.io/astral-sh/uv:0.13.15@sha256:9e1afff0fa28872489c48436636abdb8b81f1a7cb4ad2052e73cb28b834f0027 AS uv

FROM python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016 AS dependencias
COPY --from=uv /uv /usr/local/bin/uv
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=never
WORKDIR /srv/backend
# Só as dependências travadas no uv.lock, sem as de desenvolvimento. O app não é instalado no .venv: o uvicorn o
# importa da pasta de trabalho, e os caminhos de app/dados_demo.py e app/api/registro.py contam a partir dela.
COPY backend/pyproject.toml backend/uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

FROM python:3.12.16-slim@sha256:5b5fe805d367f8f5a359ded6ab2652b7f9a206453ee6ee789c0045ba6ec15016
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
