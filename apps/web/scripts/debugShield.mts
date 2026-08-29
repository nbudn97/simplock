import { useScene } from '../src/store/sceneStore';
import { v3, quatFromBasis, quatFromAxisAngle } from '../src/engine/math';
import { panelAxes } from '../src/engine/panelGeometry';
import { isParallel } from '../src/engine/math';

const UP = v3(0, 1, 0);
const FRONT = v3(1, 0, 0);
const BACK = v3(0, 0, 1);
const SHIELD_ROT = quatFromBasis(FRONT, UP, BACK);
const SHIELD_ROT90 = quatFromAxisAngle(v3(0, 0, 1), 90);

const s = () => useScene.getState();
s().clearAll();
const a = s().addPanel(400, 400, v3(-860, 653, 215), SHIELD_ROT);
const b = s().addPanel(400, 400, v3(-430, 653, 215), SHIELD_ROT90);
const axa = panelAxes(s().panels[a]);
const axb = panelAxes(s().panels[b]);
console.log('a len', JSON.stringify(axa.len), 'wid', JSON.stringify(axa.wid), 'thk', JSON.stringify(axa.thk));
console.log('b len', JSON.stringify(axb.len), 'wid', JSON.stringify(axb.wid), 'thk', JSON.stringify(axb.thk));
console.log('b len∥a.len?', isParallel(axb.len, axa.len));
console.log('dimAlong(b, a.len=X):', (() => { const p = s().panels[b]; const dl = p.actual.length; return isParallel(axa.len, axb.len) ? 'len' : 'wid'; })());
s().resizePanel(a, 500, 400);
console.log('after: a', JSON.stringify(s().panels[a].actual), 'b', JSON.stringify(s().panels[b].actual));