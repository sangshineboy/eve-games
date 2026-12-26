import { getStrikeSelection, maxSingleBurst, singleDamage, strikeCost, strikeTarget, weapons, targets, impactPoint, impactTime } from './carrier.js'

const tau = 2*Math.PI
function ring(ctx,p,r,fill=false) {
  ctx.beginPath()
  ctx.arc(p.x,p.y,r,0,tau)
  if (fill) ctx.fill()
  ctx.stroke()
}

function fighter(ctx,x,y,angle) {
  ctx.save()
  ctx.translate(x,y)
  ctx.rotate(angle)
  ctx.shadowColor='#59ceff'
  ctx.shadowBlur=7
  for(const side of [-1,1]){
    ctx.save()
    ctx.scale(1,side)
    const jet=ctx.createLinearGradient(-30,0,-5,0)
    jet.addColorStop(0,'#169eff00')
    jet.addColorStop(0.8,'#59deff')
    jet.addColorStop(1,'#fff')
    ctx.fillStyle=jet
    ctx.fillRect(-30,4,24,2.5)
    ctx.beginPath()
    ctx.moveTo(13,0)
    ctx.lineTo(-6,10)
    ctx.lineTo(-10,4)
    ctx.lineTo(-5,0)
    ctx.fillStyle='#31465f'
    ctx.strokeStyle='#e5f5ff'
    ctx.fill()
    ctx.stroke()
    ctx.restore()
  }
  ctx.fillStyle='#ffd66c'
  ctx.fillRect(1,-1.5,6,3)
  ctx.restore()
}

function raid(ctx,a) {
  const angle=Math.atan2(a.y-a.origin.y,a.x-a.origin.x)
  const t=a.elapsed
  for(let i=0;i<3;i++){
    const flight=ms=>{
      const p=Math.min(1,ms/650)
      const forward=(i===1?18:-12)*p+Math.max(0,ms-650)*0.09+Math.max(0,ms-1350)**2*0.0017
      const side=(i-1)*32*p
      return {
        x:a.origin.x*(1-p)+a.x*p+forward*Math.cos(angle)-side*Math.sin(angle),
        y:a.origin.y*(1-p)+a.y*p+forward*Math.sin(angle)+side*Math.cos(angle)
      }
    }
    const pos=flight(t)
    fighter(ctx,pos.x,pos.y,angle)
    for(const index of [i,i+3]){
      const end=impactPoint(a,index), age=t-impactTime(index)
      if(age < -300 || age>430) continue
      if(age<0){
        const start=flight(impactTime(index)-300)
        const f=-age/300
        ctx.fillStyle='#fff8bc'
        ring(ctx,{x:end.x*(1-f)+start.x*f,y:end.y*(1-f)+start.y*f},4,true)
      } else {
        ctx.save()
        ctx.globalAlpha=1-age/430
        const r=12+age*0.14
        const fire=ctx.createRadialGradient(end.x,end.y,0,end.x,end.y,r)
        fire.addColorStop(0,'#fffde4')
        fire.addColorStop(0.45,'#ffb222')
        fire.addColorStop(1,'#ff450000')
        ctx.fillStyle=fire
        ring(ctx,end,r,true)
        ctx.restore()
      }
    }
  }
}

