import { useUi } from '../store/uiStore';
import type { JointType } from '../engine/types';
import { useT } from '../i18n';

const TYPES: JointType[] = ['L', 'T', 'X'];

export function DebugTweaks() {
  const tweak = useUi((s) => s.jointTweak);
  const tweaksOpen = useUi((s) => s.tweaksOpen);
  const setTweaksOpen = useUi((s) => s.setTweaksOpen);
  const setJointTweak = useUi((s) => s.setJointTweak);
  const rotateJointTweak = useUi((s) => s.rotateJointTweak);
  const resetJointTweak = useUi((s) => s.resetJointTweak);
  const t = useT();

  if (!tweaksOpen) {
    return (
      <button className="btn full" onClick={() => setTweaksOpen(true)}>
        {t('tweak.open')}
      </button>
    );
  }

  return (
    <div className="panel">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ margin: 0 }}>{t('tweak.open')}</h3>
        <button className="btn small" onClick={() => setTweaksOpen(false)}>
          {t('tweak.hide')}
        </button>
      </div>
      <p className="hint">{t('tweak.hint')}</p>
      {TYPES.map((type) => {
        const tw = tweak[type];
        const rotBtn = (axis: 'X' | 'Y' | 'Z', sign: 1 | -1, label: string, deg?: number) => (
          <button
            className="btn small"
            style={{ flex: 1, padding: '3px 4px', fontSize: 11 }}
            onClick={() => rotateJointTweak(type, axis, sign, deg)}
          >
            {label}
          </button>
        );
        const slider = (field: 'ox' | 'oy' | 'oz', label: string) => (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, margin: '2px 0' }}>
            <span style={{ width: 20, fontSize: 11, color: 'var(--muted)' }}>{label}</span>
            <input
              type="range"
              min={-100}
              max={100}
              step={1}
              value={tw[field]}
              onChange={(e) => setJointTweak(type, { [field]: +e.target.value })}
              style={{ flex: 1 }}
            />
            <span style={{ width: 38, fontSize: 11, textAlign: 'right' }}>{t('tweak.mm', { v: tw[field] })}</span>
          </div>
        );
        return (
          <div key={type} style={{ borderTop: '1px solid var(--border)', paddingTop: 8, marginTop: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 13 }}>{t('tweak.joint', { type })}</div>
            <div style={{ display: 'flex', gap: 3, margin: '4px 0' }}>
              {rotBtn('X', 1, 'X+90')}
              {rotBtn('X', -1, 'X-90')}
              {rotBtn('Y', 1, 'Y+90')}
              {rotBtn('Y', -1, 'Y-90')}
              {rotBtn('Z', 1, 'Z+90')}
              {rotBtn('Z', -1, 'Z-90')}
            </div>
            <div style={{ display: 'flex', gap: 3, margin: '4px 0' }}>
              {rotBtn('X', 1, 'X+45', 45)}
              {rotBtn('X', -1, 'X-45', 45)}
              {rotBtn('Y', 1, 'Y+45', 45)}
              {rotBtn('Y', -1, 'Y-45', 45)}
              {rotBtn('Z', 1, 'Z+45', 45)}
              {rotBtn('Z', -1, 'Z-45', 45)}
            </div>
            {slider('ox', 'X')}
            {slider('oy', 'Y')}
            {slider('oz', 'Z')}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 10, color: 'var(--muted-2)' }}>
                r=({tw.rx}°,{tw.ry}°,{tw.rz}°) o=({tw.ox},{tw.oy},{tw.oz})
              </span>
              <button className="btn small" onClick={() => resetJointTweak(type)}>
                {t('tweak.reset')}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
