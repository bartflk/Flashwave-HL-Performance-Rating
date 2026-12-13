# spawns.py <bsp> : mean spawn position per team from the entity lump (read only)
import sys, struct, re, statistics
b = open(sys.argv[1], 'rb').read()
off, ln = struct.unpack_from('<ii', b, 8)
raw = b[off:off+ln]
if raw[:4] == b'LZMA':
    import lzma
    real, lz = struct.unpack_from('<II', raw, 4); props = raw[12:17]
    raw = lzma.decompress(props + struct.pack('<Q', real) + raw[17:17+lz], format=lzma.FORMAT_ALONE)
ents = raw.decode('latin1')
out = {}
for blk in re.findall(r'\{[^{}]*\}', ents):
    kv = dict(re.findall(r'"([^"]+)"\s+"([^"]*)"', blk))
    if kv.get('classname') == 'info_player_teamspawn' and kv.get('TeamNum') in ('2', '3') and 'origin' in kv:
        x, y, _ = map(float, kv['origin'].split()); out.setdefault({'2': 'RED', '3': 'BLU'}[kv['TeamNum']], []).append((x, y))
for t, p in sorted(out.items()):
    print(t, len(p), round(statistics.median(x for x, _ in p)), round(statistics.median(y for _, y in p)))
