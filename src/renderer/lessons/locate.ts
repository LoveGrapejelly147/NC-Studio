import {scan,type SourceWord} from '../../core/compat/scan'
import type {Move} from '../../core'
import type {Part} from './grading'

export const review='待复核 · 无法唯一关联源字和工步，已停用程序改写和自动评分。'
export function identify(text:string,part:Part) {
  const lines=text.split(/\r\n?|\n/)
  const rows=new Map<number,SourceWord[]>()
  for(const word of scan(text)){
    const row=rows.get(word.line)??[]
    row.push(word)
    rows.set(word.line,row)
  }
  const cuts:SourceWord[]=[]
  const lathe=part==='L01'
  for(const row of rows.values()){
    if(!row.some(w=>w.letter==='G' && w.value===(lathe?0:1)))continue
    if(lathe&&!row.some(w=>w.letter==='N'&&w.value===10))continue
    const words=row.filter(w=>w.letter===(lathe?'X':'Z'))
    if(!words.length)continue
    if(words.length!==1||row.filter(w=>w.letter==='G').length!==1||row.some(w=>w.value===null))throw Error(review)
    cuts.push(...words)
  }
  const first=cuts[0]
  if(!first||first.value===null||cuts.length!==(lathe?1:2)||cuts.some(w=>w.value!==first.value))throw Error(review)
  return {line:first.line,raw:lines[first.line-1]??'',value:first.value,lines:cuts.map(w=>w.line),cuts}
}
export function executed(part:Part,source:ReturnType<typeof identify>,moves:readonly Move[]){
  const seq=source.lines.map(line=>{
    const found=moves.flatMap((m,i)=>m.line===line-1?[i]:[])
    if(found.length!==1 || found[0]===undefined)throw Error(review)
    return found[0]
  })
  const lathe=part==='L01'
  for(const [i,idx] of seq.entries()){
    const m=moves[idx],prev=moves[idx-1],next=moves[idx+1]
    if(!m||!prev||!next||m.state.tool!==(lathe||i===1?2:7)||m.state.workOffset!=='G54'||next.state.tool!==m.state.tool||next.kind!=='feed')throw Error(review)
    if(lathe){
      if(m.kind!=='rapid'||m.position.Z< -12.5||next.position.Z> -12.5||next.position.X!==m.position.X||!moves.slice(0,idx).some(s=>s.kind==='feed'&&s.state.tool===1))throw Error(review)
    }else if(m.kind!=='feed'||m.position.Z>=prev.position.Z||m.position.Z!==source.value||m.position.Y>=0||next.position.Y<=0||next.position.Z!==m.position.Z||
      m.position.X!==prev.position.X||m.position.Y!==prev.position.Y)throw Error(review)
  }
  if(!lathe && (seq[0]??0)>=(seq[1]??0))throw Error(review)
  if(lathe)seq.push((seq[0]??0)+1)
  return seq
}
