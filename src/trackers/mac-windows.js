// JXA script run with: osascript -l JavaScript mac-windows.js <parentPid>
// One helper process (instead of two) that streams, as JSON lines:
//  - the on-screen app windows, front to back: {"w":[[id,x,y,width,height],...],"fs":false[,"apps":[...]]}
//    Window bounds need no Screen Recording permission (only window titles do).
//  - where the Dock bar really is, read through the Accessibility API (System Events):
//    {"r":[x,y,width,height]} (global points, top-left origin), or {"e":"<error>"} when it
//    can't be read (e.g. no Accessibility permission yet).
// Power saving: it polls fast only while something moves, and slowly when all is still.
ObjC.import('CoreGraphics');
ObjC.import('Foundation');
ObjC.import('AppKit');

function run(argv) {
  var parentPid = parseInt(argv[0], 10) || 0;
  var out = $.NSFileHandle.fileHandleWithStandardOutput;
  var OPTIONS = 1 | 16; // kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements
  var PAD = 4;          // the Dock's glass reaches a little past the outer icon tiles
  var se = null;

  function write(o) {
    out.writeData($(JSON.stringify(o) + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  }
  function now() { return Date.now(); }

  // ----- windows -----
  var winTick = 0, lastList = '', winStill = 0, appCount = -1, dockKick = false;
  function pollWindows() {
    winTick++;
    // An app opening or quitting changes the Dock's width: look at the Dock right away.
    try {
      var n = $.NSWorkspace.sharedWorkspace.runningApplications.count;
      if (n !== appCount) { if (appCount >= 0) dockKick = true; appCount = n; }
    } catch (e) {}
    var list = [], frontPid = 0;
    try {
      var info = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(OPTIONS, 0))) || [];
      for (var i = 0; i < info.length; i++) {
        var w = info[i];
        if (w.kCGWindowLayer !== 0) continue;
        if (w.kCGWindowOwnerPID === parentPid) continue;
        if (w.kCGWindowAlpha === 0) continue;
        var b = w.kCGWindowBounds;
        if (!b || b.Width < 80 || b.Height < 40) continue;
        if (!list.length) frontPid = w.kCGWindowOwnerPID;
        list.push([w.kCGWindowNumber, Math.round(b.X), Math.round(b.Y), Math.round(b.Width), Math.round(b.Height)]);
      }
    } catch (e) {}
    var key = JSON.stringify(list);
    var game = frontIsGame(frontPid, list[0]);
    if (game !== lastGame) { lastGame = game; key += 'g'; }
    var changed = key !== lastList;
    if (changed) { winStill = 0; lastList = key; } else winStill++;
    var msg = { w: list, fs: false };
    if (game) msg.g = true;
    if (winTick % 8 === 1) {
      // Running regular apps (they show in the Dock), used to estimate the Dock width.
      try {
        var apps = $.NSWorkspace.sharedWorkspace.runningApplications;
        var ids = [];
        for (var k = 0; k < apps.count; k++) {
          var a = apps.objectAtIndex(k);
          if (a.activationPolicy === 0 && a.bundleIdentifier && !a.bundleIdentifier.isNil()) ids.push(a.bundleIdentifier.js);
        }
        msg.apps = ids;
      } catch (e) {}
    }
    if (changed || msg.apps || winTick % 20 === 0) write(msg);
  }

  // ----- full-screen games -----
  // A game is in front when the front window fills a whole screen and its app is a game
  // (App Store category "games", or it lives in a Steam / game launcher folder).
  var lastGame = false, gameCache = {};
  function frontIsGame(pid, win) {
    if (!pid || !win) return false;
    try {
      var screens = $.NSScreen.screens, full = false;
      for (var s = 0; s < screens.count; s++) {
        var f = screens.objectAtIndex(s).frame;
        if (Math.abs(win[3] - f.size.width) <= 2 && Math.abs(win[4] - f.size.height) <= 2) full = true;
      }
      if (!full) return false;
      if (pid in gameCache) return gameCache[pid];
      var app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(pid);
      var isGame = false;
      if (app && !app.isNil()) {
        var url = app.bundleURL, p = url && !url.isNil() ? url.path.js : '';
        if (/steamapps|\/Steam\/|Epic Games|GOG Galaxy|Battle\.net|Riot Games|CrossOver|Minecraft/i.test(p)) isGame = true;
        var bundle = p ? $.NSBundle.bundleWithPath(p) : null;
        if (!isGame && bundle && !bundle.isNil()) {
          var cat = bundle.objectForInfoDictionaryKey('LSApplicationCategoryType');
          if (cat && !cat.isNil() && /games/i.test(cat.js)) isGame = true;
        }
      }
      gameCache[pid] = isGame;
      return isGame;
    } catch (e) { return false; }
  }

  // ----- Dock -----
  var dockLast = '', dockRect = null, dockStill = 0, dockErr = false, dockTick = 0;
  function pollDock() {
    dockTick++;
    var msg;
    try {
      if (!se) se = Application('System Events');
      var dockList = se.processes.byName('Dock').lists[0];
      var ip = dockList.uiElements.position();
      var is = dockList.uiElements.size();
      var minX = 1e9, maxX = -1e9, baseTop = -1e9, bottom = -1e9;
      for (var i = 0; i < ip.length; i++) {
        if (!ip[i] || !is[i] || is[i][0] <= 0 || is[i][1] <= 0) continue;
        minX = Math.min(minX, ip[i][0]);
        maxX = Math.max(maxX, ip[i][0] + is[i][0]);
        // Magnified icons grow upwards, so the lowest top edge is the resting row.
        baseTop = Math.max(baseTop, ip[i][1]);
        bottom = Math.max(bottom, ip[i][1] + is[i][1]);
      }
      if (minX > maxX) throw { errorNumber: 'empty' };
      var top = baseTop - PAD;
      try {
        var lp = dockList.position(), ls = dockList.size();
        // The list frame is the bar itself when it looks like one.
        if (ls[1] > 20 && ls[1] < 260 && lp[1] <= baseTop + 2 && lp[1] >= baseTop - 40) top = lp[1];
      } catch (e2) {}
      var x0 = minX - PAD, x1 = maxX + PAD;
      msg = { r: [Math.round(x0), Math.round(top), Math.round(x1 - x0), Math.round(bottom - top)] };
    } catch (e) {
      msg = { e: String((e && e.errorNumber) || (e && e.message) || e) };
    }
    dockErr = !!msg.e;
    var line = JSON.stringify(msg);
    if (msg.r) {
      if (line === dockLast) dockStill++; else dockStill = 0;
      dockRect = msg.r;
    }
    if (line !== dockLast || dockTick % 30 === 0) write(msg);
    dockLast = line;
  }

  // Follow the Dock closely only while the pointer is near it (icons magnify) or it just moved:
  // every read wakes the Dock process.
  function dockDelay() {
    if (dockErr) return 3000;
    if (dockStill < 15) return 80;
    try {
      var loc = $.NSEvent.mouseLocation;
      var h0 = $.NSScreen.screens.objectAtIndex(0).frame.size.height;
      var mx = loc.x, my = h0 - loc.y, r = dockRect;
      if (r && mx > r[0] - 200 && mx < r[0] + r[2] + 200 && my > r[1] - 160) return 80;
    } catch (e) { return 80; }
    return 350;
  }

  // Windows move while a mouse button is held (dragging) or right after a change.
  function winDelay() {
    var pressed = 0;
    try { pressed = $.NSEvent.pressedMouseButtons; } catch (e) {}
    if (pressed) return 100;
    return winStill < 6 ? 150 : 500;
  }

  var nextWin = 0, nextDock = 0, loops = 0;
  while (true) {
    loops++;
    if (parentPid && loops % 40 === 0) {
      var parent = $.NSRunningApplication.runningApplicationWithProcessIdentifier(parentPid);
      if (!parent || parent.isNil()) return;
    }
    var t = now();
    if (t >= nextWin) { pollWindows(); nextWin = now() + winDelay(); }
    t = now();
    if (dockKick) { dockKick = false; dockStill = 0; nextDock = t; }
    if (t >= nextDock) { pollDock(); nextDock = now() + dockDelay(); }
    var wait = Math.max(20, Math.min(nextWin, nextDock) - now());
    delay(wait / 1000);
  }
}
