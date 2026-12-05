param(
    [Parameter(Mandatory = $true)][string]$InputApk,
    [Parameter(Mandatory = $true)][string]$OutputApk,
    [Parameter(Mandatory = $true)][string]$BuildTools,
    [string]$JavaHome = $env:JAVA_HOME,
    [switch]$CreateSigningKey
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$inputPath = (Resolve-Path -LiteralPath $InputApk).Path
$outputPath = [IO.Path]::GetFullPath($OutputApk)
if ($inputPath -eq $outputPath) { throw 'Choose a separate output file for the signed APK.' }
$keytool = (Resolve-Path -LiteralPath (Join-Path $JavaHome 'bin/keytool.exe')).Path
$java = (Resolve-Path -LiteralPath (Join-Path $JavaHome 'bin/java.exe')).Path
$signer = (Resolve-Path -LiteralPath (Join-Path $BuildTools 'lib/apksigner.jar')).Path
$zipalign = (Resolve-Path -LiteralPath (Join-Path $BuildTools 'zipalign.exe')).Path
$keyDir = Join-Path $env:LOCALAPPDATA 'Kejian/AndroidSigning'
$vault = Join-Path $keyDir 'release.dpapi'
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
$tempDir = Join-Path ([IO.Path]::GetTempPath()) ('kejian-sign-' + [guid]::NewGuid().ToString('N'))
$null = [IO.Directory]::CreateDirectory($tempDir)
$key = Join-Path $tempDir 'release.p12'
$signed = Join-Path $tempDir 'signed.apk'
$aligned = Join-Path $tempDir 'aligned.apk'
$oldPass = $env:KEJIAN_APK_SIGN_PASS
try {
    if ([IO.File]::Exists($vault)) {
        $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($vault), $null, $scope)
        $saved = [Text.Encoding]::UTF8.GetString($plain) | ConvertFrom-Json
        $env:KEJIAN_APK_SIGN_PASS = $saved.password
        [IO.File]::WriteAllBytes($key, [Convert]::FromBase64String($saved.keystore))
    } else {
        if (!$CreateSigningKey) { throw "Missing signing key at $vault. Recover the original key to update an installed app." }
        $random = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($random) } finally { $rng.Dispose() }
        $env:KEJIAN_APK_SIGN_PASS = [Convert]::ToBase64String($random)
        & $keytool -genkeypair -storetype PKCS12 -keystore $key -alias kejian -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Kejian Personal Android App' -storepass:env KEJIAN_APK_SIGN_PASS -keypass:env KEJIAN_APK_SIGN_PASS
        if ($LASTEXITCODE -ne 0) { throw 'Release key generation failed.' }
        $record = @{password = $env:KEJIAN_APK_SIGN_PASS; keystore = [Convert]::ToBase64String([IO.File]::ReadAllBytes($key))} | ConvertTo-Json -Compress
        $cipher = [Security.Cryptography.ProtectedData]::Protect([Text.Encoding]::UTF8.GetBytes($record), $null, $scope)
        $null = [IO.Directory]::CreateDirectory($keyDir)
        $newVault = Join-Path $keyDir ([guid]::NewGuid().ToString('N') + '.tmp')
        try {
            [IO.File]::WriteAllBytes($newVault, $cipher)
            [IO.File]::Move($newVault, $vault)
        } finally { [IO.File]::Delete($newVault) }
    }
    & $zipalign -f -p 4 $inputPath $aligned
    if ($LASTEXITCODE -ne 0) { throw 'ZIP alignment failed.' }
    & $java -jar $signer sign --ks $key --ks-key-alias kejian --ks-pass env:KEJIAN_APK_SIGN_PASS --key-pass env:KEJIAN_APK_SIGN_PASS --v4-signing-enabled false --out $signed $aligned
    if ($LASTEXITCODE -ne 0) { throw 'APK signing failed.' }
    & $java -jar $signer verify --verbose --print-certs $signed
    if ($LASTEXITCODE -ne 0) { throw 'APK signature verification failed.' }
    & $zipalign -c -p 4 $signed
    if ($LASTEXITCODE -ne 0) { throw 'Final alignment verification failed.' }
    $null = [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($outputPath))
    [IO.File]::Copy($signed, $outputPath, $true)
    Write-Output $outputPath
} finally {
    $env:KEJIAN_APK_SIGN_PASS = $oldPass
    foreach ($file in @($key, $aligned, $signed)) { [IO.File]::Delete($file) }
    [IO.Directory]::Delete($tempDir, $false)
}
