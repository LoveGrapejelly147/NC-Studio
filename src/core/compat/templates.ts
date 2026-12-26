// Capacity-only planning records. No travel, tool-change point or axis direction is inferred.
export const templates=[
  {id:'CK6140-class-4',purpose:'lathe',capacity:4,needs:'轴行程、刀架方向、装夹、回参和安全换刀位置'},
  {id:'VMC850-class-24',purpose:'machining-center',capacity:24,needs:'轴行程、刀库映射、装夹、回参和安全换刀位置'}
] as const
export function checkStation(template:typeof templates[number],station:number){
 return !Number.isInteger(station)||station<=0||station>template.capacity
  ?'刀位超出模板容量，禁止换刀':'待核实 · '+template.needs
}
