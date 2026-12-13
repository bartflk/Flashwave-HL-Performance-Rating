# refine.py <map> <overview> <out_prefix> a b c d e f [motion]: edge-ECC refine from a close init; writes M json + overlay
import sys, json, cv2, numpy as np
m, ov, outp = sys.argv[1:4]; M0 = np.float32(list(map(float, sys.argv[4:10]))).reshape(2, 3)
motion = {"affine": cv2.MOTION_AFFINE, "euclid": cv2.MOTION_EUCLIDEAN}[sys.argv[10] if len(sys.argv) > 10 else "affine"]
c = cv2.imread(f'ctf/{m}.jpg'); c = cv2.resize(c, (2000, round(c.shape[0]*2000/c.shape[1])), interpolation=cv2.INTER_AREA)
o = cv2.imread(ov, cv2.IMREAD_UNCHANGED)
if o.shape[2] == 4: a = o[:, :, 3:4]/255.0; o = (o[:, :, :3]*a).astype(np.uint8)
H, W = o.shape[:2]
def edges(im, s):
    g = cv2.cvtColor(im, cv2.COLOR_BGR2GRAY)
    e = cv2.Canny(cv2.GaussianBlur(g, (0, 0), 1.5), 40, 120).astype(np.float32)
    return cv2.GaussianBlur(e, (0, 0), s)
cw = cv2.warpAffine(c, M0, (W, H))
valid = cv2.warpAffine(np.full(c.shape[:2], 255, np.uint8), M0, (W, H))
R = np.eye(2, 3, dtype=np.float32); cc = None
for s in (8, 5, 3, 2):
    try:
        cc, R = cv2.findTransformECC(edges(o, s), edges(cw, s), R, motion, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 300, 1e-7), valid, 5)
    except cv2.error as ex:
        print("ecc stopped at blur", s); break
F = (np.linalg.inv(np.vstack([R, [0, 0, 1]])) @ np.vstack([M0, [0, 0, 1]]))[:2]
sv = np.linalg.svd(F[:, :2], compute_uv=False); shift = np.abs(R - np.eye(2, 3)).max()
print(f"cc {cc} singular {sv.round(3)} angle {np.degrees(np.arctan2(F[1,0],F[0,0])):.1f} max change {shift:.3f}")
print("M", np.round(F, 5).tolist())
json.dump({"M": F.tolist(), "cc": cc}, open(outp + "_M.json", "w"))
w = cv2.warpAffine(c, F, (W, H)); g = cv2.Canny(cv2.cvtColor(o, cv2.COLOR_BGR2GRAY), 60, 160)
oi = cv2.addWeighted(w, 0.7, o, 0.3, 0); oi[g > 0] = (0, 255, 0)
sc = 1000/max(W, H); cv2.imwrite(outp + "_ref.jpg", cv2.resize(oi, None, fx=sc, fy=sc))
