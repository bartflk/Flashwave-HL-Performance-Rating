# tryall.py <map> <overview> cx cy ox oy scale : 8 orientations x 3 scales around an anchor, edge-ECC each, keep best
import sys, json, subprocess, numpy as np, re, shutil
m, ov = sys.argv[1:3]; cx, cy, ox, oy, s = map(float, sys.argv[3:8])
best = None
for flip in (1, -1):
    for rot in range(4):
        for k in (0.85, 1.0, 1.15):
            th = rot*np.pi/2; R = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]]) @ np.diag([flip, 1]) * s * k
            t = np.array([ox, oy]) - R @ [cx, cy]; M = np.hstack([R, t[:, None]]).ravel()
            r = subprocess.run([sys.executable, "tools/refine.py", m, ov, f"grid/{m}_try", *map(str, M), "affine"], capture_output=True, text=True).stdout
            mm = re.search(r"cc ([\d.]+) singular \[([\d.]+)\s+([\d.]+)\]", r)
            if not mm: continue
            cc, s1, s2 = map(float, mm.groups())
            ok = s2/s1 > 0.85
            print(f"flip {flip} rot {rot*90} k {k}: cc {cc:.3f} sv {s1:.3f}/{s2:.3f}{'' if ok else ' (stretched)'}")
            if ok and (best is None or cc > best[0]):
                best = (cc, flip, rot, k); shutil.copy(f"grid/{m}_try_M.json", f"grid/{m}_M.json"); shutil.copy(f"grid/{m}_try_ref.jpg", f"grid/{m}_ref.jpg")
print("BEST", best)
