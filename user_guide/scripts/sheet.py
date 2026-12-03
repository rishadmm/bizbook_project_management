import sys,os
from PIL import Image
OUT="/private/tmp/claude-503/guide/preview"
names=sys.argv[2:]; out=sys.argv[1]
ims=[Image.open(os.path.join(OUT,n+".jpg")).resize((900,562)) for n in names]
cols=2; rows=(len(ims)+1)//2
S=Image.new("RGB",(900*cols,562*rows),"white")
for i,im in enumerate(ims): S.paste(im,((i%cols)*900,(i//cols)*562))
p=os.path.join(OUT,out+".jpg"); S.save(p,quality=82); print(p)
