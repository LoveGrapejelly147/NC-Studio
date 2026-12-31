/* global document, Option */
// Generate a self-contained, read-only viewer for the four paired P7 coupons.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'
assert.equal(process.argv.length,3,'Supply a directory containing 教学样件')
const base=path.resolve(process.argv[2])
const dir=path.join(base,'教学样件')
const out=path.join(base,'双面余壁.html')
const hash = (s,enc='hex') => createHash('sha256').update(s).digest(enc)
const cases = {
  'second':'01　标准翻面',
  'second-moved':'02　第二面末孔偏移',
  'second-rebased':'03　首面末孔改浅',
  'second-restored':'04　工程重开复算'
}
const data = Object.entries(cases).map(([id,title])=>{
  const {plan,review,twoSides:t} = JSON.parse(fs.readFileSync(path.join(dir,id+'.txt'),'utf8').trim())
  assert.equal(t.format,'NC-Studio-CAM-Two-Sides')
  assert.equal(t.version,1)
  assert.equal(t.second.name,id+'.nc')
  assert.equal(t.first.name,id==='second-rebased'?'first-edited.nc':'first.nc')
  for(const side of [t.first,t.second])assert.equal(hash(fs.readFileSync(path.join(dir,side.name))),side.sha256)
  function view(mode,cut){
    const {stages,holes,grid,thickness} = t[mode]
    assert.deepEqual([grid.nx,grid.ny,grid.x0,grid.y0,grid.width,grid.length,thickness],[261,196,0,0,80,60,20])
    assert.equal(stages.length,8)
    assert.deepEqual(holes.map(h=>h.id),['H47','H59','H71','H83'])
    return {stages,holes,steps:cut.surface.stages.map(s=>s.increment.data)}
  }
  return {id,title,prior:t.prior.data,preview:view('preview',plan.calculated),actual:view('actual',review.actual),
    first:t.first.name,second:t.second.name,a:t.first.sha256,b:t.second.sha256}
})

