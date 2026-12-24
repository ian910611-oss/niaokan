"""Silent Night (F. X. Gruber, 1818 — public domain), arranged for music box, strings and bells.
python3 music.py <outDir>  →  film.wav (52 s, with sound design) and loop.wav (seamless loop for the card)"""
import numpy as np, json, os, sys
SR=44100; Q=.6; BAR=1.8; T0=3.6; KEY=-2; rs=np.random.default_rng(12)
f=lambda m:440*2**((m-69)/12)
def env(n,a,r):
    e=np.ones(n); a=int(a*SR); r=int(r*SR); e[:a]=np.sin(np.linspace(0,np.pi/2,a))**2; e[-r:]*=np.cos(np.linspace(0,np.pi/2,r))**2; return e
def box(m,v=1,L=3.2):
    t=np.arange(int(L*SR))/SR; F=f(m); o=0
    for k,a,d in [(1,1,1.5),(2.0,.16,1.0),(3.01,.2,.55),(5.42,.09,.2),(8.9,.035,.08)]:
        if F*k<18000: o=o+a*np.exp(-t/d*(F/700)**.35)*np.sin(2*np.pi*F*k*t+rs.random())
    o[:60]*=np.linspace(0,1,60); o[-2000:]*=np.linspace(1,0,2000); return o*v
def strings(m,L,v=1,bright=1.):
    n=int(L*SR); t=np.arange(n)/SR; F=f(m); o=np.zeros((n,2))
    for d in (-.09,-.04,.03,.08):
        ph=2*np.pi*F*2**(d/12)*t+.0035*F/5.1*np.sin(2*np.pi*(5.1+d*3)*t+rs.random()*6)*np.clip(t/1.2,0,1); w=0
        for k in range(1,9): w=w+np.sin(k*ph+rs.random()*6)/k*np.exp(-(k-1)*.62/bright)
        p=.5+d*4; o[:,0]+=w*np.sqrt(1-p); o[:,1]+=w*np.sqrt(p)
    return o*env(n,.55,.75)[:,None]*v*.25
def bass(m,L,v): 
    n=int(L*SR); t=np.arange(n)/SR; return (np.sin(2*np.pi*f(m)*t)+.3*np.sin(4*np.pi*f(m)*t))*env(n,.05,.6)*np.exp(-t/2.6)*v
class Mix:
    def __init__(s,D,wrap=False): s.n=int(D*SR); s.d=np.zeros((s.n,2)); s.w=np.zeros((s.n,2)); s.wrap=wrap
    def add(s,x,t,g=1,pan=0,wet=.4):
        if x.ndim==1: x=np.stack([x*np.cos((pan+1)*np.pi/4),x*np.sin((pan+1)*np.pi/4)],1)
        i=np.arange(len(x))+int(t*SR); 
        if s.wrap: i%=s.n; np.add.at(s.d,i,x*g*(1-wet*.5)); np.add.at(s.w,i,x*g*wet)
        else: k=i<s.n; s.d[i[k]]+=x[k]*g*(1-wet*.5); s.w[i[k]]+=x[k]*g*wet
    def out(s):
        L=int(4.2*SR); t=np.arange(L)/SR; ir=rs.standard_normal((L,2))*np.exp(-t/.95)[:,None]; ir[:int(.018*SR)]=0
        k=np.fft.rfftfreq(L,1/SR); ir=np.fft.irfft(np.fft.rfft(ir,axis=0)/(1+(k/3800)**2)[:,None],L,axis=0); ir/=np.sqrt((ir**2).sum(0))
        N=s.n if s.wrap else s.n+L
        if s.wrap: h=np.zeros((N,2)); h[:L]=ir
        else: h=ir
        w=np.fft.irfft(np.fft.rfft(s.w,N,axis=0)*np.fft.rfft(h,N,axis=0),N,axis=0)[:s.n]
        o=s.d+w*.95; o=o/np.abs(o).max()*1.15; o=np.tanh(o*.95); return o/np.abs(o).max()*.86
