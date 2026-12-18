param(
    [string]$Compiler = "${env:ProgramFiles(x86)}\NSIS\makensis.exe",
    [switch]$TestInstall
)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$version = (Get-Content -Raw -LiteralPath 'tauri.conf.json' | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Ungültige Version' }
$work = Join-Path $PWD "target/setup-$([guid]::NewGuid())"
$payload = Join-Path $work 'payload'
$bootstrapper = Join-Path $work 'MicrosoftEdgeWebview2Setup.exe'
$installerName = "ProDo-$version-Setup-x64.exe"
$installer = Join-Path $work $installerName
New-Item -ItemType Directory -Path $work | Out-Null
Expand-Archive -LiteralPath "dist/ProDo-$version-Windows-x64.zip" -DestinationPath $payload
if ((Get-Item "$payload/ProDo.exe").VersionInfo.ProductVersion -ne $version) { throw 'Falsche App-Version' }
Copy-Item -LiteralPath 'tools/setup.nsi','ui/assets/prodo.ico' -Destination $work
Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrapper
$signature = Get-AuthenticodeSignature -FilePath $bootstrapper
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notlike 'CN=Microsoft Corporation,*') {
    throw 'WebView2-Signatur ungültig'
}
& $Compiler /V3 /INPUTCHARSET UTF8 "/DVERSION=$version" "$work/setup.nsi"
if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $installer)) { throw 'Setup-Build fehlgeschlagen' }

if ($TestInstall) {
    if ($env:RUNNER_ENVIRONMENT -ne 'github-hosted') { throw 'Installationstest nur auf einem temporären GitHub-Runner' }
    $reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ProDo'
    $link = Join-Path ([Environment]::GetFolderPath('Programs')) 'ProDo.lnk'
    $testDir = Join-Path $work 'Testinstallation für ProDo'
    if ((Test-Path -LiteralPath $reg) -or (Test-Path -LiteralPath $link) -or (Test-Path -LiteralPath $testDir)) {
        throw 'Bestehende Installation gefunden'
    }
    $uninstall = Join-Path $testDir 'Uninstall.exe'
    $marker = Join-Path $testDir 'benutzerdaten-test.txt'
    foreach ($phase in 'Installation','Aktualisierung') {
        $arguments = if ($phase -eq 'Installation') { "/S /D=$testDir" } else { '/S /UPDATE' }
        $setup = Start-Process -FilePath $installer -WindowStyle Hidden -ArgumentList $arguments -Wait -PassThru
        if ($setup.ExitCode -ne 0) { throw "Setup-Fehler $($setup.ExitCode)" }
        $item = Get-ItemProperty -LiteralPath $reg
        if ($item.InstallLocation -ne $testDir -or $item.DisplayVersion -ne $version -or
            $item.UninstallString -ne ('"' + $uninstall + '"')) { throw 'Falscher Deinstallationseintrag' }
        $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
        if ($shortcut.TargetPath -ne (Join-Path $testDir 'ProDo.exe')) { throw 'Ungültige Verknüpfung' }
        $all = Get-ChildItem -LiteralPath $payload -File -Recurse
        foreach ($src in $all) {
            $out = Join-Path $testDir ([IO.Path]::GetRelativePath($payload,$src.FullName))
            if ((Get-FileHash -LiteralPath $src.FullName).Hash -ne (Get-FileHash -LiteralPath $out).Hash) {
                throw "Datei weicht vom Windows-Paket ab: $($src.Name)"
            }
        }
        Write-Host "$phase geprüft, $($all.Count) Dateien stimmen überein"
        if ($phase -eq 'Installation') { Set-Content -LiteralPath $marker -Value 'preserve' }
    }
    if ((Get-Item -LiteralPath $uninstall).DirectoryName -ne $testDir -or !(Test-Path -LiteralPath $marker)) {
        throw 'Testordner ungültig'
    }
    $proc = Start-Process -FilePath $uninstall -WindowStyle Hidden -ArgumentList '/S' -Wait -PassThru
    for ($i=0; $i -lt 30 -and (Test-Path -LiteralPath $uninstall); $i++) { Start-Sleep -Milliseconds 250 }
    if ($proc.ExitCode -ne 0 -or (Test-Path -LiteralPath $link) -or (Test-Path -LiteralPath $reg) -or
        !(Test-Path -LiteralPath $marker) -or @(Get-ChildItem -LiteralPath $testDir -Force).Count -ne 1) {
        throw 'Fehler bei der Deinstallation'
    }
    Write-Host 'Deinstallation und Erhalt eigener Dateien geprüft'
}
Copy-Item -LiteralPath $installer -Destination "dist/$installerName"
Get-FileHash -LiteralPath "dist/$installerName"
