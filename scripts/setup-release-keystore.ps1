# scripts/setup-release-keystore.ps1
# Genera el keystore PKCS12 de firma release (fuera de git) y su keystore.properties local.
# Hace una copia de respaldo en backups\keys\ (ignorado por git). No imprime contraseñas.
param (
    [string]$Alias = "tienda-release",
    [string]$Dname = "CN=Tienda Dona Paty, OU=POS, O=Tienda Dona Paty, L=Tehuacan, ST=Puebla, C=MX",
    [int]$ValidityDays = 10000
)

$ErrorActionPreference = "Stop"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$KeystoreDir = Join-Path $RepoRoot "android\keystore"
$KeystorePath = Join-Path $KeystoreDir "tienda-release.p12"
$PropertiesPath = Join-Path $RepoRoot "android\keystore.properties"
$BackupDir = Join-Path $RepoRoot "backups\keys"

if (Test-Path $KeystorePath) {
    Write-Host "Ya existe un keystore release en $KeystorePath. No se sobrescribe."
    if (-not (Test-Path $PropertiesPath)) {
        throw "Existe el keystore pero falta android\keystore.properties. Restaura las credenciales desde tu respaldo."
    }
    exit 0
}

$keytool = if ($env:JAVA_HOME) { Join-Path $env:JAVA_HOME "bin\keytool.exe" } else { "keytool.exe" }
if (-not (Test-Path $keytool) -and $keytool -ne "keytool.exe") {
    $keytool = "keytool.exe"
}

$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
$bytes = New-Object byte[] 32
$rng.GetBytes($bytes)
$password = [Convert]::ToBase64String($bytes).Replace("+", "A").Replace("/", "B").Replace("=", "")
$rng.Dispose()

New-Item -ItemType Directory -Path $KeystoreDir -Force | Out-Null

& $keytool -genkeypair -v `
    -keystore $KeystorePath `
    -storetype PKCS12 `
    -alias $Alias `
    -keyalg RSA `
    -keysize 3072 `
    -validity $ValidityDays `
    -storepass $password `
    -keypass $password `
    -dname $Dname
if ($LASTEXITCODE -ne 0) {
    throw "keytool fallo al generar el keystore (exit $LASTEXITCODE)."
}

$properties = @(
    "# NO versionar: credenciales de firma release (ignorado por .gitignore)."
    "storeFile=keystore/tienda-release.p12"
    "storePassword=$password"
    "keyAlias=$Alias"
    "keyPassword=$password"
) -join "`r`n"
$utf8SinBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($PropertiesPath, $properties, $utf8SinBom)

# Respaldo local cifrable por el usuario (carpeta backups ignorada por git).
New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
Copy-Item -Path $KeystorePath -Destination (Join-Path $BackupDir "tienda-release.p12") -Force
$credentials = @(
    "KEESTORE RELEASE TIENDA DONA PATY - RESPALDAR EN GESTOR DE CONTRASEÑAS"
    "Keystore: android\keystore\tienda-release.p12 (copia: backups\keys\tienda-release.p12)"
    "Alias: $Alias"
    "StorePassword: $password"
    "KeyPassword: $password"
    "NO subir estos archivos a git ni compartirlos. Sin este keystore no se pueden publicar actualizaciones de la app."
) -join "`r`n"
Set-Content -Path (Join-Path $BackupDir "keystore-credentials.txt") -Value $credentials -Encoding UTF8

Write-Host "Keystore release creado: $KeystorePath"
Write-Host "Propiedades locales:     $PropertiesPath"
Write-Host "Respaldo local:          $BackupDir"
Write-Host "IMPORTANTE: guarda android\keystore\tienda-release.p12 y backups\keys\keystore-credentials.txt en tu gestor de contraseñas; nunca los subas a git."
