# Streams the visible top-level windows (front to back) as JSON lines:
# {"w":[[id,x,y,width,height],...],"fs":true|false,"g":true|false}
# "g": a full-screen game (or a presentation) is in front.
# Coordinates are physical pixels; the app converts them to DIPs.
param([int]$ParentPid = 0)
$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class SnowWin {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int k);
  public static bool MouseDown() { return (GetAsyncKeyState(1) & 0x8000) != 0 || (GetAsyncKeyState(2) & 0x8000) != 0; }
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr h, uint f);
  [DllImport("user32.dll")] public static extern bool GetMonitorInfo(IntPtr m, ref MONITORINFO mi);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("shell32.dll")] public static extern int SHQueryUserNotificationState(out int state);
  [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] public static extern bool CloseHandle(IntPtr h);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] public static extern bool QueryFullProcessImageName(IntPtr h, int flags, StringBuilder name, ref int size);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int s);

  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [StructLayout(LayoutKind.Sequential)] public struct MONITORINFO { public int cbSize; public RECT rcMonitor; public RECT rcWork; public uint dwFlags; }

  public static void Init() {
    try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch { }
  }

  static string ClassOf(IntPtr h) {
    var sb = new StringBuilder(256);
    GetClassName(h, sb, 256);
    return sb.ToString();
  }

  static bool IsShell(string c) {
    return c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd";
  }

  static bool Bounds(IntPtr h, out RECT r) {
    return DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) == 0;
  }

  static bool ForegroundIsFullscreen() {
    IntPtr h = GetForegroundWindow();
    if (h == IntPtr.Zero || IsShell(ClassOf(h))) return false;
    RECT r;
    if (!Bounds(h, out r)) return false;
    var mi = new MONITORINFO();
    mi.cbSize = Marshal.SizeOf(typeof(MONITORINFO));
    if (!GetMonitorInfo(MonitorFromWindow(h, 2), ref mi)) return false;
    return r.L <= mi.rcMonitor.L && r.T <= mi.rcMonitor.T && r.R >= mi.rcMonitor.R && r.B >= mi.rcMonitor.B;
  }

  static uint gamePid = 0; static bool gameIs = false;
  // Games: Direct3D exclusive full screen / presentation mode, or a full-screen window
  // of an app installed by a game launcher (Steam, Epic, GOG, Xbox, Riot, Battle.net, EA, Ubisoft).
  static bool GameInFront(bool fs) {
    int st;
    if (SHQueryUserNotificationState(out st) == 0 && (st == 3 || st == 4)) return true;
    if (!fs) return false;
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    if (pid == gamePid) return gameIs;
    gamePid = pid; gameIs = false;
    IntPtr h = OpenProcess(0x1000, false, pid);
    if (h != IntPtr.Zero) {
      var sb = new StringBuilder(1024); int n = 1024;
      if (QueryFullProcessImageName(h, 0, sb, ref n)) {
        string p = sb.ToString().ToLowerInvariant();
        foreach (var k in new[] { "steamapps", "epic games", "gog galaxy", "gog games", "xboxgames", "windowsapps\\microsoft.minecraft", "riot games", "battle.net", "ea games", "ubisoft", "\\games\\" })
          if (p.Contains(k)) { gameIs = true; break; }
      }
      CloseHandle(h);
    }
    return gameIs;
  }

  public static string Snapshot(uint parentPid) {
    var sb = new StringBuilder("{\"w\":[");
    bool first = true;
    EnumWindows(delegate (IntPtr h, IntPtr l) {
      if (!IsWindowVisible(h) || IsIconic(h)) return true;
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80) != 0) return true;        // WS_EX_TOOLWINDOW
      if ((ex & 0x08000000) != 0) return true;  // WS_EX_NOACTIVATE
      if (GetWindowTextLength(h) == 0) return true;
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pid == parentPid) return true;
      int cloaked;
      if (DwmGetWindowAttribute(h, 14, out cloaked, 4) == 0 && cloaked != 0) return true;
      if (IsShell(ClassOf(h))) return true;
      RECT r;
      if (!Bounds(h, out r)) return true;
      if (r.R - r.L < 80 || r.B - r.T < 40) return true;
      if (!first) sb.Append(',');
      first = false;
      sb.Append('[').Append(h.ToInt64()).Append(',').Append(r.L).Append(',').Append(r.T)
        .Append(',').Append(r.R - r.L).Append(',').Append(r.B - r.T).Append(']');
      return true;
    }, IntPtr.Zero);
    bool fs = ForegroundIsFullscreen();
    sb.Append("],\"fs\":").Append(fs ? "true" : "false");
    if (GameInFront(fs)) sb.Append(",\"g\":true");
    sb.Append('}');
    return sb.ToString();
  }
}
"@

[SnowWin]::Init()
$tick = 0
$last = ''
$still = 0
while ($true) {
  $tick++
  if ($ParentPid -gt 0 -and ($tick % 20) -eq 0) {
    if (-not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { exit }
  }
  try {
    $line = [SnowWin]::Snapshot([uint32]$ParentPid)
    if ($line -ne $last -or ($tick % 20) -eq 0) {
      [Console]::Out.WriteLine($line)
      [Console]::Out.Flush()
    }
    if ($line -eq $last) { $still++ } else { $still = 0; $last = $line }
  } catch { }
  # Power saving: poll fast only while windows move (mouse held or they just changed).
  if ([SnowWin]::MouseDown()) { Start-Sleep -Milliseconds 100 }
  elseif ($still -lt 6) { Start-Sleep -Milliseconds 150 }
  else { Start-Sleep -Milliseconds 500 }
}
