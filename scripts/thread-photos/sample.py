import json,sys,numpy as np,cv2
def srgb2lab(rgb):
    a=np.asarray(rgb,np.float32).reshape(-1,1,3)/255.0
    return cv2.cvtColor(a,cv2.COLOR_RGB2Lab).reshape(-1,3)
def lab2srgb(lab):
    a=np.asarray(lab,np.float32).reshape(-1,1,3)
    return np.clip(cv2.cvtColor(a,cv2.COLOR_Lab2RGB).reshape(-1,3)*255,0,255)
def drop_labels(px):
    """Split the pixels into colour clusters and set aside anything that looks
    like a label, tag, kraft card or backdrop, as long as something else is left."""
    if len(px)<=400: return px,False
    sub=px[np.random.default_rng(0).choice(len(px),min(len(px),20000),replace=False)].astype(np.float32)
    _,lb,cen=cv2.kmeans(sub,4,None,(cv2.TERM_CRITERIA_EPS+cv2.TERM_CRITERIA_MAX_ITER,30,0.5),3,cv2.KMEANS_PP_CENTERS)
    lb=lb.ravel(); frac=np.bincount(lb,minlength=4)/len(lb)
    def labelish(c):
        L,a_,b_=c; C=np.hypot(a_,b_); h=(np.degrees(np.arctan2(b_,a_))+360)%360
        return C<7 and (L>92 or L<22)
    keep=~np.array([labelish(c) for c in cen])
    if frac[keep].sum()<0.15: return px,False
    d=((px[:,None,:]-cen[None,:,:])**2).sum(2)
    return px[keep[d.argmin(1)]],True
def sample(fn):
    if '/fs-' in fn: return sample_disc(fn)
    return sample_cut(fn)
def body_colour(px):
    pc=np.hypot(px[:,1],px[:,2])
    if np.median(px[:,0])>62:
        L=px[:,0]; lo,hi=np.percentile(L,[65,97]); sel=px[(L>=lo)&(L<=hi)]
    elif np.median(pc)>10:
        body=px[pc>=np.percentile(pc,40)]
        L=body[:,0]; lo,hi=np.percentile(L,[45,94]); sel=body[(L>=lo)&(L<=hi)]
    else:
        L=px[:,0]; lo,hi=np.percentile(L,[45,92]); sel=px[(L>=lo)&(L<=hi)]
    return sel.mean(0)
def sample_disc(fn):
    # Fireside: a wound ball in the middle, a kraft card behind it and a needle on the right,
    # so read only a disc in the middle of the ball.
    bgr=cv2.imread(fn); h,w=bgr.shape[:2]
    lab=srgb2lab(bgr[:,:,::-1].astype(np.float32)).reshape(h,w,3)
    yy,xx=np.mgrid[0:h,0:w]; r=0.2*min(h,w)
    m=((xx-0.47*w)**2+(yy-0.56*h)**2)<r*r
    px=lab[m]; px=px[~((px[:,0]>96)&(np.hypot(px[:,1],px[:,2])<4))]
    mm=body_colour(px)
    return dict(rgb=[int(round(v)) for v in lab2srgb(mm)[0]],lab=[round(float(v),2) for v in mm],n=int(m.sum()),flag='disc')
def sample_cut(fn):
    bgr=cv2.imread(fn); h,w=bgr.shape[:2]
    lab=srgb2lab(bgr[:,:,::-1].astype(np.float32)).reshape(h,w,3)
    b=8
    border=np.concatenate([lab[:b].reshape(-1,3),lab[-b:].reshape(-1,3),lab[:,:b].reshape(-1,3),lab[:,-b:].reshape(-1,3)])
    bc=np.hypot(border[:,1],border[:,2])
    lightfrac=np.mean((border[:,0]>78)&(bc<10))
    flag=''; gc=None
    if lightfrac<0.5:
        fg=np.ones((h,w),bool); fg[:b]=fg[-b:]=False; fg[:,:b]=fg[:,-b:]=False; flag='closeup'
    else:
        sc=160/max(h,w); sw,sh=max(1,int(w*sc)),max(1,int(h*sc))
        small=cv2.resize(bgr,(sw,sh),interpolation=cv2.INTER_AREA)
        mask=np.full((sh,sw),cv2.GC_PR_FGD,np.uint8); bb=3
        mask[:bb]=mask[-bb:]=cv2.GC_BGD; mask[:,:bb]=mask[:,-bb:]=cv2.GC_BGD
        cv2.grabCut(small,mask,None,np.zeros((1,65)),np.zeros((1,65)),4,cv2.GC_INIT_WITH_MASK)
        fg=cv2.resize(((mask==1)|(mask==3)).astype(np.uint8),(w,h),interpolation=cv2.INTER_NEAREST).astype(bool)
        bgc=np.median(border,0)
        fg&=np.linalg.norm(lab-bgc,axis=2)>12
        from scipy import ndimage
        k=max(9,int(min(h,w)*0.04))|1
        body=cv2.morphologyEx(fg.astype(np.uint8),cv2.MORPH_CLOSE,np.ones((k,k),np.uint8))
        body=ndimage.binary_fill_holes(body)
        gc=cv2.erode(body.astype(np.uint8),np.ones((7,7),np.uint8)).astype(bool)
        gc&=lab[:,:,0]<98.5
        fe=cv2.erode(fg.astype(np.uint8),np.ones((5,5),np.uint8)).astype(bool)
        if fe.sum()>=300: fg=fe
        if fg.sum()<300: fg=np.ones((h,w),bool); flag='fallback'
    px=lab[fg]
    px,cl=drop_labels(px)
    if cl: flag=flag or 'clustered'
    pc=np.hypot(px[:,1],px[:,2])
    if np.median(px[:,0])>62:
        # pale thread: its highlights are nearly the background colour, so read from the whole skein
        if gc is not None and gc.sum()>300: px,_=drop_labels(lab[gc])
        L=px[:,0]; lo,hi=np.percentile(L,[65,97]); sel=px[(L>=lo)&(L<=hi)]
    elif np.median(pc)>10:
        # chromatic: the body colour is the more saturated half (drops silk glare, shadows and edge blur)
        body=px[pc>=np.percentile(pc,40)]
        L=body[:,0]; lo,hi=np.percentile(L,[45,94]); sel=body[(L>=lo)&(L<=hi)]
    else:
        L=px[:,0]; lo,hi=np.percentile(L,[45,92]); sel=px[(L>=lo)&(L<=hi)]
    m=sel.mean(0)
    return dict(rgb=[int(round(v)) for v in lab2srgb(m)[0]],lab=[round(float(v),2) for v in m],n=int(fg.sum()),flag=flag)
if __name__=='__main__':
    lst=json.load(open(sys.argv[1])); res=[]
    for o in lst:
        o2=dict(o); o2['s']=sample(f"img/{o['shop']}-{o['brand']}-{o['code']}.jpg"); res.append(o2)
    json.dump(res,open(sys.argv[2],'w'))
    from collections import Counter; print(len(res), Counter(r['s']['flag'] for r in res))
