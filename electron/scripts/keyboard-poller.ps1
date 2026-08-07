# Global keyboard poller + foreground window rect query (ASCII only)
# Output lines:
#   K         - a key was pressed (keydown transition)
#   W x y w h - foreground window rect (screen coords, physical pixels)
# When app forces device scale = 1, physical pixels == logical pixels, so these
# coords match Electron's coordinate space directly.
# Crash-proof: any single query failure does NOT kill the loop.
# NOTE: output uses plain string concatenation (NOT the -f format operator) and
# forces AutoFlush, because the -f operator inside a method call only receives the
# first argument (commas are parsed as method-arg separators) and throws a
# FormatException, and pipe buffering would otherwise delay lines until exit.

try {
  Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
[StructLayout(LayoutKind.Sequential)]
public struct RECT { public int Left, Top, Right, Bottom; }
public class WinApiPoller {
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vKey);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
}
"@
} catch {
  [Console]::Error.WriteLine("ADD_TYPE_FAILED: " + $_.Exception.Message)
  exit 1
}

# Force stdout to flush every WriteLine so the Node parent receives K/W in real time
# (otherwise pipe buffering can hold lines until the process exits).
try { [Console]::Out.AutoFlush = $true } catch { }

$prev = $false
$loop = 0
while ($true) {
  $down = $false
  for ($i = 8; $i -lt 256; $i++) {
    $st = [WinApiPoller]::GetAsyncKeyState($i)
    if (($st -band 0x8001) -ne 0) { $down = $true; break }
  }
  if ($down -and -not $prev) {
    [Console]::Out.WriteLine("K")
  }
  $prev = $down
  $loop++
  if ($loop % 5 -eq 0) {
    try {
      $hwnd = [WinApiPoller]::GetForegroundWindow()
      $r = New-Object RECT
      if ([WinApiPoller]::GetWindowRect($hwnd, [ref]$r)) {
        $w = $r.Right - $r.Left
        $h = $r.Bottom - $r.Top
        [Console]::Out.WriteLine("W " + $r.Left + " " + $r.Top + " " + $w + " " + $h)
      }
    } catch {
      [Console]::Error.WriteLine("W_ERR: " + $_.Exception.Message)
    }
  }
  Start-Sleep -Milliseconds 100
}
