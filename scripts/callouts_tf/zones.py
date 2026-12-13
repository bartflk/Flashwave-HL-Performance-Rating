# zones.py <spec.json> : callout labels -> zones (geodesic Voronoi over the overview's walkable mask) -> callouts JSON
# spec: map, overview (path), placement: [min_x, max_y, size] (world units over image width),
#       M (callout 2000px -> overview px) or pairs [[cx,cy,ox,oy],...], labels [[name, cx, cy], ...], source,
#       mirror: optional {"axis": "x"|"y"|"rot", "about": [px], "first": "RED", "second": "BLU", "shared": [...]}
import sys, json, heapq, cv2, numpy as np
spec = json.load(open(sys.argv[1], encoding="utf8"))
o = cv2.imread(spec["overview"], cv2.IMREAD_UNCHANGED)
if o.ndim == 3 and o.shape[2] == 4:
    a = o[:, :, 3:4] / 255.0; o = (o[:, :, :3] * a).astype(np.uint8)
H, W = o.shape[:2]
if "M" in spec:
    M = np.array(spec["M"], float)
else:
    src = np.float32([p[:2] for p in spec["pairs"]]); dst = np.float32([p[2:] for p in spec["pairs"]])
    sys.path.insert(0, __file__.rsplit("\\",1)[0].rsplit("/",1)[0]); from fit import similarity_flip, similarity
    M, err = (similarity_flip if spec.get("allow_flip") else similarity)(spec["pairs"])
    print("pair fit error px:", np.round(err, 1).tolist()); M = np.asarray(M)
g = cv2.cvtColor(o, cv2.COLOR_BGR2GRAY)
walk = (g > spec.get("dark", 18)).astype(np.uint8)
walk = cv2.morphologyEx(walk, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
n_, lab, st, _ = cv2.connectedComponentsWithStats(walk)
keep = np.zeros_like(walk)
for i in range(1, n_):
    if st[i, cv2.CC_STAT_AREA] > 0.01 * W * H: keep[lab == i] = 1
walk = keep
seeds = []
for name, cx, cy in spec["labels"]:
    x, y = M @ [cx, cy, 1]
    seeds.append((name, float(x), float(y)))
mir = spec.get("mirror")
if mir:
    out = []
    for name, x, y in seeds:
        if name in mir.get("shared", []):
            out.append((name, x, y)); continue
        if mir["axis"] == "x": x2, y2 = 2 * mir["about"][0] - x, y
        elif mir["axis"] == "y": x2, y2 = x, 2 * mir["about"][1] - y
        else: x2, y2 = 2 * mir["about"][0] - x, 2 * mir["about"][1] - y
        a, b = (x, y), (x2, y2)
        fa = mir.get("first_at")
        if fa and (x2 - fa[0]) ** 2 + (y2 - fa[1]) ** 2 < (x - fa[0]) ** 2 + (y - fa[1]) ** 2: a, b = b, a
        out.append((f'{mir["first"]} {name}', *a)); out.append((f'{mir["second"]} {name}', *b))
    seeds = out
# geodesic Voronoi at half resolution
f = 0.5
w2 = cv2.resize(walk, None, fx=f, fy=f, interpolation=cv2.INTER_NEAREST); h2, ww2 = w2.shape
own = -np.ones((h2, ww2), np.int32); dist = np.full((h2, ww2), np.inf)
pq = []
for i, (_, x, y) in enumerate(seeds):
    xi, yi = int(round(x * f)), int(round(y * f))
    if not (0 <= xi < ww2 and 0 <= yi < h2): print("seed off image:", seeds[i][0]); continue
    if not w2[yi, xi]:
        ys, xs = np.nonzero(w2); k = np.argmin((xs - xi) ** 2 + (ys - yi) ** 2)
        print(f"seed {seeds[i][0]} off the walkable area by {np.hypot(xs[k]-xi, ys[k]-yi)/f:.0f}px, moved")
        xi, yi = xs[k], ys[k]
    dist[yi, xi] = 0; own[yi, xi] = i; heapq.heappush(pq, (0.0, yi, xi, i))
nb = [(-1, 0, 1), (1, 0, 1), (0, -1, 1), (0, 1, 1), (-1, -1, 1.414), (1, 1, 1.414), (-1, 1, 1.414), (1, -1, 1.414)]
while pq:
    d, y, x, i = heapq.heappop(pq)
    if d > dist[y, x]: continue
    for dy, dx, c in nb:
        yy, xx = y + dy, x + dx
        if 0 <= yy < h2 and 0 <= xx < ww2 and w2[yy, xx] and d + c < dist[yy, xx]:
            dist[yy, xx] = d + c; own[yy, xx] = i; heapq.heappush(pq, (d + c, yy, xx, i))
min_x, max_y, size = spec["placement"]
def game(px, py):
    return [round(min_x + px / W * size), round(max_y - py / W * size)]
zones = []
vis = o.copy()
rng = np.random.default_rng(3)
for i, (name, x, y) in enumerate(seeds):
    m = (own == i).astype(np.uint8)
    if not m.any(): print("empty zone", name); continue
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cs = [c for c in cs if cv2.contourArea(c) >= 12]
    if not cs: print("tiny zone", name); continue
    col = tuple(int(v) for v in rng.integers(60, 255, 3))
    for c in sorted(cs, key=cv2.contourArea, reverse=True)[:2]:
        if cv2.contourArea(c) < 0.15 * max(cv2.contourArea(k) for k in cs): continue
        ap = cv2.approxPolyDP(c, 1.5, True)[:, 0, :] / f
        if len(ap) < 3: continue
        zones.append({"name": name, "points": [game(px, py) for px, py in ap]})
        cv2.polylines(vis, [np.int32(ap)], True, col, 2)
    cv2.putText(vis, name, (int(x) - 20, int(y)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 255), 1, cv2.LINE_AA)
cv2.imwrite(sys.argv[1].replace(".json", "_zones.jpg").replace("specs", "out"), vis)
doc = {"map": spec["map"], "draft": True, "source": spec["source"], "zones": zones, "names": []}
with open(sys.argv[1].replace("specs", "out"), "w", encoding="utf-8", newline="\n") as fh:
    json.dump(doc, fh, indent=1, ensure_ascii=False); fh.write("\n")
print(spec["map"], len(seeds), "names,", len(zones), "polygons")
