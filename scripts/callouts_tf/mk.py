# mk.py <map> <json of labels> <placement kind> <first> <second> <shared csv> <first_at callout x,y> <source>
import sys, json, numpy as np
m = sys.argv[1]; L = json.loads(open(sys.argv[2]).read())
M = np.array(json.load(open(f'grid/{m}_M.json'))['M'])
ov = f"C:/Users/Flashwave/Desktop/Highlander performence rating system/.claude/worktrees/parity/overviews/{m}.png"
spec = {"map": m, "overview": ov, "M": M.tolist(), "labels": L, "source": sys.argv[8], "placement": json.loads(sys.argv[3])}
if sys.argv[4] != "-":
    shared = sys.argv[6].split(",")
    centre = [l for l in L if l[0] == shared[-1]][0]  # the last shared name is the mirror's centre
    cxy = (M @ [centre[1], centre[2], 1]).tolist()
    fx, fy = map(float, sys.argv[7].split(",")); fa = (M @ [fx, fy, 1]).tolist()
    spec["mirror"] = {"axis": "rot", "about": cxy, "first": sys.argv[4], "second": sys.argv[5], "first_at": fa, "shared": shared}
json.dump(spec, open(f'specs/{m}.json', 'w'), indent=1)
