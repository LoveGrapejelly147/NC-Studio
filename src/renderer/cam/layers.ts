export type Layer = { depth: number; finish: boolean; paths: ('raster' | 'profile')[] };

function toMicrons(value: number, label: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label}必须为有限数值`);
  }
  const um = Math.round(value * 1000);
  if (!Number.isSafeInteger(um) || Math.abs(value - um / 1000) > 1e-9) {
    throw new Error(`${label}必须对齐0.001毫米网格`);
  }
  return um;
}

export function millLayers(
  feature: 'contour' | 'pocket',
  depth: number,
  allowance: number,
): Layer[] {
  if (!['contour','pocket'].includes(feature)) {
    throw new Error('加工特征无效，仅支持轮廓或型腔');
  }
  const depthUm = toMicrons(depth, '加工深度');
  const allowanceUm = toMicrons(allowance, '精加工余量');
  if (depthUm < 1000 || depthUm > 8000) throw new Error('加工深度必须在1至8毫米范围内');
  if (allowanceUm < 100 || allowanceUm > 1000) throw new Error('精加工余量必须在0.1至1毫米范围内');
  if (allowanceUm >= depthUm) throw new Error('精加工余量必须严格小于加工深度');
  const roughTargetUm = depthUm - allowanceUm;
  const makeLayer = (um: number, finish: boolean): Layer => ({
    depth: um / 1000,
    finish,
    paths: feature === 'pocket' ? ['raster', 'profile'] : ['profile'],
  });
  const layers: Layer[] = [];
  for (let um = 2000; um < roughTargetUm; um += 2000) layers.push(makeLayer(um, false));
  layers.push(makeLayer(roughTargetUm, false), makeLayer(depthUm, true));
  return layers;
}
