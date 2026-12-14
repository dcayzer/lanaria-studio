import json,sys,sample
from concurrent.futures import ProcessPoolExecutor
lst=json.load(open(sys.argv[1]))
def f(o): o=dict(o); o['s']=sample.sample(f"img/{o['shop']}-{o['brand']}-{o['code']}.jpg"); return o
with ProcessPoolExecutor(2) as ex: res=list(ex.map(f,lst,chunksize=20))
json.dump(res,open(sys.argv[2],'w'))
from collections import Counter; print(len(res),Counter(r['s']['flag'] for r in res))
