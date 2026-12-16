# scripts/deploy-apk.ps1
# Compila, firma, verifica y publica el APK RELEASE (nunca debug) en S3 + CloudFront.
param (
    [string]$Profile = "terra-profile",
    [string]$Region = "us-east-1",
    [switch]$SkipBuild,
    [switch]$VerifyOnly
)

$ErrorActionPreference = "Stop"

$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$AndroidDir = Join-Path $RepoRoot "android"
$ApkPath = Join-Path $RepoRoot "android\app\build\outputs\apk\release\app-release.apk"
$VersionPropertiesPath = Join-Path $AndroidDir "version.properties"
$TerraformStatePath = Join-Path $RepoRoot "terraform\terraform.tfstate"

Write-Host "========================================="
Write-Host "APK RELEASE: build, firma, hardening y publicacion"
Write-Host "========================================="

function Resolver-SdkDir {
    if ($env:ANDROID_HOME) { return $env:ANDROID_HOME }
    if ($env:ANDROID_SDK_ROOT) { return $env:ANDROID_SDK_ROOT }
    $LocalProps = Join-Path $AndroidDir "local.properties"
    if (Test-Path $LocalProps) {
        $Linea = Get-Content $LocalProps | Where-Object { $_ -match '^\s*sdk\.dir\s*=' } | Select-Object -First 1
        if ($Linea) {
            $Valor = ($Linea -replace '^\s*sdk\.dir\s*=\s*', '').Trim()
            # Desescapar formato .properties de Java (C\:\\ruta\\sdk)
            $Valor = $Valor -replace '\\(.)', '$1'
            return $Valor
        }
    }
    throw "No se encontro Android SDK (ANDROID_HOME/ANDROID_SDK_ROOT o android/local.properties)."
}

function Resolver-BuildTools([string]$SdkDir) {
    $Root = Join-Path $SdkDir "build-tools"
    if (-not (Test-Path $Root)) { throw "No existe $Root; instala Android build-tools." }
    $Dir = Get-ChildItem $Root -Directory | Sort-Object { [version]($_.Name -replace '[^0-9\.].*$', '') } -Descending | Select-Object -First 1
    if (-not $Dir) { throw "No hay build-tools instalados en $Root." }
    $ApkSigner = Join-Path $Dir.FullName "apksigner.bat"
    $Aapt = Join-Path $Dir.FullName "aapt.exe"
    if (-not (Test-Path $Aapt)) { $Aapt = Join-Path $Dir.FullName "aapt2.exe" }
    if (-not (Test-Path $ApkSigner)) { throw "No se encontro apksigner.bat en $($Dir.FullName)." }
    if (-not (Test-Path $Aapt)) { throw "No se encontro aapt/aapt2 en $($Dir.FullName)." }
    return @{ ApkSigner = $ApkSigner; Aapt = $Aapt; Version = $Dir.Name }
}

if (-not $SkipBuild) {
    Write-Host "`n[1/4] Compilando frontend Angular produccion..."
    Push-Location $RepoRoot
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { throw "Fallo la compilacion de Angular." }

        Write-Host "`n[2/4] Sincronizando Capacitor con Android (config produccion)..."
        Remove-Item Env:CAPACITOR_DEV -ErrorAction SilentlyContinue
        npx cap sync android
        if ($LASTEXITCODE -ne 0) { throw "Fallo la sincronizacion de Capacitor." }
    } finally {
        Pop-Location
    }

    Write-Host "`n[3/4] Compilando APK release firmado (Gradle assembleRelease)..."
    if (-not $env:JAVA_HOME) {
        foreach ($candidate in @(
            "C:\Program Files\Android\Android Studio\jbr",
            "C:\Program Files\Java\jdk-21",
            "C:\Program Files\Java\jdk-17.0.12",
            "C:\Program Files\Java\jdk-17"
        )) {
            if (Test-Path (Join-Path $candidate "bin\java.exe")) { $env:JAVA_HOME = $candidate; break }
        }
    }
    Push-Location $AndroidDir
    try {
        .\gradlew.bat assembleRelease --no-daemon
        if ($LASTEXITCODE -ne 0) { throw "Fallo la compilacion release de Gradle." }
    } finally {
        Pop-Location
    }
}

