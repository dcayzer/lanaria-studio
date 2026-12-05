import json,sys
from PIL import Image,ImageDraw,ImageFont
a,b,dest=sys.argv[1:4]
ma=json.load(open(a+'/metrics.json'));mb=json.load(open(b+'/metrics.json'))
print(f"{'image':9} {'colours':>9} {'lone':>11} {'<=3 patches':>13} {'twins':>7}")
for k in ma:
    A,B=ma[k],mb.get(k,{})
    f=lambda key:f"{A[key]}->{B.get(key,'?')}"
    print(f"{k:9} {f('colours'):>9} {f('isolated'):>11} {f('tiny'):>13} {f('twins'):>7}")
font=ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",18)
tiles=[]
for k in ma:
    x=Image.open(f'{a}/{k}.png');y=Image.open(f'{b}/{k}.png');h=330
    x=x.resize((int(x.width*h/x.height),h),Image.NEAREST);y=y.resize((int(y.width*h/y.height),h),Image.NEAREST)
    t=Image.new('RGB',(x.width*2+12,h+28),'white');t.paste(x,(0,28));t.paste(y,(x.width+12,28));ImageDraw.Draw(t).text((4,4),f"{k}: before | after",fill='black',font=font);tiles.append(t)
cols=2;W=max(t.width for t in tiles);rows=[tiles[i:i+cols] for i in range(0,len(tiles),cols)]
out=Image.new('RGB',(W*cols+12,sum(max(t.height for t in r)+12 for r in rows)),'white');y=0
for r in rows:
    for i,t in enumerate(r): out.paste(t,(i*(W+12),y))
    y+=max(t.height for t in r)+12
out.save(dest)
