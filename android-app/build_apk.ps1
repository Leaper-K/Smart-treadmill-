$ErrorActionPreference = 'Stop'

$Root = $PSScriptRoot
$Build = Join-Path $Root "build"
$Gen = Join-Path $Build "gen"
$Obj = Join-Path $Build "obj"
$ResFlat = Join-Path $Build "res_flat"

$Sdk = Join-Path $env:LOCALAPPDATA "Android\Sdk"
$BuildTools = Join-Path $Sdk "build-tools\35.0.0"
$AndroidJar = Join-Path $Sdk "platforms\android-35\android.jar"
$JbrBin = "C:\Program Files\Android\Android Studio\jbr\bin"

$Aapt2 = Join-Path $BuildTools "aapt2.exe"
$D8 = Join-Path $BuildTools "d8.bat"
$Zipalign = Join-Path $BuildTools "zipalign.exe"
$Apksigner = Join-Path $BuildTools "apksigner.bat"
$Javac = Join-Path $JbrBin "javac.exe"
$Keytool = Join-Path $JbrBin "keytool.exe"

$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
$env:PATH = "$JbrBin;$env:PATH"

if (Test-Path $Build) { Remove-Item -Recurse -Force $Build }
New-Item -ItemType Directory -Force -Path $Gen, $Obj, $ResFlat | Out-Null

Write-Host "[1/6] Compiling resources with aapt2..."
& $Aapt2 compile --dir (Join-Path $Root "res") -o (Join-Path $ResFlat "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 compile failed" }

Write-Host "[2/6] Linking resources & manifest..."
$UnsignedApk = Join-Path $Build "unsigned.apk"
& $Aapt2 link `
    -o $UnsignedApk `
    -I $AndroidJar `
    --manifest (Join-Path $Root "AndroidManifest.xml") `
    --java $Gen `
    (Join-Path $ResFlat "res.zip")
if ($LASTEXITCODE -ne 0) { throw "aapt2 link failed" }

Write-Host "[3/6] Compiling Java sources..."
$JavaFiles = Get-ChildItem -Path (Join-Path $Root "src"), $Gen -Recurse -Filter "*.java" | ForEach-Object { $_.FullName }
& $Javac -source 11 -target 11 -classpath $AndroidJar -d $Obj $JavaFiles
if ($LASTEXITCODE -ne 0) { throw "javac failed" }

Write-Host "[4/6] Converting bytecode to DEX with d8..."
$ClassFiles = Get-ChildItem -Path $Obj -Recurse -Filter "*.class" | ForEach-Object { $_.FullName }
& $D8 --min-api 26 --lib $AndroidJar --output $Build $ClassFiles
if ($LASTEXITCODE -ne 0) { throw "d8 failed" }

Write-Host "[5/6] Packaging classes.dex & aligning APK..."
Add-Type -AssemblyName System.IO.Compression.FileSystem
$Zip = [System.IO.Compression.ZipFile]::Open($UnsignedApk, 'Update')
try {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($Zip, (Join-Path $Build "classes.dex"), "classes.dex", [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
} finally {
    $Zip.Dispose()
}

$AlignedApk = Join-Path $Build "aligned.apk"
& $Zipalign -f 4 $UnsignedApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "zipalign failed" }

Write-Host "[6/6] Signing debug APK..."
$Keystore = Join-Path $Root "debug.keystore"
if (-not (Test-Path $Keystore)) {
    & $Keytool -genkeypair -v -keystore $Keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=EverlastXV9,O=Treadmill,C=US" | Out-Null
}
$FinalApk = Join-Path $Root "Everlast-XV9-Controller.apk"
& $Apksigner sign --ks $Keystore --ks-pass pass:android --key-pass pass:android --out $FinalApk $AlignedApk
if ($LASTEXITCODE -ne 0) { throw "apksigner failed" }

Write-Host "`nSUCCESS! Built signed APK: $FinalApk"
