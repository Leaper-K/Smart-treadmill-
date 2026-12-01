param(
    [string]$PortName = ""
)

$ErrorActionPreference = "Stop"
$logPath = Join-Path $PSScriptRoot "xv9_mitm_test.log"

Get-Process -Name "serial-monitor" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 300

if ([string]::IsNullOrWhiteSpace($PortName)) {
    $ports = [System.IO.Ports.SerialPort]::GetPortNames()
    if ($ports -contains "COM7") {
        $PortName = "COM7"
    } elseif ($ports.Count -gt 0) {
        $PortName = $ports[0]
    } else {
        Write-Host "`n[ERROR] No COM ports found! Plug in the Arduino Uno first." -ForegroundColor Red
        Read-Host "Press Enter to exit"
        exit 1
    }
}

$port = New-Object System.IO.Ports.SerialPort $PortName, 115200, 'None', 8, 'One'
$port.DtrEnable = $true

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$writer = New-Object System.IO.StreamWriter($logPath, $true, $utf8NoBom)
$writer.WriteLine("`n==================== OPTION 2 MITM SESSION $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ($PortName) ====================")
$writer.Flush()

$state = @{
    MODE   = "CONSOLE"
    KEY    = "0"
    MCB    = "0"
    HB     = "0"
    SPD    = "0.0"
    TGT    = "0.0"
    INC    = "0"
    D2     = "0"
    E2     = "0"
    D3     = "0"
    E3     = "0"
    TIME   = "0"
    DISTM  = "0"
}

$events = New-Object System.Collections.Generic.List[string]
$lineBuffer = ""
$typedCmd = ""

function Draw-Dashboard {
    [Console]::SetCursorPosition(0, 0)
    $sec = [int]$state.TIME
    $mm = [math]::Floor($sec / 60).ToString("00")
    $ss = ($sec % 60).ToString("00")
    $km = ([double]$state.DISTM / 1000.0).ToString("0.00")

    $keyText   = if ($state.KEY -eq "1") { " ENGAGED (IN) " } else { " PULLED / OFF " }
    $keyColor  = if ($state.KEY -eq "1") { "Green" } else { "Red" }
    $mcbText   = if ($state.MCB -eq "1") { " OK ($($state.HB) us)  " } else { " OFFLINE      " }
    $mcbColor  = if ($state.MCB -eq "1") { "Green" } else { "Yellow" }
    $modeText  = if ($state.MODE -eq "LAPTOP") { " LAPTOP MITM ACTIVE " } else { " CONSOLE PASS-THRU  " }
    $modeColor = if ($state.MODE -eq "LAPTOP") { "Magenta" } else { "Cyan" }

    Write-Host "======================================================================" -ForegroundColor Cyan
    Write-Host "   EVERLAST XV9 — OPTION 2 ACTIVE MITM CONTROLLER (Uno D2->D4 $PortName) " -ForegroundColor Cyan
    Write-Host "   SAFETY: Laptop on BATTERY ONLY! Press [ESC] anytime for instant STOP" -ForegroundColor Yellow
    Write-Host "======================================================================" -ForegroundColor Cyan
    Write-Host -NoNewline "   KEY: "
    Write-Host -NoNewline $keyText -ForegroundColor $keyColor
    Write-Host -NoNewline " | MCB: "
    Write-Host -NoNewline $mcbText -ForegroundColor $mcbColor
    Write-Host -NoNewline " | CTRL: "
    Write-Host $modeText -ForegroundColor $modeColor
    Write-Host ""
    Write-Host "   +----------------------------+   +----------------------------+" -ForegroundColor DarkGray
    Write-Host -NoNewline "   |  MOTOR SPD: " -ForegroundColor DarkGray
    Write-Host -NoNewline ("{0,7} km/h" -f $state.SPD) -ForegroundColor White
    Write-Host -NoNewline "   |   |  INCLINE  : " -ForegroundColor DarkGray
    Write-Host -NoNewline ("Level {0,-6}" -f $state.INC) -ForegroundColor White
    Write-Host "   |" -ForegroundColor DarkGray
    Write-Host -NoNewline "   |  TARGET   : " -ForegroundColor DarkGray
    Write-Host -NoNewline ("{0,7} km/h" -f $state.TGT) -ForegroundColor Cyan
    Write-Host -NoNewline "   |   |  TIME/DIST: " -ForegroundColor DarkGray
    Write-Host -NoNewline ("{0}:{1} {2}km" -f $mm, $ss, $km).PadRight(12) -ForegroundColor Green
    Write-Host "   |" -ForegroundColor DarkGray
    Write-Host "   +----------------------------+   +----------------------------+" -ForegroundColor DarkGray
    Write-Host ("   LIVE PINS -> D2(Con): {0} ({1} edges) | D3(Mcb): {2} ({3} edges)   " -f $(if($state.D2 -eq "1"){"HIGH"}else{"LOW "}), $state.E2, $(if($state.D3 -eq "1"){"HIGH"}else{"LOW "}), $state.E3) -ForegroundColor Gray
    Write-Host "   Commands: START | SPD 2.5 | SPD 5.0 | INC 3 | INC 0 | STOP | CON" -ForegroundColor Cyan
    Write-Host "----------------------------------------------------------------------" -ForegroundColor DarkGray

    for ($i = 0; $i -lt 9; $i++) {
        if ($i -lt $events.Count) {
            $ev = $events[$i]
            if ($ev.Length -gt 68) { $ev = $ev.Substring(0, 68) }
            Write-Host ("  " + $ev.PadRight(68)) -ForegroundColor White
        } else {
            Write-Host (" " * 70)
        }
    }

    Write-Host "----------------------------------------------------------------------" -ForegroundColor DarkGray
    Write-Host (" Command ([ESC]=STOP, Ctrl+C=Exit) > " + $typedCmd.PadRight(30)) -ForegroundColor Yellow
}

