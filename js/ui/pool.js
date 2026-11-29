/**
 * Sfondo: mercurio vivo che riflette uno studio fotografico (WebGL, nessuna dipendenza).
 * Si ferma quando l'app è nascosta o con "riduci movimento"; senza WebGL resta il colore di fondo.
 *   set(r)        luce del filo d'accento in base alla quota rimasta (0–1)
 *   ripple(x, y)  onda dopo una registrazione
 * Lo studio riflesso prende la tinta dell'app (TINT_COLORS in theme.js), letta da data-tint.
 */
import { TINT_COLORS } from "./theme.js";
const RM = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const isDark = () => document.documentElement.dataset.theme === "dark";
const NOOP = { ripple() {}, set() {}, frame() {} };

const FS = `precision highp float;
uniform vec2 uRes;uniform float uScale,uT,uLight,uDark;uniform vec2 uTilt;uniform vec4 uRip[8];uniform vec3 uAcc;uniform vec2 uBand;uniform vec3 uBgL,uBgD;
float RIP(vec2 p){float h=0.;for(int i=0;i<8;i++){vec4 r=uRip[i];float dt=uT-r.z;
 if(r.w>0.&&dt>0.&&dt<7.){float d=distance(p,r.xy);float f=dt*240.;float x=d-f;float w=38.+dt*30.;
  float fall=exp(-dt*.55)*(150./(150.+d));
  h+=r.w*sin(x*.075)*exp(-x*x/(2.*w*w))*fall;
  float x2=d-f*.6;float w2=24.+dt*18.;h+=.5*r.w*sin(x2*.11)*exp(-x2*x2/(2.*w2*w2))*fall*exp(-dt*.4);}}
 return h;}
float SW(vec2 p){float t=uT;
 return 2.4*sin(p.x*.0105+t*.38+sin(p.y*.0062+t*.19)*2.2)
      +1.7*sin(p.y*.0128-t*.31+sin(p.x*.0085-t*.15)*1.7)
      +.7*sin((p.x-p.y)*.019+t*.55);}
vec3 env(vec2 c){
 vec3 lo=mix(uBgL-.045,uBgD*.77,uDark);
 vec3 hi=mix(mix(uBgL,vec3(1.),.8),uBgD+vec3(.077,.077,.09)+(uBgD-dot(uBgD,vec3(1./3.)))*2.5,uDark);
 vec3 col=mix(hi,lo,smoothstep(.0,1.,c.y));
 float d=dot(c-vec2(.62,.22),normalize(vec2(.42,1.)));
 float box=smoothstep(.15,.02,abs(d));
 col=mix(col,mix(vec3(1.),vec3(.93,.93,.95),uDark),box*mix(.55,.9,uDark));
 float dk=smoothstep(.06,.0,abs(c.y-.58-.04*sin(c.x*3.)));
 col=mix(col,mix(vec3(.08,.08,.09),vec3(0.),uDark),dk*mix(.85,.6,uDark));
 float s1=smoothstep(.006,.0,abs(c.y-.86));col+=vec3(1.)*s1*mix(.5,.8,uDark);
 float s2=smoothstep(.004,.0,abs(c.x-.12));col+=vec3(1.)*s2*mix(.35,.5,uDark);
 float r=smoothstep(.012,.0,abs(c.y-.40));float rg=smoothstep(.09,.0,abs(c.y-.40));
 col=mix(col,uAcc,r*mix(.25,1.,uLight));col+=uAcc*rg*mix(.05,.35,uLight)*mix(.5,1.,uDark);
 return col;}
void main(){
 vec2 p=vec2(gl_FragCoord.x,uRes.y*uScale-gl_FragCoord.y)/uScale;
 float e=1.5;
 float s=SW(p);vec2 gs=vec2(SW(p+vec2(e,0.))-s,SW(p+vec2(0.,e))-s)/e;
 float r=RIP(p);vec2 gr=vec2(RIP(p+vec2(e,0.))-r,RIP(p+vec2(0.,e))-r)/e;
 vec2 g=gs*7.+gr*.55;
 vec3 n=normalize(vec3(-g,1.));
 vec2 c=p/uRes+n.xy*vec2(.34,.5)+uTilt*vec2(.04,.03);
 vec3 col=env(c);
 float slope=length(g);
 col*=1.-smoothstep(.15,1.2,slope)*mix(.35,.55,uDark);
 vec3 L=normalize(vec3(-.35+uTilt.x*.3,-.7+uTilt.y*.2,1.));
 float sp=pow(max(dot(n,normalize(L+vec3(0.,0.,1.))),0.),420.);
 col+=vec3(1.)*sp*mix(.6,.9,uDark);
 vec2 v=p/uRes-.5;col*=1.-dot(v,v)*mix(.18,.6,uDark);
 col=mix(mix(uBgL,uBgD,uDark),col,smoothstep(uBand.x,uBand.y,p.y));
 gl_FragColor=vec4(col,1.);}`;
