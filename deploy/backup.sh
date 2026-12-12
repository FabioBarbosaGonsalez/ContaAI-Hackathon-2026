#!/usr/bin/env sh
# Backup dos bancos do ContaAI no deploy (E6a): uma cópia consistente de cada SQLite, feita com a API de backup do
# SQLite enquanto a API roda (sem parar o serviço), num .tar.gz na pasta deploy/backups do servidor.
#
#   sh deploy/backup.sh            # na raiz do repositório, no servidor
#   crontab: 0 3 * * * cd /caminho/do/repositorio && sh deploy/backup.sh >> deploy/backups/backup.log 2>&1
#
# Guarda os 7 mais recentes, contando só os backups bons: a cópia é gravada num .tmp e só vira .tar.gz se o comando
# terminar bem, o arquivo não estiver vazio e o gzip dele estiver íntegro. Uma falha (a API parada, o disco cheio)
# não deixa arquivo para trás e não apaga nenhum backup antigo (#150). Os espaços de avaliação (espacos/) ficam de fora: vencem em 2 horas e são recriados.
# O arquivo tem dados das contas (e-mail, hash da senha, o segredo do segundo fator): fica só no servidor, com
# permissão só do dono, e nunca vai para o git (deploy/backups/ está no .gitignore).

set -eu

COMPOSE="docker compose -f deploy/compose.yml --env-file deploy/.env"
PASTA="deploy/backups"
MANTER=7
QUANDO="$(date -u +%Y%m%dT%H%M%SZ)"
FINAL="$PASTA/contaai-$QUANDO.tar.gz"
TEMP="$FINAL.tmp"

umask 077
mkdir -p "$PASTA"
# Se o script parar no meio (erro, Ctrl+C), o .tmp sai junto.
trap 'rm -f "$TEMP"' EXIT
trap 'exit 1' HUP INT TERM

# Dentro do container, cada banco é copiado numa pasta temporária no próprio volume /dados (no disco, e não no /tmp,
# que é um tmpfs de 64 MB), entra no tar que sai pelo stdout e é apagado antes do próximo: no pico, o espaço extra é o
# do maior banco, e não o de todos juntos (revisão por funcionalidade, S6).
if ! $COMPOSE exec -T api python - <<'PY' > "$TEMP"
import pathlib, sqlite3, sys, tarfile, tempfile

dados = pathlib.Path("/dados")
bancos = [dados / "contaai.db", dados / "contas.db", *sorted((dados / "organizacoes").glob("*.db"))]
with (
    tempfile.TemporaryDirectory(dir=dados, prefix=".backup-") as pasta,
    tarfile.open(fileobj=sys.stdout.buffer, mode="w|gz") as tar,
):
    for banco in bancos:
        if not banco.exists():
            continue
        copia = pathlib.Path(pasta) / banco.name
        origem = sqlite3.connect(f"file:{banco}?mode=ro", uri=True)
        destino = sqlite3.connect(copia)
        with destino:
            origem.backup(destino)
        origem.close()
        destino.close()
        tar.add(copia, arcname=str(banco.relative_to(dados)))
        copia.unlink()
PY
then
    echo "backup FALHOU: o comando na API terminou com erro; nenhum backup antigo foi apagado" >&2
    exit 1
fi
if [ ! -s "$TEMP" ] || ! gzip -t "$TEMP" 2>/dev/null; then
    echo "backup FALHOU: o arquivo saiu vazio ou corrompido; nenhum backup antigo foi apagado" >&2
    exit 1
fi
mv "$TEMP" "$FINAL"
echo "backup gravado: $FINAL"

# A rotação só roda aqui, depois de um backup bom. Os arquivos vazios que as versões antigas deste script deixavam
# depois de uma falha saem antes da contagem, para não tomarem o lugar de um backup bom.
find "$PASTA" -maxdepth 1 -name 'contaai-*.tar.gz' -size 0 -exec rm -f {} +
# shellcheck disable=SC2012
ls -1t "$PASTA"/contaai-*.tar.gz | tail -n +$((MANTER + 1)) | xargs -r rm -f
