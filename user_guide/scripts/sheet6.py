import sys,os,json
from PIL import Image
OUT="/private/tmp/claude-503/guide/preview"
SH="/Users/admin/Desktop/claude_projects/operation_module/user_guide/screenshots"
names=sorted(json.load(open(SH+"/manifest.json")).keys())
# natural order by group letter then number
import re
names.sort(key=lambda n:(n[0],int(re.match(r'.(\d+)',n).group(1)),n))
W,H=720,450
for k in range(0,len(names),6):
    ch=names[k:k+6]; S=Image.new("RGB",(W*3,H*2),"white")
    from PIL import ImageDraw
    for i,n in enumerate(ch):
        im=Image.open(f"{OUT}/{n}.jpg").resize((W,H)); d=ImageDraw.Draw(im); d.rectangle([0,0,260,18],fill="black"); d.text((4,3),n,fill="white")
        S.paste(im,((i%3)*W,(i//3)*H))
    S.save(f"{OUT}/sheet_{k//6:02d}.jpg",quality=80); print(k//6,ch)
