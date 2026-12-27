param([Parameter(Mandatory)]$Sdk, [Parameter(Mandatory)]$Java, [Parameter(Mandatory)]$Output)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
$tools = Join-Path $Sdk 'android-15'
$platform = Join-Path $Sdk 'android-35/android.jar'
$javaBin = Join-Path $Java 'bin/java.exe'
$apk = Join-Path $Output 'HulkStock-demo.apk'
$signer = Join-Path $Sdk 'warehouse-debug.p12'
$workdir = (New-Item -ItemType Directory -Force (Join-Path $Sdk 'preview')).FullName
Push-Location $workdir
try {
    New-Item -ItemType Directory -Force assets,classes | Out-Null
    Copy-Item (Join-Path $Output 'Терминал.html') assets/index.html
    & $javaBin -jar "$Sdk/ecj.jar" -1.8 -nowarn -bootclasspath $platform -d classes -encoding utf-8 "$PSScriptRoot/Warehouse.java"
    $compiled = (Get-ChildItem classes -Filter '*.class' -Recurse).FullName
    & $javaBin -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $platform --output . $compiled
    & "$tools/aapt.exe" package -f -M "$PSScriptRoot/AndroidManifest.xml" -A assets -I $platform -F preview.apk
    & "$tools/aapt.exe" add preview.apk classes.dex
    & "$tools/zipalign.exe" -f 4 preview.apk aligned.apk
    if (!(Test-Path $signer)) {
        & "$Java/bin/keytool.exe" -genkeypair -keystore $signer -alias debug -keyalg RSA -keysize 2048 -validity 365 -dname "CN=HulkStock Local Preview" -storepass android -keypass android
    }
    & $javaBin -jar "$tools/lib/apksigner.jar" sign --ks $signer --ks-pass pass:android --out $apk aligned.apk
    & $javaBin -jar "$tools/lib/apksigner.jar" verify $apk
    Get-Item $apk | Select-Object Name, Length
} finally {
    Pop-Location
}