export function drawCarrier(ctx,game,now) {
  const a=game.carrierAim || game.carrierAction
  if(!a) return
  if (a.kind === 'strike' || a.kind === 'single') {
    if (a.kind === 'strike') {
      const { bodies: selectedBodies, totalCost } = getStrikeSelection(game)
      const selectedSet = new Set(selectedBodies.map((b) => b.id))
      // 绘制所有已勾选的多选目标锁定环与序号/消耗标签
      selectedBodies.forEach((body, idx) => {
        const c = body.position
        const br = body.circleRadius + 4
        const bCost = strikeCost(body)
        const isCap = body.plugin.shipTier >= 8
        ctx.save()
        ctx.lineWidth = 2.4
        ctx.strokeStyle = isCap ? '#facc15' : '#67e8f9'
        ctx.fillStyle = isCap ? '#facc1538' : '#22d3ee38'
        ring(ctx, c, br, true)
        const tag = isCap ? `无畏 -${bCost}` : `#${idx + 1}`
        const tw = isCap ? 74 : 30
        ctx.fillStyle = isCap ? '#1c1204ee' : '#062033ee'
        ctx.fillRect(c.x - tw / 2, c.y - 11, tw, 22)
        ctx.fillStyle = isCap ? '#fde047' : '#a5f3fc'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = 'bold 12px sans-serif'
        ctx.fillText(tag, c.x, c.y)
        ctx.restore()
      })

      // 绘制当前悬停/瞄准目标（未在已选列表中时）
      const hover = strikeTarget(game, a)
      if (hover && !selectedSet.has(hover.id)) {
        const c = hover.position
        const hr = hover.circleRadius + 4
        const hCost = strikeCost(hover)
        const isCap = hover.plugin.shipTier >= 8
        const canAfford = totalCost + hCost <= game.strikeCharges
        ctx.save()
        ctx.lineWidth = 2
        ctx.setLineDash([5, 4])
        ctx.strokeStyle = canAfford ? (isCap ? '#facc15' : '#67e8f9') : '#ff9386'
        ctx.fillStyle = canAfford ? (isCap ? '#facc1526' : '#22d3ee26') : '#ff938626'
        ring(ctx, c, hr, true)
        ctx.setLineDash([])
        if (isCap || !canAfford) {
          const label = canAfford ? `无畏炸弹 -${hCost}` : `需 ${hCost} 次`
          const boxW = canAfford ? 96 : 64
          ctx.fillStyle = canAfford ? '#1c1204ee' : '#2a0a0aee'
          ctx.fillRect(c.x - boxW / 2, c.y - 12, boxW, 24)
          ctx.fillStyle = canAfford ? '#fde047' : '#fca5a5'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.font = 'bold 13px sans-serif'
          ctx.fillText(label, c.x, c.y)
        }
        ctx.restore()
      }
      return
    }

    const locked = a.targetId != null ? game.shipBodies.get(a.targetId) : null
    const target = locked || strikeTarget(game, a)
    const center = target?.position ?? a
    const r = target ? target.circleRadius + 4 : 12
    ctx.save()
    ctx.lineWidth = 2.2
    ctx.strokeStyle = target ? '#67e8f9' : '#ff9386'
    ctx.fillStyle = '#22d3ee33'
    ring(ctx,center,r,Boolean(target))
    if (target) {
      const hits = Math.ceil(target.plugin.hp / singleDamage(target))
      const maxBurst = maxSingleBurst(game, target)
      const isLocked = Boolean(locked && locked.id === target.id)
      const burst = isLocked ? Math.max(1, Math.min(maxBurst, a.burstCount || 1)) : 1
      const label = isLocked && maxBurst > 1
        ? burst >= hits
          ? `连射 ${burst} 发 · 斩杀`
          : `连射 ${burst}/${hits} 发`
        : '还需 ' + hits + ' 发'
      const boxW = Math.max(72, label.length * 11 + 16)
      ctx.fillStyle = '#140c1bee'
      ctx.fillRect(center.x - boxW / 2, center.y - 12, boxW, 24)
      ctx.fillStyle = burst >= hits && isLocked ? '#fde047' : '#ffe5ec'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 13px sans-serif'
      ctx.fillText(label, center.x, center.y)
    }
    ctx.translate(center.x,center.y)
    for (let i=0; i<4; i++) {
      ctx.rotate(Math.PI/2)
      ctx.beginPath()
      ctx.moveTo(r-7,0)
      ctx.lineTo(r+6,0)
      ctx.stroke()
    }
    ctx.restore()
    return
  }
  const {color,radius}=weapons[a.kind]
  ctx.save()
  ctx.strokeStyle=color
  ctx.fillStyle=color+'18'
  ctx.lineWidth=1.6
  ctx.setLineDash([7,5])
  ctx.lineDashOffset=-now/45
  ring(ctx,a,radius,true)
  ctx.setLineDash([])
  ring(ctx,a,7)
  for(const body of targets(game,a)){
    ring(ctx,body.position,body.circleRadius+2)
  }
  if (game.carrierAction) raid(ctx,a)
  ctx.restore()
}
