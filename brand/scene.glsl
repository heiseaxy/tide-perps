#version 300 es
// Tide's desert: a canyon at dusk with the tide coming in. Original artwork, drawn entirely by this file.
precision highp float;
uniform vec2 res; uniform vec2 shift; uniform float zoom; out vec4 color;
const vec3 SUN = normalize(vec3(-.62, .36, -.30));
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
 mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*noise(p);p=p*2.03+7.1;a*=.5;}return s;}
float smin(float a,float b,float k){float h=max(k-abs(a-b),0.)/k;return min(a,b)-h*h*k*.25;}
float river(float z){return 3.+sin(z*.045)*7.+z*.07;}
float ground(vec2 p){
 float w=noise(vec3(p*.05,3.))*5.;
 float s=p.x*.16+p.y*.10+w*.8, t=fract(s);
 float dune=(t<.72?smoothstep(0.,1.,t/.72):smoothstep(1.,0.,(t-.72)/.28))*2.1;
 float far=smoothstep(0.,16.,abs(p.x-river(p.y))-4.5-p.y*.05);
 float bed=(p.x-river(p.y))/1.7;
 return -1.1-TIDE-max(0.,-TIDE)*.9*exp(-bed*bed)+far*(2.2+dune+noise(vec3(p*.09,9.))*3.)+fbm(vec3(p*.6,1.))*.18;}
float butte(vec3 p,vec2 c,float r,float h,float k){
 vec2 d=p.xz-c; float a=atan(d.y,d.x);
 float n=fbm(vec3(p.x*.32,p.y*.07,p.z*.32)+k)*2.-1.;
 float strata=(noise(vec3(k,p.y*1.4,k))-.5)*.35;
 float rr=r*(1.+.22*(1.-smoothstep(0.,h*.45,p.y)))+n*r*.42+strata+sin(a*7.+k)*r*.05;
 float top=p.y-h-(fbm(vec3(p.xz*.4,k))-.5)*r*.8;
 return max(length(d)-rr,top)*.62;}
vec2 pick(vec2 a,vec2 b){return a.x<b.x?a:b;}
float disc(vec2 q,float r,float t){ // lens section
 float e=length(q/vec2(r,t)); return (e-1.)*min(r,t)*.62;}
vec2 saucer(vec3 p,vec3 c,float s){
 p=(p-c)/s; float r=length(p.xz); vec2 q=vec2(r,p.y);
 float body=max(disc(q-vec2(0,0),5.,.95),-(p.y+.22)*.7); // upper shell
 float bowl=max(disc(q-vec2(0,-.1),4.6,1.7),p.y+.12);
 float rings=abs(fract(r*1.5)-.5)*.10; bowl+=rings*step(1.2,r);
 float rim=length(q-vec2(4.75,-.05))-.17;
 float deck=max(disc(q-vec2(0,.75),2.1,.75),-(p.y-.6));
 float dome=length(q-vec2(0,.95))-1.05;
 float stem=r-(.52+.9*smoothstep(-2.2,-1.,p.y)+1.5*smoothstep(-5.,-9.,p.y)); stem=max(stem*.7,p.y+.6);
 stem+=abs(fract(atan(p.z,p.x)*2.55)-.5)*.10;
 float mast=max(length(p.xz-vec2(.5,.2))-.035,p.y-4.2); mast=min(mast,max(length(p.xz+vec2(.35,.3))-.03,p.y-3.3)); mast=max(mast,-p.y);
 vec2 m=vec2(min(min(body,deck),min(bowl,stem)),3.);
 m=pick(m,vec2(rim,4.)); m=pick(m,vec2(dome,5.)); m=pick(m,vec2(mast,3.));
 return m*vec2(s,1.);}
vec2 map(vec3 p){
 vec2 m=vec2((p.y-ground(p.xz))*.55,1.);
 float b=1e5;
 b=min(b,butte(p,vec2(-18.,12.),6.4,21.,1.));
 b=min(b,butte(p,vec2(27.,13.),6.,22.,5.));
 b=min(b,butte(p,vec2(-20.,62.),6.5,34.,8.));
 b=min(b,butte(p,vec2(-37.,80.),7.,22.,12.));
 b=min(b,butte(p,vec2(4.,112.),8.,47.,17.));
 b=min(b,butte(p,vec2(55.,98.),12.,40.,21.));
 b=min(b,butte(p,vec2(-58.,130.),13.,36.,26.));
 b=min(b,butte(p,vec2(36.,150.),9.,52.,31.));
 b=min(b,butte(p,vec2(-9.,165.),6.,30.,35.));
 m.x=smin(m.x,b,1.6); if(b<m.x+.4)m.y=2.;
 vec3 q=p; m=pick(m,saucer(q,vec3(18.5,15.5,44.),3.3));
 m=pick(m,saucer(q,vec3(-2.5,9.2,70.),2.));
 return m;}
