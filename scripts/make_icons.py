import math, sys
from PIL import Image, ImageDraw
out = sys.argv[1]

def snowflake(d, cx, cy, r, color, width):
    for i in range(6):
        a = math.pi/2 + i*math.pi/3
        x2, y2 = cx + r*math.cos(a), cy - r*math.sin(a)
        d.line([(cx, cy), (x2, y2)], fill=color, width=width)
        for s in (-1, 1):
            bx, by = cx + 0.6*r*math.cos(a), cy - 0.6*r*math.sin(a)
            b = a + s*math.pi/4
            d.line([(bx, by), (bx + 0.28*r*math.cos(b), by - 0.28*r*math.sin(b))], fill=color, width=width)
        cxw = width//2
    d.ellipse([cx-width, cy-width, cx+width, cy+width], fill=color)

def app_icon(S=1024):
    img = Image.new('RGBA', (S, S), (0,0,0,0))
    d = ImageDraw.Draw(img)
    m = int(S*0.09)
    d.rounded_rectangle([m, m, S-m, S-m], radius=int(S*0.2), fill=(14, 28, 62, 255))
    # snow cap on top
    cap = [(m, m+int(S*0.16))]
    for i in range(0, 41):
        x = m + (S-2*m)*i/40
        y = m + int(S*0.04) - int(S*0.025*math.sin(i*0.7)) 
        cap.append((x, y))
    cap.append((S-m, m+int(S*0.16)))
    mask = Image.new('L', (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([m, m, S-m, S-m], radius=int(S*0.2), fill=255)
    capimg = Image.new('RGBA', (S, S), (0,0,0,0))
    cd = ImageDraw.Draw(capimg)
    cd.rectangle([m, m, S-m, m+int(S*0.12)], fill=(247, 250, 255, 255))
    for i in range(14):
        x = m + int(S*0.05) + i*(S-2*m-int(S*0.1))/13
        cd.ellipse([x-S*0.045, m+S*0.07, x+S*0.045, m+S*0.07+S*0.09*(0.7+0.3*math.sin(i*1.9))], fill=(247,250,255,255))
    img.paste(capimg, (0,0), Image.composite(capimg.split()[3], Image.new('L',(S,S),0), mask))
    snowflake(d, S/2, S*0.56, S*0.27, (244, 195, 90, 255), int(S*0.035))
    return img

def tray(size, color):
    S = size*8
    img = Image.new('RGBA', (S, S), (0,0,0,0))
    d = ImageDraw.Draw(img)
    snowflake(d, S/2, S/2, S*0.45, color, int(S*0.11))
    return img.resize((size, size), Image.LANCZOS)

icon = app_icon()
icon.save(f'{out}/icon.png')
icon.save(f'{out}/icon.icns')
icon.save(f'{out}/icon.ico', sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
tray(16, (0,0,0,255)).save(f'{out}/trayTemplate.png')
tray(32, (0,0,0,255)).save(f'{out}/trayTemplate@2x.png')
t = tray(32, (244,195,90,255))
t.save(f'{out}/tray.png')
t.save(f'{out}/tray.ico', sizes=[(16,16),(24,24),(32,32)])
