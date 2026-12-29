// The fire: one flame for each of the first wallets, on a bed of coals. Everything is computed on the graphics card.
// Without WebGL the page shows plain bars instead. With "reduce motion" it is one still picture.
const FRAG = `
precision highp float;
uniform vec2 R;          // size in pixels
uniform float T, N, S;   // time, number of flames, size of a pixel
uniform float M, G;      // height of the tallest flame in pixels, a gust of sparks when somebody burns
uniform float H[12];     // height of each flame, 0 to 1
uniform float A[12];     // how bright: 1, or more under the pointer
uniform float X[12];     // the middle of each flame
uniform float U[12];     // the room it has
uniform float B;         // where the coals end, 0 to 1
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 hash2(vec2 p){float n=hash(p);return vec2(n,hash(p+n));}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=mat2(1.6,1.2,-1.2,1.6)*p+17.1;a*=.5;}return s;}
vec3 heat(float t){t=clamp(t,0.,1.3);return vec3(1.7*smoothstep(0.,.5,t),1.15*pow(t,1.9),.62*pow(t,4.6));}
// one flame. f: height, brightness, middle, room. Returns colour and how solid it is
vec4 flame(vec2 q,vec4 f,float i,float ground){
  float w=f.w, x=(q.x-f.z)/w, tall=M*f.x, y=(q.y-ground*.90)/tall;
  if(f.x<=0.||abs(x)>.95||y<-.2||y>1.45) return vec4(0);
  float g=y*tall/w, t=T*(1.05+.12*sin(i*5.)), sd=i*13.7;     // the same grain in small and in tall flames
  vec2 warp=vec2(fbm(vec2(x*2.4+sd,g*1.5-t*1.3)),fbm(vec2(x*2.4-sd,g*1.3-t*1.+7.)))-.47;
  float sway=(noise(vec2(sd,t*.55))-.5)*.24+(noise(vec2(sd+4.,g*.9-t*1.))-.5)*.55;
  float up=clamp(y,0.,1.3);
  float xx=x+sway*up*.8+warp.x*(.12+.75*up), yy=y+warp.y*.42*up;
  float wide=(.19+.13*f.x)*mix(.66,1.,smoothstep(-.06,.2,y));
  // a drop: round at the foot, a point at the top
  float shape=1.-abs(xx)/(wide*pow(clamp(1.04-yy,0.,1.),.72)+.03);
  float lick=fbm(vec2(xx*5.6+sd,g*2.1-t*2.2)+warp*1.8), thread=fbm(vec2(xx*15.+sd,g*1.5-t*2.8));
  float body=shape*1.1+(lick-.52)*1.9*(.18+up)-up*up*.30;
  float s=smoothstep(0.,.62,body)*smoothstep(-.12,.03,y)*smoothstep(1.12,.80,yy);
  if(s<=0.) return vec4(0);
  float hot=s*(.44+.66*lick+.40*thread)*(1.13-.52*up)*(.86+.2*f.x);
  // the core close to the coals is thinner: darker and deeper in colour
  hot*=1.-.36*smoothstep(.30,.0,length(vec2(xx/wide*.75,(y-.03)*3.2)))*(1.-lick*.6);
  vec3 c=heat(hot*f.y)+vec3(.02,.07,.28)*smoothstep(.35,.95,shape)*smoothstep(.10,0.,abs(y+.005))*.55;
  return vec4(c,s);
}
void main(){
  vec2 q=gl_FragCoord.xy, u=q/R;
  float ground=R.y*B, near=0., cover=0., d1=9., d2=9., i1=0., i2=0.;
  vec4 f1=vec4(0,1,0,1), f2=f1;
  vec3 c=vec3(0);
  // only the two flames next to this pixel can touch it
  for(int k=0;k<12;k++){
    float i=float(k); if(i>=N) break;
    float x=(q.x-X[k])/U[k], d=abs(x); vec4 f=vec4(H[k],A[k],X[k],U[k]);
    near+=H[k]*exp(-x*x*2.3);
    if(d<d1){d2=d1;f2=f1;i2=i1;d1=d;f1=f;i1=i;}else if(d<d2){d2=d;f2=f;i2=i;}
  }
  if(d2<.95){vec4 f=flame(q,f2,i2,ground);c=f.rgb*f.a;cover=f.a;}
  if(d1<.95){vec4 f=flame(q,f1,i1,ground);c=c*(1.-.35*f.a)+f.rgb*f.a;cover=max(cover,f.a);}
  // light in the smoke
  float over=max(q.y-ground,0.)/M;
  float g0=near*exp(-over*1.9);
  float smoke=fbm(vec2(q.x/S/330.,q.y/S/210.-T*.16)+fbm(vec2(q.x/S/520.,q.y/S/420.-T*.07))*1.4);
  c+=vec3(.40,.095,.018)*g0*(.12+.62*smoke*smoke)*(1.-cover*.7);
  // coals: cells with glowing gaps, flatter towards the back
  float dep=clamp(q.y/ground,0.,1.12);
  if(u.y<B*1.12){
    vec2 p=vec2((q.x-R.x*.5)/S/mix(66.,38.,dep)+90.,pow(dep,1.3)*4.6);
    vec2 ip=floor(p),f=fract(p); float a=9.,b=9.; vec2 id=vec2(0);
    for(int j=-1;j<=1;j++)for(int l=-1;l<=1;l++){vec2 o=vec2(float(l),float(j)),r=o+hash2(ip+o)-f;float e=dot(r,r);if(e<a){b=a;a=e;id=ip+o;}else if(e<b)b=e;}
    float gap=sqrt(b)-sqrt(a), one=hash(id+3.7), grain=fbm(p*5.);
    float hot=clamp(near*.8+.13+G*.4,0.,1.25)*smoothstep(-.1,.8,dep)*(.74+.26*sin(T*(.5+one)+one*40.))*(.45+.9*noise(p*.7+T*.05));
    vec3 stone=vec3(.055,.046,.042)*(.35+.9*one)*(.45+.9*grain)*(.3+.95*smoothstep(0.,.5,gap));
    stone+=vec3(.30,.075,.016)*near*.34*(.3+grain)*smoothstep(.05,.5,gap);
    vec3 coal=stone+heat(hot*(1.06-smoothstep(0.,.13+.13*grain,gap)))+heat(hot*.7*one)*.30*smoothstep(.55,.75,grain);
    float edge=smoothstep(1.10,.94,dep+.12*(noise(vec2(q.x/S/19.,3.))-.5));
    float fade=mix(1.,smoothstep(.10,.78,dep),edge);
    c=mix(c,c*(.45+.4*cover)+coal,edge)*fade;
  }
  // coins on the coals, the back ones first
  if(q.y<ground*1.35&&q.y>ground*.3&&f1.x>.02&&d1<.62){
    float h=f1.x, w=f1.w, r=min(w*.092,19.*S), aa=1.4/r;
    for(int j=0;j<7;j++){
      float o=float(j); if(o>2.+h*5.) break;
      vec2 e=hash2(vec2(i1*3.1+1.,o*7.3+2.));
      vec2 m=vec2(f1.z+(e.x-.5)*w*(.42+.24*h),ground*(1.00-.050*o)+(e.y-.5)*4.*S);
      float tilt=.36+.22*hash(e+3.);
      vec2 d=(q-m)/r; d.y-=d.x*(e.y-.5)*.5;
      vec2 z=vec2(d.x,d.y/tilt);
      float top=length(z), side=length(vec2(d.x,(d.y+.26)/tilt));
      float face=smoothstep(1.+aa,1.-aa,top);
      float solid=max(max(face,smoothstep(1.+aa,1.-aa,side)),smoothstep(1.+aa,1.-aa,abs(d.x))*step(d.y,0.)*step(-.26,d.y));
      if(solid<=0.) continue;
      float rim=smoothstep(.78,.86,top)*face, bars=0.;
      for(int n=0;n<3;n++){float v=z.y-(float(n)-1.)*.34; bars=max(bars,smoothstep(.10+aa,.10-aa,abs(v))*smoothstep(.42+aa,.42-aa,abs(z.x+v*(n==1?1.:-1.))));}
      vec3 metal=vec3(.50,.27,.11)*(.35+.65*smoothstep(1.,-.6,z.y+z.x*.3*sign(f1.z-q.x)))*(.42+near*.7);
      metal*=mix(.42,1.,face)*(1.-.5*bars)*(1.+.8*rim);
      float ember=smoothstep(.5,1.05,fbm(z*1.7+e*9.)+.35*hash(e))*(.75+.25*sin(T*2.+o*3.));
      metal+=heat(ember*.95)*(.35+.65*face)*.8;
      c=mix(c,metal,solid);
    }
  }
  // tongues that lick over the coins
  c+=vec3(.75,.20,.03)*near*.30*smoothstep(.62,.9,fbm(vec2(q.x/S/26.,q.y/S/34.-T*2.2)))*smoothstep(1.45,1.0,q.y/ground)*smoothstep(.72,1.,q.y/ground);
  // sparks, longer when they are fast
  for(int l=0;l<3;l++){
    float z=l==0?36.:l==1?62.:104., v=l==0?2.3:l==1?1.5:1.1;
    vec2 p=q/S/z; p.y-=T*v; p.x+=(noise(vec2(p.y*.55,float(l)*7.))-.5)*1.6;
    vec2 ip=floor(p); vec2 r=hash2(ip+float(l)*31.); if(r.x>.07+.05*G) continue;
    vec2 o=fract(p)-.5-(hash2(ip+9.)-.5)*.6;
    float life=smoothstep(1.5+G,.15,over+r.y*.5)*smoothstep(B*.85,B*1.15,u.y);
    c+=vec3(3.,1.05,.2)*smoothstep(.062,.0,length(o*vec2(1.25,.62)))*life*clamp(near*1.5+G,0.,1.2)*(.55+.45*sin(T*9.+r.y*60.));
  }
  c=1.-exp(-c*1.22);
  c=mix(c,c*c*(3.-2.*c),.28);
  c+=(hash(q+fract(T))-.5)*.014;
  gl_FragColor=vec4(c,clamp(max(c.r,max(c.g,c.b))*1.7,0.,1.));
}`;
export function createFire(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const make = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : (console.warn(gl.getShaderInfoLog(s)), null);
  };
  const v = make(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0,1);}'),
    f = make(gl.FRAGMENT_SHADER, FRAG);
  if (!v || !f) return null;
  const p = gl.createProgram();
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const at = Object.fromEntries(['R', 'T', 'N', 'S', 'M', 'G', 'B', 'H', 'A', 'X', 'U'].map(k => [k, gl.getUniformLocation(p, k)])),
    still = matchMedia('(prefers-reduced-motion: reduce)'),
    want = new Float32Array(12),
    is = new Float32Array(12),
    light = new Float32Array(12).fill(1),
    mid = new Float32Array(12),
    room = new Float32Array(12),
    kick = new Float32Array(12),
    px = new Float32Array(12);
  let n = 1,
    most = 200, // the tallest flame, in pixels of the page
    base = 0.24,
    gust = 0,
    hot = -1,
    seen = true,
    last = 0,
    raf = 0,
    lost = false,
    slow = 0,
    scale = 1;
  function draw(t) {
    const S = Math.min(devicePixelRatio || 1, 1.5) * scale,
      w = Math.round(canvas.clientWidth * S),
      h = Math.round(canvas.clientHeight * S);
    if (!w || !h || lost) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform2f(at.R, w, h);
    gl.uniform1f(at.T, t / 1000);
    gl.uniform1f(at.N, n);
    gl.uniform1f(at.S, S);
    gl.uniform1f(at.M, most * S);
    gl.uniform1f(at.G, gust);
    gl.uniform1f(at.B, base);
    gl.uniform1fv(
      at.H,
      is.map((v, i) => v * (1 + kick[i])),
    );
    for (const [k, l] of [
      ['X', mid],
      ['U', room],
    ]) {
      for (let i = 0; i < 12; i++) px[i] = l[i] * S;
      gl.uniform1fv(at[k], px);
    }
    gl.uniform1fv(at.A, light);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function step(t) {
    raf = 0;
    if (!seen || document.hidden || lost) return;
    raf = requestAnimationFrame(step);
    const d = t - last;
    if (d < 30) return;
    last = t;
    if (d < 400) {
      // a weak machine gets a coarser fire before it gets a slow one
      slow = d > 60 ? slow + 1 : Math.max(0, slow - 0.5);
      if (slow > 12 && scale > 0.45) {
        scale *= 0.75;
        slow = 0;
      }
    }
    const k = Math.min(1, d / 420);
    for (let i = 0; i < 12; i++) {
      is[i] += (want[i] - is[i]) * k;
      kick[i] *= Math.exp(-d / 1400);
      light[i] += ((i === hot ? 1.3 : hot < 0 ? 1 : 0.78) - light[i]) * Math.min(1, d / 120);
    }
    gust *= Math.exp(-d / 1100);
    draw(t);
  }
  const go = () => {
    if (still.matches) {
      is.set(want);
      for (let i = 0; i < 12; i++) light[i] = i === hot ? 1.3 : hot < 0 ? 1 : 0.78;
      draw(41000);
    } else raf ||= requestAnimationFrame(step);
  };
  canvas.addEventListener('webglcontextlost', () => {
    lost = true;
    canvas.dispatchEvent(new Event('fireout'));
  });
  new IntersectionObserver(e => {
    seen = e.at(-1).isIntersecting;
    if (seen) go();
  }).observe(canvas);
  new ResizeObserver(go).observe(canvas);
  document.addEventListener('visibilitychange', go);
  still.addEventListener?.('change', go);
  return {
    /* list: height from 0 to 1, the middle and the room of each flame. top and ground in pixels of the page */
    set(list, tallest, ground) {
      n = Math.max(1, list.length);
      most = tallest;
      base = ground;
      want.fill(0);
      list.forEach((q, i) => {
        want[i] = q.h;
        mid[i] = q.x;
        room[i] = q.w;
      });
      go();
    },
    /* somebody burned: sparks everywhere, and the flame of that wallet jumps */
    burst(i) {
      gust = 1;
      if (i >= 0 && i < 12) kick[i] = 0.35;
      go();
    },
    look(i) {
      hot = i;
      go();
    },
  };
}
