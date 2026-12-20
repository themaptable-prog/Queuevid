# Bundled user-level helper. Runs only after a verified download and interactive
# confirmation. All changing values are passed separately as environment data.
$ErrorActionPreference = 'Stop'
$package = $env:QV_UPDATE_FILE
$expected = $env:QV_UPDATE_HASH
$target = $env:QV_UPDATE_TARGET
$ready = $env:QV_UPDATE_READY
$dir = [IO.Path]::GetDirectoryName($package)
$armed = $false
$backup = $null
$swapped = $false

function Verify-QueuevidPackage([string]$file) {
    if ((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
        throw 'Queuevid could not verify the new package.'
    }
}

function Start-QueuevidFile([string]$file, [string]$arguments) {
    $start = New-Object System.Diagnostics.ProcessStartInfo
    $start.FileName = $file
    $start.Arguments = $arguments
    $start.WorkingDirectory = [IO.Path]::GetDirectoryName($file)
    $start.UseShellExecute = $false
    return [Diagnostics.Process]::Start($start)
}

try {
    $parent = [Diagnostics.Process]::GetProcessById([int]$env:QV_UPDATE_PARENT)
    if ($target) {
        $launcher = [Diagnostics.Process]::GetProcessById([int]$env:QV_UPDATE_LAUNCHER)
        if (($launcher.MainModule.FileName -ne $target) -or
            ([IO.Path]::GetExtension($target) -ne '.exe') -or
            ([IO.Path]::GetDirectoryName($target) -ne [IO.Path]::GetDirectoryName($dir))) {
            throw 'The original portable launcher could not be identified.'
        }
        $before = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash
        $backup = $target + '.previous-' + $env:QV_UPDATE_CURRENT + '.bak'
        if ([IO.File]::Exists($backup)) {
            $backup = $backup + '-' + [Guid]::NewGuid().ToString('N')
        }
    }
    Verify-QueuevidPackage $package
    # Do not ask the parent to quit until the helper can actually run.
    [IO.File]::WriteAllText($ready, 'ready', [Text.Encoding]::ASCII)
    $armed = $true
    if (-not $parent.WaitForExit(60000)) { throw 'The player is still open.' }
    if ($target -and (-not $launcher.WaitForExit(60000))) {
        throw 'The portable launcher is still running.'
    }
    $base = [IO.Path]::GetDirectoryName($dir)
    Set-Location -LiteralPath $base
    [Environment]::CurrentDirectory = $base
    [IO.File]::Delete($ready)
    if ($target) {
        Verify-QueuevidPackage $package
        if ((Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -ne $before) {
            throw 'The portable file changed during the update.'
        }
        # File.Replace keeps an automatic backup on the same volume. Some
        # removable volumes need a pair of moves instead.
        try {
            [IO.File]::Replace($package, $target, $backup)
        } catch {
            if ([IO.File]::Exists($backup) -or (-not [IO.File]::Exists($target))) { throw }
            [IO.File]::Move($target,$backup)
            $swapped = $true
            [IO.File]::Move($package,$target)
        }
        $swapped = $true
        Verify-QueuevidPackage $target
        $null = Start-QueuevidFile $target ''
        $swapped = $false
    } else {
        # Hold a read-only handle while starting the installer. Recheck the
        # payload after the running application has released its files.
        $lock = [IO.File]::Open($package, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::Read)
        try {
            Verify-QueuevidPackage $package
            $setup = Start-QueuevidFile $package '/S /QUEUEVIDUPDATE'
            $setup.WaitForExit()
            if ($setup.ExitCode -ne 0) { throw 'Setup could not complete the update.' }
        } finally { $lock.Dispose() }
        [IO.File]::Delete($package)
    }
    try { [IO.Directory]::Delete($dir) } catch {}
} catch {
    if ($armed) {
        $reason = $_.Exception.Message
        if ($swapped -and [IO.File]::Exists($backup)) {
            try {
                if ([IO.File]::Exists($target)) {
                    [IO.File]::Move($target, [IO.Path]::Combine($dir, 'failed-update.exe'))
                }
                [IO.File]::Move($backup,$target)
                $reason = $reason + ' The original file has been restored.'
            } catch {
                $reason = $reason + ' The original file is at ' + $backup
            }
        }
        Add-Type -AssemblyName System.Windows.Forms
        [void][Windows.Forms.MessageBox]::Show($reason,'Queuevid update')
    }
    exit 1
}
