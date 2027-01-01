param([ValidateSet('local','preview','stable')]$Channel='preview',[int]$VersionCode=4,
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
    New-Item -ItemType Directory classes | Out-Null
    (Get-Content "$PSScriptRoot/AndroidManifest.xml" -Raw).Replace('CHANNEL',$Channel).Replace('VERSIONCODE',"$VersionCode").Replace('LOCAL',$localBuild) | Set-Content AndroidManifest.xml -Encoding utf8NoBOM
    "package ru.hulkbike.warehouse; final class Channel { static final String URL = `"$url`"; static final boolean LOCAL = $localBuild; }" | Set-Content Channel.java -Encoding utf8NoBOM
    $jar="$env:LOCALAPPDATA/HulkStock/core-3.5.3.jar"
    if(!(Test-Path $jar)){Invoke-WebRequest https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar -OutFile $jar}
    if((Get-FileHash $jar).Hash -ne '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82'){throw 'Invalid ZXing core'}
    New-Item -ItemType Directory assets | Out-Null
    $terminal="$PSScriptRoot/../apps/web/public/stock-terminal"
    Get-ChildItem $terminal -File | Where-Object Extension -in '.js','.css','.txt','.html' | Copy-Item -Destination assets
    # The Android camera pauses the host activity. Preserve its pending callback.
    $live=Get-Content assets/live.js -Raw
    if(!$live.Contains('document.hidden&&scanner)closeCamera()')){throw 'Check native camera lifecycle hook'}
    $live.Replace('document.hidden&&scanner)closeCamera()','document.hidden&&scanner&&!scanner.native)closeCamera()') | Set-Content assets/live.js -Encoding utf8NoBOM
    Copy-Item "$PSScriptRoot/native.js" assets/
    & node "$PSScriptRoot/pack-icons.cjs" $terminal "assets/glyphs"
    (Get-Content assets/index.html -Raw).Replace('</body>','<script src="native.js"></script></body>') | Set-Content assets/index.html -Encoding utf8NoBOM
    $sources=(Get-ChildItem $PSScriptRoot -Filter *.java).FullName
    & "$bin/javac.exe" --release 8 -classpath "$platform;$jar" -d classes -encoding utf-8 $sources Channel.java
    $compiled=(Get-ChildItem classes -Recurse -Filter '*.class').FullName
    & "$bin/java.exe" -cp "$tools/lib/d8.jar" com.android.tools.r8.D8 --min-api 26 --lib $platform --output . $compiled $jar
    & "$tools/aapt.exe" package -f -M AndroidManifest.xml -I $platform -S "$PSScriptRoot/res" -A assets -F base.apk
    & "$tools/aapt.exe" add base.apk classes.dex
    & "$tools/zipalign.exe" -f 4 base.apk aligned.apk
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
