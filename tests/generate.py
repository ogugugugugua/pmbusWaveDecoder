"""Render test signals from known bus transactions. Never imports the decoder."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
import json,random,math
OUT=Path(__file__).parent/'fixtures'
OUT.mkdir(exist_ok=True)
def pec(data):
    # polynomial long division, independent of the byte-wise decoder
    v=int.from_bytes(bytes(data),'big')<<8
    while v.bit_length()>8:
        v^=0x107<<(v.bit_length()-9)
    return v
assert pec(b'123456789')==0xf4
records=[]
def case(key,name,form='Write Word',body=None,read=None,fault='',add=True,period=32,speed=400,
         stretch=False,light=False,overlap=0,multi=False,jpeg=False,jitter=False,crop=False,repeat=1,colors=None):
    rng=random.Random(key)
    word=list(body if body is not None else [0x80,0x21,0x34,0x12])
    split=len(word)
    if read:word+=read
    if add:word+=[pec(word)^(0x04 if fault=='bad' else 0)]
    ack=[0]*len(word)
    if read or fault=='nack':ack[-1]=1
    if fault=='early':ack[-2]=1
    if fault=='endack':ack[-1]=0
    clock=[(0,1)];data=[(0,1)];samples=[];events=[]
    t=2.4
    for r in range(repeat):
        for i,val in enumerate(word):
            if not i or (read and i==split):
                if i:
                    data.append((t+.13,1));clock.append((t+.52,1));t+=1
                events.append(['Sr' if i else 'START',t])
                data.append((t,0));clock.append((t+.47,0));t+=.47
            for j,v in enumerate([int(c) for c in f'{val:08b}']+[ack[i]]):
                dt=1+rng.uniform(-.09,.09) if jitter else 1
                low=dt*(.52+rng.uniform(-.05,.05) if jitter else .52)
                if stretch and i==1 and j==4:low+=1.9;dt+=1.9
                if v!=data[-1][1]:data.append((t+.155,v))
                clock.extend([(t+low,1),(t+dt,0)])
                samples.append([t+(low+dt)/2,v])
                t+=dt
        data.append((t+.12,0));clock.append((t+.54,1));data.append((t+1.03,1))
        events.append(['STOP',t+1.03])
        t+=3
    W,H=round(t*period),450
    ss=2
    bg='#111b2b' if not light else '#fcfdff'
    img=Image.new('RGB',(W*ss,H*ss),bg);d=ImageDraw.Draw(img)
    for i in range(1,math.ceil(W/16)):
        x=i*16*ss
        d.line((x,0,x,H*ss),fill=('#2b3a4d' if i%5==0 else '#192639') if not light else '#e4eaf1',width=2)
    for i in range(1,29):
        y=i*16*ss
        d.line((0,y,W*ss,y),fill=('#2b3a4d' if i%5==0 else '#192639') if not light else '#e4eaf1',width=2)
    for i in range(0,W,8):
        q=5 if i%40==0 else 2
        d.line((i*ss,(225-q)*ss,i*ss,(225+q)*ss),fill='#607488',width=2)
    def draw(steps,hi,lo,col,label):
        path=[];prev=1
        for a,v in steps+[(t,steps[-1][1])]:
            X=a*period
            y=hi if prev else lo
            if path:
                last=path[-1][0]/ss
                if last<X:
                    for x in range(int(last)+2,int(X)-1,2):
                        path.append((x*ss,(y+rng.uniform(-.44,.44))*ss))
            path.append((X*ss,y*ss))
            if v!=prev:
                for u,k in [(0.03,.76),(.057,1.018),(.09,1)]:
                    path.append(((X+period*u)*ss,(y+(prev-v)*(lo-hi)*k)*ss))
            prev=v
        d.line(path,fill=col,width=max(2,min(5,int(period*.22))),joint='curve')
        if period>=23:
            d.rounded_rectangle((18,(hi+16)*ss,94,(hi+36)*ss),radius=6,fill=col)
            d.text((29,(hi+18)*ss),label,fill=bg,font=ImageFont.truetype('DejaVuSansMono-Bold.ttf',24))
    if multi:
        draw([(0,1),(t*.28,0),(t*.7,1)],28,151,'#fc699a','PG')
        draw([(0,1),(t*.49,0),(t*.87,1)],205,410,'#5fe897','EN')
    draw(clock,66,186,colors[0] if colors else '#ffd04a' if not light else '#d45c19','SCL')
    draw(data,274-overlap,394-overlap,colors[1] if colors else '#35def8' if not light else '#1b66d2','SDA')
    img=img.resize((W,H),Image.Resampling.LANCZOS)
    left=round(7.52*period) if crop else 0
    right=W-round(9.54*period) if crop else W
    img=img.crop((left,0,right,H))
    f=key+('.jpg' if jpeg else '.png')
    img.save(OUT/f,quality=64)
    def visible(p):return left<=p*period<right
    records.append(dict(file=f,name=name,form=form,speed=speed,fault=fault,pec=add,period=period,crop=crop,stretch=stretch,
        words=word,acks=ack,repeat=repeat,events=[[k,round(p*period-left,1)] for k,p in events if visible(p)],
        samples=[[round(p*period-left,1),v] for p,v in samples if visible(p)]))
case('pec-mismatch','写入字 · PEC 错误',fault='bad')
case('read','读取字 · 低时钟延展','Read Word',[0x80,0x8b],[0x81,0,2],stretch=True,period=26)
case('nack','地址无应答','Write Byte',[0x8e],fault='nack',add=False,period=68)
case('multi','四通道 · 部分重叠',multi=True,overlap=150,jpeg=True,period=31,jitter=True)
case('partial','截断 · 局部帧',crop=True)
case('repeat','连续三帧 · 导航',repeat=3,period=14)
case('missing','缺失 PEC',fault='missing',add=False)
case('light','浅色 · 自定义命令','Write Byte',[0xa4,0xf1,0x13],light=True,speed=1000,jpeg=True)
case('same','同电平覆盖',overlap=208,fault='occlusion')
case('block','块写入','Block Write',[0x80,0xdc,3,0x31,0x32,0x33],period=19)
case('block-read','块读取','Block Read',[0x80,0xd0],[0x81,3,20,0,128],period=22)
case('count','块长度错误','Block Write',[0x80,0xdc,6,0x31,0x32,0x33],fault='short',period=22)
case('send','发送字节','Send Byte',[0x80,3],speed=100)
case('recv','接收字节','Receive Byte',[0x81,0x40],read=None,add=False,fault='endack')
case('read-byte','读单字节','Read Byte',[0x80,0x20],[0x81,0x17],period=32)
case('normal','正常写入',speed=100,jitter=True)
case('cmd-nack','命令未应答','Write Byte',[0x80,0x21],add=False,fault='nack')
case('data-nack','数据未应答','Write Byte',[0x80,0x21,0x34],add=False,fault='nack')
case('read-early','读提前结束','Read Word',[0x80,0x8b],[0x81,0,2],fault='early')
case('recv-ok','接收字节正常','Receive Byte',[],[0x81,0x80],add=False)
case('word-nopec','读字不带 PEC','Read Word',[0x80,0x8b],[0x81,0x90,0x12],add=False)
for p in [4,6,8,10,13,17,27,41]:
    case('scale'+str(p),str(p)+' px/周期',period=p,jpeg=p%2==1,jitter=True,speed=1000)
# Additional variation set. Fixed seed, disjoint from the interactive examples.
rnd=random.Random(140313)
for i in range(24):
    addr=rnd.randrange(8,120)*2
    cols=rnd.sample(['#ff8d34','#59e895','#4ce0fa','#e472fb','#fc4764','#5278ff'],2)
    args=dict(period=rnd.choice([15,19,23,32,37]),stretch=i%3==0,jpeg=i%2==0,overlap=rnd.choice([0,90,164]),jitter=True,colors=cols)
    data=[rnd.randrange(256),rnd.randrange(256)]
    command=rnd.randrange(256)
    if i%3==1:case('mix%02d'%i,'随机读字','Read Word',[addr,command],[addr+1]+data,**args)
    else:case('mix%02d'%i,'随机写字','Write Word',[addr,command]+data,fault='bad' if i%5==0 else '',**args)
(OUT/'truth.json').write_text(json.dumps(records,indent=1,ensure_ascii=False))

