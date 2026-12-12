(() => {
  'use strict'
  const canvas = document.getElementById('scope-canvas')
  const caption = document.getElementById('scope-range')
  if (!canvas || !caption) return
  const ctx = canvas.getContext('2d', {alpha: false})
  const valid = p => Array.isArray(p) && p.length === 3 && p.every(x => Number.isFinite(x))
  const coords = item => valid(item?.position) ? item.position : null
  let model = null, lastKey = '', width = 0, height = 0
  function update(journey) {
    const current = coords(journey) || coords(journey?.history?.at(-1))
    const history = (Array.isArray(journey?.history) ? journey.history : []).filter(x => coords(x)).slice(-35)
    const route = (Array.isArray(journey?.route) ? journey.route : []).filter(x => coords(x)).slice(0, 25)
    const key = JSON.stringify([current,history.map(x=>[x.system,x.position]),route.map(x=>[x.system,x.position])])
    if (key === lastKey) return
    lastKey = key; model = {current,history,route}
    draw()
  }
  function line(points, project, color, dash, size) {
    if (points.length < 2) return
    ctx.beginPath();ctx.setLineDash(dash);ctx.lineWidth=size;ctx.strokeStyle=color
    for (let i=0;i<points.length;i++) {const p=project(points[i]);i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y)}
    ctx.stroke();ctx.setLineDash([])
  }
  function dot(point, project, radius, color, emphasis=false) {
    const p=project(point);ctx.beginPath();ctx.arc(p.x,p.y,radius,0,Math.PI*2)
    ctx.fillStyle=color;ctx.shadowColor=color;ctx.shadowBlur=emphasis?18:6;ctx.fill();ctx.shadowBlur=0
    if(emphasis){ctx.beginPath();ctx.arc(p.x,p.y,radius+9,0,Math.PI*2);ctx.strokeStyle=color+'88';ctx.lineWidth=1.5;ctx.stroke()}
  }
  function draw() {
    if (!ctx || !width || !height) return
    const d=Math.min(window.devicePixelRatio||1,1.5)
    const pixelWidth=Math.max(1,Math.round(width*d)),pixelHeight=Math.max(1,Math.round(height*d))
    if(canvas.width!==pixelWidth||canvas.height!==pixelHeight){canvas.width=pixelWidth;canvas.height=pixelHeight}
    ctx.setTransform(d,0,0,d,0,0)
    const w=width,h=height,cx=w/2,cy=h/2,r=Math.max(45,Math.min(w*.43,h*.43))
    const grad=ctx.createRadialGradient(cx,cy,4,cx,cy,Math.max(w,h)*.7)
    grad.addColorStop(0,'#153b50');grad.addColorStop(.58,'#0a2133');grad.addColorStop(1,'#061523')
    ctx.fillStyle=grad;ctx.fillRect(0,0,w,h)
    ctx.strokeStyle='#4f82924d';ctx.lineWidth=1
    for(const f of [.33,.66,1]){ctx.beginPath();ctx.arc(cx,cy,r*f,0,Math.PI*2);ctx.stroke()}
    ctx.beginPath();ctx.moveTo(cx-r,cy);ctx.lineTo(cx+r,cy);ctx.moveTo(cx,cy-r);ctx.lineTo(cx,cy+r);ctx.stroke()
    ctx.font='700 10px ui-monospace,monospace';ctx.fillStyle='#789eaf';ctx.fillText('+X',cx+r-20,cy-7);ctx.fillText('+Z',cx+8,cy-r+13)
    const origin=model?.current
    if(!origin){caption.textContent='AWAITING COORDINATES';ctx.fillStyle='#c9dbe5';ctx.font='500 14px system-ui,sans-serif';ctx.textAlign='center';ctx.fillText('Enter Elite to record a galactic position',cx,cy+3);ctx.textAlign='start';return}
    const history=model.history.map(coords),route=model.route.map(coords)
    const all=[origin,...history,...route]
    const extent=Math.max(1,...all.map(p=>Math.hypot(p[0]-origin[0],p[2]-origin[2])))
    const range=extent<10?Math.ceil(extent*2):Math.ceil(extent*1.14/10)*10
    const scale=r/range
    caption.textContent=`${range.toLocaleString()} LY RADIUS · Y NOT SHOWN`
    const project=p=>({x:cx+(p[0]-origin[0])*scale,y:cy-(p[2]-origin[2])*scale})
    ctx.save();ctx.beginPath();ctx.arc(cx,cy,r+6,0,Math.PI*2);ctx.clip()
    line(history,project,'#ae9dea88',[],1.5)
    line([origin,...route],project,'#71e7df',[],2.2)
    history.forEach(p=>dot(p,project,2.4,'#bdaeff'))
    route.forEach((p,i)=>dot(p,project,i===route.length-1?5:3.5,i===route.length-1?'#f1c28c':'#77e9e1',i===route.length-1))
    dot(origin,project,5,'#ffd09e',true)
    ctx.restore()
    ctx.fillStyle='#d7edf5';ctx.font='600 10px ui-monospace,monospace';ctx.fillText('YOU',cx+16,cy-12)
    ctx.fillStyle='#9abcca';ctx.font='500 10px ui-monospace,monospace';ctx.fillText(`${history.length} RECORDED · ${route.length} PLANNED`,14,h-15)
  }
  new ResizeObserver(entries=>{const rect=entries[0]?.contentRect;if(!rect?.width||!rect?.height)return;width=rect.width;height=rect.height;draw()}).observe(canvas)
  window.updateCommandScope=update
})()
