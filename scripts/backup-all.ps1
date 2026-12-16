# scripts/backup-all.ps1
# Orquestador de respaldo preventivo (Fase 0): DynamoDB portable + uploads S3 + config/secretos.
# Falla inmediato si cualquier paso falla. No hace dumps locales en claro.
param (
    [string]$Profile = "terra-profile",
    [string]$Region = "us-east-1",
    [string]$BackupBucket = "tienda-donapaty-backups-293626296338",
    [string]$TableName = "tienda-donapaty-table-production",
    [string]$SourceBucket = "tienda-donapaty-uploads",
    [string]$Timestamp = "",
    [int]$VerifySamples = 10,
    [switch]$SetupBucket
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$NodeScripts = Join-Path $RepoRoot "backend\scripts"

if ([string]::IsNullOrWhiteSpace($Timestamp)) {
    $Timestamp = [DateTime]::UtcNow.ToString("yyyyMMdd-HHmmss")
}

Write-Host "================================================="
Write-Host " Respaldo Preventivo Tienda Dona Paty"
Write-Host " Perfil:   $Profile"
Write-Host " Region:   $Region"
Write-Host " Tabla:    $TableName"
Write-Host " Uploads:  $SourceBucket"
Write-Host " Backups:  $BackupBucket"
Write-Host " Timestamp: $Timestamp"
Write-Host "================================================="

if ($SetupBucket) {
    Write-Host "`n[0/3] Configurando/verificando bucket de backups (idempotente)..."
    & node (Join-Path $NodeScripts "setup-backup-bucket.js") --profile $Profile --region $Region --backup-bucket $BackupBucket
    if ($LASTEXITCODE -ne 0) { throw "Fallo setup-backup-bucket.js (exit $LASTEXITCODE)" }
}

Write-Host "`n[1/3] Respaldo DynamoDB (on-demand + export portable) + configuracion/secretos..."
& node (Join-Path $NodeScripts "backup-dynamodb.js") `
    --profile $Profile `
    --region $Region `
    --table $TableName `
    --backup-bucket $BackupBucket `
    --timestamp $Timestamp
if ($LASTEXITCODE -ne 0) { throw "Fallo backup-dynamodb.js (exit $LASTEXITCODE)" }

& node (Join-Path $NodeScripts "backup-config.js") `
    --profile $Profile `
    --region $Region `
    --backup-bucket $BackupBucket `
    --timestamp $Timestamp
if ($LASTEXITCODE -ne 0) { throw "Fallo backup-config.js (exit $LASTEXITCODE)" }

Write-Host "`n[2/3] Respaldo S3 uploads (copia server-side + manifiesto + muestras SHA-256)..."
& node (Join-Path $NodeScripts "backup-s3-uploads.js") `
    --profile $Profile `
    --region $Region `
    --source-bucket $SourceBucket `
    --backup-bucket $BackupBucket `
    --timestamp $Timestamp `
    --verify-samples $VerifySamples
if ($LASTEXITCODE -ne 0) { throw "Fallo backup-s3-uploads.js (exit $LASTEXITCODE)" }

Write-Host "`n[3/3] Respaldo preventivo completado con exito."
Write-Host "Evidencia local en: $(Join-Path $RepoRoot 'backups\evidence')"
Write-Host "Manifiestos en S3: s3://$BackupBucket/manifests/"
