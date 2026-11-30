$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$repository = 'cloudwalksolutions/shannon-cli'
$installDir = if ($env:SHANNON_INSTALL_DIR) { $env:SHANNON_INSTALL_DIR } else { Join-Path $env:LOCALAPPDATA 'Programs\shannon' }

$arch = switch ($env:PROCESSOR_ARCHITECTURE) {
    'AMD64' { 'amd64' }
    'ARM64' { 'arm64' }
    default { throw "shannon: no shannon for $env:PROCESSOR_ARCHITECTURE; see https://github.com/$repository" }
}

$tag = (Invoke-RestMethod -Uri "https://api.github.com/repos/$repository/releases/latest").tag_name
$version = $tag.TrimStart('v')
$archive = "shannon-cli_${version}_windows_$arch.zip"
$download = "https://github.com/$repository/releases/download/$tag"

$work = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid())
New-Item -ItemType Directory -Path $work | Out-Null
try {
    Write-Host "Downloading shannon $version for windows/$arch"
    Invoke-WebRequest -Uri "$download/$archive" -OutFile (Join-Path $work $archive) -UseBasicParsing
    Invoke-WebRequest -Uri "$download/checksums.txt" -OutFile (Join-Path $work 'checksums.txt') -UseBasicParsing

    $expected = (Get-Content (Join-Path $work 'checksums.txt') |
        Where-Object { ($_ -split '\s+')[1] -eq $archive } |
        ForEach-Object { ($_ -split '\s+')[0] })
    $actual = (Get-FileHash -Algorithm SHA256 (Join-Path $work $archive)).Hash.ToLower()
    if (-not $expected -or $expected -ne $actual) { throw 'shannon: the download does not match its checksum' }

    Expand-Archive -Path (Join-Path $work $archive) -DestinationPath (Join-Path $work 'unpacked')
    New-Item -ItemType Directory -Force -Path $installDir | Out-Null
    Copy-Item -Force (Join-Path $work 'unpacked\shannon.exe') (Join-Path $installDir 'shannon.exe')
} finally {
    Remove-Item -Recurse -Force $work
}
Write-Host "Installed shannon $version to $installDir\shannon.exe"

$environment = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$userPath = $environment.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)
if (($userPath -split ';') -notcontains $installDir) {
    $environment.SetValue('Path', (@($userPath, $installDir) | Where-Object { $_ }) -join ';', [Microsoft.Win32.RegistryValueKind]::ExpandString)
    Add-Type -Namespace Shannon -Name Environment -MemberDefinition @'
[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam, string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
'@
    $result = [UIntPtr]::Zero
    [Shannon.Environment]::SendMessageTimeout([IntPtr]0xffff, 0x1A, [UIntPtr]::Zero, 'Environment', 2, 5000, [ref]$result) | Out-Null
    $env:Path = "$env:Path;$installDir"
    Write-Host "Added $installDir to your PATH. Open a new terminal, then: shannon login"
} else {
    Write-Host 'Next: shannon login'
}
$environment.Close()
