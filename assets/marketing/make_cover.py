# -*- coding: utf-8 -*-
"""墨分四家 — 诗人大比拼 公众号封面 (2.35:1)"""
import numpy as np
from scipy.ndimage import gaussian_filter
from PIL import Image, ImageDraw, ImageFont

rng = np.random.default_rng(20260722)

S = 2                      # supersample factor
W, H = 1175*S, 500*S       # 2.35:1

# ---- palette ----
PAPER_TOP = np.array([244, 237, 219])   # warm ivory
PAPER_BOT = np.array([234, 224, 201])
INK       = np.array([26, 23, 20])      # warm near-black
CINNABAR  = np.array([168, 46, 38])     # 朱砂

def fractal_noise(shape, octaves=5, persistence=0.55, seed=0):
    r = np.random.default_rng(seed)
    h, w = shape
    out = np.zeros(shape, np.float32)
    amp, tot = 1.0, 0.0
    for o in range(octaves):
        step = 2**(octaves-o)
        gh, gw = max(2, h//step), max(2, w//step)
        grid = r.random((gh, gw)).astype(np.float32)
        img = np.asarray(Image.fromarray((grid*255).astype(np.uint8)).resize((w, h), Image.BICUBIC), np.float32)/255
        out += img*amp
        tot += amp
        amp *= persistence
    out /= tot
    return (out-out.min())/(out.max()-out.min()+1e-9)

# ---------------- paper ----------------
yy = np.linspace(0, 1, H)[:, None]
base = (PAPER_TOP[None, None]*(1-yy[..., None]) + PAPER_BOT[None, None]*yy[..., None])
paper = np.repeat(base, W, axis=1).astype(np.float32)

# fiber grain
fib = fractal_noise((H, W), octaves=6, seed=1)
paper += (fib[..., None]-0.5) * 14
# faint horizontal laid lines (宣纸帘纹)
lines = (np.sin(np.arange(W)/S*0.55)*0.5+0.5)[None, :, None]
paper -= lines*3.0
# organic tea stains
stain = fractal_noise((H, W), octaves=4, seed=7)
stain = np.clip((stain-0.62)/0.38, 0, 1)
paper -= stain[..., None]*np.array([16, 20, 26])*0.6
# vignette
xxg, yyg = np.meshgrid(np.linspace(-1, 1, W), np.linspace(-1, 1, H))
vig = 1 - (xxg**2*0.10 + yyg**2*0.22)
paper *= vig[..., None]
paper = np.clip(paper, 0, 255)

ink_cov = np.zeros((H, W), np.float32)   # accumulated ink coverage 0..1

def stamp(cov):
    global ink_cov
    ink_cov = 1 - (1-ink_cov)*(1-cov)

def ink_column(cx, top, bot, width, seed, strength=1.0, dryness=0.35):
    """A vertical brush wash column with wet bleed + flying-white."""
    x = np.arange(W); y = np.arange(H)
    X, Y = np.meshgrid(x, y)
    # tapering vertical body
    t = np.clip((Y-top)/(bot-top), 0, 1)
    halfw = width*(0.42 + 0.75*np.sin(t*np.pi)**0.8)     # brush belly, tapered head/tail
    ty = np.clip((y-top)/(bot-top), 0, 1)
    wander = np.sin(ty*np.pi*1.3+seed)*width*0.9 + (fractal_noise((H,1),octaves=4,seed=seed+70)[:,0]-0.5)*width*1.4
    cxv = cx + wander[:,None]
    body = np.clip(1 - np.abs(X-cxv)/(halfw+1e-6), 0, 1)
    body = np.where((Y>=top)&(Y<=bot), body, 0)
    body = body**1.3
    # edge turbulence -> ragged bleeding
    n = fractal_noise((H, W), octaves=6, seed=seed)
    body *= (0.55 + 0.9*n)
    body = np.clip(body, 0, 1)
    # wet halo: blur a bit, then darker concentrated core
    halo = gaussian_filter(body, sigma=6*S)*0.5
    core = np.clip(body*1.4-0.25, 0, 1)
    col = np.clip(core + halo*0.7, 0, 1)
    # flying white (飞白) dry streaks
    dry = fractal_noise((H, W), octaves=7, seed=seed+50)
    streak = (np.sin(X*0.9/S + n*6)*0.5+0.5)
    col *= (1 - dryness*np.clip((dry*streak-0.35)/0.65, 0, 1))
    stamp(np.clip(col*strength, 0, 1))

# four poet columns: same ink, four voices (焦浓重淡)
cols = [
    dict(cx=int(W*0.470), strength=0.62, width=30*S, dryness=0.50, seed=11),  # 淡·白居易 (plain)
    dict(cx=int(W*0.585), strength=0.80, width=26*S, dryness=0.30, seed=12),  # 清·李清照 (slender)
    dict(cx=int(W*0.705), strength=1.00, width=40*S, dryness=0.22, seed=13),  # 浓·苏轼 (bold)
    dict(cx=int(W*0.835), strength=0.72, width=24*S, dryness=0.42, seed=14),  # 焦·对手
]
for c in cols:
    ink_column(c['cx'], int(H*0.16), int(H*0.90), c['width'], c['seed'],
               strength=c['strength'], dryness=c['dryness'])

# a single loose ink splash near title for energy
def splash(cx, cy, r, seed, strength=0.5):
    X, Y = np.meshgrid(np.arange(W), np.arange(H))
    d = np.sqrt(((X-cx)/1.0)**2 + ((Y-cy)/1.15)**2)
    m = np.clip(1-d/r, 0, 1)
    n = fractal_noise((H, W), octaves=6, seed=seed)
    m = np.clip(m*(0.4+1.1*n)-0.15, 0, 1)
    m = gaussian_filter(m, sigma=2*S)
    stamp(m*strength)
splash(int(W*0.205), int(H*0.30), 120*S, 33, 0.20)

# tiny scattered ink droplets
for _ in range(90):
    dx, dy = rng.integers(int(W*0.42), int(W*0.90)), rng.integers(int(H*0.10), int(H*0.94))
    rr = rng.integers(1, 4)*S
    X, Y = np.meshgrid(np.arange(W), np.arange(H))
    d = (X-dx)**2+(Y-dy)**2
    stamp(np.clip(1-d/(rr*rr), 0, 1)*rng.uniform(0.1, 0.4))

# composite ink over paper
ink_cov = gaussian_filter(ink_cov, sigma=0.6*S)
img = paper*(1-ink_cov[..., None]) + INK[None, None]*ink_cov[..., None]
img = np.clip(img, 0, 255).astype(np.uint8)
im = Image.fromarray(img, 'RGB')
draw = ImageDraw.Draw(im, 'RGBA')

# ---------------- typography ----------------
SERIF = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc"
SERIF_R = "/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc"
def F(path, size, idx=0):
    return ImageFont.truetype(path, size, index=idx)

def text_center(cx, cy, s, font, fill, ls=0, anchor='mm'):
    if ls == 0:
        draw.text((cx, cy), s, font=font, fill=fill, anchor=anchor)
        return
    ws = [draw.textbbox((0,0), ch, font=font)[2] for ch in s]
    total = sum(ws)+ls*(len(s)-1)
    x = cx-total/2
    for ch, w in zip(s, ws):
        draw.text((x, cy), ch, font=font, fill=fill, anchor='lm')
        x += w+ls

# --- main title 诗人大比拼 : stacked left block ---
title_f = F(SERIF, 118*S)
tx = int(W*0.075)
# vertical accent rule
draw.line([(tx-14*S, int(H*0.16)), (tx-14*S, int(H*0.84))], fill=(26,23,20,235), width=2*S)
draw.text((tx, int(H*0.335)), "诗人", font=title_f, fill=(20,17,15,255), anchor='lm')
draw.text((tx, int(H*0.635)), "大比拼", font=title_f, fill=(20,17,15,255), anchor='lm')

# subtitle
sub_f = F(SERIF_R, 27*S)
text_center(0, 0, "", sub_f, (0,0,0,0))  # noop
sy = int(H*0.885)
draw.text((tx+2*S, sy), "四 位 诗 人 · 同 题 竞 笔", font=sub_f, fill=(60,52,46,255), anchor='lm')

# small systematic marker (top-left): english in mono, chinese in serif
mono = F("/sessions/great-tender-planck/mnt/.claude/skills/canvas-design/canvas-fonts/DMMono-Regular.ttf", 15*S)
my = int(H*0.135)
en = "INK  IN  FOUR  VOICES"
draw.text((tx+2*S, my), en, font=mono, fill=(120,104,92,255), anchor='lm')
enw = draw.textbbox((0,0), en, font=mono)[2]
zh_f = F(SERIF_R, 16*S)
draw.text((tx+2*S+enw+14*S, my), "·", font=mono, fill=(120,104,92,255), anchor='lm')
text_start = tx+2*S+enw+30*S
for i,ch in enumerate("墨分四家"):
    draw.text((text_start+i*22*S, my), ch, font=zh_f, fill=(120,104,92,255), anchor='lm')

# ---------------- red seal (朱砂印) ----------------
def seal(cx, cy, size, chars, rot=0):
    s = size
    layer = Image.new('RGBA', (s, s), (0,0,0,0))
    d = ImageDraw.Draw(layer)
    d.rounded_rectangle([2,2,s-3,s-3], radius=int(s*0.10), fill=(168,46,38,235))
    # weathered texture: punch holes
    na = fractal_noise((s, s), octaves=5, seed=99)
    arr = np.array(layer)
    holes = (na>0.72)
    arr[...,3] = np.where(holes, arr[...,3]*0.25, arr[...,3]).astype(np.uint8)
    layer = Image.fromarray(arr)
    d = ImageDraw.Draw(layer)
    sf = F(SERIF, int(s*0.40))
    # 2x2 seal characters
    pos = [(0.30,0.30),(0.70,0.30),(0.30,0.70),(0.70,0.70)]
    for (fx,fy),ch in zip(pos, chars):
        d.text((s*fx, s*fy), ch, font=sf, fill=(244,237,219,255), anchor='mm')
    if rot: layer = layer.rotate(rot, resample=Image.BICUBIC, expand=True)
    im.paste(layer, (int(cx-layer.width/2), int(cy-layer.height/2)), layer)

seal(int(W*0.392), int(H*0.335), 60*S, "以文会友", rot=-3)

# ---------------- poet name plaques under columns ----------------
def plaque(cx, name, ink_strength):
    top = int(H*0.905)
    nf = F(SERIF_R, 24*S)
    # small red dot
    draw.ellipse([cx-4*S, top-40*S-4*S, cx+4*S, top-40*S+4*S], fill=(168,46,38,255))
    # vertical two-char name
    for i,ch in enumerate(name):
        draw.text((cx, top+ (i*0)), ch, font=nf, fill=(30,26,22,255), anchor='mm')  # placeholder
poet_labels = [("白居易", int(W*0.470)), ("李清照", int(W*0.585)),
               ("苏  轼", int(W*0.705)), ("神秘对手", int(W*0.835))]
nf = F(SERIF_R, 23*S)
for name, cx in poet_labels:
    # small seal-red baseline tick
    draw.line([(cx-20*S, int(H*0.945)), (cx+20*S, int(H*0.945))], fill=(120,104,92,180), width=1*S)
    draw.text((cx, int(H*0.925)), name, font=nf, fill=(34,29,25,255), anchor='mm')

# corner registration ticks (systematic markers)
tick = (110,96,84,200)
m = 22*S
for (a,b,c,d2) in [((m,m),(m+26*S,m),(m,m),(m,m+26*S)),
                   ((W-m,m),(W-m-26*S,m),(W-m,m),(W-m,m+26*S)),
                   ((m,H-m),(m+26*S,H-m),(m,H-m),(m,H-m-26*S)),
                   ((W-m,H-m),(W-m-26*S,H-m),(W-m,H-m),(W-m,H-m-26*S))]:
    draw.line([a,b], fill=tick, width=1*S); draw.line([c,d2], fill=tick, width=1*S)

# subtle paper grain over everything
final = np.array(im, np.float32)
g = (fractal_noise((H, W), octaves=6, seed=3)[..., None]-0.5)*8
final = np.clip(final+g, 0, 255).astype(np.uint8)
im = Image.fromarray(final, 'RGB')

im = im.resize((W//S, H//S), Image.LANCZOS)
out = "/sessions/great-tender-planck/mnt/Poetry/封面-诗人大比拼.png"
im.save(out, "PNG")
print("saved", out, im.size)
