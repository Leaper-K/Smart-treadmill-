param(
    [string]$PortName = ""
)

$ErrorActionPreference = "Stop"
$logPath = Join-Path $PSScriptRoot "xv9_capture.log"

# Close Arduino IDE's background serial-monitor helper if it is locking the COM port
Get-Process -Name "serial-monitor" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

if ([string]::IsNullOrWhiteSpace($PortName)) {
    $ports = [System.IO.Ports.SerialPort]::GetPortNames()
    if ($ports -contains "COM7") {
        $PortName = "COM7"
    } elseif ($ports.Count -gt 0) {
        $PortName = $ports[0]
    } else {
        Write-Host "`n[ERROR] No COM ports detected! Plug in the Arduino Uno first." -ForegroundColor Red
        Read-Host "Press Enter to exit"
        exit 1
    }
}

Write-Host "======================================================================" -ForegroundColor Cyan
Write-Host " XV9 Uno Sniffer Logger -> Saving automatically to:" -ForegroundColor Cyan
Write-Host "   $logPath" -ForegroundColor Yellow
Write-Host " Port : $PortName @ 115200 baud" -ForegroundColor Cyan
Write-Host " Usage: Type any marker (IDLE, START, SPD_2.0, STOP, KEY_OUT) + Enter" -ForegroundColor Green
Write-Host "        Press Ctrl+C when finished (file saves automatically!)." -ForegroundColor Green
Write-Host " SAFETY: Ensure laptop AC charger is UNPLUGGED before connecting GND!" -ForegroundColor Red
Write-Host "======================================================================`n" -ForegroundColor Cyan

$port = New-Object System.IO.Ports.SerialPort $PortName, 115200, 'None', 8, 'One'
$port.DtrEnable = $true

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$writer = New-Object System.IO.StreamWriter($logPath, $true, $utf8NoBom)

$sessionHdr = "`n==================== SESSION START $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ($PortName) ====================`n"
$writer.Write($sessionHdr)
$writer.Flush()

$typedBuffer = ""

try {
    $port.Open()
    while ($true) {
        if ($port.BytesToRead -gt 0) {
            $chunk = $port.ReadExisting()
            if ($chunk.Length -gt 0) {
                Write-Host -NoNewline $chunk
                $writer.Write($chunk)
                $writer.Flush()
            }
        }

        while ([Console]::KeyAvailable) {
            $key = [Console]::ReadKey($true)
            if ($key.Key -eq [ConsoleKey]::Enter) {
                if ($typedBuffer.Length -gt 0) {
                    Write-Host ""
                    $port.Write("$typedBuffer`n")
                    $typedBuffer = ""
                }
            } elseif ($key.Key -eq [ConsoleKey]::Backspace) {
                if ($typedBuffer.Length -gt 0) {
                    $typedBuffer = $typedBuffer.Substring(0, $typedBuffer.Length - 1)
                    Write-Host -NoNewline "`b `b"
                }
            } elseif ($key.KeyChar -ge ' ') {
                $typedBuffer += $key.KeyChar
                Write-Host -NoNewline $key.KeyChar
            }
        }

        Start-Sleep -Milliseconds 15
    }
} finally {
    if ($port.IsOpen) {
        $port.Close()
    }
    $writer.Flush()
    $writer.Close()
    Write-Host "`n[SAVED] Capture saved to $logPath" -ForegroundColor Green
}