vec2 march(vec3 o,vec3 d,float far,int n){float t=.05;float id=0.;
 for(int i=0;i<n;i++){vec2 h=map(o+d*t);if(h.x<.0006*t){id=h.y;break;}t+=h.x;if(t>far)break;}
 return vec2(t,t>far?0.:id);}
vec3 normal(vec3 p,float t){vec2 e=vec2(.0012*t+.002,0);
 return normalize(vec3(map(p+e.xyy).x-map(p-e.xyy).x,map(p+e.yxy).x-map(p-e.yxy).x,map(p+e.yyx).x-map(p-e.yyx).x));}
float shadow(vec3 p,vec3 n){float r=1.,t=.2;p+=n*.06;for(int i=0;i<70;i++){float h=map(p+SUN*t).x;r=min(r,9.*h/t);t+=clamp(h,.06,2.5);if(r<.01||t>70.)break;}return smoothstep(0.,1.,clamp(r,0.,1.));}
float ao(vec3 p,vec3 n){float o=0.,s=1.;for(int i=1;i<6;i++){float h=.28*float(i);o+=(h-map(p+n*h).x)*s;s*=.62;}return clamp(1.-o*.62,0.,1.);}
vec3 sky(vec3 d){
 float y=max(d.y,0.);
 vec3 c=mix(vec3(.98,.70,.42),vec3(.80,.66,.50),smoothstep(0.,.16,y));
 c=mix(c,vec3(.27,.42,.42),smoothstep(.10,.55,y));
 vec3 P=normalize(vec3(-.10,.40,1.)); float a=dot(d,P), R=.988;
 float disk=smoothstep(R,R+.0004,a);
 vec3 u=normalize(cross(vec3(.25,1,0),P)),v=cross(P,u); vec2 q=vec2(dot(d,u),dot(d,v))/.1545;
 float band=fbm(vec3(q.y*7.+fbm(vec3(q*2.5,2.))*1.1,q.x*.5,4.));
 vec3 pl=mix(vec3(.93,.55,.30),vec3(.99,.86,.64),band)*(.62+.5*smoothstep(-.9,.7,dot(q,vec2(.65,.5))));
 c=mix(c,mix(pl,c,.22+.35*smoothstep(.35,.0,d.y)),disk);
 float cl=fbm(vec3(d.xz/(d.y+.16)*vec2(.8,2.6),5.)); 
 c=mix(c,vec3(1.,.83,.62),smoothstep(.52,.78,cl)*.5*smoothstep(.02,.16,y)*(1.-smoothstep(.4,.7,y))*(1.-disk*.6));
 return c;}
vec3 haze(vec3 c,vec3 d,float t,float y){
 float f=1.-exp(-pow(t*.0088,1.35)); f*=mix(1.,.62,smoothstep(0.,34.,y));
 return mix(c,mix(vec3(.93,.62,.36),sky(normalize(vec3(d.x,.09,d.z))),.4),f);}
