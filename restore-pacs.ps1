[CmdletBinding()]
param(
    [Parameter(Mandatory = $true, Position = 0)]
    [ValidateNotNullOrEmpty()]
    [string]$BackupPath,

    [switch]$ValidateOnly
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$repoRoot = [System.IO.Path]::GetFullPath((Split-Path -Parent $MyInvocation.MyCommand.Path))
$backupsRoot = [System.IO.Path]::GetFullPath((Join-Path $repoRoot 'backups'))
$dataRoot = [System.IO.Path]::GetFullPath((Join-Path $repoRoot 'data'))
$storageRoot = [System.IO.Path]::GetFullPath((Join-Path $repoRoot 'storage'))
$healthUri = 'http://127.0.0.1:4317/api/v1/health'
Set-Location -LiteralPath $repoRoot

function Assert-UnderDirectory {
    param(
        [Parameter(Mandatory = $true)][string]$Candidate,
        [Parameter(Mandatory = $true)][string]$AllowedRoot,
        [Parameter(Mandatory = $true)][string]$Label,
        [switch]$AllowRoot
    )

    $resolvedCandidate = [System.IO.Path]::GetFullPath($Candidate)
    $resolvedRoot = [System.IO.Path]::GetFullPath($AllowedRoot).TrimEnd(
        [System.IO.Path]::DirectorySeparatorChar,
        [System.IO.Path]::AltDirectorySeparatorChar
    )
    $prefix = $resolvedRoot + [System.IO.Path]::DirectorySeparatorChar
    $isRoot = $resolvedCandidate.Equals($resolvedRoot, [System.StringComparison]::OrdinalIgnoreCase)
    if ((-not $AllowRoot -and $isRoot) -or
        (-not $isRoot -and -not $resolvedCandidate.StartsWith($prefix, [System.StringComparison]::OrdinalIgnoreCase))) {
        throw "$Label must stay beneath $resolvedRoot. Resolved value: $resolvedCandidate"
    }
    return $resolvedCandidate
}

function Assert-NoReparsePoints {
    param([Parameter(Mandatory = $true)][string]$Root, [Parameter(Mandatory = $true)][string]$Label)

    if (-not (Test-Path -LiteralPath $Root)) { return }
    $items = @((Get-Item -LiteralPath $Root -Force)) + @(Get-ChildItem -LiteralPath $Root -Recurse -Force)
    $links = $items | Where-Object { ($_.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0 }
    if ($links) {
        throw "$Label contains a symbolic link or reparse point: $($links[0].FullName)"
    }
}

function Convert-ManifestPath {
    param([Parameter(Mandatory = $true)][string]$RelativePath)

    if ([string]::IsNullOrWhiteSpace($RelativePath) -or
        [System.IO.Path]::IsPathRooted($RelativePath) -or
        $RelativePath.Contains('\') -or
        $RelativePath.Contains(':')) {
        throw "Invalid manifest path: $RelativePath"
    }
    $segments = $RelativePath.Split('/')
    if ($segments.Count -lt 2 -or ($segments | Where-Object { $_ -in @('', '.', '..') })) {
        throw "Invalid manifest path segments: $RelativePath"
    }
    $allowed = $RelativePath -in @('data/pacs.db', 'data/pacs_warehouse.db') -or
        $RelativePath.StartsWith('storage/theses/', [System.StringComparison]::Ordinal)
    if (-not $allowed) {
        throw "Backup payload is outside the PACS restore allowlist: $RelativePath"
    }
    return [System.IO.Path]::Combine([string[]]$segments)
}

function Test-LocalServerRunning {
    try {
        $null = Invoke-WebRequest -Uri $healthUri -UseBasicParsing -TimeoutSec 2
        return $true
    }
    catch {
        if ($null -ne $_.Exception.Response) { return $true }
        return $false
    }
}

function Get-Sha256Hex {
    param([Parameter(Mandatory = $true)][string]$Path)

    $stream = [System.IO.File]::OpenRead($Path)
    $algorithm = [System.Security.Cryptography.SHA256]::Create()
    try {
        return ([System.BitConverter]::ToString($algorithm.ComputeHash($stream))).Replace('-', '').ToLowerInvariant()
    }
    finally {
        $algorithm.Dispose()
        $stream.Dispose()
    }
}

if (-not (Test-Path -LiteralPath $backupsRoot -PathType Container)) {
    throw "Backups directory does not exist: $backupsRoot"
}
Assert-NoReparsePoints -Root $backupsRoot -Label 'Backups directory'
Assert-NoReparsePoints -Root $dataRoot -Label 'Current data directory'
Assert-NoReparsePoints -Root $storageRoot -Label 'Current storage directory'

$candidateBackup = if ([System.IO.Path]::IsPathRooted($BackupPath)) {
    $BackupPath
} else {
    Join-Path $repoRoot $BackupPath
}
$resolvedBackup = Assert-UnderDirectory -Candidate $candidateBackup -AllowedRoot $backupsRoot -Label 'Backup path'
if (-not (Test-Path -LiteralPath $resolvedBackup -PathType Container)) {
    throw "Backup directory was not found: $resolvedBackup"
}
Assert-NoReparsePoints -Root $resolvedBackup -Label 'Selected backup'

$manifestPath = Join-Path $resolvedBackup 'manifest.json'
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "Backup manifest is missing: $manifestPath"
}
$manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json
if ($manifest.format -ne 'pacs-backup-v1' -or [int]$manifest.schemaVersion -ne 1) {
    throw 'Unsupported backup manifest. Expected format pacs-backup-v1 and schemaVersion 1.'
}
$createdAt = [System.DateTimeOffset]::MinValue
if (-not [System.DateTimeOffset]::TryParse([string]$manifest.createdAt, [ref]$createdAt)) {
    throw 'Backup manifest createdAt must be a valid timestamp.'
}

$manifestFiles = @($manifest.files)
if ($manifestFiles.Count -lt 2) {
    throw 'Backup manifest contains too few payload files.'
}
$validatedFiles = @()
$manifestPaths = @{}
foreach ($entry in $manifestFiles) {
    $relativePath = [string]$entry.path
    if ($manifestPaths.ContainsKey($relativePath)) {
        throw "Duplicate manifest path: $relativePath"
    }
    $manifestPaths[$relativePath] = $true
    $platformRelativePath = Convert-ManifestPath -RelativePath $relativePath
    $sourcePath = Assert-UnderDirectory -Candidate (Join-Path $resolvedBackup $platformRelativePath) -AllowedRoot $resolvedBackup -Label 'Manifest payload'
    if (-not (Test-Path -LiteralPath $sourcePath -PathType Leaf)) {
        throw "Manifest payload is missing: $relativePath"
    }
    $sourceFile = Get-Item -LiteralPath $sourcePath -Force
    if (($sourceFile.Attributes -band [System.IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "Manifest payload may not be a link: $relativePath"
    }
    $expectedBytes = [long]$entry.bytes
    if ($expectedBytes -lt 0 -or $sourceFile.Length -ne $expectedBytes) {
        throw "Byte-length mismatch for $relativePath. Expected $expectedBytes, found $($sourceFile.Length)."
    }
    $expectedHash = ([string]$entry.sha256).ToLowerInvariant()
    if ($expectedHash -notmatch '^[a-f0-9]{64}$') {
        throw "Invalid SHA-256 in manifest for $relativePath."
    }
    $actualHash = Get-Sha256Hex -Path $sourcePath
    if ($actualHash -ne $expectedHash) {
        throw "SHA-256 mismatch for $relativePath."
    }
    $validatedFiles += [pscustomobject]@{
        RelativePath = $relativePath
        PlatformRelativePath = $platformRelativePath
        SourcePath = $sourcePath
        Bytes = $expectedBytes
        Sha256 = $expectedHash
    }
}

foreach ($requiredDatabase in @('data/pacs.db', 'data/pacs_warehouse.db')) {
    if (-not $manifestPaths.ContainsKey($requiredDatabase)) {
        throw "Required database is absent from the manifest: $requiredDatabase"
    }
}

$actualPayloadPaths = @(Get-ChildItem -LiteralPath $resolvedBackup -Recurse -File | ForEach-Object {
    $_.FullName.Substring($resolvedBackup.Length).TrimStart('\', '/').Replace('\', '/')
} | Where-Object { $_ -ne 'manifest.json' })
foreach ($actualPath in $actualPayloadPaths) {
    if (-not $manifestPaths.ContainsKey($actualPath)) {
        throw "Backup contains an unmanifested payload file: $actualPath"
    }
}
if ($actualPayloadPaths.Count -ne $manifestFiles.Count) {
    throw 'Backup manifest/file count mismatch.'
}

if ($ValidateOnly) {
    Write-Host 'PACS backup validation passed; no runtime files were changed.' -ForegroundColor Green
    Write-Host "Backup: $resolvedBackup"
    Write-Host "Payload files: $($manifestFiles.Count)"
    return
}

if (Test-LocalServerRunning) {
    throw "PACS is responding at $healthUri. Stop the server before restoring."
}
if ($null -eq (Get-Command node -ErrorAction SilentlyContinue) -or
    $null -eq (Get-Command npm.cmd -ErrorAction SilentlyContinue) -or
    -not (Test-Path -LiteralPath (Join-Path $repoRoot 'node_modules'))) {
    throw 'Node/npm dependencies are required for post-restore migration and integrity checks.'
}

$operationId = "{0}-{1}" -f (Get-Date -Format 'yyyyMMdd-HHmmss'), ([System.Guid]::NewGuid().ToString('N').Substring(0, 8))
$stagingRoot = Assert-UnderDirectory -Candidate (Join-Path $backupsRoot "restore-staging-$operationId") -AllowedRoot $backupsRoot -Label 'Restore staging path'
$safetyRoot = Assert-UnderDirectory -Candidate (Join-Path $backupsRoot "pre-restore-$operationId") -AllowedRoot $backupsRoot -Label 'Pre-restore safety path'
$failedRoot = Assert-UnderDirectory -Candidate (Join-Path $backupsRoot "failed-restore-$operationId") -AllowedRoot $backupsRoot -Label 'Failed restore path'

$null = New-Item -ItemType Directory -Path (Join-Path $stagingRoot 'data') -Force
$null = New-Item -ItemType Directory -Path (Join-Path $stagingRoot 'storage') -Force
$null = New-Item -ItemType Directory -Path (Join-Path $stagingRoot 'storage\theses') -Force
foreach ($entry in $validatedFiles) {
    $destination = Assert-UnderDirectory -Candidate (Join-Path $stagingRoot $entry.PlatformRelativePath) -AllowedRoot $stagingRoot -Label 'Staged payload'
    $parent = Split-Path -Parent $destination
    $null = New-Item -ItemType Directory -Path $parent -Force
    Copy-Item -LiteralPath $entry.SourcePath -Destination $destination
    $copiedHash = Get-Sha256Hex -Path $destination
    if ($copiedHash -ne $entry.Sha256) {
        throw "Staged copy checksum mismatch for $($entry.RelativePath)."
    }
}

$publicationStarted = $false
$restoreSucceeded = $false
$databaseNames = @(
    'pacs.db', 'pacs.db-wal', 'pacs.db-shm', 'pacs.db-journal',
    'pacs_warehouse.db', 'pacs_warehouse.db-wal', 'pacs_warehouse.db-shm',
    'pacs_warehouse.db-journal'
)

try {
    $null = New-Item -ItemType Directory -Path $safetyRoot
    $null = New-Item -ItemType Directory -Path (Join-Path $safetyRoot 'data')
    $null = New-Item -ItemType Directory -Path (Join-Path $safetyRoot 'storage')
    $null = New-Item -ItemType Directory -Path $dataRoot -Force
    $null = New-Item -ItemType Directory -Path $storageRoot -Force
    Copy-Item -LiteralPath $manifestPath -Destination (Join-Path $safetyRoot 'restored-manifest.json')
    @{
        sourceBackup = $resolvedBackup
        startedAt = (Get-Date).ToUniversalTime().ToString('o')
        operationId = $operationId
    } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $safetyRoot 'restore-info.json') -Encoding UTF8

    foreach ($databaseName in $databaseNames) {
        $currentDatabaseFile = Join-Path $dataRoot $databaseName
        if (Test-Path -LiteralPath $currentDatabaseFile -PathType Leaf) {
            Move-Item -LiteralPath $currentDatabaseFile -Destination (Join-Path $safetyRoot "data\$databaseName")
        }
    }
    $currentTheses = Join-Path $storageRoot 'theses'
    if (Test-Path -LiteralPath $currentTheses -PathType Container) {
        Move-Item -LiteralPath $currentTheses -Destination (Join-Path $safetyRoot 'storage\theses')
    }

    $publicationStarted = $true
    Move-Item -LiteralPath (Join-Path $stagingRoot 'data\pacs.db') -Destination (Join-Path $dataRoot 'pacs.db')
    Move-Item -LiteralPath (Join-Path $stagingRoot 'data\pacs_warehouse.db') -Destination (Join-Path $dataRoot 'pacs_warehouse.db')
    Move-Item -LiteralPath (Join-Path $stagingRoot 'storage\theses') -Destination (Join-Path $storageRoot 'theses')

    & npm.cmd run db:migrate
    if ($LASTEXITCODE -ne 0) {
        throw "Post-restore migration/integrity check failed with exit code $LASTEXITCODE."
    }
    $restoreSucceeded = $true
}
catch {
    $restoreError = $_
    $null = New-Item -ItemType Directory -Path $failedRoot -Force
    $null = New-Item -ItemType Directory -Path (Join-Path $failedRoot 'data') -Force
    $null = New-Item -ItemType Directory -Path (Join-Path $failedRoot 'storage') -Force
    if ($publicationStarted) {
        foreach ($databaseName in $databaseNames) {
            $failedDatabaseFile = Join-Path $dataRoot $databaseName
            if (Test-Path -LiteralPath $failedDatabaseFile -PathType Leaf) {
                Move-Item -LiteralPath $failedDatabaseFile -Destination (Join-Path $failedRoot "data\$databaseName")
            }
        }
        $failedTheses = Join-Path $storageRoot 'theses'
        if (Test-Path -LiteralPath $failedTheses -PathType Container) {
            Move-Item -LiteralPath $failedTheses -Destination (Join-Path $failedRoot 'storage\theses')
        }
    }
    foreach ($databaseName in $databaseNames) {
        $safetyDatabaseFile = Join-Path $safetyRoot "data\$databaseName"
        if (Test-Path -LiteralPath $safetyDatabaseFile -PathType Leaf) {
            Move-Item -LiteralPath $safetyDatabaseFile -Destination (Join-Path $dataRoot $databaseName)
        }
    }
    $safetyTheses = Join-Path $safetyRoot 'storage\theses'
    if (Test-Path -LiteralPath $safetyTheses -PathType Container) {
        Move-Item -LiteralPath $safetyTheses -Destination (Join-Path $storageRoot 'theses')
    }
    throw "Restore failed and the prior runtime state was rolled back. Failed payload: $failedRoot. $($restoreError.Exception.Message)"
}
finally {
    if (Test-Path -LiteralPath $stagingRoot) {
        $safeStaging = Assert-UnderDirectory -Candidate $stagingRoot -AllowedRoot $backupsRoot -Label 'Restore staging cleanup'
        if ($restoreSucceeded) {
            Remove-Item -LiteralPath $safeStaging -Recurse -Force
        } else {
            $null = New-Item -ItemType Directory -Path $failedRoot -Force
            Move-Item -LiteralPath $safeStaging -Destination (Join-Path $failedRoot 'staging')
        }
    }
}

Write-Host 'PACS restore completed and SQLite integrity checks passed.' -ForegroundColor Green
Write-Host "Restored from: $resolvedBackup"
Write-Host "Previous state retained at: $safetyRoot"
Write-Host 'Start PACS and manually verify representative PDFs, search, analytics, and corpus counts before deleting any safety copy.'
