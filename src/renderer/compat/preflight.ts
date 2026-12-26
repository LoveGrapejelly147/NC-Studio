import type {Control, Machine} from '../../core'
import {scan} from '../../core/compat/scan'
import {buildCodeTable} from '../../core/interp/codes'
import {bind,problem,profile,targets} from '../../core/compat/profiles'
import type {DocInit} from '../documentStart'
import type {Program} from '../types'
import {projectData,type Setup} from '../project'
import type {Delta} from '../../core/compat/delta'

const names:Record<string,string>={'rough-turn-cycle':'纵向粗车','rough-face-cycle':'端面粗车','finishing-cycle':'精车循环','thread-multi-cycle':'多刀螺纹','tap':'攻丝示意','turning-cycle':'车削循环','absolute':'绝对方式','return-initial':'返回初始面','return-r':'返回 R 平面','feed-per-minute':'每分钟进给','feed-per-rev':'每转进给','incremental':'增量方式'}
export function differences(text:string,c:Control,target:Control,unknown?:string){
  const a=buildCodeTable(c),b=buildCodeTable(target)
  const source='V05 / '+profile(c).codeSystem+' → '+profile(target).codeSystem
  const rows:Delta[]=[]
  const pending=targets.find(t=>t.id===unknown)
  for(const {line,column,raw,letter:l,value:v} of scan(text)){
    const at={line,column,raw,source}
    const code=l==='G'||l==='M'
    const left=v===null||!code?undefined:(l==='G'?a.g:a.m).get(v)
    const right=v===null||!code?undefined:(l==='G'?b.g:b.m).get(v)
    const from=left?names[left]??left:'无映射'
    const to=right?names[right]??right:'无映射'
    if(pending){
      if(code||v===null)rows.push({...at,source:pending.group+'-E1～E5',from,to:'版本待核实',kind:'待核实',impact:'停止运动展开',advice:'先核对软件与选件'})
    }else if(v===null||code&&!left&&!right){
      rows.push({...at,kind:'待核实',from:'待核实',to:'待核实',impact:'无法静态确定',advice:'核对表达式、分支及选件'})
    }else if(code&&left!==right){
      rows.push({...at,from,to,kind:right&&left?'含义变化':'未支持',impact:right?'高 · 核对两侧语义':'高 · 无法完整解释',advice:'对照手册核实，保留原文'})
    }else if(l==='G'&&v===84){
      rows.push({...at,from,to,kind:'待核实',impact:'部分支持 · 未验证主轴同步',advice:'仅可观察教学运动，不计完整攻丝'})
    }else if((l==='U'||l==='W')&&c.dialect.incrementalAddresses?.[l]!==target.dialect.incrementalAddresses?.[l]){
      rows.push({...at,from:c.dialect.incrementalAddresses?.[l]??'未定义',to:target.dialect.incrementalAddresses?.[l]??'未定义',kind:'参数差异',impact:'增量地址不同',advice:'确认轴与单位'})
    }else if('XYZIJKF'.includes(l)&&c.dialect.decimalPoint!==target.dialect.decimalPoint&&!raw.includes('.')){
      rows.push({...at,from:c.dialect.decimalPoint,to:target.dialect.decimalPoint,kind:'参数差异',impact:'小数点规则有差异',advice:'查明最小输入单位'})
    }else if(c.id!==target.id && (l==='T'||l==='H'||l==='D'||(l==='G'&&v>=70&&v<=89))){
      rows.push({...at,from:code?from:raw,to:code?to:raw,kind:'待核实',impact:'选件或参数需复查',advice:'核对刀号、补偿和循环参数'})
    }
  }
  return rows
}

export function copyFor(p:Program,path:string|null,m:Machine,c:Control,s:Setup,skip:boolean):DocInit {
  const issue=problem(m,c)
  if(issue)throw Error(issue)
  const name=p.name.replace(/\.[^.]*$/,'')+'-副本.nc'
  const project={...projectData(m.id,c.id,structuredClone(s),bind(m,c,skip)),program:name}
  return {kind:'project',project,program:{text:p.text,name,path:''},projectPath:'',copy:{source:p.path,projectSource:path??''}}
}
