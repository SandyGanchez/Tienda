# scripts/deploy-frontend.ps1
param (
    [string]$Profile = "",
    [string]$Region = "us-east-1"
)

$ErrorActionPreference = "Stop"

if (-not [string]::IsNullOrWhiteSpace($Profile)) {
    $env:AWS_PROFILE = $Profile
}

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$TerraformDir = Join-Path $RepoRoot "terraform"
$BucketName = ""
$DistributionId = ""
$DomainName = ""

function Get-TerraformOutput([string]$Name) {
    $Value = & terraform "-chdir=$TerraformDir" output -raw $Name
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace(($Value -join ""))) {
        throw "No se pudo resolver el output de Terraform '$Name'. Ejecuta 'terraform init' con el backend remoto y verifica credenciales AWS."
    }
    return (($Value -join "").Trim())
}

Write-Host "========================================="
Write-Host "Despliegue de Frontend (S3 + CloudFront)"
Write-Host "========================================="

$BucketName = Get-TerraformOutput "s3_bucket_name"
$DistributionId = Get-TerraformOutput "cloudfront_distribution_id"
$DomainName = Get-TerraformOutput "cloudfront_domain_name"

$DomainLimpio = $DomainName.Trim().TrimEnd('/')
if ($DomainLimpio -match '^https?://') {
    $DomainLimpio = $DomainLimpio -replace '^http://', 'https://'
} else {
    $DomainLimpio = "https://$DomainLimpio"
}
$env:CLOUDFRONT_URL = $DomainLimpio

$OtaPrivateKey = if ($env:OTA_PRIVATE_KEY_PATH) {
    $env:OTA_PRIVATE_KEY_PATH
} else {
    Join-Path $RepoRoot "backups\keys\ota-private.pem"
}
if (-not (Test-Path $OtaPrivateKey)) {
    throw "No existe la llave privada OTA en '$OtaPrivateKey'. Genera el par con 'node scripts/generate-ota-keys.js' o define OTA_PRIVATE_KEY_PATH; no se puede firmar el manifiesto OTA."
}

Write-Host "Bucket destino:    $BucketName"
Write-Host "CloudFront ID:     $DistributionId"
Write-Host "URL publica:       $DomainLimpio"

Push-Location $RepoRoot
try {
    Write-Host "`nCompilando Frontend Angular para produccion..."
    npm run build
    if ($LASTEXITCODE -ne 0) {
        throw "Fallo la compilacion de Angular."
    }

    Write-Host "`nGenerando y firmando paquete de actualizacion en vivo (OTA)..."
    node (Join-Path $PSScriptRoot "package-ota.js")
    if ($LASTEXITCODE -ne 0) {
        throw "Fallo la generacion del paquete OTA."
    }

    $ManifestPath = Join-Path $RepoRoot "www\updates\version.json"
    if (-not (Test-Path $ManifestPath)) {
        throw "No se genero www\updates\version.json."
    }
    $Manifest = Get-Content $ManifestPath -Raw | ConvertFrom-Json
    if (-not $Manifest.sha256 -or -not $Manifest.signature -or $Manifest.signatureAlgorithm -ne "RSA-PSS-SHA256") {
        throw "El manifiesto OTA generado no contiene sha256/firma RSA-PSS-SHA256 validos."
    }

    Write-Host "`nSincronizando carpeta www/ con S3..."
    aws s3 sync www/ "s3://$BucketName" --region $Region --delete --exclude "downloads/*"
    if ($LASTEXITCODE -ne 0) {
        throw "Fallo la sincronizacion a S3."
    }
    Write-Host "Archivos sincronizados en S3 con exito."

    Write-Host "`nInvalidando cache de CloudFront (/*)..."
    aws cloudfront create-invalidation --distribution-id $DistributionId --paths "/*"
    if ($LASTEXITCODE -ne 0) {
        throw "Fallo la invalidacion de CloudFront."
    }
    Write-Host "Invalidacion solicitada exitosamente."

    Write-Host "`nDespliegue del Frontend completado exitosamente!"
} finally {
    Pop-Location
}
