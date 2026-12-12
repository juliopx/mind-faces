// Builds the reference pages from cases.txt: the web app's own CubeView (bundled), one S x S cell
// per case on black. `noblur` strips the blur filters (the intended difference).
const fs = require('fs');
const path = require('path');
const [, , casesFile, outHtml, mode, sArg] = process.argv;
const S = Number(sArg || 346), COLS = 8;
const cases = fs.readFileSync(casesFile, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  .map((l) => { const [name, state, glyph, ...kv] = l.split(/\s+/); return { name, state, glyph, kv: Object.fromEntries(kv.map((p) => p.split('='))) }; });
const TS = process.env.MIND_FACES_TS || path.join(__dirname, '../../../ts');
const css = fs.readFileSync(path.join(TS, 'src/react/face.css'), 'utf8');
const bundle = fs.readFileSync(process.env.CUBE_BUNDLE, 'utf8');
const rows = Math.ceil(cases.length / COLS);
const html = `<!doctype html><meta charset="utf-8"><style>${css}
html,body{margin:0;background:#000;width:${COLS * S}px;height:${rows * S}px;overflow:hidden}
.cell{position:absolute;width:${S}px;height:${S}px;background:#000;overflow:hidden}
.cell .face{position:absolute;left:0;top:0;width:${S}px;height:${S}px;font-size:${S / 2.06}px}
</style><body><script>${bundle}</script><script>
const S=${S}, COLS=${COLS}, MODE=${JSON.stringify(mode)};
const CASES=${JSON.stringify(cases)};
const C=window.Cube;
const NEUTRAL={rotX:0,rotY:0,rotZ:0,breathEm:0,leftEyeX:0,rightEyeX:0,eyeY:0,eyeScaleY:1};
CASES.forEach((c,i)=>{
  const cell=document.createElement('div'); cell.className='cell';
  cell.style.left=(i%COLS)*S+'px'; cell.style.top=Math.floor(i/COLS)*S+'px';
  const root=document.createElement('span'); root.className='face face-xl'; cell.appendChild(root); document.body.appendChild(cell);
  const k=c.kv; const num=(v,d=0)=>v===undefined?d:Number(v);
  const rollSpec=k.roll||k.emo; let draws=[];
  if(rollSpec){ const [to,p,r1,r2,r3]=rollSpec.split(':'); draws={to,p:Number(p),r:[Number(r1),Number(r2),Number(r3)]}; }
  let ri=0; const random=()=>{ const r=rollSpec?draws.r[ri%3]:0.5; ri++; return r; };
  const view=new C.CubeView(root,{state:c.state,glyph:c.glyph,size:'xl',random});
  const a=num(k.amp,1);
  if(k.spin!==undefined){
    view.setSpin(true);
    view.draw({pose:NEUTRAL,mouth:1,amplitude:1,dt:num(k.spin)});
  } else if(rollSpec){
    view.draw({pose:NEUTRAL,mouth:1,amplitude:1,dt:16});
    if(k.roll) view.setTarget(draws.to,c.glyph); else view.setTarget(c.state,draws.to);
    view.draw({pose:NEUTRAL,mouth:1,amplitude:1,dt:0});
    // p is the share of the turn's own length (motion v2: the base × its drawn length).
    const ms=view.rolls.rolling?view.rolls.rolling.ms:(k.roll?1150:(c.state==='speaking'?650:1000));
    view.draw({pose:NEUTRAL,mouth:1,amplitude:1,dt:draws.p*ms});
  } else if(Object.keys(k).length){
    const ex=num(k.ex)*C.SACCADE_RANGE_EM.x, ey=num(k.ey)*C.SACCADE_RANGE_EM.y, m=num(k.mouth);
    const pose={rotX:num(k.rx),rotY:num(k.ry),rotZ:num(k.rz),breathEm:num(k.breath)*C.BREATH_MAX_EM,
      leftEyeX:ex*(ex<0?1.15:0.85),rightEyeX:ex*(ex>0?1.15:0.85),eyeY:ey,eyeScaleY:1-0.9*num(k.blink)};
    view.draw({pose,mouth:m>0?1+0.4*m:1+0.6*m,amplitude:a,dt:16});
  }
});
if(MODE==='noblur'){
  document.querySelectorAll('feGaussianBlur').forEach(n=>n.setAttribute('stdDeviation','0'));
  document.querySelectorAll('[filter]').forEach(n=>n.removeAttribute('filter'));
}
</script>`;
fs.writeFileSync(outHtml, html);
console.log(`${cases.length} cases, ${COLS * S}x${rows * S}`);
fs.writeFileSync(outHtml + '.json', JSON.stringify({ S, COLS, names: cases.map((c) => c.name), w: COLS * S, h: rows * S }));
