#!/bin/sh
# Sobe o ContaAI completo (os dois motores, a API e a tela) na sua máquina, com o Docker. Na pasta do repositório:
#
#   sh iniciar.sh                  # sobe (e, na primeira vez, configura)
#   sh iniciar.sh --configurar-ia  # cola (ou troca) a chave do Claude
#
# Na primeira vez, cria o deploy/.env (fora do git) a partir do deploy/.env.example, com segredos novos, gerados aqui,
# e a tela em HTTP local (http://localhost:8088). Um deploy/.env que já existe é mantido: só os segredos obrigatórios
# vazios são preenchidos. Não muda nada no código: roda o mesmo `docker compose -f deploy/compose.yml` do
# deploy/LEIA-ME.md. O equivalente para Windows é o iniciar.ps1.

set -eu
cd "$(dirname "$0")"
ARQUIVO_ENV=deploy/.env

parar() {
  printf '\n%s\n' "$1" >&2
  exit 1
}

# Um segredo aleatório em base64 sem "+", "/" e "=" (o mesmo formato do secrets.token_urlsafe do .env.example).
novo_segredo() {
  head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n'
}

ler() {
  sed -n "s/^$1=//p" "$ARQUIVO_ENV" | head -n 1 | tr -d '\r'
}

# Troca o valor da variável (ou a acrescenta no fim). Os valores gravados aqui não têm "|" nem barra invertida.
gravar() {
  if grep -q "^$1=" "$ARQUIVO_ENV"; then
    awk -v nome="$1" -v valor="$2" 'index($0, nome "=") == 1 { print nome "=" valor; next } { print }' \
      "$ARQUIVO_ENV" >"$ARQUIVO_ENV.tmp"
    mv "$ARQUIVO_ENV.tmp" "$ARQUIVO_ENV"
  else
    printf '%s=%s\n' "$1" "$2" >>"$ARQUIVO_ENV"
  fi
}

pedir_chave_claude() {
  printf '\nChat com IA real (opcional). Cole a SUA chave da API do Claude (console.anthropic.com).\n'
  printf 'Cada pergunta gasta crédito dessa chave. Ela fica só no deploy/.env, que não vai para o git.\n'
  printf 'Deixe em branco e aperte Enter para usar o chat sem IA (o roteiro da demonstração, sem custo).\n'
  printf 'Chave: '
  stty -echo 2>/dev/null || true
  read -r CHAVE || CHAVE=''
  stty echo 2>/dev/null || true
  printf '\n'
  CHAVE=$(printf '%s' "$CHAVE" | tr -d '[:space:]')
}

CONFIGURAR_IA=0
[ "${1:-}" = "--configurar-ia" ] && CONFIGURAR_IA=1

# 1. O Docker.
command -v docker >/dev/null 2>&1 || parar 'O Docker não foi encontrado. Instale o Docker e rode este script de novo.'
docker info >/dev/null 2>&1 || parar 'O Docker não está respondendo. Inicie o Docker e rode este script de novo.'

# 2. O deploy/.env (só o dono lê: tem segredos).
umask 077
NOVO=0
if [ ! -f "$ARQUIVO_ENV" ]; then
  NOVO=1
  cp deploy/.env.example "$ARQUIVO_ENV"
  # HTTP só na sua máquina (deploy/LEIA-ME.md, "Se o navegador não abrir o HTTPS local").
  gravar CONTAAI_ENDERECO ':80'
  gravar CONTAAI_ORIGEM "http://localhost:$(ler CONTAAI_PORTA_HTTP)"
  echo 'Criando o deploy/.env (fica só na sua máquina, fora do git).'
else
  echo 'Usando o deploy/.env que já existe.'
fi

for nome in CONTAAI_CHAVE_TOTP CONTAAI_TOKEN_DEMO; do
  if [ -z "$(ler "$nome")" ]; then
    gravar "$nome" "$(novo_segredo)"
    [ "$NOVO" = 1 ] || echo "  $nome estava vazio: gerado agora."
  fi
done

if [ "$NOVO" = 1 ] || [ "$CONFIGURAR_IA" = 1 ]; then
  pedir_chave_claude
  if [ -n "$CHAVE" ]; then
    gravar CONTAAI_LLM_PROVEDOR claude
    gravar CONTAAI_LLM_CHAVE "$CHAVE"
  elif [ "$CONFIGURAR_IA" = 1 ]; then
    echo 'Nenhuma chave colada: a configuração da IA ficou como estava.'
  fi
fi

# 3. Subir.
printf '\nSubindo os motores, a API e a tela. Na primeira vez leva de 5 a 10 minutos (os motores são compilados).\n'
# O commit no rodapé da tela, para conferir a versão que subiu (fica vazio fora de um clone do git).
CONTAAI_COMMIT=$(git rev-parse --short HEAD 2>/dev/null || true)
export CONTAAI_COMMIT
docker compose -f deploy/compose.yml --env-file "$ARQUIVO_ENV" up -d --build --wait ||
  parar 'Não subiu. Veja a mensagem acima. Se for porta ocupada, troque CONTAAI_PORTA_HTTP e a porta de CONTAAI_ORIGEM no deploy/.env e rode de novo.'

ORIGEM=$(ler CONTAAI_ORIGEM)
printf '\nPronto: %s\n' "$ORIGEM"
if [ "$(ler CONTAAI_LLM_PROVEDOR)" = claude ]; then
  echo 'Chat: IA real (Claude). Cada pergunta gasta crédito da chave do deploy/.env.'
else
  echo 'Chat: roteiro da demonstração, sem IA. Para usar a IA: sh iniciar.sh --configurar-ia'
fi
echo "Para parar: docker compose -f deploy/compose.yml --env-file $ARQUIVO_ENV stop"
if command -v xdg-open >/dev/null 2>&1; then
  xdg-open "$ORIGEM" >/dev/null 2>&1 || true
elif command -v open >/dev/null 2>&1; then
  open "$ORIGEM" || true
fi
