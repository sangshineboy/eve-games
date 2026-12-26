import { strikeTarget, impactTimeMs } from './carrier.js'

const colors = {
  amarr: '#ffc329', caldari: '#70cfff', minmatar: '#ff8036', gallente: '#45ffda',
}
const tau = 2 * Math.PI
const clamp = n => Math.max(0, Math.min(1, n))

// 光效只用画布时间，不消耗物理引擎的随机数。
function glow(ctx, x, y, r, color, power = 1) {
  if (r <= 0 || power <= 0) return
  const gradient = ctx.createRadialGradient(x, y, 0, x, y, r)
  gradient.addColorStop(0, '#fff')
  gradient.addColorStop(.16, color)
  gradient.addColorStop(1, color + '00')
  ctx.save()
  ctx.globalAlpha *= power
  ctx.fillStyle = gradient
  ctx.fillRect(x-r, y-r, r*2, r*2)
  ctx.restore()
}

function line(ctx, x, y, endX, endY, color, width) {
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.beginPath()
  ctx.moveTo(x,y)
  ctx.lineTo(endX,endY)
  ctx.stroke()
}

function pulse(ctx, x, y, r, color, power) {
  ctx.save()
  ctx.globalAlpha *= power
  ctx.strokeStyle = color
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.arc(x,y,r,0,tau)
  ctx.stroke()
  ctx.restore()
}

function charge(ctx, faction, color, time, scale) {
  const plasma = faction === 'gallente'
  const guns = faction === 'minmatar' || faction === 'caldari'
  const count = guns ? 8 : 16
  for (let i=0; i<count; i++) {
    const angle = i*tau/count + (guns ? 0 : time*.001)
    const f = (i*.38197 + time/650) % 1
    const distance = scale * (guns ? .54 : .12 + (1-f)*.85)
    const x = Math.cos(angle)*distance, y = Math.sin(angle)*distance
    glow(ctx,x,y,guns ? 11 : 5,color,.4 + f*.6)
    if (!guns) line(ctx,x,y,x*.7,y*.7,color+'80',1)
  }
  if (plasma) pulse(ctx,0,0,scale*(1-time%720/720),color,.6)
  glow(ctx,0,0,scale*(guns ? .24 : .5 + .08*Math.sin(time*.015)),color)
}

// 本地坐标系沿发射方向，原点在泰坦中心。
function beam(ctx, length, age, color, plasma) {
  const power = clamp((600-age)/260)
  const reach = length * clamp(age/90)
  ctx.save()
  ctx.globalAlpha *= power
  const width = (plasma ? 6 : 9) * (.88+.12*Math.sin(age*.08))
  line(ctx,0,0,reach,0,color+'38',width*3)
  line(ctx,0,0,reach,0,color,width)
  line(ctx,0,0,reach,0,'white',width*.43)
  glow(ctx,0,0,52,color)
  for (let i=0; i<3; i++) {
    const t = (age/420 + i/3)%1
    if (plasma) {
      ctx.save()
      ctx.scale(.42,1)
      pulse(ctx,reach*t/.42,0,8+22*(1-t),color,1-t)
      ctx.restore()
    } else {
      const angle = i*tau/3 + age*.012
      line(ctx,0,0,50*Math.cos(angle),50*Math.sin(angle),color+'aa',2)
    }
  }
  ctx.restore()
}

function volley(ctx, length, age, color, missiles) {
  for (let i=0; i<10; i++) {
    const side = i%2 ? 1 : -1
    const offset = side*(10+Math.floor(i/2)*9)
    const t = (age-i*(missiles ? 33 : 24))/(missiles ? 380 : 175)
    if (t<0 || t>1.35) continue
    if (t>=1) {
      glow(ctx,length,offset*.32,24,color,clamp(1-(t-1)/.35))
      continue
    }
    const y = u => offset*(1-.68*u + (missiles ? Math.sin(Math.PI*u)*.95 : 0))
    glow(ctx,0,offset,17,color,clamp(1-t*4))
    for (let j=0;j<7;j++) {
      const u = clamp(t-j*.038), v = clamp(u-.038)
      line(ctx,length*v,y(v),length*u,y(u),j===0 ? '#fff' : color + ['ff','ec','be','90','64','43','20'][j],3-j*.35)
    }
    glow(ctx,length*t,y(t),missiles ? 10 : 7,color)
  }
}

export function drawSingleDoomsday(ctx, game, faction, now) {
  const aiming = game.carrierAim?.kind === 'single'
  if (!aiming && !game.singleShots.length) return
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  if (aiming) {
    const target = strikeTarget(game,game.carrierAim)
    const origin = game.findLanceOriginTitan(target) || game.findLanceOriginTitan()
    if (origin) {
      ctx.save()
      ctx.translate(origin.position.x,origin.position.y)
      charge(ctx,faction,colors[faction] || colors.amarr,now,origin.circleRadius)
      ctx.restore()
    }
  }
  for (const shot of game.singleShots) {
    const {age,from,to,radius,style} = shot
    if (age < 0) continue
    const color = colors[style] || colors.amarr
    const dx=to.x-from.x, dy=to.y-from.y
    const length = Math.hypot(dx,dy)
    const missiles = style==='caldari'
    const guns = style==='minmatar'
    ctx.save()
    ctx.translate(from.x,from.y)
    ctx.rotate(Math.atan2(dy,dx))
    // 唯一的泰坦也是目标时，能量从外围向舰体汇聚。
    if (length<1) {
      for (let i=0;i<8;i++) {
        ctx.rotate(tau/8)
        const d = radius * clamp(1-age/380)
        line(ctx,d,0,d*1.5,0,color,3)
      }
    } else if (guns || missiles) volley(ctx,length,age,color,missiles)
    else beam(ctx,length,age,color,style==='gallente')
    ctx.restore()
    const t = clamp((age-impactTimeMs(style))/540)
    if (t>0 && t<1) {
      glow(ctx,to.x,to.y,radius*(.6+t),color,(1-t)**2)
      pulse(ctx,to.x,to.y,radius*(.25+Math.sqrt(t)),color,(1-t)**2)
      line(ctx,to.x-75*(1-t),to.y,to.x+75*(1-t),to.y,color,2*(1-t)+.01)
    }
  }
  ctx.restore()
}
