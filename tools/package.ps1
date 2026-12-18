$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
$root = (Get-Location).Path
Add-Type -AssemblyName System.IO.Compression.FileSystem
function New-ProDoArchive {
    param([string]$Name,[string[]]$Paths)
    $target = Join-Path $root "dist/$Name"
    $zip = [IO.Compression.ZipArchive]::new([IO.File]::Open($target,[IO.FileMode]::Create), [IO.Compression.ZipArchiveMode]::Create)
    try {
        foreach ($relative in $Paths) {
            $item = Get-Item -LiteralPath $relative -Force
            $files = if ($item.PSIsContainer) { Get-ChildItem -LiteralPath $item.FullName -Recurse -File -Force } else { $item }
            foreach ($file in $files) {
                $entry = [IO.Path]::GetRelativePath($root,$file.FullName).Replace('\','/')
                if ($entry -match '^\.\.|(^|/)\.env(?!\.example$)|\.(log|sqlite3?|bak|pem|key)$|(^|/)(target|node_modules)/') { throw "Unerwartete Datei $entry" }
                [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$entry) | Out-Null
            }
        }
    } finally { $zip.Dispose() }
    $check = [IO.Compression.ZipFile]::OpenRead($target)
    try { Write-Output "$Name · $($check.Entries.Count) Dateien" } finally { $check.Dispose() }
}
New-Item -ItemType Directory -Force -Path 'dist' | Out-Null
Copy-Item -LiteralPath 'target/release/prodo.exe' -Destination 'ProDo.exe' -Force
Copy-Item -LiteralPath 'target/release/prodo-mcp.exe' -Destination 'dist/prodo-mcp.exe' -Force
$version = (Get-Content -Raw -LiteralPath 'tauri.conf.json' | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Ungültige Version' }
New-ProDoArchive "ProDo-$version-Windows-x64.zip" @(
    'ProDo.exe','dist/prodo-mcp.exe','README.md','docs','ui/assets/lucide-LICENSE',
    'ui/assets/dm-sans-LICENSE','ui/assets/warp-echo-LICENSE.txt','ui/widgets.js.LEGAL.txt'
)
New-ProDoArchive "ProDo-$version-Server.zip" @(
    'server/src','server/Cargo.toml','server/Cargo.lock','server/schema.sql','providers/src',
    'providers/Cargo.toml','ui','tools/init-env.mjs','deploy','.dockerignore','.env.example',
    'Dockerfile','compose.yaml','compose.mittwald.yaml','docs','README.md'
)