G,A,B,C,D,E,F_=67,69,71,72,74,76,77
MEL=[[(G,1.5),(A,.5),(G,1)],[(64,3)]]*2+[[(D,2),(D,1)],[(B,3)],[(C,2),(C,1)],[(G,3)]]+[[(A,2),(A,1)],[(C,1.5),(B,.5),(A,1)],[(G,1.5),(A,.5),(G,1)],[(64,3)]]*2+[[(D,2),(D,1)],[(F_,1.5),(D,.5),(B,1)],[(C,3)],[(E,3)],[(C,1),(G,1),(64,1)],[(G,1.5),(65,.5),(62,1)],[(60,3)],[(60,3)]]
c,g,ff,g7,am=(48,55,64,67),(43,59,62,67),(41,60,65,69),(43,59,65,71),(45,60,64,69)
CH=[c]*4+[g,g7,c,c]+[ff,ff,c,c]*2+[g,g7,am,c,c,g7,c,c]
def song(M,T,intro=True):
    if intro:
        for i,m in enumerate([72,79,76,84,79,88]): M.add(box(m+KEY+12,.3),T-2*BAR+i*Q,.5,.3*(-1)**i,.6)
    for b,(bar,ch) in enumerate(zip(MEL,CH)):
        t=T+b*BAR; big=b>=16; x=0
        for m,d in bar:
            j=rs.normal(0,.006); M.add(box(m+KEY+12,.62),t+x*Q+j,1,-.08,.42)
            if big: M.add(box(m+KEY+24,.2),t+x*Q+j+.012,1,.25,.6); M.add(strings(m+KEY,d*Q+.7,.5,1.3),t+x*Q-.08,.5,0,.5)
            x+=d
        M.add(bass(ch[0]+KEY,BAR+.5,.32 if b>=4 else .2),t,1,0,.12)
        arp=[ch[1],ch[2],ch[3],ch[1]+12,ch[3],ch[2]]
        if b>=4:
            for i,m in enumerate(arp): M.add(box(m+KEY+(12 if m<60 else 0),.17 if not big else .22,2),t+i*Q/2+rs.normal(0,.008),1,.55*np.sin(i*1.3),.5)
        v=[.18,.3,.36,.42,.62,.55][b//4]
        for m in ch[1:]: M.add(strings(m+KEY,BAR+.75,v,.7+.12*(b//4)),t-.2,.5,0,.55)
        if big:
            for i in range(3): 
                n=int(.12*SR); s=rs.standard_normal(n); s=np.diff(np.diff(s,prepend=0),prepend=0)*np.exp(-np.arange(n)/SR/.028); M.add(s,t+i*Q,.012,.4,.5)
def wind(D):
    n=int(D*SR); k=np.fft.rfftfreq(n,1/SR); o=[]
    for _ in 'LR': s=np.fft.irfft(np.fft.rfft(rs.standard_normal(n))*np.exp(-((np.log(k+1)-np.log(420))/.75)**2),n); o.append(s/s.std())
    t=np.arange(n)/SR; return np.stack(o,1)*(.55+.45*np.sin(t*.55+1)*np.sin(t*.23))[:,None]
def save(p,x):
    import wave; w=wave.open(p,'wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((x*32767).astype('<i2').tobytes()); w.close()
out=sys.argv[1]; here=os.path.dirname(os.path.abspath(__file__))
P=[82,84,86,89,91,94,96,98]
M=Mix(52); song(M,T0); W=wind(52); e=np.interp(np.arange(len(W))/SR,[0,2,5,8,12,30,50,52],[0,.016,.03,.04,.014,.01,.008,0]); M.d+=W*e[:,None]
last=0
for i,t in enumerate(json.load(open(here+'/events.json'))):       # each window that wakes has its own small bell
    if t-last>.09: M.add(box(P[(i*3)%8],.16,1.6),t,1,.6*np.sin(i),.65); last=t
for i in range(26): M.add(box(P[i%8]+12*(i//13),.05+.004*i,1.2),28.9+3.4*(i/26)**.8,1,np.sin(i*.9)*.7,.7)
for i,m in enumerate([70,77,82,86,89,94,98,101]): M.add(box(m,.32,4.5),32.4+i*.045,1,-.6+.17*i,.7)
n=int(3*SR); t=np.arange(n)/SR; M.add(np.sin(2*np.pi*(46*t+9*(1-np.exp(-t*9))/9))*np.exp(-t/.9),32.4,.5,0,.3)
for i in range(40): M.add(box(P[rs.integers(8)]+12,.09*(1-i/44),1.4),32.5+rs.random()*4.5,1,rs.uniform(-.9,.9),.8)
for i,m in enumerate([82,86,89,94]): M.add(box(m,.2,3.5),40.8+i*.36,1,-.3+.2*i,.7)
x=M.out(); x*=np.interp(np.arange(len(x))/SR,[0,.3,49.4,52],[0,1,1,0])[:,None]; save(out+'/film.wav',x)
LEN=26*BAR; M=Mix(LEN,True); song(M,2*BAR); M.d+=0; x=M.out()*.8; p=int(.25*SR); save(out+'/loop.wav',np.concatenate([x[-p:],x,x[:p]]))
print('loop',LEN)