Clear-Host
[Console]::CursorVisible = $false

try {
    $port.Open()
    Draw-Dashboard

    while ($true) {
        if ($port.BytesToRead -gt 0) {
            $lineBuffer += $port.ReadExisting()
            while ($lineBuffer.Contains("`n")) {
                $nlIdx = $lineBuffer.IndexOf("`n")
                $line = $lineBuffer.Substring(0, $nlIdx).Trim()
                $lineBuffer = $lineBuffer.Substring($nlIdx + 1)

                if ($line.StartsWith("[TEL] ")) {
                    $tokens = $line.Substring(6).Split(' ')
                    foreach ($t in $tokens) {
                        $kv = $t.Split('=')
                        if ($kv.Length -eq 2) {
                            $state[$kv[0]] = $kv[1]
                        }
                    }
                    Draw-Dashboard
                } elseif ($line.Length -gt 0) {
                    $stamp = Get-Date -Format "HH:mm:ss"
                    $entry = "[$stamp] $line"
                    $writer.WriteLine($entry)
                    $writer.Flush()
                    $events.Insert(0, $entry)
                    while ($events.Count -gt 9) { $events.RemoveAt(9) }
                    Draw-Dashboard
                }
            }
        }

        while ([Console]::KeyAvailable) {
            $k = [Console]::ReadKey($true)
            if ($k.Key -eq [ConsoleKey]::Escape) {
                $port.Write("STOP`n")
                $typedCmd = ""
                Draw-Dashboard
            } elseif ($k.Key -eq [ConsoleKey]::Enter) {
                if ($typedCmd.Length -gt 0) {
                    $writer.WriteLine("[USER CMD] $typedCmd")
                    $writer.Flush()
                    $port.Write("$typedCmd`n")
                    $typedCmd = ""
                    Draw-Dashboard
                }
            } elseif ($k.Key -eq [ConsoleKey]::Backspace) {
                if ($typedCmd.Length -gt 0) {
                    $typedCmd = $typedCmd.Substring(0, $typedCmd.Length - 1)
                    Draw-Dashboard
                }
            } elseif ($k.KeyChar -ge ' ') {
                $typedCmd += $k.KeyChar
                Draw-Dashboard
            }
        }

        Start-Sleep -Milliseconds 20
    }
} finally {
    [Console]::CursorVisible = $true
    if ($port.IsOpen) { $port.Close() }
    $writer.Flush()
    $writer.Close()
    Write-Host "`n[SAVED] MitM test log saved to $logPath" -ForegroundColor Green
}
