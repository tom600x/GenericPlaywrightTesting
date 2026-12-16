[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$SourceDirectory,
    [Parameter(Mandatory = $true)][string]$SourceVersion,
    [Parameter(Mandatory = $true)][string]$CacheDirectory
)

$ErrorActionPreference = 'Stop'
if ($SourceVersion -notmatch '^(?:[0-9a-fA-F]{40}|[0-9a-fA-F]{64})$') {
    throw 'The pipeline source version must be a full Git commit ID.'
}
$source = (Resolve-Path -LiteralPath $SourceDirectory).Path
$cache = [System.IO.Path]::GetFullPath($CacheDirectory)
New-Item -ItemType Directory -Force -Path $cache | Out-Null

Push-Location $source
try {
    $head = (& git rev-parse HEAD).Trim()
    if ($LASTEXITCODE -ne 0 -or $head -ne $SourceVersion) {
        throw 'The checked-out Git commit does not match the pipeline source version.'
    }
    & git diff --quiet HEAD -- package-lock.json
    if ($LASTEXITCODE -ne 0) {
        throw 'package-lock.json differs from the checked-out commit; refusing to cache the installation.'
    }
    $lockHash = (Get-FileHash -LiteralPath (Join-Path $source 'package-lock.json') -Algorithm SHA256).Hash
    $nodeVersion = (& node --version).Trim()
    if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+)\.' -or [int]$Matches[1] -lt 22) {
        throw 'Node.js 22 or later must be available to the agent.'
    }
    $npmVersion = (& npm.cmd --version).Trim()
    if ($LASTEXITCODE -ne 0 -or $npmVersion -notmatch '^\d+\.\d+\.\d+') {
        throw 'A working npm installation is required.'
    }
    $architecture = (& node -p 'process.platform + "-" + process.arch').Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Could not determine the Node.js platform and architecture.' }
    $keyInput = "v1|$head|$lockHash|$nodeVersion|$npmVersion|$architecture"
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $key = ([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($keyInput)))).Replace('-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
    $installation = Join-Path $cache $key
    $marker = Join-Path $installation '.installation-complete'

    if (-not (Test-Path -LiteralPath $installation)) {
        $staging = Join-Path $cache ("staging-" + [Guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $staging | Out-Null
        try {
            $archive = Join-Path $staging 'source.zip'
            $app = Join-Path $staging 'app'
            & git archive --format=zip "--output=$archive" $head
            if ($LASTEXITCODE -ne 0) { throw 'Could not archive the selected Git commit.' }
            Expand-Archive -LiteralPath $archive -DestinationPath $app
            if ((Get-FileHash -LiteralPath (Join-Path $app 'package-lock.json') -Algorithm SHA256).Hash -ne $lockHash) {
                throw 'Archived package-lock.json does not match the checked-out lockfile.'
            }
            Push-Location $app
            try {
                & npm.cmd ci --allow-remote=all
                if ($LASTEXITCODE -ne 0) { throw "npm ci failed with exit code $LASTEXITCODE." }
                & npm.cmd run build
                if ($LASTEXITCODE -ne 0) { throw "npm run build failed with exit code $LASTEXITCODE." }
                foreach ($file in @('dist\src\azure-test-plan.js', 'dist\src\cli.js', 'dist\src\generic.spec.js', 'node_modules\@playwright\test\cli.js')) {
                    if (-not (Test-Path -LiteralPath (Join-Path $app $file) -PathType Leaf)) {
                        throw "The prepared installation is missing $file."
                    }
                }
                [System.IO.File]::WriteAllText((Join-Path $app '.installation-complete'), $keyInput)
            } finally {
                Pop-Location
            }
            try {
                [System.IO.Directory]::Move($app, $installation)
            } catch [System.IO.IOException] {
                if (-not (Test-Path -LiteralPath $marker -PathType Leaf)) { throw }
                Write-Host 'Another job prepared this installation.'
            }
        } finally {
            if (Test-Path -LiteralPath $staging) {
                Remove-Item -LiteralPath $staging -Recurse -Force
            }
        }
        Write-Host "Prepared installation for commit $head."
    } else {
        Write-Host "Reusing installation for commit $head."
    }
    if (-not (Test-Path -LiteralPath $marker -PathType Leaf) -or
        [System.IO.File]::ReadAllText($marker) -ne $keyInput) {
        throw "Installation at $installation is incomplete or invalid. Remove that specific cache entry and retry."
    }
    foreach ($file in @('dist\src\azure-test-plan.js', 'dist\src\cli.js', 'dist\src\generic.spec.js', 'node_modules\@playwright\test\cli.js')) {
        if (-not (Test-Path -LiteralPath (Join-Path $installation $file) -PathType Leaf)) {
            throw "Installation at $installation is missing $file. Remove that specific cache entry and retry."
        }
    }
    $escaped = $installation.Replace('%', '%AZP25').Replace("`r", '%0D').Replace("`n", '%0A').Replace(';', '%3B').Replace(']', '%5D')
    Write-Host "##vso[task.setvariable variable=runnerInstallPath]$escaped"
} finally {
    Pop-Location
}
