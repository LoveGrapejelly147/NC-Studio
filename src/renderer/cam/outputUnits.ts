import {inchAsMm,inchWord} from '@core/training/inch'
import {inchTag} from '@core/interp/camInch'
import type {Setup} from './model'

// Only transform generated literal words. Sequence, program, tool, spindle,
// offset index, M, G and the P/Q contour references remain dimensionless.
export function emitUnits(source:string,setup:Setup){
  const turn=setup.part==='L01'
  const inch=setup.output==='inch'
  const unit=inch?'inch':'mm'
  if(!['inch','mm'].includes(setup.output??'mm'))throw Error('未知输出单位。')
  const single=inch||setup.output==='mm'||setup.feature==='multi'||setup.feature==='faceShaft'
  const eob=turn?';':''
  let maxError=0,words=0
  const text=source.split('\n').map(row=>{
    if(row.startsWith('G21 ')){
      if(!single)return row // Keep v1 metric recipes byte-identical.
      const units=inch?'(DIMENSIONS IN COMMENTS ARE MM)'+eob+'\n'+inchTag+eob+'\nG20':'G21'
      return units+eob+'\n'+row.slice(4)
    }
    if(!inch||!row||row==='%'||row.startsWith('(')||row.startsWith('O'))return row
    const peck=row.includes('G83 ')
    const parts=row.replace(/;$/,'').split(' ')
    const body=parts.map(w=>{
      const addr=w.charAt(0)
      if(!/^[A-Z]-?\d+(?:\.\d*)?$/.test(w))throw Error('英制模板中存在无法换算的程序字。')
      if(!'XYZUWIJRF'.includes(addr)&&!(addr==='Q'&&peck)){
        if(!'GMTSPQNH'.includes(addr))throw Error('英制模板中存在未核地址。')
        return w
      }
      const mm=Number(w.slice(1)),out=inchWord(mm),back=inchAsMm(out)
      const error=Math.abs(mm-back)
      if(error>0.0001270001||mm!==0&&back===0)throw Error('英制换算精度不足。')
      maxError=Math.max(maxError,error)
      words++
      return addr+out
    }).join(' ')
    return body+(row.endsWith(';')?';':'')
  }).join('\n')
  if(inch&&(!words||!text.includes('\nG20'+eob+'\n')))throw Error('缺少独立英制单位段。')
  return {text,unit,conversion:{words,maxErrorMm:Number(maxError.toFixed(6)),mmPerInch:25.4},
    precision:inch?'英制 IS-C 0.00001 in，最接近舍入，单字误差 ≤0.000127 mm':'公制 0.001 mm，超差拒绝'}
}
