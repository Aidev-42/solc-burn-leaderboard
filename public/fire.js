// The fire: one flame for each of the first wallets, on a bed of coals. Everything is computed on the graphics card.
// Without WebGL the page shows plain bars instead. With "reduce motion" it is one still picture.
const FRAG = `
precision highp float;
uniform vec2 R;          // size in pixels
uniform float T, N, S;   // time, number of flames, size of a pixel
uniform float H[12];     // height of each flame, 0 to 1
uniform float A[12];     // how bright: 1, or more under the pointer
const float BASE = .26;  // where the coals end
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec2 hash2(vec2 p){float n=hash(p);return vec2(n,hash(p+n));}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+17.1;a*=.5;}return s;}
vec3 heat(float t){t=clamp(t,0.,1.25);return vec3(1.45*smoothstep(0.,.55,t),1.25*pow(t,2.1),1.1*pow(t,5.5));}
void main(){
  vec2 q=gl_FragCoord.xy, u=q/R;
  float col=R.x/N, unit=min(col,190.*S), top=R.y*(1.-BASE);
  vec3 c=vec3(0);
  float near=0.;
  for(int k=0;k<12;k++){
    float i=float(k); if(i>=N) break;
    float h=H[k]; if(h<=0.) continue;
    float x=(q.x-(i+.5)*col)/unit, px=abs(x);
    near+=h*exp(-x*x*2.6);
    if(px>1.1) continue;
    float y=(q.y-R.y*BASE*.93)/(top*h*.98);
    if(y<-.25||y>1.35) continue;
    float yy=y*h*top/unit;                     // the same grain in small and in tall flames
    float n=fbm(vec2(x*2.4+i*9.7,yy*1.15-T*1.15)), m=fbm(vec2(x*5.+i*3.1,yy*2.3-T*2.1));
    float lean=(noise(vec2(i*4.,T*.45))-.5)*.35*max(y,0.);
    float bend=x+lean+(n-.48)*(.12+.75*clamp(y,0.,1.));
    float w=.42*pow(max(1.-y,0.),.62)*(.5+.5*smoothstep(-.12,.2,y))*(.72+.28*h);
    float d=1.-abs(bend)/max(w,.001);
    float body=smoothstep(0.,.9,d)*(.36+.98*n+.3*m)*(1.06-.6*y);
    body*=smoothstep(1.2,.55,y+m*.5)*smoothstep(-.10*(1.+n),.05,y);
    c+=heat(body*A[k])*vec3(1.,.86,.5);
    // the cool root, where gas burns blue
    c+=vec3(.03,.09,.30)*smoothstep(.2,.9,d)*smoothstep(.10,.0,abs(y+.02))*.45;
  }
  // glow in the smoke behind
  float g=near*exp(-max(u.y-BASE,0.)*2.7);
  c+=vec3(.34,.085,.018)*g*.42*(.72+.56*fbm(u*vec2(R.x/R.y*2.,2.)-vec2(0.,T*.12)));
  // coals: cells with glowing gaps, flatter towards the back
  if(u.y<BASE*1.12){
    float dep=clamp(u.y/BASE,0.,1.12);
    vec2 p=vec2((q.x-R.x*.5)/S/mix(52.,34.,dep)+90., pow(dep,1.35)*5.4);
    vec2 ip=floor(p),f=fract(p); float a=9.,b=9.; vec2 id=vec2(0);
    for(int j=-1;j<=1;j++)for(int l=-1;l<=1;l++){vec2 o=vec2(float(l),float(j)),r=o+hash2(ip+o)-f;float e=dot(r,r);if(e<a){b=a;a=e;id=ip+o;}else if(e<b)b=e;}
    float gap=sqrt(b)-sqrt(a), one=hash(id+3.7);
    float hot=clamp(near*.9+.12,0.,1.3)*smoothstep(-.1,.75,dep)*(.72+.28*sin(T*(.5+one)+one*40.))*(.55+.75*noise(p*.6+T*.05));
    vec3 stone=vec3(.030,.027,.026)*(.5+1.5*one)*(.35+.9*smoothstep(0.,.45,gap));
    vec3 coal=stone+heat(hot*(1.08-smoothstep(0.,.24,gap)))+heat(hot*.55*one)*.35*smoothstep(.1,.6,one);
    float edge=smoothstep(1.12,.93,dep+.10*(noise(vec2(q.x/S/17.,3.))-.5));
    c=mix(c,c*.35+coal,edge)*mix(1.,smoothstep(.12,.82,dep),edge);
  }
  // sparks
  for(int l=0;l<2;l++){
    float z=l==0?34.:58.; vec2 p=q/S/z; p.y-=T*(l==0?1.7:1.05); p.x+=sin(p.y*.7+float(l)*2.)*.35;
    vec2 ip=floor(p); vec2 r=hash2(ip+float(l)*31.); if(r.x>.10) continue;
    vec2 o=fract(p)-.5-(hash2(ip+9.)-.5)*.7;
    float life=smoothstep(1.02,.35,u.y)*smoothstep(BASE*.8,BASE*1.2,u.y);
    c+=vec3(2.4,.85,.16)*smoothstep(.06,.0,length(o))*life*clamp(near*1.6,0.,1.)*(.5+.5*sin(T*9.+r.y*60.));
  }
  c=1.-exp(-c*1.25);
  c+=(hash(q+fract(T))-.5)*.012;
  float al=clamp(max(c.r,max(c.g,c.b))*1.6,0.,1.);
  gl_FragColor=vec4(c,al);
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
  const at = Object.fromEntries(['R', 'T', 'N', 'S', 'H', 'A'].map(k => [k, gl.getUniformLocation(p, k)])),
    still = matchMedia('(prefers-reduced-motion: reduce)'),
    want = new Float32Array(12),
    is = new Float32Array(12),
    light = new Float32Array(12).fill(1);
  let n = 1,
    hot = -1,
    seen = true,
    last = 0,
    raf = 0,
    lost = false,
    slow = 0,
    scale = 1;
  function draw(t) {
    const S = Math.min(devicePixelRatio || 1, 1.5) * 0.8 * scale,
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
    gl.uniform1fv(at.H, is);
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
      light[i] += ((i === hot ? 1.3 : hot < 0 ? 1 : 0.78) - light[i]) * Math.min(1, d / 120);
    }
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
    /* heights from 0 to 1, one for each flame */
    set(list) {
      n = Math.max(1, list.length);
      want.fill(0);
      list.forEach((h, i) => (want[i] = h));
      go();
    },
    look(i) {
      hot = i;
      go();
    },
  };
}
