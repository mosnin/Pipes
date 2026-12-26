(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push(["object"==typeof document?document.currentScript:void 0,758730,a=>{"use strict";var b,c=a.i(843476),d=a=>a<=.04045?a/12.92:Math.pow((a+.055)/1.055,2.4),e=a=>a<=.0031308?12.92*a:1.055*Math.pow(a,1/2.4)-.055,f=a=>{var b,c,e;let f,g,h,[i,j,k]=(b=d(a[0]),f=Math.cbrt(.4122214708*b+.5363325363*(c=d(a[1]))+.0514459929*(e=d(a[2]))),[.2104542553*f+.793617785*(g=Math.cbrt(.2119034982*b+.6806995451*c+.1073969566*e))-.0040720468*(h=Math.cbrt(.0883024619*b+.2817188376*c+.6299787005*e)),1.9779984951*f-2.428592205*g+.4505937099*h,.0259040371*f+.7827717662*g-.808675766*h]);return{L:i,C:Math.sqrt(j*j+k*k),H:Math.atan2(k,j)}},g=({L:a,C:b,H:c})=>{let d,f,g,h,i,j,k=b*Math.cos(c),l=b*Math.sin(c),[m,n,o]=(d=a+.3963377774*k+.2158037573*l,f=a-.1055613458*k-.0638541728*l,g=a-.0894841775*k-1.291485548*l,[4.0767416621*(h=d*d*d)-3.3077115913*(i=f*f*f)+.2309699292*(j=g*g*g),-1.2684380046*h+2.6097574011*i-.3413193965*j,-.0041960863*h-.7034186147*i+1.707614701*j]),p=a=>Math.max(0,Math.min(1,a));return[p(e(m)),p(e(n)),p(e(o))]},h=a=>{let b=parseInt(a.replace("#",""),16);return[(b>>16&255)/255,(b>>8&255)/255,(255&b)/255]},i=(a,b,c)=>{let d,e=a.C<1e-4?b.H:a.H,f=b.C<1e-4?a.H:b.H;return{L:a.L+(b.L-a.L)*c,C:a.C+(b.C-a.C)*c,H:((d=f-e)>Math.PI&&(d-=2*Math.PI),d<-Math.PI&&(d+=2*Math.PI),e+d*c)}};function j(a,b){if(0===a.length)return[];if(1===a.length){let c=g(a[0]);return Array.from({length:b},()=>c)}let c=[],d=a.length;for(let e=0;e<b;e++){let f=e/(b-1)*(d-1),h=Math.min(d-2,Math.floor(f)),j=f-h;c.push(g(i(a[h],a[h+1],j)))}return c}var k={red:"#FF3D7F",orange:"#FF7A1A",yellow:"#FFD600",green:"#C2FF3D",mint:"#00FFA8",teal:"#00E5D6",cyan:"#1FC8FF",blue:"#2E70FF",indigo:"#7B4FFF",purple:"#D33CFF",pink:"#FF3DC0",brown:"#D8A87B"};function l(a){let b=a.length,c=a.map((a,c)=>c/(b-1)),d=c.map(a=>Math.cos(2*Math.PI*.5*a)),e=c.map(a=>Math.sin(2*Math.PI*.5*a)),f=d.reduce((a,b)=>a+b,0),g=e.reduce((a,b)=>a+b,0),h=d.reduce((a,b)=>a+b*b,0),i=e.reduce((a,b)=>a+b*b,0),j=d.reduce((a,b,c)=>a+b*e[c],0),k=[[b,f,g],[f,h,j],[g,j,i]],l=c=>{let f=a.map(a=>a[c]),g=f.reduce((a,b)=>a+b,0),h=function(a,b){let c=a=>a[0][0]*(a[1][1]*a[2][2]-a[1][2]*a[2][1])-a[0][1]*(a[1][0]*a[2][2]-a[1][2]*a[2][0])+a[0][2]*(a[1][0]*a[2][1]-a[1][1]*a[2][0]),d=c(a);if(1e-9>Math.abs(d))return null;let e=c=>a.map((a,d)=>a.map((a,e)=>e===c?b[d]:a));return[c(e(0))/d,c(e(1))/d,c(e(2))/d]}(k,[g,f.reduce((a,b,c)=>a+b*d[c],0),f.reduce((a,b,c)=>a+b*e[c],0)]);if(!h)return{a:g/b,b:0,d:0};let[i,j,l]=h;return{a:i,b:Math.sqrt(j*j+l*l),d:(Math.atan2(-l,j)/(2*Math.PI)+1)%1}},m=l(0),n=l(1),o=l(2);return{a:[m.a,n.a,o.a],b:[m.b,n.b,o.b],c:[.5,.5,.5],d:[m.d,n.d,o.d]}}function m(a){if(0===a.length){var b,c;let a;return b=k.indigo,c=k.cyan,(a=j([f(h(b)),f(h(c))],17))[0]=h(b),a[a.length-1]=h(c),l(a)}return 1===a.length?{a:h(a[0]),b:[0,0,0],c:[1,1,1],d:[0,0,0]}:l(j(a.map(a=>f(h(a))),17))}function n(a,b,c,d){let e=b=>3*(1-b)*(1-b)*b*a+3*(1-b)*b*b*c+b*b*b,f=b=>3*(1-4*b+3*b*b)*a+3*(2*b-3*b*b)*c+3*b*b;return a=>{let c;if(a<=0)return 0;if(a>=1)return 1;let g=a;for(let b=0;b<8;b++){let b=e(g)-a;if(1e-6>Math.abs(b))break;let c=f(g);if(1e-6>Math.abs(c))break;g-=b/c}return 3*(1-(c=g))*(1-c)*c*b+3*(1-c)*c*c*d+c*c*c}}Object.fromEntries(Object.entries(k).map(([a,b])=>[a,f(h(b))])),m(["#00C0E8","#6155F5","#CB30E0"]),m(["#FF2D55","#CB30E0"]),m(["#0088FF","#00C0E8","#34C759"]),m(["#34C759","#FFCC00","#FF8D28"]),m(["#00C0E8","#0088FF","#6155F5"]),m(["#FFCC00","#FF8D28","#FF2D55"]),n(1,0,.35,.95),n(.25,.1,.25,1),n(.175,.885,.32,1.1);var o=a.i(271645);a.i(174080);var p=a=>a<=.04045?a/12.92:Math.pow((a+.055)/1.055,2.4),q=a=>a<=.0031308?12.92*a:1.055*Math.pow(a,1/2.4)-.055,r=a=>{var b,c,d;let e,f,g,[h,i,j]=(b=p(a[0]),e=Math.cbrt(.4122214708*b+.5363325363*(c=p(a[1]))+.0514459929*(d=p(a[2]))),[.2104542553*e+.793617785*(f=Math.cbrt(.2119034982*b+.6806995451*c+.1073969566*d))-.0040720468*(g=Math.cbrt(.0883024619*b+.2817188376*c+.6299787005*d)),1.9779984951*e-2.428592205*f+.4505937099*g,.0259040371*e+.7827717662*f-.808675766*g]);return{L:h,C:Math.sqrt(i*i+j*j),H:Math.atan2(j,i)}},s=({L:a,C:b,H:c})=>{let d,e,f,g,h,i,j=b*Math.cos(c),k=b*Math.sin(c),[l,m,n]=(d=a+.3963377774*j+.2158037573*k,e=a-.1055613458*j-.0638541728*k,f=a-.0894841775*j-1.291485548*k,[4.0767416621*(g=d*d*d)-3.3077115913*(h=e*e*e)+.2309699292*(i=f*f*f),-1.2684380046*g+2.6097574011*h-.3413193965*i,-.0041960863*g-.7034186147*h+1.707614701*i]),o=a=>Math.max(0,Math.min(1,a));return[o(q(l)),o(q(m)),o(q(n))]},t=a=>{let b=parseInt(a.replace("#",""),16);return[(b>>16&255)/255,(b>>8&255)/255,(255&b)/255]},u=(a,b,c)=>{let d,e=a.C<1e-4?b.H:a.H,f=b.C<1e-4?a.H:b.H;return{L:a.L+(b.L-a.L)*c,C:a.C+(b.C-a.C)*c,H:((d=f-e)>Math.PI&&(d-=2*Math.PI),d<-Math.PI&&(d+=2*Math.PI),e+d*c)}};function v(a,b){if(0===a.length)return[];if(1===a.length){let c=s(a[0]);return Array.from({length:b},()=>c)}let c=[],d=a.length;for(let e=0;e<b;e++){let f=e/(b-1)*(d-1),g=Math.min(d-2,Math.floor(f)),h=f-g;c.push(s(u(a[g],a[g+1],h)))}return c}var w={red:"#FF3D7F",orange:"#FF7A1A",yellow:"#FFD600",green:"#C2FF3D",mint:"#00FFA8",teal:"#00E5D6",cyan:"#1FC8FF",blue:"#2E70FF",indigo:"#7B4FFF",purple:"#D33CFF",pink:"#FF3DC0",brown:"#D8A87B"};function x(a){let b=a.length,c=a.map((a,c)=>c/(b-1)),d=c.map(a=>Math.cos(2*Math.PI*.5*a)),e=c.map(a=>Math.sin(2*Math.PI*.5*a)),f=d.reduce((a,b)=>a+b,0),g=e.reduce((a,b)=>a+b,0),h=d.reduce((a,b)=>a+b*b,0),i=e.reduce((a,b)=>a+b*b,0),j=d.reduce((a,b,c)=>a+b*e[c],0),k=[[b,f,g],[f,h,j],[g,j,i]],l=c=>{let f=a.map(a=>a[c]),g=f.reduce((a,b)=>a+b,0),h=function(a,b){let c=a=>a[0][0]*(a[1][1]*a[2][2]-a[1][2]*a[2][1])-a[0][1]*(a[1][0]*a[2][2]-a[1][2]*a[2][0])+a[0][2]*(a[1][0]*a[2][1]-a[1][1]*a[2][0]),d=c(a);if(1e-9>Math.abs(d))return null;let e=c=>a.map((a,d)=>a.map((a,e)=>e===c?b[d]:a));return[c(e(0))/d,c(e(1))/d,c(e(2))/d]}(k,[g,f.reduce((a,b,c)=>a+b*d[c],0),f.reduce((a,b,c)=>a+b*e[c],0)]);if(!h)return{a:g/b,b:0,d:0};let[i,j,l]=h;return{a:i,b:Math.sqrt(j*j+l*l),d:(Math.atan2(-l,j)/(2*Math.PI)+1)%1}},m=l(0),n=l(1),o=l(2);return{a:[m.a,n.a,o.a],b:[m.b,n.b,o.b],c:[.5,.5,.5],d:[m.d,n.d,o.d]}}function y(a){if(0===a.length){var b,c;let a;return b=w.indigo,c=w.cyan,(a=v([r(t(b)),r(t(c))],17))[0]=t(b),a[a.length-1]=t(c),x(a)}return 1===a.length?{a:t(a[0]),b:[0,0,0],c:[1,1,1],d:[0,0,0]}:x(v(a.map(a=>r(t(a))),17))}Object.fromEntries(Object.entries(w).map(([a,b])=>[a,r(t(b))]));var z={spectrum:{a:[.74,.72,.76],b:[.5,.52,.48],c:[1,1,1],d:[.92,.25,.58]},prism:y(["#00C0E8","#6155F5","#CB30E0"]),berry:y(["#FF2D55","#CB30E0"]),lagoon:y(["#0088FF","#00C0E8","#34C759"]),citrus:y(["#34C759","#FFCC00","#FF8D28"]),azure:y(["#00C0E8","#0088FF","#6155F5"]),ember:y(["#FFCC00","#FF8D28","#FF2D55"])};function A(a){return a?"string"==typeof a?z[a]:a:z.spectrum}function B(a,b,c,d){let e=b=>3*(1-b)*(1-b)*b*a+3*(1-b)*b*b*c+b*b*b,f=b=>3*(1-4*b+3*b*b)*a+3*(2*b-3*b*b)*c+3*b*b;return a=>{let c;if(a<=0)return 0;if(a>=1)return 1;let g=a;for(let b=0;b<8;b++){let b=e(g)-a;if(1e-6>Math.abs(b))break;let c=f(g);if(1e-6>Math.abs(c))break;g-=b/c}return 3*(1-(c=g))*(1-c)*c*b+3*(1-c)*c*c*d+c*c*c}}var C={linear:a=>a,easeOutQuart:a=>1-Math.pow(1-a,4),easeOutCubic:a=>1-Math.pow(1-a,3),easeInCubic:a=>a*a*a,easeInOutCubic:a=>a<.5?4*a*a*a:1-Math.pow(-2*a+2,3)/2,easeOutExpo:a=>1===a?1:1-Math.pow(2,-10*a),easeInOutQuint:a=>a<.5?16*a*a*a*a*a:1-Math.pow(-2*a+2,5)/2,snap:B(1,0,.35,.95),ease:B(.25,.1,.25,1),back:B(.175,.885,.32,1.1)},D=`
attribute vec2 a;
void main(){ gl_Position = vec4(a, 0.0, 1.0); }
`,E=`
precision mediump float;
uniform vec2 uRes;
uniform float uFeather; // device px faded at the canvas edges, 0 = off
uniform float uTime;
uniform float uProgress;
uniform float uAlpha;
uniform float uBandTight;
uniform float uPosStart;
uniform float uPosEnd;
uniform float uHueShift;
uniform float uDirection; // 0 = horizontal, 1 = vertical
uniform float uWaveAmount;   // 0..2, multiplies edge wave displacement
uniform float uRippleAmount; // 0..2, multiplies vertical ripple intensity
uniform float uWaveSpeed;    // 0..3, multiplies all time-based motion
uniform float uBrightness;   // 0..1.5, scales the band's RGB before composite
uniform float uSwellAmount;  // 0..1, depth/iridescence intensity. 0 = flat band.
uniform float uCurve;        // how far the band's ends trail its middle, in travel-axis UV
uniform float uSpan;         // 0..1, share of the cross axis the band covers, centred
uniform float uCenter;       // where the curve and span centre on the cross axis, in UV
uniform vec3 uPalA;
uniform vec3 uPalB;
uniform vec3 uPalC;
uniform vec3 uPalD;

#define PI 3.14159265359

vec3 pal(in float t, in vec3 a, in vec3 b, in vec3 c, in vec3 d) {
  return a + b * cos(2.0 * PI * (c * t + d));
}

void main(){
  vec2 uv = gl_FragCoord.xy / uRes;
  float axis  = mix(uv.x, uv.y, uDirection);
  float cross = mix(uv.y, uv.x, uDirection);

  float pos = uPosStart + uProgress * (uPosEnd - uPosStart);

  float tw = uTime * uWaveSpeed;

  // One shallow bend keeps the silhouette organic without reading as a
  // wave. It moves less than 0.5% of the viewport and drifts slowly enough
  // to feel shaped rather than animated; richer motion stays inside the
  // foil texture below instead of distorting the band's sides.
  float waveX = sin(cross * 4.2 + tw * 0.08 + 0.3) * 0.004;
  waveX *= uWaveAmount;

  // Curve: the ends trail the middle on a parabola, reaching uCurve at the
  // edges of the span. Span: the band covers only the middle of the cross
  // axis and fades out towards its ends.
  float c = (cross - uCenter) / max(0.5 * uSpan, 0.001);
  float cc = clamp(c, -1.0, 1.0);
  float lag = uCurve * cc * cc;
  float spanMask = uSpan >= 1.0 ? 1.0 : 1.0 - smoothstep(0.45, 1.0, abs(c));

  float d = (axis - pos) - waveX + sign(uPosEnd - uPosStart) * lag;
  float band = exp(-d * d * uBandTight);

  // Analytic slope of the band's pseudo-elevation map along the travel
  // axis only. We deliberately ignore the cross-axis chain-rule term
  // (∂waveX/∂cross) — letting the high-frequency edge wobble leak into
  // the normal made iridescence shimmer at the wave's frequency, which
  // read as "too wavy". Keeping the cross slope at zero gives a clean
  // left→right hue sweep that matches the iOS name-drop feel.
  float dhDaxis = -2.0 * d * uBandTight * band;
  vec2 slope;
  slope.x = mix(dhDaxis, 0.0, uDirection);
  slope.y = mix(0.0, dhDaxis, uDirection);

  // Synthesised surface normal. The 0.18 gain controls perceived
  // height — higher = steeper flanks, more dramatic iridescent shift.
  vec3 N = normalize(vec3(-slope.x * 0.18, slope.y * 0.18, 1.0));

  // Keep a short, faint wake behind the crest, in the travel direction.
  // The old saturating trail tinted the entire revealed page until fade-out.
  float behind = max(-d * sign(uPosEnd - uPosStart), 0.0);
  float trail = smoothstep(0.0, 0.08, behind)
              * (1.0 - smoothstep(0.12, 0.65, behind)) * 0.10;

  float midpointFocus = 4.0 * uProgress * (1.0 - uProgress);
  float halo = exp(-d * d * 2.5) * 0.05 * midpointFocus;
  float intensity = max(band, trail) * spanMask;
  intensity = clamp(intensity + halo * (1.0 - band), 0.0, 1.0);

  // Keep the crest continuous to the viewport edges. A vertical fade here
  // exposes the hard snapshot boundary at the top and bottom of a wipe.
  float vfade = 1.0;

  // Hue rotates with the synthesised normal — the trick that reads as
  // iOS-name-drop iridescence — but on a deliberately gentle scale so
  // the foil shift looks calm, not strobing.
  // Ripple changes the foil texture, not the edge geometry. Keeping those
  // responsibilities separate lets the band stay calm while its colour
  // still feels alive.
  float ripple = sin(cross * 12.0 + axis * 3.0 + tw * 0.40)
               * 0.015 * uRippleAmount;
  float t = N.x * 0.12 + N.y * 0.08
          + axis * 0.90 + cross * 0.16
          + ripple + uHueShift + uTime * 0.04;
  // Low-pass the cosine palette across neighbouring samples. This keeps
  // adjacent hues flowing into one another instead of forming hard colour
  // lanes when the surface normal changes around the crest.
  vec3 col = pal(t, uPalA, uPalB, uPalC, uPalD) * 0.50
           + pal(t - 0.18, uPalA, uPalB, uPalC, uPalD) * 0.25
           + pal(t + 0.18, uPalA, uPalB, uPalC, uPalD) * 0.25;
  col *= uBrightness;

  // Fixed key light + camera looking down +z. View-independent because
  // there's no real camera; this gives a stable highlight that travels
  // across the crest as the band moves, instead of one that wobbles with
  // viewport size.
  vec3 V = vec3(0.0, 0.0, 1.0);
  vec3 L = normalize(vec3(0.35, 0.55, 0.9));
  vec3 H = normalize(L + V);
  float NdotH = clamp(dot(N, H), 0.0, 1.0);
  float NdotV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NdotV, 3.0);
  float spec    = pow(NdotH, 80.0);

  // Edge fade: as the band's traversal progress nears 0 or 1 (entering or
  // exiting the screen) the band reads at 20% alpha; at midpoint it's at
  // 100%. Softens the band's appearance/disappearance so it doesn't pop
  // into existence at full strength.
  float entryFade = mix(0.2, 1.0, 4.0 * uProgress * (1.0 - uProgress));

  // Body — palette colour where the band has presence. Premultiplied.
  float bodyA = intensity * vfade * uAlpha * entryFade;
  vec3  bodyPM = col * bodyA;

  // Highlights are emissive — they add light without occluding the page,
  // gated to the band's body so they only fire on the crest, not the wake.
  float highMask = band * spanMask * vfade * uAlpha * entryFade * uSwellAmount;
  vec3  highEmit = (col * fresnel * 0.55 + vec3(spec) * 1.1) * highMask;
  float highA    = (fresnel * 0.4 + spec * 0.9) * highMask;

  // Fade to nothing at the canvas edges, so a sweep inside a container has

  // no hard border. Off (0) when the canvas fills the viewport.

  vec2 edgeDist = min(gl_FragCoord.xy, uRes - gl_FragCoord.xy);

  float edgeFade = uFeather > 0.0 ? smoothstep(0.0, uFeather, min(edgeDist.x, edgeDist.y)) : 1.0;

  gl_FragColor = vec4(bodyPM + highEmit, min(bodyA + highA, 1.0)) * edgeFade;
}
`,F=a=>1-Math.pow(1-a,4);function G(a,b={}){var c;let d,e,f,g,h=H(b.sweepMs,1100,0),i=H(b.outroMs,220,0),j=H(b.midpoint,.56,0,1),k=((c=b.easing??"ease")?"function"==typeof c?c:C[c]:C.easeOutQuart)??F,l=H(b.peakAlpha,1,0,1.5);b.palette&&a.setPalette(A(b.palette)),void 0!==b.bandTight&&a.setBandTight(b.bandTight),b.direction&&a.setDirection(b.direction),void 0!==b.waveAmount&&a.setWaveAmount(b.waveAmount),void 0!==b.rippleAmount&&a.setRippleAmount(b.rippleAmount),void 0!==b.waveSpeed&&a.setWaveSpeed(b.waveSpeed),void 0!==b.brightness&&a.setBrightness(b.brightness),void 0!==b.swellAmount&&a.setSwellAmount(b.swellAmount);let m=!1,n=0,o=new Promise(a=>{g=a}),p=new Promise(a=>{e=a}),q=new Promise(a=>{f=a}),r=(a,b)=>new Promise((c,e)=>{d=c;let f=performance.now(),g=()=>{if(m)return void c();try{let d=0===a?1:Math.min(1,(performance.now()-f)/a);b(d),m||1===d?c():n=requestAnimationFrame(g)}catch(a){e(a)}};n=requestAnimationFrame(g)});return(async()=>{let c=a.getProgress(),d=c>=.999?0:Math.max(0,Math.min(1,c));a.setAlpha(l),a.setProgress(d);let g=1-d,n=Math.max(80,h*g),p=!1,q=Promise.resolve(),s=()=>{p=!0,(q=Promise.resolve().then(()=>{if(!m)return b.onMidpoint?.()}).then(()=>{})).then(e,a=>{console.error("[glimm] midpoint callback failed:",a),e()})};await r(n,b=>{let c=d+g*H(k(b),b,0,1);a.setProgress(c),!p&&c>=j&&s()}),m||(p||s(),await Promise.race([q.catch(()=>{}),o]),m||(await r(i,b=>a.setAlpha(l*(1-(b<.5?4*b*b*b:1-Math.pow(-2*b+2,3)/2)))),m||(a.setProgress(0),b.onComplete?.(),f())))})().catch(b=>{console.error("[glimm] sweep callback failed:",b),m||(a.setAlpha(0),a.setProgress(0))}).finally(()=>{e(),f()}),{midpoint:p,done:q,cancel:()=>{m=!0,cancelAnimationFrame(n),d?.(),g(),e(),f()}}}function H(a,b,c,d=1/0){return Number.isFinite(a)?Math.max(c,Math.min(d,a)):b}function I(a,b,c,d){let e,f,g,h=new AbortController,i=!1,j=new Promise(a=>{f=a}),k=new Promise(a=>{g=a}),l=Number.isFinite(d.sweepMs)?Math.max(0,d.sweepMs):1100,m=Number.isFinite(d.midpoint)?Math.max(.1,Math.min(.9,d.midpoint)):.56,n=b.begin(d.direction??"ltr"),o=!1,p=!1,q=c=>{i=!0,h.abort(),e?.cancel(),c||(b.hide(),a.setAlpha(0),a.setProgress(0)),f(),g()};return(async()=>{e=G({...a,getProgress:()=>0,setProgress:c=>{o||(b.update(n+(1-n)*c,"cover"),a.setProgress(n+(1-n)*c))}},{...d,sweepMs:n>=1?0:l*m,outroMs:0,midpoint:1,onComplete:void 0,onMidpoint:async()=>{let d,e;if(o=!0,b.hold(),a.setAlpha(0),await J(h.signal),!i){try{let a=K(c(h.signal),h.signal);await Promise.race([a.then(()=>!0),new Promise(a=>{e=setTimeout(()=>a(!1),200)})])||i||(p=!0,b.hide()),await Promise.race([a,new Promise(a=>{d=setTimeout(()=>{console.warn("[glimm] content commit timed out; releasing the curtain"),h.abort(),a()},8e3)})])}catch(a){console.error("[glimm] content commit failed:",a)}finally{clearTimeout(d),clearTimeout(e)}i||await J(h.signal),f()}}}),await e.done,i||(e=G({...a,getProgress:()=>0,setProgress:c=>{p||b.update(c,"reveal"),a.setProgress(c)}},{...d,sweepMs:l*(1-m),midpoint:1,onMidpoint:()=>b.hide(),onComplete:void 0}),await e.done,i||(b.hide(),d.onComplete?.()))})().catch(c=>{console.error("[glimm] covered sweep failed:",c),i||(b.hide(),a.setAlpha(0))}).finally(()=>{f(),g()}),{midpoint:j,done:k,cancel:()=>q(!1),interrupt:()=>q(!0)}}function J(a){return new Promise(b=>{if(a.aborted)return void b();let c=0,d=()=>{cancelAnimationFrame(c),a.removeEventListener("abort",d),b()};a.addEventListener("abort",d,{once:!0}),c=requestAnimationFrame(()=>{c=requestAnimationFrame(d)})})}function K(a,b){return new Promise((c,d)=>{let e=()=>{b.removeEventListener("abort",e),c()};b.addEventListener("abort",e,{once:!0}),a.then(e,a=>{b.removeEventListener("abort",e),d(a)}),b.aborted&&e()})}var L=["pointerdown","wheel","keydown"],M=(0,o.createContext)(null);function N(){let a=(0,o.useContext)(M);if(!a)throw Error("useGlimm must be used inside <GlimmProvider>");return a}function O({children:a,...d}){let e=(0,o.useRef)(null),f=(0,o.useRef)(null),g=(0,o.useRef)(null),h=(0,o.useRef)(null),[i,j]=(0,o.useTransition)(),[k,l]=(0,o.useState)(0),m=(0,o.useRef)(0),n=(0,o.useRef)(new Map);(0,o.useEffect)(()=>{if(!i)for(let[a,b]of n.current)a<=k&&b()},[k,i]);let p=(0,o.useRef)(d);(0,o.useEffect)(()=>{p.current=d},[d]),(0,o.useEffect)(()=>()=>{for(let a of(g.current?.cancel(),h.current?.destroy(),h.current=null,n.current.values()))a();f.current?.destroy(),f.current?.canvas.remove(),f.current=null},[]);let q=(0,o.useMemo)(()=>(a,c)=>{let d=p.current;g.current?.interrupt?g.current.interrupt():g.current?.cancel(),g.current=null;let i=()=>{let b;h.current?.hide(),f.current?.setAlpha(0),f.current?.setProgress(0);let d=!1,e=new Promise(a=>{b=a}),i=Promise.race([Promise.resolve().then(async()=>{d||(await a(),!d&&(await c?.onMidpoint?.(),d||c?.onComplete?.()))}).catch(a=>{console.error("[glimm] navigation callback failed:",a)}),e]),j={midpoint:i,done:i,cancel:()=>{d=!0,b()}};return g.current=j,i.then(()=>{g.current===j&&(g.current=null)}),j};if("sweep"!==d.reducedMotion&&"u">typeof window&&window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)return i();let k=(()=>{let a,b,c,d,g;if(f.current)return f.current;let i=e.current;if(!i)return null;let j=document.createElement("canvas");j.setAttribute("aria-hidden","true"),Object.assign(j.style,{position:"absolute",inset:"0",width:"100%",height:"100%",display:"block",pointerEvents:"none"}),i.appendChild(j);let k=p.current,l=(k.shaderFactory??function(a={}){if("u"<typeof window)return null;let b=a.canvas??document.createElement("canvas"),c=b.getContext("webgl",{alpha:!0,antialias:!1,premultipliedAlpha:!0});if(!c)return null;let d=(a,b)=>{let d=c.createShader(a);return d?(c.shaderSource(d,b),c.compileShader(d),c.getShaderParameter(d,c.COMPILE_STATUS))?d:(console.error("[glimm] shader compile error:",c.getShaderInfoLog(d)),c.deleteShader(d),null):null},e=d(c.VERTEX_SHADER,D);if(!e)return null;let f=d(c.FRAGMENT_SHADER,E);if(!f)return c.deleteShader(e),null;let g=c.createProgram();if(!g)return c.deleteShader(e),c.deleteShader(f),null;if(c.attachShader(g,e),c.attachShader(g,f),c.linkProgram(g),!c.getProgramParameter(g,c.LINK_STATUS))return console.error("[glimm] shader link error:",c.getProgramInfoLog(g)),c.deleteProgram(g),c.deleteShader(e),c.deleteShader(f),null;c.useProgram(g);let h=c.createBuffer();c.bindBuffer(c.ARRAY_BUFFER,h),c.bufferData(c.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),c.STATIC_DRAW);let i=c.getAttribLocation(g,"a");c.enableVertexAttribArray(i),c.vertexAttribPointer(i,2,c.FLOAT,!1,0,0);let j=c.getUniformLocation(g,"uRes"),k=c.getUniformLocation(g,"uFeather"),l=c.getUniformLocation(g,"uTime"),m=c.getUniformLocation(g,"uProgress"),n=c.getUniformLocation(g,"uAlpha"),o=c.getUniformLocation(g,"uBandTight"),p=c.getUniformLocation(g,"uPosStart"),q=c.getUniformLocation(g,"uPosEnd"),r=c.getUniformLocation(g,"uHueShift"),s=c.getUniformLocation(g,"uDirection"),t=c.getUniformLocation(g,"uWaveAmount"),u=c.getUniformLocation(g,"uRippleAmount"),v=c.getUniformLocation(g,"uWaveSpeed"),w=c.getUniformLocation(g,"uBrightness"),x=c.getUniformLocation(g,"uSwellAmount"),y=c.getUniformLocation(g,"uCurve"),z=c.getUniformLocation(g,"uSpan"),B=c.getUniformLocation(g,"uCenter"),C=c.getUniformLocation(g,"uPalA"),F=c.getUniformLocation(g,"uPalB"),G=c.getUniformLocation(g,"uPalC"),H=c.getUniformLocation(g,"uPalD");c.enable(c.BLEND),c.blendFunc(c.ONE,c.ONE_MINUS_SRC_ALPHA);let I=(a,b,c)=>Math.max(b,Math.min(c,a)),J={progress:0,alpha:0,palette:a.palette??A(void 0),bandTight:I(a.bandTight??14,.1,200),direction:a.direction??"ltr",waveAmount:I(a.waveAmount??0,0,2),rippleAmount:I(a.rippleAmount??1,0,2),waveSpeed:I(a.waveSpeed??1,0,3),brightness:I(a.brightness??1,0,1.5),swellAmount:I(a.swellAmount??.55,0,1),curve:a.curve??0,span:I(a.span??1,.05,1),center:a.center??.5},K=.4*Math.random(),L=a.feather??"auto",M=0,N=!1,O=()=>{let a=Math.min(window.devicePixelRatio||1,2),c=b.getBoundingClientRect(),d=c.width>=window.innerWidth-1&&c.height>=window.innerHeight-1;N=!d,M="auto"===L?d?0:Math.min(24,.15*Math.min(c.width,c.height))*a:Math.max(0,L)*a},P=()=>{O();let a=Math.min(window.devicePixelRatio||1,2),d=b.getBoundingClientRect(),e=Math.max(1,Math.round(d.width*a)),f=Math.max(1,Math.round(d.height*a));(b.width!==e||b.height!==f)&&(b.width=e,b.height=f,c.viewport(0,0,e,f))};P();let Q=new ResizeObserver(P);Q.observe(b);let R=performance.now(),S=0,T=!1,U=()=>{if(S=0,T||0===J.alpha)return;let a=(performance.now()-R)/1e3,d=((a,b=.2)=>{switch(a){case"ltr":return{axis:0,posStart:-b,posEnd:1+b};case"rtl":return{axis:0,posStart:1+b,posEnd:-b};case"ttb":return{axis:1,posStart:1+b,posEnd:-b};case"btt":return{axis:1,posStart:-b,posEnd:1+b}}})(J.direction,N?Math.max(.2,Math.sqrt(4.6/Math.max(.1,J.bandTight))):.2);c.clearColor(0,0,0,0),c.clear(c.COLOR_BUFFER_BIT),c.uniform2f(j,b.width,b.height),c.uniform1f(k,M),c.uniform1f(l,a),c.uniform1f(m,J.progress),c.uniform1f(n,J.alpha),c.uniform1f(o,J.bandTight),c.uniform1f(p,d.posStart),c.uniform1f(q,d.posEnd),c.uniform1f(s,d.axis),c.uniform1f(t,J.waveAmount),c.uniform1f(u,J.rippleAmount),c.uniform1f(v,J.waveSpeed),c.uniform1f(w,J.brightness),c.uniform1f(x,J.swellAmount),c.uniform1f(y,J.curve),c.uniform1f(z,J.span),c.uniform1f(B,J.center),c.uniform1f(r,K),c.uniform3f(C,J.palette.a[0],J.palette.a[1],J.palette.a[2]),c.uniform3f(F,J.palette.b[0],J.palette.b[1],J.palette.b[2]),c.uniform3f(G,J.palette.c[0],J.palette.c[1],J.palette.c[2]),c.uniform3f(H,J.palette.d[0],J.palette.d[1],J.palette.d[2]),c.drawArrays(c.TRIANGLE_STRIP,0,4),S=requestAnimationFrame(U)};return{canvas:b,setProgress:a=>{J.progress=I(a,0,1)},setAlpha:a=>{!T&&(J.alpha=I(a,0,1.5),J.alpha>0?S||(S=requestAnimationFrame(U)):(cancelAnimationFrame(S),S=0,c.clearColor(0,0,0,0),c.clear(c.COLOR_BUFFER_BIT)))},setPalette:a=>{J.palette=a},setBandTight:a=>{J.bandTight=I(a,.1,200)},setDirection:a=>{J.direction=a},setWaveAmount:a=>{J.waveAmount=I(a,0,2)},setRippleAmount:a=>{J.rippleAmount=I(a,0,2)},setWaveSpeed:a=>{J.waveSpeed=I(a,0,3)},setBrightness:a=>{J.brightness=I(a,0,1.5)},setSwellAmount:a=>{J.swellAmount=I(a,0,1)},setCenter:a=>{J.center=a},setFeather:a=>{L=a,O()},getProgress:()=>J.progress,getAlpha:()=>J.alpha,destroy:()=>{T||(T=!0,cancelAnimationFrame(S),Q.disconnect(),c.deleteProgram(g),c.deleteBuffer(h),c.deleteShader(e),c.deleteShader(f))}}})({canvas:j,palette:A(k.palette),bandTight:k.bandTight,direction:k.direction});return l?((a=document.createElement("div")).dataset.glimmCurtain="idle",a.setAttribute("aria-hidden","true"),Object.assign(a.style,{position:"absolute",inset:"0",display:"none",pointerEvents:"none"}),i.prepend(a),b="ltr",c=0,d="idle",g=(e,f)=>{c=e,d=f,a.dataset.glimmCurtain=d;let g=(-.2+1.4*e)*100,h={ltr:"right",rtl:"left",ttb:"bottom",btt:"top"}[b],i="cover"===d?"#000":"transparent",j="cover"===d?"transparent":"#000",k=`linear-gradient(to ${h}, ${i} ${g-3}%, ${j} ${g+3}%)`;a.style.maskImage=k,a.style.webkitMaskImage=k},h.current={element:a,begin(e){let f="cover"===d&&b===e?c:0,h="hold"===d||"reveal"===d;return b=e,a.style.background=function(a){for(let b=a.parentElement;b;b=b.parentElement){let a=getComputedStyle(b).backgroundColor;if(!a||"transparent"===a)continue;let c=a.startsWith("rgba(")||a.includes("/")?a.match(/(?:,|\/)\s*([\d.]+%?)\s*\)$/)?.[1]:void 0;if(!(c&&parseFloat(c)<(c.endsWith("%")?100:1)))return a}return"dark"===getComputedStyle(document.documentElement).colorScheme?"#111":"#fff"}(i),a.style.display="block",g(h?1:f,"cover"),h?1:f},update:g,hold(){d="hold",c=1,a.dataset.glimmCurtain=d,a.style.maskImage="none",a.style.webkitMaskImage="none"},hide:()=>{d="idle",c=0,a.dataset.glimmCurtain=d,a.style.display="none"},destroy(){a.remove()}},f.current=l,k.onController?.(l),l):(j.remove(),null)})();if(!k)return i();let o=("function"==typeof document.startViewTransition?function(a,c,d,e){let f,g,h,i,j,k;b?.();let l=new AbortController,m=document.documentElement,n=c.element.parentElement,o=!1,p=new Promise(a=>{h=a}),q=new Promise(a=>{i=a}),r=a=>j??(j=d(a)),s=document.createElement("style");s.textContent=`
    html[data-glimm-transition] { view-transition-name: root !important; }
    html[data-glimm-transition] * { view-transition-name: none !important; }
    html[data-glimm-transition] [data-glimm-layer] { view-transition-name: glimm-layer !important; }
    @keyframes glimm-snapshot-hold { from { opacity: 1 } to { opacity: 1 } }
    html[data-glimm-transition]::view-transition { pointer-events: none; }
    html[data-glimm-transition]::view-transition-group(*) {
      animation: glimm-snapshot-hold 86400s linear both;
    }
    html[data-glimm-transition]::view-transition-image-pair(*) { isolation: auto; }
    html[data-glimm-transition]::view-transition-old(*),
    html[data-glimm-transition]::view-transition-new(*) {
      animation: none; mix-blend-mode: normal; opacity: 1;
    }
    html[data-glimm-transition]::view-transition-old(root) { z-index: 2; }
    html[data-glimm-transition]::view-transition-new(root) {
      z-index: 1;
    }
    html[data-glimm-transition]::view-transition-group(glimm-layer) { z-index: 2147483647; }
    html[data-glimm-transition]::view-transition-old(glimm-layer) { display: none; }
  `;let t=a=>{if(!k){let a={ltr:[0,0,0,1],rtl:[0,1,0,0],ttb:[1,0,0,0],btt:[0,0,1,0]}[e.direction??"ltr"],b=b=>`inset(${a.map(a=>a*b+"%").join(" ")})`;try{(k=m.animate({clipPath:[b(0),b(100)]},{duration:1e3,fill:"both",easing:"linear",pseudoElement:"::view-transition-old(root)"})).pause()}catch{return}}k.currentTime=1e3*Math.max(0,Math.min(1,-.2+1.4*a))},u=()=>L.forEach(a=>removeEventListener(a,x,!0)),v=()=>{s.remove(),u(),k?.cancel(),b===y&&(b=void 0,m.removeAttribute("data-glimm-transition"),n.removeAttribute("data-glimm-layer"))},w=!1,x=a=>{if(!w&&!o){let b,c,d;w=!0,u(),f?.skipTransition(),a instanceof PointerEvent&&a.isPrimary&&0===a.button&&(b=b=>{if(d(),b.target!==document.documentElement)return;let c=document.elementFromPoint(a.clientX,a.clientY);if(!(c instanceof HTMLElement)||c===document.documentElement)return;b.stopImmediatePropagation();let e=c.closest('a[href], button, input, select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable="true"]');e?.focus({preventScroll:!0}),c.click()},c=setTimeout(()=>d(),1500),d=()=>{clearTimeout(c),removeEventListener("click",b,!0)},addEventListener("click",b,!0))}},y=()=>{o||(o=!0,l.abort(),g?.cancel(),f?.skipTransition(),a.setAlpha(0),c.hide(),v(),h(),i())};return b=y,c.hide(),a.setAlpha(0),a.setProgress(0),m.setAttribute("data-glimm-transition",""),n.setAttribute("data-glimm-layer",""),document.head.append(s),(async()=>{let d,i;try{(f=document.startViewTransition(async()=>{if(o)return;let a=K(r(l.signal),l.signal),b=await Promise.race([a.then(()=>!0),new Promise(a=>{d=setTimeout(()=>a(!1),200)})]);clearTimeout(d),b||(i=a,a.catch(()=>{}))})).updateCallbackDone.catch(()=>{}),f.finished.catch(()=>{}),await f.ready}catch(b){if(clearTimeout(d),f?.skipTransition(),o)return;v(),(g=I(a,c,r,e)).midpoint.then(h),await g.done;return}if(o)return;if(i){f.skipTransition(),v(),b=y;try{await Promise.race([i,new Promise(a=>{d=setTimeout(()=>{console.warn("[glimm] content commit timed out; skipping the sweep"),y(),a()},8e3)})])}finally{clearTimeout(d)}if(o||(await J(l.signal),o))return;(g=G(a,e)).midpoint.then(h),await g.done,b===y&&(b=void 0);return}L.forEach(a=>addEventListener(a,x,{capture:!0,passive:!0})),t(0);let j=!1;f.finished.then(()=>{j||o||w||y()}),(g=G({...a,setProgress:b=>{t(b),a.setProgress(b)}},{...e,onComplete:void 0})).midpoint.then(h),await g.done,!o&&(t(1),j=!0,f.skipTransition(),await f.finished,o||(v(),e.onComplete?.()))})().catch(a=>{console.error("[glimm] masked sweep failed:",a),y()}).finally(()=>{h(),i()}),{midpoint:p,done:q,cancel:y,interrupt:y}}:I)(k,h.current,async b=>{await ((a,b)=>{let c,d;if(b.aborted)return Promise.resolve();let e=++m.current,f=new Promise(a=>{d=()=>{n.current.delete(e),b.removeEventListener("abort",d),a()},n.current.set(e,d),b.addEventListener("abort",d,{once:!0})});try{j(()=>{c=a(),l(e)})}catch(a){return d(),Promise.reject(a)}return Promise.all([f,c]).then(()=>{})})(a,b),b.aborted||await c?.onMidpoint?.()},{...d,...c,onMidpoint:void 0});return g.current=o,o.done.finally(()=>{g.current===o&&(g.current=null)}),o},[]),r=(0,o.useMemo)(()=>({sweep:q,defaults:d}),[q,d]);return(0,c.jsxs)(M.Provider,{value:r,children:[a,(0,c.jsx)("div",{ref:e,"aria-hidden":!0,style:{position:"fixed",inset:0,pointerEvents:"none",zIndex:d.zIndex??9999}})]})}var P=a.i(618566),Q=a.i(363178);let R=m(["#2f8c84","#7f9fd0","#e8955a"]);a.s(["H",0,function(){let{sweep:a}=N();return(0,o.useCallback)(()=>void a(()=>void 0,{sweepMs:900}),[a])},"c",0,function({children:a}){let{resolvedTheme:b}=(0,Q.i)();return(0,c.jsx)(O,{palette:R,brightness:"dark"===b?.85:1,children:a})},"p",0,function(){let{sweep:a}=N(),b=(0,P.useRouter)();return(0,o.useCallback)(c=>void a(()=>b.push(c),{sweepMs:900}),[a,b])}],758730)}]);