"""Test helper: converts images to and from the raw RGBA format test/run.mjs reads, and makes synthetic
"AI-style" pixel art (a known grid, scaled by an odd factor, slightly uneven, blurred, noisy, JPEG'd).

  python3 test/img.py toraw  in.png out.raw
  python3 test/img.py topng  in.raw out.png [scale]
  python3 test/img.py synth  out_dir
"""
import io, os, random, struct, sys
from PIL import Image, ImageFilter


def toraw(src, dst):
    im = Image.open(src).convert('RGBA')
    with open(dst, 'wb') as f:
        f.write(struct.pack('<II', *im.size) + im.tobytes())


def topng(src, dst, scale=1):
    b = open(src, 'rb').read()
    w, h = struct.unpack('<II', b[:8])
    im = Image.frombytes('RGBA', (w, h), b[8:])
    if scale > 1:
        im = im.resize((w * scale, h * scale), Image.NEAREST)
    im.save(dst)


def art(cw, ch, seed, bg=None):
    """a little random pixel scene: sky bands, hills, blobs, outlined sprites"""
    rnd = random.Random(seed)
    pal = [tuple(rnd.randrange(256) for _ in range(3)) for _ in range(14)]
    im = Image.new('RGB', (cw, ch), bg or pal[0])
    px = im.load()
    if not bg:
        for y in range(ch):
            c = pal[min(3, y * 4 // ch)]
            for x in range(cw):
                px[x, y] = c
        for x in range(cw):
            top = int(ch * 0.6 + 6 * __import__('math').sin(x / 5 + seed))
            for y in range(top, ch):
                px[x, y] = pal[4 + (y - top) // 4 % 3]
    for _ in range(25 if not bg else 6):
        cx, cy, r = rnd.randrange(cw), rnd.randrange(ch), rnd.randrange(2, 7)
        c, o = pal[rnd.randrange(7, 14)], (20, 16, 24)
        if bg:
            cx, cy, r = cw // 2 + rnd.randrange(-6, 7), ch // 2 + rnd.randrange(-6, 7), rnd.randrange(5, 10)
        for y in range(cy - r - 1, cy + r + 2):
            for x in range(cx - r - 1, cx + r + 2):
                if 0 <= x < cw and 0 <= y < ch:
                    d = (x - cx) ** 2 + (y - cy) ** 2
                    if d <= r * r:
                        px[x, y] = c if d < (r - 1) ** 2 else o
    return im


def degrade(im, step, seed, jitter=0.12, blur=0.6, noise=6, q=80):
    """scale cells to `step` px with uneven cell sizes, then blur, noise and JPEG"""
    rnd = random.Random(seed)
    cw, ch = im.size

    def cuts(n):
        xs, acc = [0], 0.0
        for i in range(n):
            acc += step * (1 + rnd.uniform(-jitter, jitter))
            xs.append(round(acc))
        return xs
    xs, ys = cuts(cw), cuts(ch)
    out = Image.new('RGB', (xs[-1], ys[-1]))
    src = im.load()
    for j in range(ch):
        for i in range(cw):
            out.paste(src[i, j], (xs[i], ys[j], xs[i + 1], ys[j + 1]))
    out = out.filter(ImageFilter.GaussianBlur(blur))
    px = out.load()
    for y in range(out.height):
        for x in range(out.width):
            r, g, b = px[x, y]
            n = rnd.randint(-noise, noise)
            px[x, y] = (max(0, min(255, r + n)), max(0, min(255, g + n)), max(0, min(255, b + n)))
    buf = io.BytesIO()
    out.save(buf, 'JPEG', quality=q)
    return Image.open(io.BytesIO(buf.getvalue())).convert('RGB')


def synth(d):
    os.makedirs(d, exist_ok=True)
    cases = [('s8', 96, 64, 8, None), ('s6_25', 80, 80, 6.25, None), ('s4', 128, 96, 4, None),
             ('s11', 48, 48, 11.3, None), ('s3', 160, 120, 3, None), ('sprite8', 40, 40, 8, (245, 245, 245)),
             ('sprite12', 32, 32, 12.5, (90, 200, 120))]
    for i, (name, cw, ch, step, bg) in enumerate(cases):
        a = art(cw, ch, i + 7, bg)
        a.save(f'{d}/{name}_truth.png')
        degrade(a, step, i).save(f'{d}/{name}.png')
        print(name, cw, ch, step)


if __name__ == '__main__':
    cmd = sys.argv[1]
    if cmd == 'toraw':
        toraw(sys.argv[2], sys.argv[3])
    elif cmd == 'topng':
        topng(sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 1)
    elif cmd == 'synth':
        synth(sys.argv[2])
