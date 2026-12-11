// JXA script run with: osascript -l JavaScript mac-windows.js <parentPid>
// Streams the on-screen app windows (front to back) as JSON lines:
// {"w":[[id,x,y,width,height],...],"fs":false}
// Window bounds need no Screen Recording permission (only window titles do).
ObjC.import('CoreGraphics');
ObjC.import('Foundation');
ObjC.import('AppKit');

function run(argv) {
  var parentPid = parseInt(argv[0], 10) || 0;
  var out = $.NSFileHandle.fileHandleWithStandardOutput;
  var OPTIONS = 1 | 16; // kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements
  var tick = 0;
  while (true) {
    tick++;
    if (parentPid && tick % 20 === 0) {
      var parent = $.NSRunningApplication.runningApplicationWithProcessIdentifier(parentPid);
      if (!parent || parent.isNil()) return;
    }
    var list = [];
    try {
      var info = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo(OPTIONS, 0))) || [];
      for (var i = 0; i < info.length; i++) {
        var w = info[i];
        if (w.kCGWindowLayer !== 0) continue;
        if (w.kCGWindowOwnerPID === parentPid) continue;
        if (w.kCGWindowAlpha === 0) continue;
        var b = w.kCGWindowBounds;
        if (!b || b.Width < 80 || b.Height < 40) continue;
        list.push([w.kCGWindowNumber, Math.round(b.X), Math.round(b.Y), Math.round(b.Width), Math.round(b.Height)]);
      }
    } catch (e) {}
    var msg = { w: list, fs: false };
    if (tick % 10 === 1) {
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
    var line = JSON.stringify(msg) + '\n';
    out.writeData($(line).dataUsingEncoding($.NSUTF8StringEncoding));
    delay(0.15);
  }
}
