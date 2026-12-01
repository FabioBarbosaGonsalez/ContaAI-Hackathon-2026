# Sobe o ContaAI completo (os dois motores, a API e a tela) na sua máquina, com o Docker. Na pasta do repositório:
#
#   powershell -ExecutionPolicy Bypass -File .\iniciar.ps1                 # sobe (e, na primeira vez, configura)
#   powershell -ExecutionPolicy Bypass -File .\iniciar.ps1 -ConfigurarIA   # cola (ou troca) a chave do Claude
#
# Na primeira vez, cria o deploy/.env (fora do git) a partir do deploy/.env.example, com segredos novos, gerados aqui,
# e a tela em HTTP local (http://localhost:8088). Um deploy/.env que já existe é mantido: só os segredos obrigatórios
# vazios são preenchidos. Não muda nada no código: roda o mesmo `docker compose -f deploy/compose.yml` do
# deploy/LEIA-ME.md. O equivalente para Linux e macOS é o iniciar.sh.

param([switch]$ConfigurarIA)

Set-Location -LiteralPath $PSScriptRoot
$arquivoEnv = Join-Path $PSScriptRoot 'deploy\.env'
$exemploEnv = Join-Path $PSScriptRoot 'deploy\.env.example'

function Parar([string]$mensagem) {
    Write-Host ''
    Write-Host $mensagem -ForegroundColor Red
    exit 1
}

# Um segredo aleatório em base64 sem "+", "/" e "=" (o mesmo formato do secrets.token_urlsafe do .env.example).
function Novo-Segredo([int]$bytes) {
    $b = New-Object byte[] $bytes
    $gerador = [Security.Cryptography.RandomNumberGenerator]::Create()
    $gerador.GetBytes($b)
    $gerador.Dispose()
    return [Convert]::ToBase64String($b).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Ler-Variavel([string[]]$linhas, [string]$nome) {
    foreach ($linha in $linhas) {
        if ($linha -match "^$nome=(.*)$") { return $Matches[1].Trim() }
    }
    return ''
}

function Gravar-Variavel([System.Collections.Generic.List[string]]$linhas, [string]$nome, [string]$valor) {
    for ($i = 0; $i -lt $linhas.Count; $i++) {
        if ($linhas[$i] -match "^$nome=") { $linhas[$i] = "$nome=$valor"; return }
    }
    $linhas.Add("$nome=$valor")
}

function Pedir-ChaveClaude {
    Write-Host ''
    Write-Host 'Chat com IA real (opcional). Cole a SUA chave da API do Claude (console.anthropic.com).' -ForegroundColor Cyan
    Write-Host 'Cada pergunta gasta crédito dessa chave. Ela fica só no deploy/.env, que não vai para o git.'
    Write-Host 'Deixe em branco e aperte Enter para usar o chat sem IA (o roteiro da demonstração, sem custo).'
    # Com a entrada redirecionada (um pipe, numa automação), a chave vem da primeira linha dela.
    if ([Console]::IsInputRedirected) {
        $linha = [Console]::In.ReadLine()
        if ($null -eq $linha) { return '' }
        return $linha.Trim()
    }
    $segura = Read-Host -Prompt 'Chave' -AsSecureString
    $ponteiro = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($segura)
    try { return ([Runtime.InteropServices.Marshal]::PtrToStringBSTR($ponteiro)).Trim() }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ponteiro) }
}

# 1. O Docker.
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Parar 'O Docker não foi encontrado. Instale o Docker Desktop (docker.com) e rode este script de novo.'
}
docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Parar 'O Docker não está respondendo. Abra o Docker Desktop, espere ele terminar de iniciar e rode de novo.'
}

# 2. O deploy/.env.
$novo = -not (Test-Path -LiteralPath $arquivoEnv)
if ($novo) {
    $linhas = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $exemploEnv -Encoding UTF8)
    # HTTP só na sua máquina (deploy/LEIA-ME.md, "Se o navegador não abrir o HTTPS local").
    Gravar-Variavel $linhas 'CONTAAI_ENDERECO' ':80'
    $porta = Ler-Variavel $linhas 'CONTAAI_PORTA_HTTP'
    Gravar-Variavel $linhas 'CONTAAI_ORIGEM' "http://localhost:$porta"
    Write-Host 'Criando o deploy/.env (fica só na sua máquina, fora do git).'
} else {
    $linhas = [System.Collections.Generic.List[string]](Get-Content -LiteralPath $arquivoEnv -Encoding UTF8)
    Write-Host 'Usando o deploy/.env que já existe.'
}

$mudou = $novo
foreach ($nome in 'CONTAAI_CHAVE_TOTP', 'CONTAAI_TOKEN_DEMO') {
    if (-not (Ler-Variavel $linhas $nome)) {
        Gravar-Variavel $linhas $nome (Novo-Segredo 32)
        if (-not $novo) { Write-Host "  $nome estava vazio: gerado agora." }
        $mudou = $true
    }
}

if ($novo -or $ConfigurarIA) {
    $chave = Pedir-ChaveClaude
    if ($chave) {
        Gravar-Variavel $linhas 'CONTAAI_LLM_PROVEDOR' 'claude'
        Gravar-Variavel $linhas 'CONTAAI_LLM_CHAVE' $chave
        $mudou = $true
    } elseif ($ConfigurarIA) {
        Write-Host 'Nenhuma chave colada: a configuração da IA ficou como estava.'
    }
}

if ($mudou) {
    # UTF-8 sem BOM e com LF, como os outros arquivos do repositório.
    [IO.File]::WriteAllText($arquivoEnv, (($linhas -join "`n") + "`n"), (New-Object Text.UTF8Encoding $false))
}

# 3. Subir.
Write-Host ''
Write-Host 'Subindo os motores, a API e a tela. Na primeira vez leva de 5 a 10 minutos (os motores são compilados).'
# O commit no rodapé da tela, para conferir a versão que subiu (fica vazio fora de um clone do git).
$env:CONTAAI_COMMIT = ''
try { $env:CONTAAI_COMMIT = (git rev-parse --short HEAD 2>$null) } catch {}
docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build --wait
if ($LASTEXITCODE -ne 0) {
    Parar ('Não subiu. Veja a mensagem acima. Se for porta ocupada, troque CONTAAI_PORTA_HTTP e a porta de ' +
        'CONTAAI_ORIGEM no deploy/.env e rode de novo.')
}

$origem = Ler-Variavel $linhas 'CONTAAI_ORIGEM'
$provedor = Ler-Variavel $linhas 'CONTAAI_LLM_PROVEDOR'
Write-Host ''
Write-Host "Pronto: $origem" -ForegroundColor Green
if ($provedor -eq 'claude') {
    Write-Host 'Chat: IA real (Claude). Cada pergunta gasta crédito da chave do deploy/.env.'
} else {
    Write-Host 'Chat: roteiro da demonstração, sem IA. Para usar a IA: .\iniciar.ps1 -ConfigurarIA'
}
Write-Host 'Para parar: docker compose -f deploy/compose.yml --env-file deploy/.env stop'
Start-Process $origem
