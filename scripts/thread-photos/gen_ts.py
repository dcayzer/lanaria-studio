import json,math,re
C=json.load(open('consensus.json'))
ORDER=["Whites & Creams","Greys & Blacks","Tans & Beiges","Browns","Reds","Pinks","Oranges","Yellows","Greens","Teals","Blues","Purples"]
def family(L,a,b):
    c=math.hypot(a,b); h=(math.degrees(math.atan2(b,a))+360)%360
    if c<9 or (c<13 and not 20<=h<100): return "Whites & Creams" if L>83 else "Greys & Blacks"
    if L>85 and c<22 and 40<=h<=115: return "Whites & Creams"
    if 20<=h<100 and c<36 and L<58: return "Browns"
    if 40<=h<100 and c<30 and L>=58: return "Tans & Beiges"
    if h<15 or h>=335: return "Pinks" if L>=48 else "Reds"
    if h<20: return "Pinks" if L>=60 else "Reds"
    if h<45: return "Pinks" if L>=68 else ("Browns" if c<40 and L<50 else "Reds")
    if h<75: return "Oranges"
    if h<105: return "Yellows"
    if h<170: return "Greens"
    if h<235: return "Teals"
    if h<300: return "Blues"
    return "Purples"
def tidy(n):
    n=n.strip(); return ' '.join(w if (w.isupper() and len(w)>1) or "'" in w[:2] else w[:1].upper()+w[1:] for w in n.split())
def arr(brand):
    rows=[o for o in C if o['brand']==brand]
    for o in rows: o['f']=family(*o['lab'])
    rows.sort(key=lambda o:(ORDER.index(o['f']),-o['lab'][0]))
    return ',\n'.join('  {id:"%s",n:%s,f:"%s",hex:"#%02X%02X%02X"}'%(o['code'],json.dumps(tidy(o['name'])),o['f'],*o['rgb']) for o in rows), rows
out=[]; stats={}
for brand,const in [('si','SILK_IVORY_PALETTE'),('pp','PEPPER_POT_PALETTE'),('pe','PLANET_EARTH_SILK_PALETTE')]:
    body,rows=arr(brand); out.append((const,body)); 
    from collections import Counter; stats[brand]=Counter(o['f'] for o in rows)
open('palettes_snippet.json','w').write(json.dumps(out))
for k,v in stats.items(): print(k,dict(v))
