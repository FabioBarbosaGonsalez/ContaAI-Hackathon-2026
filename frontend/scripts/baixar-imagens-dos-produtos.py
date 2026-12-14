# /// script
# requires-python = ">=3.12"
# dependencies = ["pillow==13.0.0"]
# ///
"""Baixa, uma vez, as imagens 3D dos produtos (#133) e as guarda em frontend/public/produtos/.

Escreve também src/telas/produtos.css, uma classe por imagem (.produto-foto--cerveja): a tela desenha a imagem como
fundo do quadro, sem <img> e sem endereço montado de um valor (docs/seguranca.md, regras da interface, item 2).

As imagens são do Microsoft Fluent Emoji 3D (licença MIT), na versão fixada em imagens-dos-produtos.json. O site
serve as cópias daqui: a tela nunca chama serviço externo (a CSP continua img-src 'self').

Rodar só quando a lista mudar, da pasta frontend:

    uv run scripts/baixar-imagens-dos-produtos.py

O uv instala o Pillow só para este script (as dependências estão no cabeçalho acima); ele não entra no projeto.
Cada PNG de 256 px vira um WebP de 144 px: o dobro dos 72 px da maior caixa da tela, para telas de alta densidade.
"""

import io
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image

PASTA = Path(__file__).resolve().parent
DESTINO = PASTA.parent / "public" / "produtos"
CSS = PASTA.parent / "src" / "telas" / "produtos.css"
LADO = 144
QUALIDADE = 82


def baixar(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=30) as resposta:  # noqa: S310 (URL fixa do GitHub, https)
        return resposta.read()


def baixar_png(base: str, nome: str) -> bytes:
    """O PNG 3D de um emoji. Os que têm tom de pele (o esmalte, por exemplo) guardam o padrão em Default/3D."""
    pasta = f"{base}/assets/{urllib.parse.quote(nome)}"
    arquivo = nome.lower().replace(" ", "_")
    try:
        return baixar(f"{pasta}/3D/{urllib.parse.quote(arquivo)}_3d.png")
    except urllib.error.HTTPError as erro:
        if erro.code != 404:
            raise
        return baixar(f"{pasta}/Default/3D/{urllib.parse.quote(arquivo)}_3d_default.png")


def main() -> int:
    lista = json.loads((PASTA / "imagens-dos-produtos.json").read_text(encoding="utf-8"))
    base = f"https://raw.githubusercontent.com/microsoft/fluentui-emoji/{lista['versao']}"
    DESTINO.mkdir(parents=True, exist_ok=True)

    (DESTINO / "LICENCA-fluentui-emoji.txt").write_bytes(baixar(f"{base}/LICENSE"))

    for arquivo, nome in sorted(lista["imagens"].items()):
        imagem = Image.open(io.BytesIO(baixar_png(base, nome))).convert("RGBA")
        imagem = imagem.resize((LADO, LADO), Image.Resampling.LANCZOS)
        imagem.save(DESTINO / f"{arquivo}.webp", "WEBP", quality=QUALIDADE, method=6)
        print(f"{arquivo}.webp  <-  {nome}")

    regras = [
        "/* Gerado por scripts/baixar-imagens-dos-produtos.py a partir de scripts/imagens-dos-produtos.json; não editar.\n"
        "   As imagens 3D dos produtos (#133), do Microsoft Fluent Emoji 3D (MIT), servidas por este site. */\n"
    ]
    for arquivo in sorted(lista["imagens"]):
        regras.append(f".produto-foto--{arquivo} {{\n  background-image: url('/produtos/{arquivo}.webp');\n}}\n")
    CSS.write_text("\n".join(regras), encoding="utf-8", newline="\n")

    sobra = {p.stem for p in DESTINO.glob("*.webp")} - set(lista["imagens"])
    for arquivo in sorted(sobra):
        (DESTINO / f"{arquivo}.webp").unlink()
        print(f"removida: {arquivo}.webp (fora da lista)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
