"""Fly casting sim logo, option B. Run: uv run --with fonttools python build.py

"sim" is one monoline fly line: the m's last stroke runs out as the rod leg,
turns over in a tight loop, and returns over the word as the fly leg, tapering
like a leader to the fly, which is the dot of the i. In a forward cast the fly
trails at the back of the fly leg, so the placement is the physics, not a pun.
Colour follows the sim: cream letters, the line in the accent cyan, the fly leg
dimming toward the fly as tension falls. "fly casting" is Figtree 600 (OFL),
outlined so the files need no font (600 stacked, 500 inline).
"""
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

BG, CREAM, ACCENT, DIM = '#0a0a0f', '#e6e4d2', '#7fd3e3', '#4f7f8e'
W = 14  # monoline stroke; x-height of "sim" is 80 (y 120 to baseline 200)

S = 'M40,186 C46,196 56,200 70,200 C86,200 96,194 96,182 C96,170 84,164 68,161 C54,158 40,154 40,140 C40,128 48,120 62,120 C74,120 88,123 95,133'
I = 'M124,120 V200'
M = 'M152,200 V140 C152,128 160,120 172,120 C184,120 192,128 192,140 V200 M192,140 C192,128 200,120 212,120 C224,120 232,128 232,140 V188'
FOOT = 'M232,188 Q232,200 246,200'
ROD_LEG = 'M246,200 C292,200 306,140 342,140'
LOOP = 'M342,140 A28,28 0 0 0 342,84'
FLY = (124, 84, 9)

def taper(w=W, tip=1.5, end=132):
    a, b, x0, x1, y = w / 2, max(tip, w * 0.12), 344, end, 84  # x0 overlaps the loop's end by 2 to close the AA seam
    return (f'M{x0},{y - a} C260,{y - a} 200,{y - b} {x1},{y - b} '
            f'A{b},{b} 0 0 0 {x1},{y + b} C200,{y + b} 260,{y + a} {x0},{y + a} Z')

def mark(gid, w=W, fly_r=FLY[2], tip=1.5, end=132):
    # Gradient in user space along the fly leg (x 342 -> 132), offset by gx when translated.
    return f'''<defs><linearGradient id="{gid}" gradientUnits="userSpaceOnUse" x1="342" y1="0" x2="132" y2="0"><stop offset="0" stop-color="{ACCENT}"/><stop offset="1" stop-color="{DIM}"/></linearGradient></defs>
<g fill="none" stroke-width="{w}" stroke-linejoin="round">
<path d="{S}" stroke="{CREAM}" stroke-linecap="round"/>
<path d="{I}" stroke="{CREAM}" stroke-linecap="round"/>
<path d="{M}" stroke="{CREAM}" stroke-linecap="round"/>
<path d="{FOOT}" stroke="{CREAM}"/>
<path d="{ROD_LEG}" stroke="{ACCENT}"/>
<path d="{LOOP}" stroke="{ACCENT}"/>
</g>
<path d="{taper(w, tip, end)}" fill="url(#{gid})"/>
<circle cx="{FLY[0]}" cy="{FLY[1]}" r="{fly_r}" fill="{CREAM}"/>'''

def outline(text, size, x0, base, tracking=0.0, weight=600):
    f = TTFont(f'Figtree-{weight}.ttf'); gs = f.getGlyphSet(); cmap = f.getBestCmap()
    k = size / f['head'].unitsPerEm; x = x0; pen = SVGPathPen(gs)
    for ch in text:
        g = cmap[ord(ch)]
        gs[g].draw(TransformPen(pen, (k, 0, 0, -k, x, base)))
        x += gs[g].width * k + tracking
    return pen.getCommands(), x - tracking - x0

def svg(vb, body, title, bg):
    rect = f'<rect x="{vb[0]}" y="{vb[1]}" width="{vb[2]}" height="{vb[3]}" fill="{BG}"/>' if bg else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{" ".join(map(str, vb))}" role="img" aria-label="{title}">'
            f'<title>{title}</title>{rect}{body}</svg>\n')

