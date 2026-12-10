"""Track the caster's hand in the film of Løvoll and Borger's Cast #1.

    uv venv .trackenv && uv pip install --python .trackenv/bin/python numpy opencv-python-headless
    .trackenv/bin/python scripts/truth-track-grip.py <film.mp4> <stills.png>
        ->  truth/lovoll-borger-2006-cast-1-grip.json

<film.mp4>    FFI's copy of the Cast #1 film, https://player.vimeo.com/video/1133605079
              (960 x 720, 2227 frames; one video frame is one 2 ms capture frame).
<stills.png>  the four printed frames on page 5 of the article's PDF:
              pdfimages -png -f 5 -l 5 FCI_E-L_Rod_Cast_102507.pdf fr   ->  fr-000.png
Neither file is kept in the repo.

What it does, and what checks it:
 1. Registers each printed still (MAV, MCL, RSP, MCF) to the film's background and finds the film
    frame it was taken from. The gaps between those frames must be the article's 27, 47 and 29
    capture frames; that fixes which cast this is and the film's clock.
 2. Tracks the reel by template matching, and the rod's direction over the 6 to 27 cm of rod above it.
 3. Checks the tracked direction against the article's Figure 1 butt angle.
 4. Takes the image scale from the article's chord lengths and the tip positions drawn on the stills.
The hand point is the reel seat on the rod's axis. Motion is taken to be in the camera's plane.
"""
import cv2, json, sys
import numpy as np
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TRUTH = json.loads((ROOT / 'truth/lovoll-borger-2006-cast-1.json').read_text())
film, stills_png = sys.argv[1], sys.argv[2]

cap = cv2.VideoCapture(film); fr = []
while True:
    ok, f = cap.read()
    if not ok: break
    fr.append(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY))
A = np.stack(fr)