if (-not (Test-Path $ApkPath)) {
    throw "No se encontro el APK release en: $ApkPath"
}

Write-Host "`n[4/4] Verificando firma y hardening del APK release..."
$SdkDir = Resolver-SdkDir
if (-not (Test-Path $SdkDir)) {
    throw "No existe el Android SDK en '$SdkDir'."
}
$Tools = Resolver-BuildTools $SdkDir
Write-Host "Build-tools: $($Tools.Version)"

$SignOutput = & $Tools.ApkSigner verify --verbose --print-certs $ApkPath 2>&1
if ($LASTEXITCODE -ne 0) { throw "apksigner verify fallo:`n$($SignOutput -join "`n")" }
$SignText = $SignOutput -join "`n"
if ($SignText -notmatch 'Verified using v2 scheme.*true' -and $SignText -notmatch 'Verified using v3 scheme.*true') {
    throw "El APK no tiene firma v2/v3 valida."
}
if ($SignText -match 'CN=Android Debug') {
    throw "El APK esta firmado con el certificado debug de Android; abortando publicacion."
}
if ($SignText -notmatch 'Number of signers:\s*[1-9]') {
    throw "No se detecto un firmante valido en el APK."
}

$BadgingOutput = & $Tools.Aapt dump badging $ApkPath 2>&1
if ($LASTEXITCODE -ne 0) { throw "aapt dump badging fallo:`n$($BadgingOutput -join "`n")" }
$Badging = $BadgingOutput -join "`n"
if ($Badging -match '(?m)^application-debuggable\s*$') {
    throw "El APK release es debuggable; abortando publicacion."
}

$PackageLine = ($Badging -split "`n" | Where-Object { $_ -match '^package:' } | Select-Object -First 1)
if (-not $PackageLine -or $PackageLine -notmatch "name='com\.donapaty\.tienda'") {
    throw "El APK no corresponde al paquete com.donapaty.tienda."
}
$VersionMatch = [regex]::Match($PackageLine, "versionName='([^']+)'")
$CodeMatch = [regex]::Match($PackageLine, "versionCode='(\d+)'")
if (-not $VersionMatch.Success -or -not $CodeMatch.Success) {
    throw "No se pudo leer versionName/versionCode del APK."
}
$VersionName = $VersionMatch.Groups[1].Value
$VersionCode = $CodeMatch.Groups[1].Value

if (-not (Test-Path $VersionPropertiesPath)) {
    throw "No existe android/version.properties (fuente unica de version)."
}
$Expected = @{}
Get-Content $VersionPropertiesPath | ForEach-Object {
    if ($_ -match '^\s*([^#=\s]+)\s*=\s*(.+?)\s*$') { $Expected[$Matches[1]] = $Matches[2] }
}
if ($Expected['VERSION_NAME'] -ne $VersionName -or $Expected['VERSION_CODE'] -ne $VersionCode) {
    throw "El APK (versionName=$VersionName, versionCode=$VersionCode) no coincide con android/version.properties (VERSION_NAME=$($Expected['VERSION_NAME']), VERSION_CODE=$($Expected['VERSION_CODE'])). Recompila con assembleRelease."
}
Write-Host "Paquete: com.donapaty.tienda v$VersionName (build $VersionCode)"

$ManifestOutput = & $Tools.Aapt dump xmltree $ApkPath AndroidManifest.xml 2>&1
if ($LASTEXITCODE -ne 0) { throw "aapt dump xmltree fallo:`n$($ManifestOutput -join "`n")" }
$ManifestTree = $ManifestOutput -join "`n"
if ($ManifestTree -match 'allowBackup\([^\)]*\)=\(type 0x12\)0x1') {
    throw "El APK release tiene allowBackup=true; abortando publicacion."
}
if ($ManifestTree -match 'usesCleartextTraffic\([^\)]*\)=\(type 0x12\)0x1') {
    throw "El APK release permite trafico en claro; abortando publicacion."
}
if ($ManifestTree -notmatch 'allowBackup\([^\)]*\)=\(type 0x12\)0x0') {
    throw "No se pudo confirmar allowBackup=false en el manifiesto release."
}
if ($ManifestTree -notmatch 'usesCleartextTraffic\([^\)]*\)=\(type 0x12\)0x0') {
    throw "No se pudo confirmar usesCleartextTraffic=false en el manifiesto release."
}
if ($ManifestTree -match 'debuggable\([^\)]*\)=\(type 0x12\)0x1') {
    throw "El manifiesto release tiene android:debuggable=true."
}
Write-Host "Firma v2/v3, no-debuggable, allowBackup=false y usesCleartextTraffic=false verificados."

if ($VerifyOnly) {
    Write-Host "`nModo -VerifyOnly: APK release verificado localmente; no se publico en AWS."
    exit 0
}

if (-not (Test-Path $TerraformStatePath)) {
    throw "No se encontro terraform\terraform.tfstate; no se pueden resolver bucket/distribucion."
}
$State = Get-Content $TerraformStatePath -Raw | ConvertFrom-Json
$BucketName = $State.outputs.s3_bucket_name.value
$DistributionId = $State.outputs.cloudfront_distribution_id.value
$DomainName = $State.outputs.cloudfront_domain_name.value
if (-not $BucketName -or -not $DistributionId -or -not $DomainName) {
    throw "Faltan outputs de Terraform (s3_bucket_name, cloudfront_distribution_id, cloudfront_domain_name)."
}
$DomainLimpio = ($DomainName -replace '^https?://', '').Trim().TrimEnd('/')

$S3Destination = "s3://$BucketName/downloads/tienda-donapaty.apk"
$VersionedKey = "downloads/releases/tienda-donapaty-$VersionName-$VersionCode.apk"
$BackupDir = Join-Path $RepoRoot "backups\releases"
New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
$BackupPath = Join-Path $BackupDir "tienda-donapaty-$VersionName-$VersionCode.apk"
Copy-Item -Path $ApkPath -Destination $BackupPath -Force

$FileInfo = Get-Item $ApkPath
$SizeMb = [math]::Round($FileInfo.Length / 1MB, 2)
Write-Host "`nSubiendo APK ($SizeMb MB, v$VersionName build $VersionCode)..."
& aws s3 cp $ApkPath $S3Destination --content-type "application/vnd.android.package-archive" --cache-control "no-cache" --profile $Profile --region $Region
if ($LASTEXITCODE -ne 0) { throw "Fallo la subida del APK a S3." }
& aws s3 cp $ApkPath "s3://$BucketName/$VersionedKey" --content-type "application/vnd.android.package-archive" --cache-control "public, max-age=31536000, immutable" --profile $Profile --region $Region
if ($LASTEXITCODE -ne 0) { throw "Fallo la subida del APK versionado a S3." }

Write-Host "`nInvalidando cache de CloudFront para /downloads/*..."
& aws cloudfront create-invalidation --distribution-id $DistributionId --paths "/downloads/*" --profile $Profile
if ($LASTEXITCODE -ne 0) { throw "Fallo la invalidacion de CloudFront." }

$PublicUrl = "https://$DomainLimpio/downloads/tienda-donapaty.apk"
Write-Host "`n========================================="
Write-Host "APK release publicado: $PublicUrl"
Write-Host "Copia versionada:      s3://$BucketName/$VersionedKey"
Write-Host "Respaldo local:        $BackupPath"
Write-Host "========================================="
