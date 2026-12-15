"""Draws the background of the Mac .dmg window (build/background.png and background@2x.png).

Window is 640x420 points. The app icon sits at (170, 200), the Applications
shortcut at (470, 200), as set in package.json -> build.dmg.contents.
Each icon stands in a gold frame on a little snow drift, so Finder's dark
label text sits on white snow (like a brush stroke under the label).

Fonts: Comfortaa and Nunito variable TTFs from github.com/google/fonts (OFL).
Usage: python3 scripts/make_dmg_background.py <Comfortaa.ttf> <Nunito.ttf>
"""
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 640, 420
APP, APPS = (170, 200), (470, 200)
NAVY_TOP, NAVY_BOTTOM = (11, 21, 48), (24, 40, 84)
GOLD = (244, 195, 90)
SNOW = (246, 249, 255)
OUT = Path(__file__).resolve().parent.parent / "build"


def font(path, size, weight):
    f = ImageFont.truetype(path, size)
    try:
        f.set_variation_by_axes([weight])
    except Exception:
        pass
    return f


def drift(d, s, cx, cy, w, h, seed):
    """A soft, lumpy snow drift centred on (cx, cy)."""
    rnd = random.Random(seed)
    pts = []
    n = 40
    for i in range(n + 1):
        t = i / n
        x = cx - w / 2 + w * t
        bump = math.sin(t * math.pi) ** 0.6 * h * (0.85 + 0.15 * math.sin(t * 9 + seed))
        bump += rnd.uniform(-1, 1) * h * 0.04
        pts.append((x * s, (cy - bump * 0.55) * s))
    for i in range(n, -1, -1):
        t = i / n
        x = cx - w / 2 + w * t
        pts.append((x * s, (cy + math.sin(t * math.pi) ** 0.6 * h * 0.4) * s))
    d.polygon(pts, fill=SNOW)


def render(s, comfortaa, nunito):
    img = Image.new("RGB", (W * s, H * s))
    px = ImageDraw.Draw(img)
    for y in range(H * s):
        t = y / (H * s)
        px.line([(0, y), (W * s, y)], fill=tuple(int(a + (b - a) * t) for a, b in zip(NAVY_TOP, NAVY_BOTTOM)))

    # Soft glow behind each icon frame.
    glow = Image.new("RGBA", img.size, (0, 0, 0, 0))
    g = ImageDraw.Draw(glow)
    for cx, cy in (APP, APPS):
        g.ellipse([(cx - 95) * s, (cy - 95) * s, (cx + 95) * s, (cy + 95) * s], fill=(120, 150, 230, 55))
    glow = glow.filter(ImageFilter.GaussianBlur(30 * s))
    img.paste(glow, (0, 0), glow)

    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # Falling snowflakes (dots), fewer near the icons so they stay clean.
    rnd = random.Random(7)
    for _ in range(170):
        x, y = rnd.uniform(0, W), rnd.uniform(40, H)
        if any(abs(x - cx) < 85 and abs(y - cy) < 98 for cx, cy in (APP, APPS)):
            continue
        if (abs(x - W / 2) < 90 and 45 < y < 80) or (abs(x - W / 2) < 175 and 330 < y < 378):
            continue
        r = rnd.choice([0.8, 1, 1.2, 1.6, 2.2])
        a = rnd.randint(90, 230)
        d.ellipse([(x - r) * s, (y - r) * s, (x + r) * s, (y + r) * s], fill=(255, 255, 255, a))

    # Garland along the top.
    wire = [(x * s, (14 + 10 * math.sin(x / 640 * math.pi * 4)) * s) for x in range(0, W + 1, 4)]
    d.line(wire, fill=(30, 60, 40, 255), width=2 * s)
    colors = [(235, 72, 72), (80, 200, 110), (90, 150, 255), GOLD]
    for i, x in enumerate(range(20, W, 40)):
        y = 14 + 10 * math.sin(x / 640 * math.pi * 4) + 9
        c = colors[i % 4]
        d.ellipse([(x - 9) * s, (y - 9) * s, (x + 9) * s, (y + 9) * s], fill=c + (60,))
        d.rounded_rectangle([(x - 3) * s, (y - 7) * s, (x + 3) * s, (y - 3) * s], radius=1 * s, fill=(170, 170, 180, 255))
        d.ellipse([(x - 4.5) * s, (y - 4.5) * s, (x + 4.5) * s, (y + 5.5) * s], fill=c + (255,))

    # Gold frames around the icon slots.
    for cx, cy in (APP, APPS):
        d.rounded_rectangle([(cx - 82) * s, (cy - 90) * s, (cx + 82) * s, (cy + 96) * s], radius=18 * s,
                            outline=GOLD + (150,), width=max(1, int(1.5 * s)), fill=(255, 255, 255, 10))

    # Snow drifts under the labels (Finder draws the name at about cy + 80).
    for i, (cx, cy) in enumerate((APP, APPS)):
        drift(d, s, cx, cy + 80, 146, 40, i + 1)

    # Arrow between the icons with the instruction inside.
    ax0, ax1, ay = 262, 378, APP[1]
    body = [(ax0, ay - 15), (ax1 - 24, ay - 15), (ax1 - 24, ay - 28), (ax1, ay), (ax1 - 24, ay + 28), (ax1 - 24, ay + 15), (ax0, ay + 15)]
    d.polygon([(x * s, y * s) for x, y in body], fill=GOLD + (40,), outline=GOLD + (230,), width=max(1, int(1.5 * s)))
    d.text(((ax0 + ax1 - 24) / 2 * s, ay * s), "ПЕРЕТЯГНІТЬ", font=font(nunito, 9 * s, 800), fill=GOLD + (255,), anchor="mm")

    # Title and bilingual hint.
    d.text((W / 2 * s, 62 * s), "Desktop Snow", font=font(comfortaa, 26 * s, 700), fill=SNOW + (255,), anchor="mm")
    d.text((W / 2 * s, 344 * s), "Перетягніть Desktop Snow у папку «Програми»", font=font(nunito, 14 * s, 700),
           fill=SNOW + (235,), anchor="mm")
    d.text((W / 2 * s, 366 * s), "Drag Desktop Snow to Applications", font=font(nunito, 12 * s, 600),
           fill=(190, 205, 235, 220), anchor="mm")

    # Snowy ground along the bottom.
    ground = [(0, H * s)]
    for x in range(0, W + 1, 4):
        ground.append((x * s, (H - 22 - 6 * math.sin(x / 70) - 4 * math.sin(x / 23 + 1)) * s))
    ground.append((W * s, H * s))
    d.polygon(ground, fill=SNOW + (255,))

    img.paste(layer, (0, 0), layer)
    return img


if __name__ == "__main__":
    comfortaa, nunito = sys.argv[1], sys.argv[2]
    render(1, comfortaa, nunito).save(OUT / "background.png", optimize=True)
    render(2, comfortaa, nunito).save(OUT / "background@2x.png", optimize=True)
    print("wrote", OUT / "background.png", OUT / "background@2x.png")