function viewer(cases) {
  'use strict'
  const $=id=>document.getElementById(id)
  const put=(id,value)=>{$(id).textContent=String(value)}
  const fixed=(v,p=3)=>v.toFixed(p)
  const nx=261,ny=196,n=nx*ny,T=20000000,S=1000000
  const g=$('map').getContext('2d')
  const pixel=document.createElement('canvas')
  pixel.width=nx;pixel.height=ny
  const ctx=pixel.getContext('2d')
  const prior=new Int32Array(n),back=new Int32Array(n),wall=new Int32Array(n)
  const point=(x,y)=>Math.round(y*13/4)*nx+Math.round(x*13/4)
  let cursor=point(64,44)
  let active='',set,mode,idx,view,now
  function add(seq,dst){
    let i=0
    for(let j=0;j<seq.length;j+=2){
      const end=i+seq[j]
      while(i<end)dst[i++]+=seq[j+1]
    }
    if(i!==n)throw Error('网格尺寸不匹配')
  }
  function state(k){
    if(!prior[k]&&!back[k])return 0
    if(wall[k]<0)return 5
    if(!wall[k])return 4
    if(wall[k]<S)return 3
    return prior[k]&&back[k]?2:1
  }
  const swatches=['#e3eceb','#9dc4d1','#278681','#e7b339','#8862b3','#d8553d']
  const names=['未切削','单面切削','双面切削','余壁不足 1 mm','恰好贯通','重叠贯通']
  swatches.forEach((c,i)=>{
    const el=document.createElement('span')
    el.textContent=names[i];el.style.borderColor=c;$('legend').append(el)
  })
  function renderMap(){
    const image=ctx.createImageData(nx,ny)
    const colors=swatches.map(c=>[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)))
    for(let k=0;k<n;k++){
      const p=((ny-1-Math.floor(k/nx))*nx+k%nx)*4
      const rgb=colors[state(k)]
      image.data[p]=rgb[0];image.data[p+1]=rgb[1];image.data[p+2]=rgb[2];image.data[p+3]=255
    }
    ctx.putImageData(image,0,0)
  }
  function probe(){
    g.imageSmoothingEnabled=false
    g.drawImage(pixel,0,0,nx*4,ny*4)
    g.font='600 21px sans-serif'
    g.textAlign='center';g.textBaseline='middle'
    for(const h of view.holes){
      const x=2+13*h.x,y=2+13*(60-h.y)
      g.beginPath();g.arc(x,y,55.25,0,2*Math.PI)
      g.strokeStyle='#123749';g.lineWidth=2;g.stroke()
      g.fillStyle='#143546';g.fillRect(x-33,y-94,66,31)
      g.fillStyle='#fff';g.fillText(h.id,x,y-78)
    }
    const i=cursor%nx,j=Math.floor(cursor/nx)
    const xx=2+i*4,yy=2+(ny-1-j)*4
    for(const [width,c] of [[7,'white'],[3,'#0b2232']]){
      g.beginPath();g.arc(xx,yy,11,0,Math.PI*2)
      g.moveTo(xx-22,yy);g.lineTo(xx+22,yy);g.moveTo(xx,yy-22);g.lineTo(xx,yy+22)
      g.lineWidth=width;g.strokeStyle=c;g.stroke()
    }
    put('probe','X '+fixed(i*4/13)+'　Y '+fixed(j*4/13)+'　·　'+names[state(cursor)]+'　·　余壁 '+fixed(Math.max(0,wall[cursor])/S)+' mm')
    put('depth','首面 '+fixed(prior[cursor]/S)+'　第二面 '+fixed(back[cursor]/S)+'　重叠 '+fixed(Math.max(0,-wall[cursor])/S)+' mm')
    $('map').dataset.node=String(cursor)
  }
  function drawTable(){
    $('holes').replaceChildren()
    for(const h of view.holes){
      const tr=document.createElement('tr')
      const b=document.createElement('button')
      b.type='button';b.dataset.hole=h.id;b.textContent=h.id
      b.addEventListener('click',()=>{cursor=point(h.x,h.y);probe();$('map').focus()})
      const th=document.createElement('th');th.scope='row';th.append(b);tr.append(th)
      let count=0,min=T,max=0
      for(let k=0;k<n;k++){
        if(((k%nx)*4/13-h.x)**2+(Math.floor(k/nx)*4/13-h.y)**2>4.25**2+1e-9)continue
        const w=Math.max(wall[k],0)
        min=Math.min(min,w);max=Math.max(max,w)
        if(!w)count++
      }
      const drill=now.lastLine<h.line?'待加工':count===0?'未贯通':count===h.points?'全部贯通':'部分贯通'
      const size=min===max?fixed(min/S):fixed(min/S)+' – '+fixed(max/S)
      for(const value of [h.x+' / '+h.y,size,count+' / '+h.points,drill]){
        const td=document.createElement('td');td.textContent=value;tr.append(td)
      }
      $('holes').append(tr)
    }
  }
  function display(){
    const sample=$('sample').value
    set=cases.find(x=>x.id===sample)
    mode=$('mode').value;view=set[mode]
    if(active!==sample+mode){
      const saved=$('stage').value||'7'
      $('stage').replaceChildren()
      view.stages.forEach((s,k)=>$('stage').add(new Option((k+1)+' / 8　'+s.operation,String(k))))
      $('stage').value=saved;active=sample+mode
      const h=view.holes.at(-1)
      cursor=point(h.x,h.y)
    }
    idx=Number($('stage').value);now=view.stages[idx]
    $('prev').disabled=idx===0;$('next').disabled=idx===7
    prior.fill(0);back.fill(0)
    add(set.prior,prior)
    for(let j=0;j<=idx;j++)add(view.steps[j],back)
    for(let k=0;k<n;k++)wall[k]=T-prior[k]-back[k]
    put('through',now.through)
    put('touch',now.touch)
    put('area',fixed(now.throughMm2,6))
    put('minimum',now.minWall===null?'—':fixed(now.minWall))
    put('remaining',fixed(now.remainingMm3,6))
    put('added',fixed(now.addedMm3,6))
    put('removed',fixed(now.removedMm3,6))
    put('front',fixed(now.priorMm3,6))
    put('overlap',fixed(now.overlapMm3,6))
    put('lines','L'+now.firstLine+(now.firstLine===now.lastLine?'':' – L'+now.lastLine))
    put('source','首面　'+set.first+'　'+set.a+'\n第二面　'+set.second+'　'+set.b)
    put('brief',({
      second:'同轴钻孔。末孔首面深 12 mm，第二面深 10 mm。',
      'second-moved':'第二面末孔计划 X64 Y44，回读 X62 Y43。切换视图可比较重叠区域。',
      'second-rebased':'首面末孔从 12 mm 改为 9 mm。两种视图均沿用首面回读去量。',
      'second-restored':'重开工程，重新选择首面原始 NC，复算第二面。'
    })[sample])
    $('thin').disabled=now.weakest===null
    $('open').disabled=now.firstThrough===null
    renderMap();probe();drawTable()
  }
  cases.forEach(c=>$('sample').add(new Option(c.title,c.id)))
  for(const id of ['sample','stage','mode'])$(id).addEventListener('change',display)
  function step(n){$('stage').value=String(idx+n);display()}
  $('prev').onclick=()=>step(-1);$('next').onclick=()=>step(1)
  $('thin').onclick=()=>{cursor=now.weakest;probe()}
  $('open').onclick=()=>{cursor=now.firstThrough;probe()}
  $('map').onclick=e=>{
    const r=$('map').getBoundingClientRect()
    const cell=(v,m)=>Math.min(m-1,Math.max(0,Math.floor(v*m)))
    cursor=cell((e.clientX-r.left)/r.width,nx)+nx*(ny-1-cell((e.clientY-r.top)/r.height,ny))
    probe()
  }
  $('map').onkeydown=e=>{
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:nx,ArrowDown:-nx}[e.key]
    if(!delta)return
    e.preventDefault()
    if(delta===-1&&cursor%nx===0||delta===1&&cursor%nx===nx-1)return
    if(cursor+delta>=0&&cursor+delta<n){cursor+=delta;probe()}
  }
  display()
}

