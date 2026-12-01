# Imagem do proxy (E6a): o build da tela servido pelo Caddy, com a API em /api.
# Contexto: a raiz do repositório (a tela importa as notas de exemplo de data/demo/notas). Montada por deploy/compose.yml.

FROM node:24.21.0-slim AS build
WORKDIR /srv/frontend
COPY frontend/package.json frontend/package-lock.json ./
# Sem os scripts de instalação das dependências (o mesmo que `make tela-instalar`).
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY frontend/ ./
COPY data/demo/notas /srv/data/demo/notas
# O `tsc -b` do build também confere os testes da tela, que importam o contrato, os mocks da API e a folha de direção.
COPY docs/contrato/openapi.json /srv/docs/contrato/openapi.json
COPY backend/app/mocks /srv/backend/app/mocks
COPY .taste-skill/app/direction.json /srv/.taste-skill/app/direction.json
# O commit do build, no rodapé (só letras e números; vazio diz "versão sem commit"). Público: vai para o navegador.
ARG VITE_CONTAAI_COMMIT=""
ENV VITE_CONTAAI_COMMIT=$VITE_CONTAAI_COMMIT
RUN npm run build \
 && npm run seguranca \
 && node scripts/cabecalhos-do-proxy.mjs > /srv/cabecalhos.caddy

FROM caddy:2.11.9-alpine
# O Caddy roda sem root: o binário já tem a permissão de abrir as portas 80 e 443 (cap_net_bind_service). As pastas
# dos certificados (/data) e da configuração automática (/config) passam para o usuário do Caddy; um volume novo
# copia esse dono da imagem.
RUN addgroup -S caddy && adduser -S -G caddy -H -s /sbin/nologin caddy \
 && chown -R caddy:caddy /data /config
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /srv/cabecalhos.caddy /etc/caddy/cabecalhos.caddy
COPY --from=build /srv/frontend/dist /srv/tela
USER caddy
