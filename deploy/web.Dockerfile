# Imagem do proxy (E6a): o build da tela servido pelo Caddy, com a API em /api.
# Contexto: a raiz do repositório (a tela importa as notas de exemplo de data/demo/notas). Montada por deploy/compose.yml.
# As imagens base ficam fixadas pelo digest (#176): a tag diz a versão, e o digest (o do índice, que vale para amd64 e
# arm64) garante os bytes, mesmo que a tag seja republicada. O Dependabot (bloco docker de /deploy) atualiza os dois
# juntos.

FROM node:24.21.0-slim@sha256:d6aa754f16b3197301076f047b5def2f02ea1dbbc2ca920407d46d7ec7f87b20 AS build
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

FROM caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0
# O Caddy roda sem root: o binário já tem a permissão de abrir as portas 80 e 443 (cap_net_bind_service). As pastas
# dos certificados (/data) e da configuração automática (/config) passam para o usuário do Caddy; um volume novo
# copia esse dono da imagem.
RUN addgroup -S caddy && adduser -S -G caddy -H -s /sbin/nologin caddy \
 && chown -R caddy:caddy /data /config
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /srv/cabecalhos.caddy /etc/caddy/cabecalhos.caddy
COPY --from=build /srv/frontend/dist /srv/tela
USER caddy
# Saúde do proxy (#177) pelo endereço só de dentro do container (deploy/Caddyfile, porta 8090), com o wget do
# BusyBox da imagem: responde depois que o Caddy carregou a configuração inteira, qualquer que seja o
# CONTAAI_ENDERECO.
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8090/saude"]
