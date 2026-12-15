#!/usr/bin/env sh
# Restauração de um backup do deploy/backup.sh (#178). Passo a passo e o ensaio em deploy/LEIA-ME.md, "Backup e
# restauração".
#
#   sh deploy/restaurar.sh deploy/backups/contaai-<data>.tar.gz     # na raiz do repositório, no servidor
#
# 1. Confere o arquivo (gzip íntegro) antes de parar qualquer coisa.
# 2. Para a API, para ninguém gravar durante a troca.
# 3. Num container da própria imagem da API (o mesmo usuário dono do volume, sem root e sem outra imagem), extrai o
#    backup numa pasta de preparo dentro do volume /dados, aceitando só os nomes de banco que o backup grava, roda
#    o PRAGMA integrity_check em cada um e confere que a CONTAAI_CHAVE_TOTP decifra o segundo fator do backup.
#    Qualquer problema para aqui, sem tocar no estado atual.
# 4. Põe o estado atual de lado, em /dados/.antes-da-restauracao-<data>/ (nada é apagado), e põe o backup no lugar;
#    se uma renomeação falhar, desfaz as anteriores.
#    Os espaços de avaliação (espacos/) ficam: vencem em 2 horas e não estão no backup.
# 5. Sobe a pilha de novo e espera a API ficar saudável.
#
# Numa recusa (ou numa troca que falhou e foi desfeita), a API volta com os dados de antes. Se o container morrer no
# meio da troca, a API fica parada para conferir à mão. Rodar uma restauração de cada vez. O arquivo do backup é lido
# pelo shell de quem roda o script (o .tar.gz tem permissão só do dono) e entra no container pela entrada padrão.
#
# A chave CONTAAI_CHAVE_TOTP do deploy/.env tem que ser a mesma do servidor em que o backup foi feito: o segredo do
# segundo fator está cifrado no contas.db, e com outra chave a API não sobe (backend/app/contas/cifra.py). Por isso o
# passo 3 a confere antes da troca.

set -eu

COMPOSE="docker compose -f deploy/compose.yml --env-file deploy/.env"
ARQUIVO="${1:-}"

if [ -z "$ARQUIVO" ] || [ ! -f "$ARQUIVO" ]; then
    echo "uso: sh deploy/restaurar.sh deploy/backups/contaai-<data>.tar.gz" >&2
    exit 2
fi
if [ ! -s "$ARQUIVO" ] || ! gzip -t "$ARQUIVO" 2>/dev/null; then
    echo "restauração RECUSADA: $ARQUIVO está vazio ou corrompido; nada foi parado nem trocado" >&2
    exit 1
fi