const VS = "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}";

export function createPool(canvas) {
  if (!canvas) return NOOP;
  let gl = null;
  try { gl = canvas.getContext("webgl", { antialias: false, alpha: false, powerPreference: "low-power" }); } catch (e) { gl = null; }
  if (!gl) { canvas.remove(); return NOOP; }
  const st = { light: 1, lightT: 1, dark: isDark() ? 1 : 0, tilt: [0, 0], tiltT: [0, 0], rip: [], t0: performance.now(), input: 0 };
  const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const tint = () => TINT_COLORS[document.documentElement.dataset.tint] || TINT_COLORS.rosso;
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) { canvas.remove(); return NOOP; }
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(pr, "a");
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  const U = {};
  ["uRes", "uScale", "uT", "uLight", "uDark", "uTilt", "uRip", "uAcc", "uBand", "uBgL", "uBgD"].forEach((n) => { U[n] = gl.getUniformLocation(pr, n); });
  let W = 0, H = 0, top = 0, inset = 0, scale = 1;

  function draw() {
    const rm = RM(), t = rm ? 14 : (performance.now() - st.t0) / 1000;
    st.light += (st.lightT - st.light) * (rm ? 1 : 0.05);
    st.dark += ((isDark() ? 1 : 0) - st.dark) * (rm ? 1 : 0.08);
    if (!st.input && !rm) st.tiltT = [Math.sin(t * 0.21) * 0.4, Math.cos(t * 0.16) * 0.3];
    st.tilt[0] += (st.tiltT[0] - st.tilt[0]) * (rm ? 1 : 0.06);
    st.tilt[1] += (st.tiltT[1] - st.tilt[1]) * (rm ? 1 : 0.06);
    const rp = new Float32Array(32);
    st.rip = rm ? [] : st.rip.filter((r) => t - r[2] < 7).slice(-8);
    st.rip.forEach((r, i) => rp.set(r, i * 4));
    gl.uniform2f(U.uRes, W, H); gl.uniform1f(U.uScale, scale); gl.uniform1f(U.uT, t);
    gl.uniform1f(U.uLight, st.light); gl.uniform1f(U.uDark, st.dark);
    gl.uniform2f(U.uTilt, st.tilt[0], st.tilt[1]); gl.uniform4fv(U.uRip, rp); const tc = tint();
    gl.uniform3fv(U.uAcc, tc.acc); gl.uniform3fv(U.uBgL, rgb(tc.light)); gl.uniform3fv(U.uBgD, rgb(tc.dark));
    gl.uniform2f(U.uBand, inset - top, inset - top + 72);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function size() {
    /* misure reali del canvas: in CSS sborda sopra e sotto della barra di stato (vedi #pool in app.css) */
    const r = canvas.getBoundingClientRect();
    W = Math.round(r.width) || document.documentElement.clientWidth; H = Math.round(r.height) || window.innerHeight; top = r.top;
    const probe = document.getElementById("sat-probe"); inset = probe ? probe.getBoundingClientRect().height : 0;
    /* risoluzione ridotta: il riflesso è morbido e la batteria ringrazia */
    scale = Math.min(window.devicePixelRatio || 1, 2) * (W > 700 ? 0.5 : 0.62);
    canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    draw();
  }
  function loop() { if (!document.hidden && !RM()) draw(); requestAnimationFrame(loop); }
  window.addEventListener("resize", size);
  size();
  requestAnimationFrame(loop);
  new MutationObserver(draw).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-tint"] });
  window.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    st.input = 1;
    st.tiltT = [(e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1];
  });
  return {
    ripple(x, y, amp) { if (!RM()) st.rip.push([x, y - top, (performance.now() - st.t0) / 1000, amp]); },
    set(light) { st.lightT = light; if (RM()) draw(); },
    frame: draw
  };
}
