# scripts/deploy-frontend.ps1
param (
    [string]$Profile = "terra-profile",
    [string]$Region = "us-east-1"
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$TerraformState = Join-Path $RepoRoot "terraform\terraform.tfstate"
$BucketName = ""
$DistributionId = ""
$DomainName = ""

Write-Host "========================================="
Write-Host "Despliegue de Frontend (S3 + CloudFront)"
Write-Host "========================================="

if (-not (Test-Path $TerraformState)) {
    throw "No se encontro terraform\terraform.tfstate; no se pueden resolver bucket/distribucion."
}
$State = Get-Content $TerraformState -Raw | ConvertFrom-Json
if ($State.outputs.s3_bucket_name.value) { $BucketName = $State.outputs.s3_bucket_name.value }
if ($State.outputs.cloudfront_distribution_id.value) { $DistributionId = $State.outputs.cloudfront_distribution_id.value }
if ($State.outputs.cloudfront_domain_name.value) { $DomainName = $State.outputs.cloudfront_domain_name.value }
if (-not $BucketName -or -not $DistributionId -or -not $DomainName) {
    throw "Faltan outputs de Terraform (s3_bucket_name, cloudfront_distribution_id, cloudfront_domain_name)."
}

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
    aws s3 sync www/ "s3://$BucketName" --profile $Profile --region $Region --delete --exclude "downloads/*"
    if ($LASTEXITCODE -ne 0) {
        throw "Fallo la sincronizacion a S3."
    }
    Write-Host "Archivos sincronizados en S3 con exito."

    Write-Host "`nInvalidando cache de CloudFront (/*)..."
    aws cloudfront create-invalidation --distribution-id $DistributionId --paths "/*" --profile $Profile
    if ($LASTEXITCODE -ne 0) {
        throw "Fallo la invalidacion de CloudFront."
    }
    Write-Host "Invalidacion solicitada exitosamente."

    Write-Host "`nDespliegue del Frontend completado exitosamente!"
} finally {
    Pop-Location
}
