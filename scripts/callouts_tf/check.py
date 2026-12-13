# check.py <callouts.json> <db copy> <map LIKE prefix>
import sys, json, sqlite3, collections
from shapely.geometry import Point, Polygon
from shapely.strtree import STRtree
doc = json.load(open(sys.argv[1], encoding="utf8"))
polys = [Polygon(z["points"]).buffer(0) for z in doc["zones"]]; names = [z["name"] for z in doc["zones"]]
tree = STRtree(polys)
db = sqlite3.connect(f"file:{sys.argv[2]}?mode=ro", uri=True)
rows = db.execute("SELECT k.kx,k.ky,k.vx,k.vy FROM kill_event k JOIN match m ON m.log_id=k.log_id WHERE m.map LIKE ? AND k.kx IS NOT NULL", (sys.argv[3],)).fetchall()
cnt = collections.Counter(); tot = 0
for kx, ky, vx, vy in rows:
    for p in (Point(kx, ky), Point(vx, vy)):
        tot += 1
        hit = [i for i in tree.query(p) if polys[i].contains(p)]
        cnt[names[min(hit, key=lambda i: polys[i].area)] if hit else None] += 1
print(f"{doc['map']}: {tot} positions, {100*(tot-cnt[None])/max(1,tot):.1f}% in a zone; zones never hit: {[n for n in set(names) if cnt[n]==0]}")
print("  top:", ", ".join(f"{k} {v}" for k, v in cnt.most_common(12) if k))
