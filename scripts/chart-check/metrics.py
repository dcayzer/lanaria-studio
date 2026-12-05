import json,sys,math
from collections import Counter,deque
from PIL import Image
def load(f):
    d=json.load(open(f));r=d['pixelsRLE']
    g=[v for v,n in r for _ in range(n)] if isinstance(r[0],list) else [r[i] for i in range(0,len(r),2) for _ in range(r[i+1])]
    return d,g
def lab(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)];c=[((v+0.055)/1.055)**2.4 if v>0.04045 else v/12.92 for v in c]
    x=(c[0]*.4124+c[1]*.3576+c[2]*.1805)/.95047;y=c[0]*.2126+c[1]*.7152+c[2]*.0722;z=(c[0]*.0193+c[1]*.1192+c[2]*.9505)/1.08883
    t=lambda v:v**(1/3) if v>.008856 else 7.787*v+16/116
    return 116*t(y)-16,500*(t(x)-t(y)),200*(t(y)-t(z))
def metrics(path):
    d,g=load(path);W,H=d['width'],d['height'];pal=d['palette']
    iso=0
    for y in range(H):
        for x in range(W):
            v=g[y*W+x]
            if not any(0<=x+dx<W and 0<=y+dy<H and g[(y+dy)*W+x+dx]==v for dx,dy in((1,0),(-1,0),(0,1),(0,-1))): iso+=1
    seen=bytearray(W*H);tiny=0;comps=0
    for i in range(W*H):
        if seen[i]: continue
        v=g[i];q=deque([i]);seen[i]=1;n=0
        while q:
            j=q.popleft();n+=1;x,y=j%W,j//W
            for X,Y in((x+1,y),(x-1,y),(x,y+1),(x,y-1)):
                if 0<=X<W and 0<=Y<H and not seen[Y*W+X] and g[Y*W+X]==v: seen[Y*W+X]=1;q.append(Y*W+X)
        comps+=1;tiny+=n<=3
    L=[lab(p['hex']) for p in pal]
    close=sum(1 for i in range(len(pal)) for j in range(i+1,len(pal)) if math.dist(L[i],L[j])<4)
    im=Image.new('RGB',(W,H));im.putdata([tuple(int(pal[v]['hex'][i:i+2],16) for i in (1,3,5)) if 0<=v<len(pal) else (255,0,255) for v in g])
    im.save(path.replace('.json','.png'))
    return dict(colours=len(set(g)),isolated=iso,tiny=tiny,patches=comps,twins=close)
if __name__=='__main__':
    out={}
    for p in sys.argv[2:]: out[p.split('/')[-1][:-5]]=metrics(p)
    json.dump(out,open(sys.argv[1],'w'),indent=0)