# ---- 1. the printed stills in the film ---------------------------------------------------------
P = cv2.imread(stills_png, cv2.IMREAD_GRAYSCALE)                       # 900 x 675, four panels of 450 x 337
PANELS = {'MAV': (0, 0), 'MCL': (450, 0), 'RSP': (0, 338), 'MCF': (450, 338)}
bg = np.median(np.stack([A[n] for n in range(0, len(A), 60)]), axis=0).astype(np.uint8)
sift = cv2.SIFT_create(4000); kb, db = sift.detectAndCompute(bg, None)
X0, X1, Y0, Y1 = 300, 600, 330, 600                                    # arm, hand, reel and lower rod
V = np.stack([cv2.GaussianBlur(np.ascontiguousarray(a[Y0:Y1, X0:X1]), (0, 0), 2.0) for a in A]).astype(np.float32)
V -= V.mean(axis=(1, 2), keepdims=True); V /= np.sqrt((V ** 2).sum(axis=(1, 2), keepdims=True))
REG, STILL = {}, {}
for k, (ox, oy) in PANELS.items():
    panel = P[oy:oy + 337, ox:ox + 450]
    big = cv2.resize(panel, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    mask = np.full(big.shape, 255, np.uint8); mask[540:, :140] = 0      # the caption box
    kp, dp = sift.detectAndCompute(big, mask)
    good = [a for a, b in cv2.BFMatcher().knnMatch(dp, db, k=2) if a.distance < 0.75 * b.distance]
    src = np.float32([kp[g.queryIdx].pt for g in good]) / 2; dst = np.float32([kb[g.trainIdx].pt for g in good])
    M, _ = cv2.estimateAffinePartial2D(src, dst, method=cv2.RANSAC, ransacReprojThreshold=2.0); REG[k] = M
    w = cv2.warpAffine(panel, M, (960, 720), flags=cv2.INTER_CUBIC)
    p = cv2.GaussianBlur(w[Y0:Y1, X0:X1], (0, 0), 1.0).astype(np.float32); p -= p.mean(); p /= np.sqrt((p ** 2).sum())
    c = (V * p).sum(axis=(1, 2)); n = int(c.argmax()); d = c[n - 1] - 2 * c[n] + c[n + 1]
    STILL[k] = float(n + 0.5 * (c[n - 1] - c[n + 1]) / d)
gaps = [STILL['MCL'] - STILL['MAV'], STILL['RSP'] - STILL['MCL'], STILL['MCF'] - STILL['RSP']]
# RSP's frame: the mean of the four stills, each carried to RSP by the article's own event times.
tb = TRUTH['table']
RSP = float(np.mean([STILL[k] - tb[k]['t'] / 0.002 for k in PANELS]))
print('stills at frames', {k: round(v, 1) for k, v in STILL.items()}, '| gaps', np.round(gaps, 1).tolist(), 'against 27, 47, 29 | RSP frame %.1f' % RSP)

# ---- 2. the reel and the rod above it -------------------------------------------------------------
N0, P0, H, S = 300, (402.0, 539.0), 11, 9      # a frame and the reel's centre in it, picked by eye; template and search half-sizes
LO, HI = int(RSP - 0.41 / 0.002) - 8, int(RSP + 0.151 / 0.002) + 8
def patch(img, c): x, y = int(round(c[0])), int(round(c[1])); return img[y - H:y + H + 1, x - H:x + H + 1].astype(np.float32)
def peak(res, loc):
    x, y = loc; dx = dy = 0.0
    if 0 < x < res.shape[1] - 1: a, b, c = res[y, x - 1], res[y, x], res[y, x + 1]; d = a - 2 * b + c; dx = 0.5 * (a - c) / d if d else 0
    if 0 < y < res.shape[0] - 1: a, b, c = res[y - 1, x], res[y, x], res[y + 1, x]; d = a - 2 * b + c; dy = 0.5 * (a - c) / d if d else 0
    return x + dx, y + dy
def follow(frames):
    out = {}; c = P0; tpl = patch(A[N0], P0)
    for n in frames:
        x, y = int(round(c[0])), int(round(c[1])); win = A[n][y - H - S:y + H + S + 1, x - H - S:x + H + S + 1].astype(np.float32)
        res = cv2.matchTemplate(win, tpl, cv2.TM_CCOEFF_NORMED); _, score, _, loc = cv2.minMaxLoc(res); px, py = peak(res, loc)
        c = (x - S + px, y - S + py); out[n] = (c[0], c[1], float(score)); tpl = 0.85 * tpl + 0.15 * patch(A[n], c)
    return out
reel = {**follow(range(N0, HI)), **follow(range(N0, LO - 1, -1))}
K = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)); SS = np.arange(10, 45, 0.5)   # px along the rod from the reel seat
def rodline(n, c, prev):
    x, y, R = int(round(c[0])), int(round(c[1])), 130; x0, y0 = max(0, x - R), max(0, y - R)
    th = cv2.morphologyEx(cv2.GaussianBlur(A[n][y0:y + R, x0:x + R], (3, 3), 0), cv2.MORPH_TOPHAT, K).astype(np.float32)
    best = (-1.0, prev, 0.0)
    for deg in np.arange(prev - 10, prev + 10.01, 0.25):
        t = np.deg2rad(deg); ux, uy = np.cos(t), -np.sin(t); nx, ny = uy, -ux
        for rho in np.arange(-14, 14.01, 0.5):
            px = c[0] - x0 + rho * nx + SS * ux; py = c[1] - y0 + rho * ny + SS * uy
            ok = (px >= 0) & (px < th.shape[1] - 1) & (py >= 0) & (py < th.shape[0] - 1)
            if ok.sum() < 0.8 * len(SS): continue
            v = th[np.round(py[ok]).astype(int), np.round(px[ok]).astype(int)].mean()
            if v > best[0]: best = (float(v), float(deg), float(rho))
    return best
ang = {}
_, a0, _ = max((rodline(N0, reel[N0][:2], g) for g in (40, 55, 70, 85)), key=lambda r: r[0])
for frames in (range(N0, HI), range(N0 - 1, LO - 1, -1)):
    prev = a0
    for n in frames: _, a, rho = rodline(n, reel[n][:2], prev); ang[n] = (a, rho); prev = a
F = np.arange(LO, HI); t = (F - RSP) * 0.002
RX = np.array([reel[n][0] for n in F]); RY = np.array([reel[n][1] for n in F]); SC = np.array([reel[n][2] for n in F])
DEG = np.array([ang[n][0] for n in F]); RHO = np.array([ang[n][1] for n in F])
ar = np.deg2rad(DEG); ux, uy = np.cos(ar), -np.sin(ar); nx, ny = uy, -ux
SX, SY = RX + RHO * nx, RY + RHO * ny                                   # the reel seat on the rod's axis, px

# ---- 3. the tracked direction against Figure 1 ----------------------------------------------------
fa = np.array(TRUTH['figure1']['buttAngleDeg']); m = (t >= fa[0, 0]) & (t <= fa[-1, 0])
d = np.convolve(180 - DEG, np.ones(7) / 7, mode='same')[m] - np.interp(t[m], fa[:, 0], fa[:, 1])
gate = {'meanDeg': round(float(d.mean()), 1), 'scatterDeg': round(float(d.std()), 1)}
print('tracked rod direction minus Figure 1: mean %.1f deg, scatter %.1f deg' % (d.mean(), d.std()))

