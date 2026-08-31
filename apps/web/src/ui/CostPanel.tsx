import { useMemo } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { calcCost } from '../engine/cost';
import { useT } from '../i18n';

export function CostPanel() {
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const prices = useScene((s) => s.prices);
  const lang = useUi((s) => s.lang);
  const t = useT();

  const cost = useMemo(
    () => calcCost(Object.values(panels), joints, prices),
    [panels, joints, prices],
  );

  const fmt = (x: number) =>
    x.toLocaleString(lang === 'en' ? 'en-US' : 'ru-RU', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 2,
    });

  return (
    <div className="panel" data-tour="calculator">
      <h3>{t('cost.title')}</h3>
      <table className="cost">
        <tbody>
          <tr>
            <td>{t('cost.panels')}</td>
            <td>{fmt(cost.panelAreaSqm)} м² → {fmt(cost.panels)} ₽</td>
          </tr>
          <tr>
            <td>{t('cost.jointsL', { n: cost.jointsL })}</td>
            <td>{fmt(cost.jointsL * prices.jointL)} ₽</td>
          </tr>
          <tr>
            <td>{t('cost.jointsT', { n: cost.jointsT })}</td>
            <td>{fmt(cost.jointsT * prices.jointT)} ₽</td>
          </tr>
          <tr>
            <td>{t('cost.jointsX', { n: cost.jointsX })}</td>
            <td>{fmt(cost.jointsX * prices.jointX)} ₽</td>
          </tr>
          <tr>
            <td>{t('cost.cuts')}</td>
            <td>{fmt(cost.cuts)} ₽</td>
          </tr>
          <tr className="total">
            <td>{t('cost.total')}</td>
            <td>{fmt(cost.total)} ₽</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        {t('cost.hint', { panels: Object.keys(panels).length, joints: Object.keys(joints).length })}
      </p>
    </div>
  );
}
