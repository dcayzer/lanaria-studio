import json,glob,re
out=[]
def norm(c): return c.lstrip('0').zfill(3) if c.isdigit() else c
# Fireside: variants carry the colour photo
for p in [p for f in glob.glob('json/all-firesidestitchery.com-*.json') for p in json.load(open(f))['products']]:
    m=re.match(r'^(Silk & Ivory|Planet Earth Silk|Pepper Pot Silk) \(',p['title'])
    if not m: continue
    brand={'Silk & Ivory':'si','Planet Earth Silk':'pe','Pepper Pot Silk':'pp'}[m.group(1)]
    for v in p['variants']:
        mm=re.match(r'^(\d{1,4})\s*-\s*(.+)$',v['title'])
        fi=v.get('featured_image')
        if mm and fi: out.append(dict(shop='fs',brand=brand,code=norm(mm.group(1)),name=mm.group(2).strip(),img=fi['src']))
# Flying Needles: one product per colour
for p in [p for f in glob.glob('json/all-theflyingneedles.com-*.json') for p in json.load(open(f))['products']]:
    t=p['title']
    m=re.match(r'^(Silk & Ivory|Pepper Pot Silk)\s+(\d{1,4})\s+(.+)$',t)
    if not m or not p['images']: continue
    brand={'Silk & Ivory':'si','Pepper Pot Silk':'pp'}[m.group(1)]
    out.append(dict(shop='fn',brand=brand,code=norm(m.group(2)),name=re.sub(r'\s+Yarn$','',m.group(3)).strip(),img=p['images'][0]['src']))
# Stitching Fox: grouped products, variant per colour
sf=[p for f in glob.glob('json/all-sf-*.json') for p in json.load(open(f))['products']]
for p in sf:
    if not re.match(r'^(Silk & Ivory|Pepper Pot|Planet Earth Silk)',p['title']): continue
    brand='si' if p['title'].startswith('Silk & Ivory') else ('pp' if p['title'].startswith('Pepper') else 'pe')
    imgs={i['id']:i['src'] for i in p['images']}
    for v in p['variants']:
        mm=re.search(r'(\d{1,4})\s*[-–]?\s*([A-Za-z].*)?$',v['title'])
        fi=v.get('featured_image')
        if mm and fi and 'Stardust' not in v['title']: out.append(dict(shop='sf',brand=brand,code=norm(mm.group(1)),name=(mm.group(2) or '').strip(),img=fi['src']))
# de-dupe per shop/brand/code
seen=set(); res=[]
for o in out:
    k=(o['shop'],o['brand'],o['code'])
    if k in seen: continue
    seen.add(k); res.append(o)
json.dump(res,open('more_list.json','w'))
from collections import Counter; print(Counter((o['shop'],o['brand']) for o in res))
print([ (o['shop'],o['code'],o['name']) for o in res if o['shop']=='sf'][:8])
