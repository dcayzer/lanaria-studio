import json,os,sys,urllib.request,concurrent.futures as cf
lst=json.load(open(sys.argv[1])); d=sys.argv[2]; os.makedirs(d,exist_ok=True)
def get(o):
    fn=f"{d}/{o['shop']}-{o['brand']}-{o['code']}.jpg"
    if os.path.exists(fn) and os.path.getsize(fn)>1000: return 'ok'
    u=o['img']; u=u+('&' if '?' in u else '?')+'width=600'
    for _ in range(3):
        try:
            data=urllib.request.urlopen(u,timeout=30).read(); open(fn,'wb').write(data); return 'ok'
        except Exception as e: err=str(e)
    return err
with cf.ThreadPoolExecutor(8) as ex: r=list(ex.map(get,lst))
from collections import Counter; print(Counter(r))