// JSON is inert data. No interpolated evidence reaches the markup or script.
const script = ('('+viewer.toString()+")(JSON.parse(document.getElementById('cases').textContent))").replace(/\r\n?/g,'\n')
const encoded = JSON.stringify(data).replace(/</g,'\\u003c')
const page = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${hash(script,'base64')}'; base-uri 'none'; form-action 'none'">
<title>双面余壁 · NC-Studio V0.7 P7</title>
<style>
*{box-sizing:border-box}
:root{color-scheme:light;--ink:#122f3f;--teal:#076864;--sub:#506876;--rule:#d7e2e2}
body{margin:0;background:#f2f5f4;color:var(--ink);font:14px/1.55 "Microsoft YaHei UI","PingFang SC",sans-serif;font-variant-numeric:tabular-nums}
main,header div{width:min(1240px,94%);margin:auto}
header{background:#113240;color:white;border-top:4px solid #54bfac}
header div,.row,.bar,.foot{display:flex;align-items:center;gap:12px;justify-content:space-between}
header div{padding:12px 0;flex-wrap:wrap;gap:4px}
header b{letter-spacing:1px;font:600 15px/1.5 Consolas,monospace}
header span{color:#ffe4ac;font-weight:600}
h1,h2,p{margin:0}
h1{font-size:28px;line-height:1.3}
h2{font-size:17px}
p,small,.muted{color:var(--sub)}
small{font-size:12px}
.heading{margin:19px 0 15px;align-items:end;flex-wrap:wrap;gap:4px}
.heading p{font-size:13px}
.panel{background:white;border:1px solid var(--rule);border-radius:14px;padding:18px;box-shadow:0 4px 14px #11324004;min-width:0}
.controls{display:grid;grid-template-columns:1fr .85fr 1.6fr;gap:16px;align-items:end}
label{display:block;font-weight:600;font-size:13px;margin-bottom:6px}
select,button{border:1px solid #c2d3d5;background:#fff;color:var(--ink);font:inherit;border-radius:7px;height:38px;padding:0 10px;cursor:pointer}
select{width:100%;min-width:0}
button:disabled{opacity:.42;cursor:default}
button:not(:disabled):hover,select:hover{background:#e3f2ee;border-color:var(--teal)}
button{white-space:nowrap;font-size:13px;font-weight:600;color:var(--teal)}
:focus-visible{outline:3px solid #227ed5;outline-offset:2px}
.bar{gap:6px}
#sample{background-color:#e9f4f1;color:#0a5654;font-weight:bold;border-color:#bed7d1}
#brief{margin-top:13px;font-size:13px;color:#34545e}
.grid{display:grid;grid-template-columns:minmax(0,1.07fr) minmax(0,1fr);gap:16px;margin:16px 0;align-items:start}
.stack{display:grid;gap:16px;min-width:0}
#lines{color:var(--teal);font:600 14px Consolas,monospace}
#map{display:block;cursor:crosshair;width:100%;height:auto;touch-action:manipulation}
.chart{margin-top:14px;border:1px solid #8aacae}
.axes{font-size:12px;margin:4px 0 0;color:var(--sub);gap:5px}
#legend{display:flex;gap:8px 13px;flex-wrap:wrap;margin:11px 0}
#legend span{border-left:11px solid;padding-left:5px;font-size:12px;line-height:1.1}
.reading{background:#113240;color:white;border-radius:9px;padding:11px 14px;margin:15px 0 10px}
#depth{color:#bfe2df;font-size:13px}
#probe{display:block;font-weight:600;line-height:1.8;min-height:25px}
.foot{gap:6px;flex-wrap:wrap}
.foot button{height:33px}
.stats{display:grid;grid-template-columns:repeat(2,1fr);gap:7px 15px;margin-top:11px}
.stats div{border-top:1px solid var(--rule);padding-top:8px;color:var(--sub);font-size:13px}
.stats strong{display:block;color:var(--ink);font:600 20px/1.4 Consolas,monospace}
.stats .key{grid-column:1/-1;border:0;background:#e5f4ef;padding:10px 14px;border-radius:9px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;color:#135e58}
.stats .key strong{color:#095c57;font-size:23px}
#through,#touch{font-size:inherit}
.tablebox{overflow-x:auto}
table{border-collapse:collapse;white-space:nowrap;width:100%;text-align:right;font-size:13px;margin:10px 0}
th,td{border-bottom:1px solid var(--rule);padding:8px 4px}
th:first-child{text-align:left;padding-left:0}
td:last-child,th:last-child{padding-right:0}
thead th{color:var(--sub);font-weight:500;font-size:12px}
td:last-child{font-weight:bold}
tbody button{height:31px;background:#eff6f4;padding:0 7px}
footer{padding:0 0 28px}
footer p{margin:5px 0;font-size:13px}
details{border-top:1px solid var(--rule);padding-top:9px;margin-top:10px}
summary{color:var(--teal);cursor:pointer;font-weight:bold}
pre{font:13px/1.8 Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
@media(max-width:1070px){
.grid{grid-template-columns:1fr 1fr;gap:11px}.panel{padding:14px}.controls{gap:10px}
table{font-size:12px}th,td{padding:6px 3px}
}
@media(max-width:940px){
main,header div{max-width:720px}.grid{grid-template-columns:1fr}.controls{grid-template-columns:1fr 1fr}.controls>div:last-child{grid-column:1/-1}.stack{gap:12px}
}
@media(max-width:560px){
.panel{padding:12px}.controls{display:grid;grid-template-columns:minmax(0,1fr)}.row{flex-wrap:wrap;gap:5px}
h1{font-size:24px}h2{font-size:16px}header b,header span{font-size:13px}
.stats{gap:8px}.stats strong{font-size:16px}.stats .key strong{font-size:20px}
.foot small{width:100%}#probe,#depth{font-size:12px}
#stage{font-size:12px;padding-left:4px}
}
@media print{body{background:white}.grid{display:block}.panel{box-shadow:none;margin-bottom:8px;break-inside:avoid}#map{max-width:480px;margin:auto}.foot{display:none}}
</style>
</head>
<body>
<header><div><b>NC-STUDIO\u3000/\u3000V0.7 P7</b><span>仅限离线教学仿真，禁止实机使用</span></div></header>
<main>
<div class="row heading"><h1>双面余壁</h1><p>M01 孔槽板\u300080 × 60 × 20 mm\u3000·\u3000首面中心基准，绕 X 翻转，第二面左下角基准</p></div>
<noscript>请开启浏览器脚本以查看离线网格。</noscript>
<section class="panel" aria-label="样件与工序">
<div class="controls">
<div><label for="sample">对照样件</label><select id="sample"></select></div>
<div><label for="mode">首面均取实际 NC 回读</label><select id="mode"><option value="actual">第二面回读</option><option value="preview">第二面计划</option></select></div>
<div><label for="stage">第二面累计工序</label><div class="bar">
<button id="prev" aria-label="上一步">‹</button><select id="stage"></select><button id="next" aria-label="下一步">›</button>
</div></div>
</div>
<p id="brief"></p>
</section>
<div class="grid">
<section class="panel">
<div class="row"><h2>余壁分布</h2><span id="lines"></span></div>
<div class="chart"><canvas id="map" width="1044" height="784" tabindex="0" aria-label="第二面 G54 余壁图。点选或使用方向键移动测点。" aria-describedby="probe depth"></canvas></div>
<div class="row axes"><span>原点 (0, 0)\u3000↑ Y 60</span><span>第二面 G54\u3000X 80 →\u3000mm</span></div>
<div id="legend"></div>
<div class="reading" aria-live="polite"><output id="probe"></output><div id="depth"></div></div>
<div class="foot"><small>点选网格，或用方向键逐点移动。</small><button id="thin">最薄余壁</button><button id="open">首个贯通点</button></div>
</section>
<div class="stack">
<section class="panel">
<div class="row"><h2>累计去料</h2><small>初始体积 96,000 mm³</small></div>
<div class="stats">
<div class="key">剩余体积 · mm³<strong id="remaining"></strong></div>
<div>首面去量 · mm³<strong id="front"></strong></div>
<div>第二面新增 · mm³<strong id="added"></strong></div>
<div>累计切除 · mm³<strong id="removed"></strong></div>
<div>重复扫过 · mm³<strong id="overlap"></strong></div>
<div>贯通点 / 其中恰触点<strong><span id="through"></span> / <span id="touch"></span></strong></div>
<div>贯通面积 · mm²<strong id="area"></strong></div>
</div>
</section>
<section class="panel">
<div class="row"><h2>孔区测量</h2><small>双面相交区最薄正余壁\u3000<b id="minimum"></b> mm</small></div>
<div class="tablebox"><table>
<thead><tr><th>定位</th><th>X / Y</th><th>余壁 mm</th><th>贯通 / 总点数</th><th>当前工序</th></tr></thead>
<tbody id="holes"></tbody>
</table></div>
<small>点击孔号定位至最接近孔心的网格点。圆圈表示第二面孔区，包含尚待加工的孔。表内统计整个孔区。</small>
</section>
</div>
</div>
<footer>
<section class="panel">
<h2>读图与限制</h2>
<p>每个节点的余壁取板厚减去两面累计切深，最低为零。恰好贯通表示两面切深相加等于板厚。超过板厚的重叠部分只计入重复扫过，不重复扣除材料。首个贯通点按网格自下而上、从左到右选取。</p>
<p>网格为 261 × 196 点，间距约 0.307692 mm。面积与体积按边界权重估算。薄壁标色仅便于观察，1 mm 不代表安全阈值。显示小数位数与加工精度无关。未验证真实钻尖、夹持稳定性或结构强度。</p>
<p>回读指重新选取磁盘 NC 后的仿真结果。首面存在改码时，计划和回读视图均采用改码后的首面。请在 NC-Studio 内重新生成并独立回读后核对自己的工程。</p>
<details><summary>当前样件的回读文件与 SHA-256</summary><pre id="source"></pre></details>
</section>
</footer>
</main>
<script type="application/json" id="cases">${encoded}</script>
<script>${script}</script>
</body>
</html>
`
fs.writeFileSync(out,page,{flag:'wx'})
process.stdout.write(JSON.stringify({out,pairs:data.length,bytes:Buffer.byteLength(page),sha256:hash(page)})+'\n')
