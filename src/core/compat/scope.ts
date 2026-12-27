import {targets} from './profiles'

export const scope=['程序格式','坐标','进给','刀补与偏置','粗精车','螺纹','钻孔与返回','攻丝','换刀','模式与复位','报警','测量评分','实机 PLC'] as const
export type Feature=typeof scope[number]
type State='支持'|'部分支持'|'未支持'|'待核实'
function entry(status:State,reason:string,evidence:string){return {status,reason,evidence}}
export const mills=['fanuc-0i-mf-romi-d','fanuc-0i-mf','mitsubishi-m80-mc']
export const turns=['fanuc-0i-tf-system-b','mitsubishi-m80-lathe-list3']
export function gradable(machine:string,control:string){
 return machine==='nc-m01'?mills.includes(control):machine==='nc-training-lathe'&&turns.includes(control)
}
export function capability(machine:string,control:string,f:Feature){
 const t=targets.find(x=>x.id===control)
 if(f==='实机 PLC')return entry('未支持','离线教学，无硬件通信','R06')
 if(t){
   const n=f==='报警'||f==='模式与复位'?5:f==='刀补与偏置'||f==='换刀'?4:['粗精车','螺纹','钻孔与返回','攻丝'].includes(f)?3:2
   return entry('待核实',t.missing[n-1]??'缺少版本证据',t.group+'-E1 / '+t.group+'-E'+String(n))
 }
 const lathe=machine==='nc-training-lathe'
 const l01=lathe&&turns.includes(control)
 const m01=machine==='nc-m01'&&mills.includes(control)
 const hole=machine==='romi-d600'&&mills.includes(control)
 if(f==='进给'&&lathe&&control==='mitsubishi-m80-lathe-list2')return entry('未支持','L01 第 4 行 G95 无映射，0 段','SYS-04')
 if(f==='测量评分'&&(m01||l01))return entry('支持',l01?'仅 L01 距右端 12.5 mm 直径溯源':'仅 M01 在 Y0 截面槽深溯源','SYS-04/11/12')
 if(f==='测量评分')return entry('未支持','未开放本课自动计分','SYS-11')
 if(f==='钻孔与返回'&&hole)return entry('支持','仅 O2001 四孔 G81/G83，R2 与 Z50','HOLE-06')
 if(f==='攻丝'&&hole)return entry('部分支持','仅 G84 运动和反转，无主轴同步','HOLE-06')
 if(f==='粗精车'&&l01)return entry('部分支持','L01 粗精车轮廓，未覆盖全部循环参数','SYS-04')
 if(f==='螺纹'&&machine==='romi-gl300'&&control==='fanuc-0i-tf-system-b')return entry('部分支持','O1002 螺旋外螺纹示意与分刀，未验证实体牙型精度','O1002')
 if((m01||l01||hole)&&['程序格式','坐标','进给','刀补与偏置','换刀'].includes(f))return entry('部分支持','只覆盖本地样例及其刀表、工件坐标',hole?'HOLE-06':'SYS-04')
 if(f==='模式与复位'||f==='报警')return entry('部分支持','保留教学面板和配置诊断，无实机复位等效结论','V05/537230d')
 return entry('待核实','未核定该机床和控制器组合的此项能力','V05/537230d')
}
