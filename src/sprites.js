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
  const BASE = { W: '#F4F4F4', S: '#F2C29B', N: '#E08A6A', E: '#1A1A1A', B: '#2A1A10', b: '#F4C35A', P: '#5A3A22', K: '#2A2A2A', T: '#8B5A2B', M: '#B8C2CC' };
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
      return { walkA: draw(WALK_A, colors, scale), walkB: draw(WALK_B, colors, scale), dig: draw(DIG, colors, scale) };
    });
  };
})(this);
