#!/usr/bin/env sh
# Backup dos bancos do ContaAI no deploy (E6a): uma cópia consistente de cada SQLite, feita com a API de backup do
# SQLite enquanto a API roda (sem parar o serviço), num .tar.gz na pasta deploy/backups do servidor.
#
#   sh deploy/backup.sh            # na raiz do repositório, no servidor
#   crontab: 0 3 * * * cd /caminho/do/repositorio && sh deploy/backup.sh >> deploy/backups/backup.log 2>&1
#
# Guarda os 7 mais recentes. Os espaços de avaliação (espacos/) ficam de fora: vencem em 2 horas e são recriados.
# O arquivo tem dados das contas (e-mail, hash da senha, o segredo do segundo fator): fica só no servidor, com
# permissão só do dono, e nunca vai para o git (deploy/backups/ está no .gitignore).

set -eu

COMPOSE="docker compose -f deploy/compose.yml --env-file deploy/.env"
PASTA="deploy/backups"
MANTER=7
QUANDO="$(date -u +%Y%m%dT%H%M%SZ)"

umask 077
mkdir -p "$PASTA"

# Dentro do container, cada banco é copiado numa pasta temporária no próprio volume /dados (no disco, e não no /tmp,
# que é um tmpfs de 64 MB), entra no tar que sai pelo stdout e é apagado antes do próximo: no pico, o espaço extra é o
# do maior banco, e não o de todos juntos (revisão por funcionalidade, S6).
$COMPOSE exec -T api python - <<'PY' > "$PASTA/contaai-$QUANDO.tar.gz"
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

echo "backup gravado: $PASTA/contaai-$QUANDO.tar.gz"
# shellcheck disable=SC2012
ls -1t "$PASTA"/contaai-*.tar.gz | tail -n +$((MANTER + 1)) | xargs -r rm -f
