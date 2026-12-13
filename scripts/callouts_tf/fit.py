import numpy as np
def similarity(pairs):
    """Least-squares similarity (rotation, scale, shift) from [(sx,sy,dx,dy)]; returns 2x3 M and errors."""
    A=[];b=[]
    for sx,sy,dx,dy in pairs:
        A.append([sx,-sy,1,0]); b.append(dx)
        A.append([sy, sx,0,1]); b.append(dy)
    a,c,tx,ty=np.linalg.lstsq(np.array(A,float),np.array(b,float),rcond=None)[0]
    M=np.array([[a,-c,tx],[c,a,ty]])
    P=np.array(pairs,float); err=np.linalg.norm(np.hstack([P[:,:2],np.ones((len(P),1))])@M.T-P[:,2:],axis=1)
    return M,err
def similarity_flip(pairs):
    """Same, allowing a mirror image: tries both and keeps the better."""
    M1,e1=similarity(pairs)
    fl=[(-sx,sy,dx,dy) for sx,sy,dx,dy in pairs]; M2,e2=similarity(fl)
    if e2.max()<e1.max():
        M2=M2@np.array([[-1,0,0],[0,1,0],[0,0,1]]); return M2,e2
    return M1,e1
def affine(pairs):
    P=np.array(pairs,float); A=np.hstack([P[:,:2],np.ones((len(P),1))])
    X=np.linalg.lstsq(A,P[:,2:],rcond=None)[0]; M=X.T
    return M, np.linalg.norm(A@M.T-P[:,2:],axis=1)