# O programa vai como argumento (python -c) porque a entrada padrão leva o backup.
PROGRAMA=$(cat <<'PY'
import datetime
import os
import pathlib
import re
import shutil
import sqlite3
import sys
import tarfile
import tempfile

from pydantic import SecretStr

from app.contas.cifra import ChaveDoSegundoFatorAusente, ChaveDoSegundoFatorErrada, Cifra, cifrado

RECUSA = 3  # o código de saída de "nada foi trocado": o shell só sobe a API de novo com ele


def recusar(motivo):
    print(f"restauração RECUSADA: {motivo}", file=sys.stderr)
    sys.exit(RECUSA)


def ids_das_contas(caminho, so_ativas=False):
    consulta = "SELECT id FROM usuarios WHERE situacao = 'ativa'" if so_ativas else "SELECT id FROM usuarios"
    conexao = sqlite3.connect(f"file:{caminho}?mode=ro", uri=True)
    try:
        return {linha[0] for linha in conexao.execute(consulta)}
    finally:
        conexao.close()


dados = pathlib.Path("/dados")
# Os nomes que o deploy/backup.sh grava. Qualquer outra coisa no arquivo (outra pasta, um link, um ../) recusa tudo.
nome_valido = re.compile(r"(contaai\.db|contas\.db|organizacoes/[0-9a-f]{32}\.db)")
quando = datetime.datetime.now(datetime.UTC).strftime("%Y%m%dT%H%M%SZ")
# Restos de uma restauração morta à força (o finally não rodou): cópias inteiras dos bancos, com dados pessoais. A API
# está parada e as restaurações rodam uma de cada vez, então nenhum é de outra em andamento.
for resto in dados.glob(".restauracao-*"):
    shutil.rmtree(resto, ignore_errors=True)
preparo = pathlib.Path(tempfile.mkdtemp(dir=dados, prefix=".restauracao-"))
apagar_preparo = True
try:
    # Antes da troca, qualquer erro inesperado também é recusa: o estado atual ainda não foi tocado.
    try:
        try:
            with tarfile.open(fileobj=sys.stdin.buffer, mode="r|gz") as tar:
                for membro in tar:
                    if membro.isdir() and membro.name == "organizacoes":
                        continue
                    if not (membro.isfile() and nome_valido.fullmatch(membro.name)):
                        recusar(f"o arquivo tem um item fora do esperado: {membro.name!r}")
                    tar.extract(membro, preparo, filter="data")
        except (tarfile.TarError, EOFError, OSError) as erro:
            recusar(f"o arquivo não pôde ser lido até o fim ({erro})")
        bancos = sorted(p.relative_to(preparo) for p in preparo.rglob("*.db"))
        # Sem o contas.db, a API criaria um vazio na subida e apagaria todos os bancos de organização como órfãos
        # (limpar_bancos_orfaos, em backend/app/api/dependencias.py).
        if pathlib.Path("contas.db") not in bancos:
            recusar("o arquivo não tem o contas.db")
        for banco in bancos:
            conexao = sqlite3.connect(f"file:{preparo / banco}?mode=ro", uri=True)
            try:
                resultado = conexao.execute("PRAGMA integrity_check").fetchone()[0]
            except sqlite3.DatabaseError as erro:
                resultado = str(erro)
            finally:
                conexao.close()
            if resultado != "ok":
                recusar(f"{banco} não passou no integrity_check ({resultado})")

        # A chave do deploy/.env decifra os segredos do segundo fator do backup? É a conferência que a API faz na subida
        # (Contas._preparar_segredos), feita aqui só lendo e antes da troca: com a chave errada, a API não subiria.
        chave = os.environ.get("CONTAAI_CHAVE_TOTP") or None
        try:
            cifra = Cifra(SecretStr(chave) if chave else None)
        except ValueError as erro:
            recusar(f"a CONTAAI_CHAVE_TOTP do deploy/.env não serve ({erro})")
        conexao = sqlite3.connect(f"file:{preparo / 'contas.db'}?mode=ro", uri=True)
        try:
            for usuario_id, segredo in conexao.execute("SELECT usuario_id, segredo FROM segundo_fator"):
                if cifrado(segredo):
                    cifra.decifrar(segredo, usuario_id)
            no_backup = ids_das_contas(preparo / "contas.db", so_ativas=True)
        except (ChaveDoSegundoFatorAusente, ChaveDoSegundoFatorErrada):
            recusar(
                "a CONTAAI_CHAVE_TOTP do deploy/.env não decifra o segundo fator deste backup; use a chave do servidor "
                "em que ele foi feito"
            )
        except (sqlite3.DatabaseError, ValueError) as erro:
            recusar(f"o contas.db do backup não tem as contas no formato esperado ({erro})")
        finally:
            conexao.close()

        # Contas do backup que não existem mais agora: foram excluídas depois dele (inclusive a pedido da pessoa, LGPD) e
        # voltam com a restauração (as pendentes que só venceram não contam). Só o número sai na tela, sem e-mail; o que fazer está no deploy/LEIA-ME.md. Se o banco
        # atual não abre (talvez o motivo de restaurar), não dá para contar, e a restauração segue.
        voltam = 0
        if (dados / "contas.db").exists():
            try:
                voltam = len(no_backup - ids_das_contas(dados / "contas.db"))
            except sqlite3.DatabaseError:
                voltam = None
        # A conferência em modo de leitura pode ter criado o -wal e o -shm dos bancos do backup: eles não vão para
        # o lugar (vazios, mas o WAL não fica ao lado do banco restaurado).
        for sobra in [*preparo.rglob("*.db-wal"), *preparo.rglob("*.db-shm")]:
            sobra.unlink()
    except Exception as erro:
        recusar(f"erro inesperado antes da troca ({erro!r})")

    # A troca, só com renomeações no mesmo volume. O estado atual (com o WAL e o diário de cada banco, que não podem
    # ficar ao lado do banco restaurado) vai para a pasta de antes, e o backup toma o lugar. A ordem protege contra
    # uma parada no meio: nunca ficam bancos de organização no lugar sem o contas.db deles, que a API apagaria como
    # órfãos. Por isso o contas.db atual sai por último, e o do backup entra primeiro.
    antes = dados / f".antes-da-restauracao-{quando}"
    sair = [p for p in [dados / "organizacoes"] if p.exists()]
    for prefixo in ("contaai", "contas"):
        sair += sorted(p for p in dados.iterdir() if re.fullmatch(prefixo + r"\.db(-wal|-shm|-journal)?", p.name))
    entrar = [preparo / nome for nome in ("contas.db", "contaai.db", "organizacoes") if (preparo / nome).exists()]
    feitas = []
    criou_antes = False
    try:
        if sair:  # numa máquina nova, o volume ainda não tem nada para pôr de lado
            antes.mkdir(mode=0o700)
            criou_antes = True
        for item in sair:
            item.rename(antes / item.name)
            feitas.append((item, antes / item.name))
        for item in entrar:
            item.rename(dados / item.name)
            feitas.append((item, dados / item.name))
    except OSError as erro:
        # Desfaz na ordem inversa. Se desfazer também falhar, nada é apagado e nada sobe: o estado fica para ser
        # conferido à mão, com o backup ainda na pasta de preparo.
        try:
            for origem, destino in reversed(feitas):
                destino.rename(origem)
            if criou_antes:
                antes.rmdir()
        except OSError:
            apagar_preparo = False
            print(
                f"restauração PAROU NO MEIO DA TROCA ({erro}) e não foi desfeita: o estado anterior está em {antes} "
                f"e o backup em {preparo}. Confira à mão antes de subir a API.",
                file=sys.stderr,
            )
            sys.exit(4)
        recusar(f"a troca falhou ({erro}) e foi desfeita")

    organizacoes = len([b for b in bancos if b.parts[0] == "organizacoes"])
    print(f"restaurados {len(bancos)} banco(s), {organizacoes} de organização")
    if sair:
        print(f"o estado anterior está em {antes}: confira a pasta e apague-a depois")
    if voltam is None:
        print("ATENÇÃO: o contas.db anterior não abriu, e não deu para contar as contas excluídas depois do backup")
    elif voltam:
        print(
            f"ATENÇÃO: {voltam} conta(s) do backup tinham sido excluídas depois dele e voltaram "
            '(deploy/LEIA-ME.md, "O que a restauração desfaz")'
        )
finally:
    if apagar_preparo:
        shutil.rmtree(preparo, ignore_errors=True)
PY
)