T = 'Fly casting sim'
# Stacked: "fly casting" at 40 px spans about the width of "sim", left edges aligned (s outer edge x=33).
d, w = outline('fly casting', 40, 31, 54, 0.5)
stacked = f'<path d="{d}" fill="{CREAM}"/>' + mark('fcs-s')
# Inline: "fly casting" at the same x-height as "sim" (Figtree x-height is 0.5 em), then the mark.
size = 160
d2, w2 = outline('fly casting', size, 0, 200, 2, weight=500)  # 500: stems match the 14 px monoline
shift = w2 + 40 - 33
inline = f'<path d="{d2}" fill="{CREAM}"/><g transform="translate({shift:.1f},0)">' + mark('fcs-i') + '</g>'
# Small cut for heights under ~40 px (the sim's footer): at 28 px the regular
# fly is 1.4 px across and the dot of the i vanishes. Heavier stroke, bigger fly,
# thicker leader end that stops short of the fly, and Figtree 600 to keep the text's weight level with it.
d3, w3 = outline('fly casting', size, 0, 200, 2, weight=600)
shift3 = w3 + 40 - 33
small = f'<path d="{d3}" fill="{CREAM}"/><g transform="translate({shift3:.1f},0)">' + mark('fcs-sm', w=18, fly_r=13, tip=3, end=150) + '</g>'  # leader stops short so the fly stays a dot
for name, vb, body in [('fly-casting-sim-inline-small', (-6, 60, round(shift3 + 396), 184), small), ('fly-casting-sim', (16, 16, 372, 200), stacked),
                       ('fly-casting-sim-inline', (-6, 60, round(shift + 392), 184), inline)]:
    open(f'{name}.svg', 'w').write(svg(vb, body, T, bg=False))
    open(f'{name}-on-dark.svg', 'w').write(svg(vb, body, T, bg=True))
print('stacked text width', round(w, 1), '| inline width', round(shift + 380), 'viewBox h 150')

# ---- Long-line inline variant: the fly leg runs back over "sim" and the fly
# lands on the dot of the i in "casting" (Andy, 2026-12-05). sim's i has no
# dot (Andy: "we have to drop the dot from i"), so the fly is the only one.
import math
def dot_of_i(weight, size, base, tracking, text='fly casting', index=8):
    f = TTFont(f'Figtree-{weight}.ttf'); gs = f.getGlyphSet(); cmap = f.getBestCmap(); k = size / f['head'].unitsPerEm
    from fontTools.pens.recordingPen import DecomposingRecordingPen
    from fontTools.pens.boundsPen import BoundsPen
    x = sum(gs[cmap[ord(c)]].width * k + tracking for c in text[:index])
    rp = DecomposingRecordingPen(gs); gs[cmap[ord('i')]].draw(rp)
    best = None; cur = []
    for op, args in rp.value:
        cur.append((op, args))
        if op in ('closePath', 'endPath'):
            bp = BoundsPen(gs)
            for o, a in cur: getattr(bp, o)(*a)
            if best is None or bp.bounds[3] > best[3]: best = bp.bounds
            cur = []
    x0, y0, x1, y1 = best
    return x + (x0 + x1) / 2 * k, base - (y0 + y1) / 2 * k, (x1 - x0) / 2 * k

def cubic(p0, p1, p2, p3, n=120):
    pts = []
    for j in range(n + 1):
        t = j / n; u = 1 - t
        pts.append(tuple(u**3*a + 3*u*u*t*b + 3*u*t*t*c + t**3*d for a, b, c, d in zip(p0, p1, p2, p3)))
    return pts

