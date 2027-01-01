// Pixel-art gnome with a shovel: our own 16x16 sprite.
(function (root) {
  const WALK_A = [
    '.....H..........',
    '....HH..........',
    '....HHH.......T.',
    '...HHHH.......T.',
    '...HHHHH......T.',
    '..WHHHHHW.....T.',
    '..SSESSES.....T.',
    '..SSSNNSS.....T.',
    '..WWWWWWW.....T.',
    '.CWWWWWWWC...CT.',
    '.CCWWWWWCCCCCCT.',
    '.CCBBbBBCC...MMM',
    '..CCCCCCC....MMM',
    '..PPP.PPP.....M.',
    '..PPP.PPP.......',
    '.KKKK.KKKK......'
  ];
  const WALK_B = WALK_A.slice(0, 13).concat([
    '...PPPPP......M.',
    '...PP.PP........',
    '..KKKKKKK.......'
  ]);
  const DIG = [
    '.....H..........',
    '....HH..........',
    '....HHH.........',
    '...HHHH.........',
    '...HHHHH........',
    '..WHHHHHW.......',
    '..SSESSES.......',
    '..SSSNNSS.......',
    '..WWWWWWW.......',
    '.CWWWWWWWC......',
    '.CCWWWWWCCCC....',
    '.CCBBbBBCC..T...',
    '..CCCCCCC....T..',
    '..PPP.PPP....MMM',
    '..PPP.PPP....MMM',
    '.KKKK.KKKK......'
  ];
  // Frames without the shovel (columns 10-15 hold it).
  const noTool = (rows) => rows.map((r) => r.slice(0, 10).replace(/[TM]/g, '.') + '......');
  const put = (rows, y, x, ch) => { rows[y] = rows[y].slice(0, x) + ch + rows[y].slice(x + ch.length); };
  // Throwing: one arm up with a snowball.
  const THROW = noTool(WALK_A);
  put(THROW, 1, 11, 'OO'); put(THROW, 2, 10, 'OOO'); put(THROW, 3, 10, 'S');
  for (let y = 4; y <= 8; y++) put(THROW, y, 10, 'C');
  // Happy (petted): both arms up.
  const HAPPY = noTool(WALK_A);
  put(HAPPY, 4, 0, 'S'); put(HAPPY, 4, 10, 'S');
  for (let y = 5; y <= 8; y++) { put(HAPPY, y, 0, 'C'); put(HAPPY, y, 10, 'C'); }
  // Patting a snowman: arms forward and down.
  const PAT = noTool(WALK_A);
  put(PAT, 10, 9, 'CCC'); put(PAT, 11, 11, 'S');
  // Asleep: sitting in the snow, eyes shut, hat drooping.
  const SLEEP = ['................', '................', '................', '.........HH.....', '.....HHHHHH.....']
    .concat(noTool(WALK_A).slice(4, 13).map((r) => r.replace(/E/g, 'e')))
    .concat(['.KKPPPPPPPKK....', '.KK.......KK....']);
  const BASE = { W: '#F4F4F4', S: '#F2C29B', N: '#E08A6A', E: '#1A1A1A', B: '#2A1A10', b: '#F4C35A', P: '#5A3A22', K: '#2A2A2A', T: '#8B5A2B', M: '#B8C2CC', O: '#FFFFFF', e: '#9A6A50' };
  const VARIANTS = [
    { H: '#3B6FD8', C: '#C8413B' },
    { H: '#3FA472', C: '#6A4BB8' },
    { H: '#C8413B', C: '#2F7FC1' },
    { H: '#E39B2D', C: '#3FA472' }
  ];

  function draw(map, colors, scale) {
    const c = document.createElement('canvas');
    c.width = 16 * scale; c.height = 16 * scale;
    const g = c.getContext('2d');
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const k = map[y][x];
      if (k === '.') continue;
      g.fillStyle = colors[k];
      g.fillRect(x * scale, y * scale, scale, scale);
    }
    return c;
  }

  root.makeGnomeSprites = function (scale) {
    return VARIANTS.map((v) => {
      const colors = Object.assign({}, BASE, v);
      return { walkA: draw(WALK_A, colors, scale), walkB: draw(WALK_B, colors, scale), dig: draw(DIG, colors, scale),
        toss: draw(THROW, colors, scale), happy: draw(HAPPY, colors, scale), pat: draw(PAT, colors, scale), sleep: draw(SLEEP, colors, scale) };
    });
  };
})(this);
