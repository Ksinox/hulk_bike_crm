param([ValidateSet('local','preview','stable')]$Channel='preview',[int]$VersionCode=5,
  $Sdk=$env:ANDROID_HOME,$Java=$env:JAVA_HOME,$Output="$env:USERPROFILE/HulkStock")
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
if ($Channel -eq 'stable') { throw 'Stable отключён до настройки собственного адреса и ключа' }
$localBuild=($Channel -eq 'local').ToString().ToLowerInvariant()
$url=if($Channel -eq 'local'){'http://localhost:55438/stock-terminal/index.html'}else{'https://crm-preview.104-128-128-96.sslip.io/stock-terminal/index.html'}
$tools="$Sdk/build-tools/35.0.0"
$platform="$Sdk/platforms/android-35/android.jar"
$bin="$Java/bin"
$dir=(New-Item -ItemType Directory -Force "$env:LOCALAPPDATA/HulkStock/$Channel").FullName
$key="$dir/signing.p12"
$secret="$dir/password.xml"
$apk=(New-Item -ItemType Directory -Force $Output).FullName+"/HulkStock-$Channel-$VersionCode.apk"
Push-Location (New-Item -ItemType Directory "$env:TEMP/stock-$([guid]::NewGuid())").FullName
try {
    New-Item -ItemType Directory src | Out-Null
    (Get-Content "$PSScriptRoot/AndroidManifest.xml" -Raw).Replace('package="ru.hulkbike.warehouse.CHANNEL"','').Replace('CHANNEL',$Channel).Replace('VERSIONCODE',"$VersionCode").Replace('LOCAL',$localBuild) | Set-Content AndroidManifest.xml -Encoding utf8NoBOM
    "package ru.hulkbike.warehouse; final class Channel { static final String URL = `"$url`"; static final boolean LOCAL = $localBuild; }" | Set-Content src/Channel.java -Encoding utf8NoBOM
    Copy-Item "$PSScriptRoot/res" res -Recurse
    Copy-Item "$PSScriptRoot/*.gradle","$PSScriptRoot/gradle.properties" .
    New-Item -ItemType Directory assets | Out-Null
    Copy-Item -Recurse "$PSScriptRoot/visual" assets/visual
    $terminal="$PSScriptRoot/../apps/web/public/stock-terminal"
    Copy-Item "$terminal/LICENSE-*.txt" assets/
    & node "$PSScriptRoot/pack-icons.cjs" $terminal "assets/glyphs"
    $sources=(Get-ChildItem $PSScriptRoot -Filter *.java).FullName
    if($Channel -eq 'local' -and $env:STOCK_ANDROID_TEST){
        $sources+=@($env:STOCK_ANDROID_TEST)
        (Get-Content AndroidManifest.xml -Raw).Replace('<application ', '<application android:debuggable="true" ').Replace('</manifest>','<instrumentation android:name="ru.hulkbike.warehouse.NativeTest" android:targetPackage="ru.hulkbike.warehouse.local"/></manifest>') | Set-Content AndroidManifest.xml -Encoding utf8NoBOM
    }
    Copy-Item -LiteralPath $sources -Destination src/
    $env:ANDROID_HOME=$Sdk
    $env:JAVA_HOME=$Java
    $gradle=if($env:GRADLE_HOME){"$env:GRADLE_HOME/bin/gradle.bat"}else{'gradle.bat'}
    & $gradle "-Pchannel=$Channel" "-PbuildNumber=$VersionCode" --console=plain assembleRelease -x lintVitalRelease
    Copy-Item -Path 'build/outputs/apk/release/*-release-unsigned.apk' aligned.apk
    if (!(Test-Path $key) -and !(Test-Path $secret)) {
        if ($Channel -eq 'preview'){throw 'Missing original Preview key. Restore the signing backup.'}
        $env:STOCK_PASS=[Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        ConvertTo-SecureString $env:STOCK_PASS -AsPlainText -Force | Export-Clixml $secret
        & "$bin/keytool.exe" -genkeypair -keystore $key -alias stock -keyalg RSA -keysize 3072 -validity 10000 -dname "CN=HulkStock $Channel" -storepass:env STOCK_PASS -keypass:env STOCK_PASS
    }
    $env:STOCK_PASS=[Net.NetworkCredential]::new('',(Import-Clixml $secret)).Password
    & "$bin/java.exe" -jar "$tools/lib/apksigner.jar" sign --ks $key --ks-pass env:STOCK_PASS --out $apk aligned.apk
    & "$bin/java.exe" -jar "$tools/lib/apksigner.jar" verify --verbose --print-certs $apk
    Get-FileHash $apk
} finally {
    Remove-Item Env:STOCK_PASS -ErrorAction SilentlyContinue
    Pop-Location
}
