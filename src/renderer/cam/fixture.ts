import { z } from 'zod'
import { plateOf,replacePlate,shiftZero,type MillJob } from '@core/training/millStudy'
import { tableLayout } from '@core/fixtures'
import { workZero } from '@core/index'

// Teaching workholding presets. Dimensions in mm. The two vises have
// different seat heights, on the same machine table.
const mm=z.number().min(-1e6).max(1e6)
export const fixtureSchema=z.strictObject({
  face:z.enum(['front','back']),
  datum:z.enum(['center','corner']),
  vise:z.enum(['standard','raised']),
  width:mm,length:mm,thick:mm,allowance:mm,clearance:mm,
  drill:z.literal(4).nullable(),
  depths:z.record(z.string().regex(/^H[1-9]\d{0,5}$/),mm.nullable())
})
export type Fixture=z.infer<typeof fixtureSchema>
export function standard():Fixture {
  return {face:'front',datum:'center',vise:'standard',width:80,length:60,thick:20,
    clearance:20,allowance:0.2,drill:null,depths:{}}
}

export function exact(value:number) {
  const mm=Number(value.toFixed(3))
  if(!Number.isFinite(value)||Math.abs(mm-value)>1e-8)throw Error('轮廓超出 0.001 mm 输出精度。请调整尺寸。')
  return mm
}

export function frame(f:Fixture) {
  const {width,length,thick,clearance}=f
  const cx=f.datum==='corner'?width/2:0,cy=f.datum==='corner'?length/2:0
  return {cx,cy,width,length,thick,clearance}
}

// Express active work coordinates in the original front-face material frame.
// Back machining enters the original bottom and advances towards its top.
export function inMaterial(f:Fixture,x:number,y:number,z:number) {
  const {cx,cy,thick}=frame(f)
  return {x:x-cx,y:f.face==='back'?cy-y:y-cy,z:f.face==='back'?-thick-z:z}
}

export function validateFixture(f:Fixture) {
  const {width,length,thick,clearance,allowance}=f
  if(!(width>=40&&width<=160&&length>=30&&length<=120&&thick>=12&&thick<=40))
    throw Error('板料范围 X 40～160、Y 30～120、厚 12～40 mm。')
  if(!(clearance>=15&&clearance<=50))throw Error('教学安全平面须为 15～50 mm。')
  if(!(allowance>=0.1&&allowance<=1))throw Error('粗铣底余量须为 0.1～1 mm。')
  for(const v of [width/2,length/2,thick,clearance,allowance])exact(v)
}

export function mounted(job:MillJob,f:Fixture) {
  validateFixture(f)
  const {width,length,thick,cx,cy}=frame(f)
  const base=plateOf(job)
  const seat=base.seat+(f.vise==='raised'?20:0)
  const stock=replacePlate(job,{...base,width,length,thick,seat})
  const next=shiftZero({...job,stock},'G54',[base.x-cx,base.y-cy,seat+thick])
  const table=tableLayout(job.machine,next.stock,next.workOffsets,workZero(next.workOffsets,'G54',false))
  if(!table?.vise)throw Error('所选装夹未形成有效平口钳。')
  return next
}
