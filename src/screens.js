// Which monitors get snow. Settings keep only the screens that are switched OFF,
// so a newly connected monitor gets snow by itself.
// Display ids can change after a reconnect or restart, so a screen is remembered by its
// name; monitors with the same name are numbered from left to right.
function describeScreens(displays, primaryId, off) {
  const sorted = displays.slice().sort((a, b) => a.bounds.x - b.bounds.x || a.bounds.y - b.bounds.y);
  const name = (d) => (d.internal ? 'internal' : (d.label || 'screen'));
  const total = {}, seen = {};
  for (const d of sorted) total[name(d)] = (total[name(d)] || 0) + 1;
  const list = sorted.map((d) => {
    const n = name(d);
    seen[n] = (seen[n] || 0) + 1;
    const key = n + '#' + seen[n];
    return {
      id: d.id, key, internal: !!d.internal, label: d.label || '', number: total[n] > 1 ? seen[n] : 0,
      width: d.bounds.width, height: d.bounds.height, primary: d.id === primaryId, on: !off.includes(key), main: false
    };
  });
  // One snowy screen carries the countdown, the music box and most gnomes:
  // the system's main screen, or the first snowy one when that is switched off.
  const main = list.find((s) => s.on && s.primary) || list.find((s) => s.on);
  if (main) main.main = true;
  return list;
}

function toggleScreen(off, key, on) {
  const rest = off.filter((k) => k !== key);
  return on ? rest : rest.concat(key);
}

function screenName(s, t) {
  const base = s.internal ? t.screenBuiltIn : (s.label || t.screen);
  return s.number ? base + ' ' + s.number : base;
}

// The choice is worth showing only with several screens, or to switch the single one back on.
function showScreenChoice(list) { return list.length > 1 || list.some((s) => !s.on); }

const api = { describeScreens, toggleScreen, screenName, showScreenChoice };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.Screens = api;
