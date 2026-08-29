import { useScene } from '../src/store/sceneStore';
import { v3 } from '../src/engine/math';

(globalThis as { __dbg2?: boolean }).__dbg2 = true;
const s = () => useScene.getState();
s().clearAll();
const a = s().addPanel(500, 400);
const b = s().addPanel(500, 400);
const pa = s().panels[a];
console.log('a pos', JSON.stringify(pa.position), 'b pos', JSON.stringify(s().panels[b].position));
s().movePanel(b, v3(pa.position.x, pa.position.y + 320, pa.position.z));
const st = s();
console.log('a pos', JSON.stringify(st.panels[a].position), 'b pos', JSON.stringify(st.panels[b].position));
s().markHistoryPoint();
s().resizePanelFrom(a, 700, 400, { sx: -1, sy: 1 });
const after = s();
console.log('a pos', JSON.stringify(after.panels[a].position), 'len', after.panels[a].actual.length);
console.log('b pos', JSON.stringify(after.panels[b].position), 'len', after.panels[b].actual.length);