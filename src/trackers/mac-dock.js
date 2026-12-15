// JXA script run with: osascript -l JavaScript mac-dock.js <parentPid>
// Streams where the Dock bar really is, read through the Accessibility API (System Events),
// so snow can lie exactly on it and stretch while icons are magnified.
// Output lines: {"r":[x,y,width,height]} (global points, top-left origin, like window bounds)
// or {"e":"<error number>"} when the Dock can't be read (e.g. no Accessibility permission).
ObjC.import('Foundation');
ObjC.import('AppKit');

function run(argv) {
  var parentPid = parseInt(argv[0], 10) || 0;
  var out = $.NSFileHandle.fileHandleWithStandardOutput;
  var se = Application('System Events');
  var PAD = 4; // the Dock's glass reaches a little past the outer icon tiles
  var tick = 0, last = '';

  function emit(o) {
    var line = JSON.stringify(o);
    if (line === last && tick % 40 !== 0) return;
    last = line;
    out.writeData($(line + '\n').dataUsingEncoding($.NSUTF8StringEncoding));
  }

  while (true) {
    tick++;
    if (parentPid && tick % 40 === 0) {
      var parent = $.NSRunningApplication.runningApplicationWithProcessIdentifier(parentPid);
      if (!parent || parent.isNil()) return;
    }
    var msg;
    try {
      var list = se.processes.byName('Dock').lists[0];
      var ip = list.uiElements.position();
      var is = list.uiElements.size();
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
        var lp = list.position(), ls = list.size();
        // The list frame is the bar itself when it looks like one.
        if (ls[1] > 20 && ls[1] < 260 && lp[1] <= baseTop + 2 && lp[1] >= baseTop - 40) top = lp[1];
      } catch (e2) {}
      var x0 = minX - PAD, x1 = maxX + PAD;
      msg = { r: [Math.round(x0), Math.round(top), Math.round(x1 - x0), Math.round(bottom - top)] };
    } catch (e) {
      msg = { e: String((e && e.errorNumber) || (e && e.message) || e) };
    }
    emit(msg);
    delay(msg.e ? 3 : 0.08);
  }
}
