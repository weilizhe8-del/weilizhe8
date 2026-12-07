param([Parameter(Mandatory=$true)][string]$OwnerEmail)
$ErrorActionPreference = 'Stop'
$host.UI.RawUI.WindowTitle = '课间 | 设置工作台密码'
Write-Host '课间学生工作台 · 设置登录密码'
Write-Host "要登录的原工作台账号：$OwnerEmail"
Write-Host '请在此窗口输入新密码（至少 12 个字符）。密码只在这台电脑参与计算，Cloudflare 接收加盐校验值。'
Write-Host '再次运行此工具可更换密码，旧设备的登录状态会随之失效。'

function Read-PrivateText([string]$prompt) {
    $secure = Read-Host $prompt -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
    try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) }
    finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
}
do {
    $first = Read-PrivateText '新密码'
    $second = Read-PrivateText '再次输入'
    $valid = $first.Length -ge 12 -and $first.Length -le 128 -and $first -ceq $second
    if (-not $valid) { Write-Host '需要 12–128 个字符，并且两次输入完全一致，请重试。' }
} until ($valid)
$start = [Diagnostics.ProcessStartInfo]::new()
$start.FileName = (Get-Command node -CommandType Application | Select-Object -First 1).Source
$start.ArgumentList.Add((Join-Path $PSScriptRoot 'provision-desk-password.mjs'))
$start.ArgumentList.Add($OwnerEmail)
$start.UseShellExecute = $false
$start.RedirectStandardInput = $true
$start.StandardInputEncoding = [Text.UTF8Encoding]::new($false)
$proc = [Diagnostics.Process]::Start($start)
try {
    $proc.StandardInput.Write($first)
    $proc.StandardInput.Close()
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0) { throw 'Cloudflare 未确认保存，原密码仍有效。' }
} finally { $first = $null; $second = $null; $proc.Dispose() }
Write-Host 'Cloudflare 已保存密码校验值。可以关闭此窗口。'
