import { DoubleSide } from 'three'
import { stockOrigin, stockSize, type Vec3 } from '@core/index'
import { latheHome, TEACHING_LATHE } from '@core/training/lathe'
import { pointAlong } from '../playback'
import type { TrainingProps } from './types'

function Block({at,size,color}:{at:Vec3;size:[number,number,number];color:string}) {
  return <mesh position={at}>
    <boxGeometry args={size}/>
    <meshStandardMaterial color={color} metalness={0.42} roughness={0.49}/>
  </mesh>
}

/** Drawing frame: the spindle runs along Z, the external holder extends along +X. */
export function LatheExtras(p: TrainingProps) {
  const {machine,stockZero,setup,manualTip,manualTool,moves,index,fraction}=p
  const stock=setup.stock
  if (machine.id!==TEACHING_LATHE || stock?.shape!=='cylinder') return null
  const move=moves[index]
  const slot=manualTool || move?.state.tool || 1
  const tip=manualTip ?? (move ? pointAlong(move,fraction) : latheHome(machine,setup.workOffsets))
  const count=machine.turret?.positions ?? 8
  const reach=setup.tools?.tools.find(t=>t.number===slot)?.length ?? 100
  const z=stockOrigin(stock,stockZero)[2]
  const back=z-stockSize(stock).length - (machine.chuck?.length ?? 72)
  const front=z+158
  const mid=(back+front)/2
  const length=front-back
  const lamp=p.estop?'#ff4b3e':p.power && p.homed && p.clamped && !p.doorOpen?'#1acda4':p.power?'#f6b327':'#556776'
  return <group>
    <Block at={[55,-93,mid]} size={[285,12,length+20]} color="#244257"/>
    {[-30,75,154].map(x=><Block key={x} at={[x,-84,mid]} size={[12,6,length+12]} color="#8099ad"/>)}
    <Block at={[0,-53,back+25]} size={[90,65,53]} color="#315262"/>
    <Block at={[0,-50,front-23]} size={[60,68,39]} color="#315262"/>
    <group position={[tip[0]+reach+36,-6,tip[2]+7]}>
      <Block at={[12,-46,0]} size={[56,58,62]} color="#315262"/>
      <group rotation={[0,0,Math.PI-(slot-1)*2*Math.PI/count]}>
        <mesh rotation={[Math.PI/2,0,0]}>
          <cylinderGeometry args={[39,39,34,count]}/>
          <meshStandardMaterial color="#596d7c" metalness={0.5} roughness={0.4}/>
        </mesh>
        <mesh rotation={[Math.PI/2,0,0]} position={[0,0,17]}>
          <cylinderGeometry args={[19,21,4,48]}/><meshStandardMaterial color="#96abb9"/>
        </mesh>
        {Array.from({length:count},(_,i)=>
          <group key={i} rotation={[0,0,i*2*Math.PI/count]}>
            <Block at={[36,0,0]} size={[12,17,25]} color={i+1===slot?'#eaa733':'#273d4a'}/>
            <mesh position={[27,0,18]} rotation={[Math.PI/2,0,0]}>
              <cylinderGeometry args={[3,3,3,6]}/><meshStandardMaterial color="#152632"/>
            </mesh>
            {i+1!==slot && setup.tools?.tools.some(t=>t.number===i+1) && <Block at={[47,0,0]} size={[15,9,12]} color="#acb8c3"/>}
          </group>)}
      </group>
    </group>
    {/* Sliding teaching guard and its status lamp. The clear panel does not obscure the path. */}
    <group position={[63,88,mid+(p.doorOpen?length*0.76:0)]}>
      {[-1,1].map(side=><group key={side}>
        <Block at={[side*141,0,0]} size={[6,5,length]} color="#436274"/>
        <Block at={[0,0,side*length/2]} size={[287,6,6]} color="#436274"/>
      </group>)}
      <mesh rotation={[-Math.PI/2,0,0]}>
        <planeGeometry args={[278,length]}/>
        <meshStandardMaterial color="#72b3c4" transparent opacity={0.08} side={DoubleSide} depthWrite={false}/>
      </mesh>
      <Block at={[-87,6,-length/2+15]} size={[45,6,6]} color="#d7dde0"/>
      <mesh position={[-130,4,-length/2+8]}>
        <boxGeometry args={[14,7,10]}/><meshStandardMaterial color={lamp} emissive={lamp} emissiveIntensity={0.6}/>
      </mesh>
    </group>
  </group>
}
