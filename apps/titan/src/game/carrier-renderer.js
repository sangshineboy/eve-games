import { singleDamage, strikeCost, strikeTarget, weapons, targets, impactPoint, impactTime } from './carrier.js'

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
    const target = strikeTarget(game,a)
    const center = target?.position ?? a
    const r = target ? target.circleRadius + 4 : 12
    const cost = target && a.kind === 'strike' ? strikeCost(target) : 1
    const canAfford = !target || a.kind !== 'strike' || game.strikeCharges >= cost
    ctx.save()
    ctx.lineWidth = 2
    ctx.strokeStyle = target && canAfford ? (cost >= 5 ? '#facc15' : '#67e8f9') : '#ff9386'
    ctx.fillStyle = cost >= 5 && canAfford ? '#facc1533' : '#22d3ee33'
    ring(ctx,center,r,Boolean(target && canAfford))
    if (target && a.kind === 'single') {
      const hits = Math.ceil(target.plugin.hp / singleDamage(target))
      ctx.fillStyle = '#140c1bee'
      ctx.fillRect(center.x-34,center.y-12,68,24)
      ctx.fillStyle = '#ffe5ec'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.font = 'bold 14px sans-serif'
      ctx.fillText('还需 ' + hits + ' 发',center.x,center.y)
    } else if (target && a.kind === 'strike' && cost >= 5) {
      const label = canAfford ? `无畏炸弹 -${cost}` : `需 ${cost} 次`
      const boxW = canAfford ? 96 : 64
      ctx.fillStyle = canAfford ? '#1c1204ee' : '#2a0a0aee'
      ctx.fillRect(center.x - boxW / 2, center.y - 12, boxW, 24)
      ctx.fillStyle = canAfford ? '#fde047' : '#fca5a5'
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