vec3 shade(vec3 o,vec3 d,vec2 h){
 if(h.y<.5)return sky(d);
 vec3 p=o+d*h.x,n=normal(p,h.x),a; float gloss=0.,glow=0.;
 if(h.y<1.5){a=mix(vec3(.80,.30,.12),vec3(.92,.44,.20),fbm(vec3(p.xz*.25,2.)));
  float rip=sin((p.x*.9+p.z*.45+noise(p*.5)*2.6)*9.); n=normalize(n+vec3(rip*.09,0,rip*.05)*smoothstep(60.,8.,h.x));
  a*=mix(.42,1.,smoothstep(.02,.7,p.y));}
 else if(h.y<2.5){float s=fbm(vec3(p.xz*.05,p.y*.85+noise(p*.25)*1.4));
  a=mix(vec3(.40,.10,.05),vec3(.86,.29,.11),smoothstep(.25,.7,s)); a=mix(a,vec3(.93,.60,.34),smoothstep(.62,.8,s)*.6);
  n=normalize(n+(vec3(noise(p*3.1),noise(p*3.1+9.),noise(p*3.1+21.))-.5)*.7);
  a*=.75+.5*fbm(p*2.);}
 else if(h.y<3.5){a=vec3(.40,.35,.30)*(.8+.35*noise(p*vec3(1.5,6.,1.5)));gloss=.35;
  float w=step(.5,fract(p.y*1.15))*step(.86,fract(p.y*1.15)+.0)*step(.35,noise(vec3(atan(p.z-44.,p.x-18.5)*30.,floor(p.y*1.15),1.)))*step(n.y,-.05); glow=w*.8;}
 else if(h.y<4.5){a=vec3(.85,.42,.18);gloss=.5;glow=.25;}
 else{a=vec3(.62,.40,.24);gloss=.9;glow=.18;}
 float l=max(dot(n,SUN),0.),s=l>0.?shadow(p,n):0.,o2=ao(p,n);
 vec3 c=a*(vec3(1.75,1.18,.72)*1.55*l*s+vec3(.30,.36,.40)*(.55+.45*n.y)*o2+vec3(.42,.20,.09)*max(-n.y*.5+.5,0.)*o2*.75);
 vec3 r=reflect(d,n); c+=gloss*(sky(vec3(r.x,abs(r.y),r.z))*.28*o2+vec3(1.,.8,.5)*pow(max(dot(r,SUN),0.),40.)*s);
 c+=glow*vec3(1.,.62,.28);
 return haze(c,d,h.x,p.y);}
vec3 scene(vec2 uv){
 vec3 o=vec3(0.,4.6,-13.),d=normalize(vec3(uv.x,uv.y+.155,1.28));
 vec2 h=march(o,d,300.,420);
 float tw=d.y<0.?-o.y/d.y:1e5;
 if(tw<h.x||(h.y<.5&&tw<300.)){
  vec3 p=o+d*tw; float k=1./(1.+tw*.05);
  vec2 q=p.xz*vec2(.55,1.5); float e=.04;
  float n0=fbm(vec3(q,1.)),nx=fbm(vec3(q+vec2(e,0),1.)),nz=fbm(vec3(q+vec2(0,e),1.));
  vec3 n=normalize(vec3((n0-nx)/e*.085*k,1.,(n0-nz)/e*.13*k));
  vec3 r=reflect(d,n); r.y=abs(r.y)+.004; r=normalize(r);
  vec2 g=march(p+vec3(0,.03,0),r,220.,170); vec3 c=shade(p,r,g);
  float f=.10+.90*pow(1.-max(dot(-d,n),0.),3.2);
  float depth=-ground(p.xz); 
  vec3 deep=mix(vec3(.16,.34,.31),vec3(.02,.115,.12),smoothstep(0.,.9,depth));
  vec3 w=mix(deep,c*vec3(.86,.95,.93),clamp(f,0.,.86));
  float foam=smoothstep(.10,.0,depth+(fbm(vec3(p.xz*1.6,4.))-.5)*.22)+.55*smoothstep(.05,.0,abs(depth-.38+(noise(vec3(p.xz*.8,7.))-.5)*.35));
  w=mix(w,vec3(1.,.90,.74),clamp(foam,0.,1.)*.62*smoothstep(110.,20.,tw));
  return mix(w,vec3(.93,.62,.36),(1.-exp(-pow(tw*.0085,1.5)))*.72);}
 return shade(o,d,h);}
void main(){
 vec3 c=vec3(0.);
 for(int i=0;i<AA;i++){vec2 j=vec2(float(i%2),float(i/2))/2.;
  vec2 uv=((gl_FragCoord.xy+j)*2.-res)/res.y/zoom+shift; c+=min(scene(uv),3.);}
 c/=float(AA);
 c*=.86; c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); c=pow(c,vec3(.80));
 c=mix(vec3(dot(c,vec3(.3,.6,.1))),c,1.08); c=mix(c,c*vec3(1.05,.96,.90),.7); c=mix(c,c*c*(3.-2.*c),.35);
 vec2 v=gl_FragCoord.xy/res-.5; c*=1.-dot(v,v)*.55;
 c+=(hash(vec3(gl_FragCoord.xy,1.))-.5)*.035;
 color=vec4(c,1.);}
