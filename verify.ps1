[CmdletBinding()]
param()

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
Set-Location -LiteralPath $repoRoot

function Invoke-NpmStep {
    param(
        [Parameter(Mandatory = $true)][string]$Label,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    Write-Host "`n==> $Label" -ForegroundColor Cyan
    & npm.cmd @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Label failed with exit code $LASTEXITCODE."
    }
}

function Assert-SafeTemporaryPath {
    param([Parameter(Mandatory = $true)][string]$Path)

    $resolved = [System.IO.Path]::GetFullPath($Path)
    $tempBase = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
    if (-not $resolved.StartsWith($tempBase, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing temporary cleanup outside ${tempBase}: $resolved"
    }
    if (-not ([System.IO.Path]::GetFileName($resolved)).StartsWith('pacs-verify-', [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing temporary cleanup without pacs-verify prefix: $resolved"
    }
    return $resolved
}

function Get-FreeLoopbackPort {
    $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    try {
        $listener.Start()
        return ([System.Net.IPEndPoint]$listener.LocalEndpoint).Port
    }
    finally {
        $listener.Stop()
    }
}

Write-Host 'PACS full verification' -ForegroundColor Green
Write-Host "Repository: $repoRoot"

$nodeCommand = Get-Command node -ErrorAction SilentlyContinue
if ($null -eq $nodeCommand) {
    throw 'Node.js was not found. Install Node >=24.15 <25 and reopen PowerShell.'
}
if ($null -eq (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
    throw 'npm.cmd was not found beside Node.js.'
}

$nodeText = (& node --version).Trim().TrimStart('v')
$nodeVersion = [System.Version]::Parse($nodeText)
if ($nodeVersion.Major -ne 24 -or $nodeVersion -lt [System.Version]'24.15.0') {
    throw "Unsupported Node.js $nodeText. PACS requires >=24.15 <25."
}
Write-Host "Node.js: $nodeText"

if (-not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules'))) {
    throw 'Dependencies are missing. Run npm ci while Internet access is available.'
}

Write-Host "`n==> Offline/source safeguards" -ForegroundColor Cyan
$sourceRoot = Join-Path $repoRoot 'src'
if (-not (Test-Path -LiteralPath $sourceRoot)) {
    throw 'src/ is missing.'
}

$sourceFiles = Get-ChildItem -LiteralPath $sourceRoot -Recurse -File | Where-Object {
    $_.Extension -in @('.ts', '.tsx', '.js', '.jsx', '.css', '.html')
}
$externalReferences = $sourceFiles | Select-String -Pattern 'https?://(?!(?:127(?:\.0\.0\.1)?|localhost|\$\{config\.host\})(?=[:/]))' -AllMatches
if ($externalReferences) {
    $details = ($externalReferences | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }) -join [Environment]::NewLine
    throw "Production source contains external HTTP references:`n$details"
}

$wildcardBind = $sourceFiles | Select-String -Pattern '(?:listen|PACS_HOST)[^\r\n]{0,80}(?:0\.0\.0\.0|::)' -AllMatches
if ($wildcardBind) {
    $details = ($wildcardBind | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" }) -join [Environment]::NewLine
    throw "Production source contains a possible non-loopback bind:`n$details"
}

Invoke-NpmStep -Label 'ESLint' -Arguments @('run', 'lint')
Invoke-NpmStep -Label 'TypeScript project references' -Arguments @('run', 'typecheck')
Invoke-NpmStep -Label 'Unit and integration tests' -Arguments @('test')
Invoke-NpmStep -Label 'Production build' -Arguments @('run', 'build')

Write-Host "`n==> Production localhost smoke" -ForegroundColor Cyan
$serverEntry = Join-Path $repoRoot 'dist\server\server\index.js'
if (-not (Test-Path -LiteralPath $serverEntry -PathType Leaf)) {
    throw "Built server entry is missing: $serverEntry"
}

$tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("pacs-verify-{0}-{1}" -f $PID, [System.Guid]::NewGuid().ToString('N'))
$tempRoot = Assert-SafeTemporaryPath -Path $tempRoot
$null = New-Item -ItemType Directory -Path $tempRoot
$tempData = New-Item -ItemType Directory -Path (Join-Path $tempRoot 'data')
$tempStorage = New-Item -ItemType Directory -Path (Join-Path $tempRoot 'storage')
$tempBackups = New-Item -ItemType Directory -Path (Join-Path $tempRoot 'backups')
$stdoutPath = Join-Path $tempRoot 'server.stdout.log'
$stderrPath = Join-Path $tempRoot 'server.stderr.log'
$smokePort = Get-FreeLoopbackPort
$environmentNames = @('PACS_HOST', 'PACS_PORT', 'PACS_DATA_DIR', 'PACS_STORAGE_DIR', 'PACS_BACKUP_DIR', 'NODE_ENV')
$previousEnvironment = @{}
$server = $null

try {
    foreach ($name in $environmentNames) {
        $previousEnvironment[$name] = [System.Environment]::GetEnvironmentVariable($name, 'Process')
    }
    [System.Environment]::SetEnvironmentVariable('PACS_HOST', '127.0.0.1', 'Process')
    [System.Environment]::SetEnvironmentVariable('PACS_PORT', [string]$smokePort, 'Process')
    [System.Environment]::SetEnvironmentVariable('PACS_DATA_DIR', $tempData.FullName, 'Process')
    [System.Environment]::SetEnvironmentVariable('PACS_STORAGE_DIR', $tempStorage.FullName, 'Process')
    [System.Environment]::SetEnvironmentVariable('PACS_BACKUP_DIR', $tempBackups.FullName, 'Process')
    [System.Environment]::SetEnvironmentVariable('NODE_ENV', 'production', 'Process')

    $server = Start-Process -FilePath $nodeCommand.Source -ArgumentList @($serverEntry) -WorkingDirectory $repoRoot -PassThru -WindowStyle Hidden -RedirectStandardOutput $stdoutPath -RedirectStandardError $stderrPath
    $healthUri = "http://127.0.0.1:$smokePort/api/v1/health"
    $clientRoutes = @(
        '/',
        '/repository',
        '/import',
        '/theses/direct-refresh-probe',
        '/related',
        '/analytics',
        '/evaluation',
        '/pql',
        '/settings',
        '/route-that-does-not-exist'
    )
    $deadline = [System.DateTime]::UtcNow.AddSeconds(20)
    $health = $null

    while ([System.DateTime]::UtcNow -lt $deadline) {
        $server.Refresh()
        if ($server.HasExited) {
            break
        }
        try {
            $health = Invoke-WebRequest -Uri $healthUri -UseBasicParsing -TimeoutSec 2
            if ($health.StatusCode -eq 200) {
                break
            }
        }
        catch {
            Start-Sleep -Milliseconds 250
        }
    }

    if ($null -eq $health -or $health.StatusCode -ne 200) {
        $stdout = if (Test-Path -LiteralPath $stdoutPath) { Get-Content -Raw -LiteralPath $stdoutPath } else { '' }
        $stderr = if (Test-Path -LiteralPath $stderrPath) { Get-Content -Raw -LiteralPath $stderrPath } else { '' }
        throw "Health smoke failed at $healthUri.`nstdout:`n$stdout`nstderr:`n$stderr"
    }

    $healthJson = $health.Content | ConvertFrom-Json
    if ($null -eq $healthJson.data -or $healthJson.data.status -ne 'ok') {
        throw "Health endpoint returned an unexpected status: $($health.Content)"
    }

    foreach ($clientRoute in $clientRoutes) {
        $clientUri = "http://127.0.0.1:$smokePort$clientRoute"
        $clientResponse = Invoke-WebRequest -Uri $clientUri -UseBasicParsing -TimeoutSec 5
        if ($clientResponse.StatusCode -ne 200 -or $clientResponse.Content -notmatch '<div[^>]+id=["'']root["'']') {
            throw "Production direct-route smoke failed for $clientRoute."
        }
    }
    Write-Host "Health and $($clientRoutes.Count) production direct routes passed on loopback port $smokePort."
}
finally {
    if ($null -ne $server) {
        $server.Refresh()
        if (-not $server.HasExited) {
            Stop-Process -Id $server.Id -Force
            $null = $server.WaitForExit(5000)
        }
        $server.Dispose()
    }
    foreach ($name in $environmentNames) {
        [System.Environment]::SetEnvironmentVariable($name, $previousEnvironment[$name], 'Process')
    }
    if (Test-Path -LiteralPath $tempRoot) {
        $safeTempRoot = Assert-SafeTemporaryPath -Path $tempRoot
        Remove-Item -LiteralPath $safeTempRoot -Recurse -Force
    }
}

Write-Host "`nPACS verification passed." -ForegroundColor Green
Write-Host 'Not established by this command: manual browser/offline QA, restore drill, real-corpus evaluation, 4 GB Pentium performance, or GitHub publication.'
