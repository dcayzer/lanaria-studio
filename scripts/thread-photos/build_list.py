import json,glob,re,sys
out=[]
for c,brand in [('silk-ivory','si'),('pepper-pot','pp'),('fiber-and-thread-planet-earth-silk','pe')]:
    for f in sorted(glob.glob(f'json/rh-{c}-*.json')):
        for p in json.load(open(f))['products']:
            t=p['title']
            if 'Hank' in t or 'Card' in t: continue
            m=re.search(r' - (\d{1,4}[A-Z]?)\s+(.+)$',t)
            if not m: print('skip',t,file=sys.stderr); continue
            imgs=p['images']
            out.append(dict(shop='rh',brand=brand,code=m.group(1),name=m.group(2).strip(),handle=p['handle'],img=imgs[0]['src'] if imgs else None,nimg=len(imgs)))
json.dump(out,open('rh_list.json','w'),indent=0)
from collections import Counter
print(Counter(o['brand'] for o in out), sum(1 for o in out if not o['img']))
