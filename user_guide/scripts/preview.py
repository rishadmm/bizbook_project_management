# Draw callouts on screenshots into a scratch folder for review. Usage: preview.py name1 name2 ...  (or --all)
import json, sys, os
from PIL import Image, ImageDraw, ImageFont
HERE=os.path.dirname(os.path.abspath(__file__)); SH=os.path.join(HERE,"..","screenshots")
OUT="/private/tmp/claude-503/guide/preview"; os.makedirs(OUT,exist_ok=True)
m=json.load(open(os.path.join(SH,"manifest.json")))
names=[n for n in m] if "--all" in sys.argv else sys.argv[1:]
SC=2
def pt(c):
    x,y,w,h,a=c["x"],c["y"],c["w"],c["h"],c["anchor"]
    return {"tl":(x,y),"tr":(x+w,y),"l":(x-26*SC,y+h/2),"r":(x+w+26*SC,y+h/2),"t":(x+w/2,y-22*SC),"c":(x+w/2,y+h/2)}[a]
try: f=ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc",26)
except: f=None
for n in names:
    e=m[n]; im=Image.open(os.path.join(SH,e["file"])).convert("RGB"); s=im.width/e["w"]; d=ImageDraw.Draw(im,"RGBA")
    for c in e["callouts"]:
        x,y,w,h=[c[k]*s for k in "xywh"]; d.rectangle([x,y,x+w,y+h],outline=(99,91,255,255),width=3)
        cx,cy=pt({**c,"x":x,"y":y,"w":w,"h":h}); r=22*s/2*2/2*1.0*1.0
        r=24*s
        d.ellipse([cx-r,cy-r,cx+r,cy+r],fill=(99,91,255,255),outline=(255,255,255,255),width=3)
        d.text((cx,cy),str(c["n"]),fill=(255,255,255,255),font=f,anchor="mm")
    im.resize((im.width//2,im.height//2)).save(os.path.join(OUT,n+".jpg"),quality=80)
    print(os.path.join(OUT,n+".jpg"))

if "--sheet" in sys.argv or True:
    pass