# ---- 4. scale ------------------------------------------------------------------------------------
# The tip marker at the end of the tip path drawn on each still, read at 8x (panel pixels), and the
# article's chord at that event (Figure 1). The chord runs from the tip to "a point on the rod
# handle"; the four frames agree best with that point about 30 px (0.18 m) up the rod from the seat.
TIPS = {'MAV': (97.0, 45.75), 'MCL': (166.0, 39.0), 'RSP': (318.0, 64.5), 'MCF': (354.25, 113.25)}
chordAt = lambda tt: float(np.interp(tt, *np.array(TRUTH['figure1']['chordM']).T))
scales = {}
for up in (0, 10, 20, 30, 40):
    row = []
    for k, (px, py) in TIPS.items():
        tx, ty = REG[k] @ np.array([px, py, 1.0]); i = int(np.argmin(abs(F - round(STILL[k]))))
        row.append(np.hypot(tx - SX[i] - up * ux[i], ty - SY[i] - up * uy[i]) / chordAt(tb[k]['t']))
    scales[up] = (float(np.mean(row)), float(100 * np.std(row) / np.mean(row)))
print('px per m by handle point (px up the rod: mean, spread %):', {k: (round(a, 1), round(b, 2)) for k, (a, b) in scales.items()})
PXM = round(scales[30][0])

# ---- the path ------------------------------------------------------------------------------------
def smooth(v, half=10):                                                  # a local cubic over 21 frames (42 ms)
    out, dv = np.empty(len(v)), np.empty(len(v))
    for i in range(len(v)):
        lo, hi = max(0, i - half), min(len(v), i + half + 1); c = np.polyfit(t[lo:hi] - t[i], v[lo:hi], 3); out[i], dv[i] = c[-1], c[-2]
    return out, dv
x, vx = smooth(SX / PXM); y, vy = smooth(-SY / PXM)
i0 = int(np.argmin(abs(t - fa[0, 0]))); x -= x[i0]; y -= y[i0]
keep = np.where((t >= -0.41) & (t <= 0.151))[0]
sp = np.hypot(vx, vy); ipk = keep[int(sp[keep].argmax())]; at = lambda tt: int(np.argmin(abs(t - tt)))
summary = {'forwardToRspM': round(float(x[at(0)]), 3), 'downToRspM': round(float(-y[at(0)]), 3), 'peakSpeedMS': round(float(sp[ipk]), 2), 'peakSpeedT': round(float(t[ipk]), 3),
           'speedAt': {k: round(float(sp[at(tb[k]['t'])]), 2) for k in PANELS}, 'rawScatterMm': round(float(1000 * np.std(SX[keep] / PXM - smooth(SX / PXM)[0][keep])), 1)}
print(summary)
out = {
    'id': 'lovoll-borger-2006-cast-1-grip',
    'what': 'The reel seat on the rod axis, tracked in the film of Cast #1. [t from RSP in s, x forward m, y up m, vx, vy m/s], zero at the Figure 1 trace’s first sample. Smoothed with a local cubic over 21 frames.',
    'source': {'film': 'https://player.vimeo.com/video/1133605079', 'host': 'Fly Fishers International, Fly Casting Mechanics Videos', 'stills': 'page 5 of the article PDF'},
    'tracking': {'by': 'scripts/truth-track-grip.py; ours, not the authors’', 'frames': [int(LO), int(HI)], 'reelMatchScoreMin': round(float(SC.min()), 2)},
    'clock': {'secondsPerFrame': 0.002, 'rspFrame': round(RSP, 1), 'stillFrames': {k: round(v, 1) for k, v in STILL.items()}, 'gapsFrames': [round(float(g), 1) for g in gaps], 'articleGapsFrames': [27, 47, 29]},
    'angleGate': {**gate, 'note': 'tracked rod direction (6 to 27 cm above the seat) minus the article’s Figure 1 butt angle. The mean is the difference in the angle’s zero.'},
    'scale': {'pxPerM': PXM, 'handlePointPxUpRod': 30, 'byHandlePoint': {str(k): [round(a, 1), round(b, 2)] for k, (a, b) in scales.items()}, 'uncertainty': 'about 3%: the chord’s handle point is not given'},
    'limits': ['motion out of the camera’s plane is not seen', 'the sim’s hand is the rod’s butt end, a few cm below the reel seat', 'reel-seat scatter about the smoothed path is a few mm'],
    'summary': summary,
    'path': [[round(float(t[i]), 4), round(float(x[i]), 4), round(float(y[i]), 4), round(float(vx[i]), 3), round(float(vy[i]), 3)] for i in keep],
}
(ROOT / 'truth/lovoll-borger-2006-cast-1-grip.json').write_text(json.dumps(out))