def tapered(pts, w0, w1):
    # Polygon around a polyline, half-width easing from w0/2 to w1/2 (ease-in, so it stays line-thick longer).
    L = [0]
    for a, b in zip(pts, pts[1:]): L.append(L[-1] + math.dist(a, b))
    left, right = [], []
    for j, (x, y) in enumerate(pts):
        a = pts[max(j - 1, 0)]; b = pts[min(j + 1, len(pts) - 1)]
        dx, dy = b[0] - a[0], b[1] - a[1]; n = math.hypot(dx, dy) or 1
        t = L[j] / L[-1]; h = (w0 + (w1 - w0) * t**1.6) / 2
        left.append((x - dy / n * h, y + dx / n * h)); right.append((x + dy / n * h, y - dx / n * h))
    ring = left + right[::-1]
    return 'M' + ' L'.join(f'{x:.1f},{y:.1f}' for x, y in ring) + ' Z'

def long_inline(gid, weight, w, sim_fly_r, tip, leg_y, gap, dim=DIM):
    size, base, trk = 160, 200, 2
    d, tw = outline('fly casting', size, 0, base, trk, weight=weight)
    fx, fy, fr = dot_of_i(weight, size, base, trk)
    sh = tw + 40 - 33
    # Hide the font's dot of the i in "casting": the fly replaces it (same centre, same radius).
    hide = f'<circle cx="{fx:.1f}" cy="{fy:.1f}" r="{fr + 1.5:.1f}" fill="{BG}"/>'
    lr = (140 - leg_y) / 2  # loop radius: rod leg arrives at y=140, fly leg leaves at leg_y
    loop = f'M{sh + 342:.1f},140 A{lr},{lr} 0 0 0 {sh + 342:.1f},{leg_y}'
    start = (sh + 344, leg_y)
    end = (fx + fr + gap, fy)
    pts = cubic(start, (sh + 60, leg_y), (fx + 150, leg_y), end) if gap else cubic(start, (sh + 60, leg_y), (fx + 150, leg_y), (fx, fy))
    leg = tapered(pts, w, max(tip, w * 0.12) * 2)
    g = f'''<defs><linearGradient id="{gid}" gradientUnits="userSpaceOnUse" x1="{sh + 342:.1f}" y1="0" x2="{fx:.1f}" y2="0"><stop offset="0" stop-color="{ACCENT}"/><stop offset="1" stop-color="{dim}"/></linearGradient></defs>
<path d="{d}" fill="{CREAM}"/>{hide}
<g transform="translate({sh:.1f},0)" fill="none" stroke-width="{w}" stroke-linejoin="round">
<path d="{S}" stroke="{CREAM}" stroke-linecap="round"/><path d="{I}" stroke="{CREAM}" stroke-linecap="round"/><path d="{M}" stroke="{CREAM}" stroke-linecap="round"/>
<path d="{FOOT}" stroke="{CREAM}"/><path d="{ROD_LEG}" stroke="{ACCENT}"/>
</g>
<path d="{loop}" fill="none" stroke="{ACCENT}" stroke-width="{w}"/>
<path d="{leg}" fill="url(#{gid})"/>
<circle cx="{fx:.1f}" cy="{fy:.1f}" r="{fr * (1.25 if gap else 1.1):.1f}" fill="{CREAM}"/>'''
    return g, sh

for name, kw in [('fly-casting-sim-long', dict(gid='fcs-l', weight=500, w=14, sim_fly_r=0, tip=1.5, leg_y=84, gap=0)),
                 ('fly-casting-sim-long-small', dict(gid='fcs-ls', weight=600, w=18, sim_fly_r=0, tip=4.5, leg_y=80, gap=8, dim='#6aaebf'))]:
    body, sh = long_inline(**kw)
    vb = (-6, 52, round(sh + 386), 192)
    open(f'{name}.svg', 'w').write(svg(vb, body, T, bg=False))
    open(f'{name}-on-dark.svg', 'w').write(svg(vb, body, T, bg=True))