# Interrompido daqui em diante (Ctrl+C, a sessão SSH caiu), a API pode ter ficado parada: o aviso diz o que conferir.
trap 'echo "restauração INTERROMPIDA: a API pode estar parada; confira $COMPOSE ps e deploy/LEIA-ME.md" >&2; exit 130' \
    HUP INT TERM
echo "parando a API..."
$COMPOSE stop api
# O código 3 é "nada foi trocado" (uma recusa, ou uma troca que falhou e foi desfeita): a API volta com os dados de
# antes. Qualquer outro erro (o container morto no meio, a troca que não pôde ser desfeita) deixa a API parada, porque
# o volume pode estar pela metade: subir nesse estado pode apagar bancos de organização como órfãos.
SAIDA=0
$COMPOSE run --rm --no-deps -T api python -c "$PROGRAMA" < "$ARQUIVO" || SAIDA=$?
if [ "$SAIDA" -eq 3 ]; then
    echo "nada foi trocado: os dados de antes ficaram como estavam; subindo a API de novo" >&2
    $COMPOSE up -d --no-build --wait --wait-timeout 300 || true
    exit 1
fi
if [ "$SAIDA" -ne 0 ]; then
    echo "restauração INTERROMPIDA (saída $SAIDA): a API ficou parada. Confira o volume à mão (as pastas" >&2
    echo ".antes-da-restauracao-* e .restauracao-* em /dados) antes de subir; veja deploy/LEIA-ME.md" >&2
    exit 1
fi

echo "subindo a pilha e esperando a API ficar saudável..."
if ! $COMPOSE up -d --no-build --wait --wait-timeout 300; then
    echo "a pilha não ficou saudável depois da restauração. Veja: $COMPOSE logs api" >&2
    echo "(o estado anterior está na pasta .antes-da-restauracao-* do volume, para voltar à mão se preciso)" >&2
    exit 1
fi
echo "restauração concluída: $ARQUIVO"
