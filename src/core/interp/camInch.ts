import type {Block} from '../program/parse'
import {inchAsMm} from '../training/inch'

// A declared 0i-F classroom subset, not a switch for other controls.
// B-64602EN/01 §1.26. Preserve the NC source, file line and sequence
// numbers. The interpreter and machine geometry always operate in mm.
export const inchTag='(NC-STUDIO CAM INCH IS-C)'
const turning=new Set([0,1,18,40,54,70,71,95,97])
const milling=new Set([0,1,2,3,17,28,40,43,49,54,80,83,90,91,94,99])

export function inchIssue(blocks:readonly Block[],control:string,machine:string):number|null {
  const turn=control==='fanuc-0i-tf-system-b'&&machine==='nc-training-lathe'
  const mill=control==='fanuc-0i-mf-romi-d'&&machine==='nc-m01'
  if(!turn&&!mill)return 0
  if(blocks[0]?.programNumber!==(turn?301:401)||blocks[1]?.text!=='G20'||blocks[1].blockDelete)return blocks[1]?.line??0
  const allowed=turn?turning:milling
  for(const b of blocks.slice(2)){
    if(b.blockDelete||b.programNumber!==undefined||!b.text)return b.line
    const words=b.text.match(/[A-Z]-?\d+(?:\.\d+)?/g)
    if(!words||words.join('')!==b.text)return b.line
    const peck=words.includes('G83')
    const contour=words.includes('G70')||words.includes('G71')
    for(const word of words){
      const addr=word.charAt(0),value=word.slice(1)
      if(addr==='G'){
        if(!/^\d+$/.test(value)||!allowed.has(Number(value)))return b.line
      } else if((turn?'XZURWF':'XYZIJRF').includes(addr)||(addr==='Q'&&peck)){
        try{inchAsMm(value)}catch{return b.line}
        if(addr==='F'&&Number(value)<=0)return b.line
      } else if((((addr==='Q'||addr==='P')&&contour)||(turn?'MST':'MSTH').includes(addr))&&/^\d+$/.test(value)){
        continue
      } else return b.line
    }
  }
  return null
}

// Executed after the usual word reader has validated the original input,
// also when a G71/G70 contour is evaluated. Q is a step only for G83.
export function metricWords(words:Partial<Record<string,number>>,gs:readonly number[]){
  for(const k of gs.includes(83)?'XYZUWIJRFQ':'XYZUWIJRF'){
    const value=words[k]
    if(value!==undefined)words[k]=Math.round(value*100000)*254/1e6
  }
}
