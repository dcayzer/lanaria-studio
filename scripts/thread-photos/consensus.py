import json,numpy as np,re,cv2,itertools
from collections import defaultdict,Counter
from skimage.color import deltaE_ciede2000 as de
bad=set(json.load(open('placeholders.json')))|{'fn-pp-209.jpg','fn-pp-210.jpg'}
R=[o for o in json.load(open('rh_sampled.json'))+json.load(open('more_sampled.json')) if f"{o['shop']}-{o['brand']}-{o['code']}.jpg" not in bad]
by=defaultdict(dict)
for o in R: by[(o['brand'],o['code'])][o['shop']]=o
def lab2rgb(m):
    a=np.asarray(m,np.float32).reshape(1,1,3); return [int(round(v)) for v in np.clip(cv2.cvtColor(a,cv2.COLOR_Lab2RGB).reshape(3)*255,0,255)]
E=lambda a,b: float(de(np.array(a),np.array(b)))
out=[]; stat=Counter()
for k,d in sorted(by.items()):
    labs={s:o['s']['lab'] for s,o in d.items()}
    if k[0]=='si' and 'fn' in labs:
        c=np.hypot(*labs['fn'][1:])
        if not (c>12 or any(E(labs['fn'],labs[s])<12 for s in labs if s!='fn')): del labs['fn']
    shops=sorted(labs)
    if len(shops)==3:
        pairs=sorted((E(labs[a],labs[b]),(a,b)) for a,b in itertools.combinations(shops,2))
        if pairs[-1][0]<15: used=shops; stat['3 agree']+=1
        elif pairs[0][0]<15: used=list(pairs[0][1]); stat['2 of 3 agree']+=1
        else:
            used=[min(shops,key=lambda s:sum(E(labs[s],labs[t]) for t in shops))]; stat['3 disagree, middle one']+=1
    elif len(shops)==2:
        e=E(labs[shops[0]],labs[shops[1]]); used=shops
        if e>=15 and k[0]=='si' and 'fs' in labs:
            # Rittenhouse's Silk & Ivory photos run pale and grey on darker shades; Fireside's
            # match the colour names (Classic Navy, Grape Jelly, Pink Lady), so they win a tie.
            used=['fs']; stat['si: Fireside preferred']+=1
        else: stat['2 agree' if e<15 else '2 disagree, averaged']+=1
    else: used=shops; stat['1 shop']+=1
    m=list(np.mean([labs[s] for s in used],0))
    spread=max([E(labs[a],labs[b]) for a,b in itertools.combinations(used,2)] or [0])
    name=(d.get('rh') or d.get('fs') or d.get('fn'))['name']
    name=re.sub(r"\bO Grady\b","O'Grady",name); name=re.sub(r"\bRamblin Rose\b","Ramblin' Rose",name)
    out.append(dict(brand=k[0],code=k[1],name=name,rgb=lab2rgb(m),lab=[round(float(x),2) for x in m],sources=used,spread=round(spread,1)))
json.dump(out,open('consensus.json','w'),indent=0)
print(len(out),stat)
