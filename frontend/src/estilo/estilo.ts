// Fontes e estilos globais, carregados uma vez no main.tsx.
//
// As fontes Geist, Geist Mono e Newsreader (todas sob a SIL Open Font License 1.1) vêm dos pacotes
// @fontsource-variable e entram no build junto do app: nenhuma requisição ao Google Fonts ou a CDN (LGPD;
// docs/seguranca.md, regras da interface, item 6). Cada @font-face tem unicode-range, então o navegador só baixa os
// arquivos dos caracteres em uso, os do alfabeto latino. A Newsreader vem com o eixo de tamanho óptico (opsz), para os
// títulos grandes e os pequenos terem o desenho certo (ADR 0021).
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import '@fontsource-variable/newsreader/opsz.css';
import './tokens.css';
import './base.css';
