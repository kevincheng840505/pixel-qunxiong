# 烘焙沒打到高模的貼圖點（顏色與 AO 都是全黑）改用同一塊 UV 島上周圍的顏色補起來。
# 用法：python fillmiss.py OUTDIR   （會處理 OUTDIR 與 OUTDIR/lod1；需要 opencv）
import sys, os, json, numpy as np, cv2
def run(D):
    if not os.path.exists(D + '/meta.json'): return
    m = json.load(open(D + '/meta.json')); nv, ni = m['nvert'], m['nidx']
    b = open(D + '/mesh.bin', 'rb').read(); uv = np.frombuffer(b[:nv * 8], np.float32).reshape(-1, 2)
    ix = np.frombuffer(b[nv * 12:nv * 12 + ni * (4 if m['idx32'] else 2)], np.uint32 if m['idx32'] else np.uint16).reshape(-1, 3)
    al = cv2.imread(D + '/albedo.png'); N = al.shape[0]
    inside = np.zeros((N, N), np.uint8)
    pts = np.stack([uv[:, 0] * N, (1 - uv[:, 1]) * N], 1)
    for t in ix: cv2.fillConvexPoly(inside, np.round(pts[t] * 4).astype(np.int32), 1, lineType=cv2.LINE_8, shift=2)
    ao = cv2.imread(D + '/ao.png', 0)
    miss = (inside > 0) & (al.max(-1) < 14) & (ao < 4)
    mk = cv2.dilate(miss.astype(np.uint8) * 255, np.ones((3, 3), np.uint8))
    print(D, 'miss texels', int(miss.sum()), 'of', int(inside.sum()))
    for f in ('albedo', 'ao', 'rough', 'normal'):
        p = f'{D}/{f}.png'; im = cv2.imread(p, cv2.IMREAD_UNCHANGED)
        cv2.imwrite(p, cv2.inpaint(im, mk, 5, cv2.INPAINT_TELEA))
run(sys.argv[1]); run(sys.argv[1] + '/lod1')
# 騎兵／主將：馬的高模裡有被鬃毛、內層面遮住的地方，AO 烘成全黑，在遊戲裡變成黑斑。馬身的 AO 設下限。
if '--horse' in sys.argv:
    def horse_ao(D):
        if not os.path.exists(D + '/meta.json'): return
        m = json.load(open(D + '/meta.json')); nv, ni = m['nvert'], m['nidx']
        b = open(D + '/mesh.bin', 'rb').read(); uv = np.frombuffer(b[:nv * 8], np.float32).reshape(-1, 2); vid = np.frombuffer(b[nv * 8:nv * 12], np.float32).astype(int)
        ix = np.frombuffer(b[nv * 12:nv * 12 + ni * (4 if m['idx32'] else 2)], np.uint32 if m['idx32'] else np.uint16).reshape(-1, 3)
        P = np.fromfile(D + '/vat-pos.bin', np.float16).reshape(-1, m['rpf'] * m['w'], 4)[0, :m['nv'], :3].astype(np.float32)
        pc = P[vid[ix]].mean(1); sel = (pc[:, 1] < 1.2) & (np.abs(pc[:, 0]) < 0.42) | (pc[:, 2] > 0.55) | (pc[:, 2] < -0.75)
        ao = cv2.imread(D + '/ao.png', 0); N = ao.shape[0]; mk = np.zeros((N, N), np.uint8); pts = np.stack([uv[:, 0] * N, (1 - uv[:, 1]) * N], 1)
        for t in ix[sel]: cv2.fillConvexPoly(mk, np.round(pts[t]).astype(np.int32), 1)
        mk = cv2.dilate(mk, np.ones((5, 5), np.uint8)) > 0
        ao[mk] = np.maximum(ao[mk], 175); cv2.imwrite(D + '/ao.png', ao); print(D, 'horse AO floor on', int(mk.sum()))
    horse_ao(sys.argv[1]); horse_ao(sys.argv[1] + '/lod1')
