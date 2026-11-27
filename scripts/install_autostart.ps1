param([switch]$Remove)

$ErrorActionPreference = 'Stop'

$root = Split-Path -Parent $PSScriptRoot
$pythonw = Join-Path $root '.venv\Scripts\pythonw.exe'
$launcher = Join-Path $root 'scripts\start_hidden.pyw'
$startup = [Environment]::GetFolderPath('Startup')
$shortcutPath = Join-Path $startup 'TypeJet Voice Typing.lnk'
$legacyPath = Join-Path $startup 'Whisper Voice Typing.lnk'

if ($Remove) {
    $removed = $false
    foreach ($path in @($shortcutPath, $legacyPath)) {
        if (Test-Path $path) {
            Remove-Item -Force $path
            "Removed autostart shortcut: $path"
            $removed = $true
        }
    }
    if (-not $removed) {
        "No autostart shortcut was installed."
    }
    exit 0
}

if (-not (Test-Path $pythonw)) {
    throw "Missing $pythonw. Run scripts\setup.bat first."
}
if (-not (Test-Path $launcher)) {
    throw "Missing $launcher."
}

# Replace a shortcut created by the previous product name.
if (Test-Path $legacyPath) {
    Remove-Item -Force $legacyPath
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $pythonw
$shortcut.Arguments = '"' + $launcher + '"'
$shortcut.WorkingDirectory = $root
$shortcut.WindowStyle = 7
$shortcut.Description = 'Start the local TypeJet voice typing service without a console window.'
$shortcut.Save()

"Installed autostart shortcut: $shortcutPath"
"It will start the service hidden at every Windows login."
