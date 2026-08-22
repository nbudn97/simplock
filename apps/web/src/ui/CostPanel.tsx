import { useMemo } from 'react';
import { useScene } from '../store/sceneStore';
import { calcCost } from '../engine/cost';

export function CostPanel() {
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const prices = useScene((s) => s.prices);

  const cost = useMemo(
    () => calcCost(Object.values(panels), joints, prices),
    [panels, joints, prices],
  );

  const fmt = (x: number) =>
    x.toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

  return (
    <div className="panel">
      <h3>Стоимость</h3>
      <table className="cost">
        <tbody>
          <tr>
            <td>Панели (площадь)</td>
            <td>{fmt(cost.panelAreaSqm)} м² → {fmt(cost.panels)} ₽</td>
          </tr>
          <tr>
            <td>Крепежи L × {cost.jointsL}</td>
            <td>{fmt(cost.jointsL * prices.jointL)} ₽</td>
          </tr>
          <tr>
            <td>Крепежи T × {cost.jointsT}</td>
            <td>{fmt(cost.jointsT * prices.jointT)} ₽</td>
          </tr>
          <tr>
            <td>Крепежи X × {cost.jointsX}</td>
            <td>{fmt(cost.jointsX * prices.jointX)} ₽</td>
          </tr>
          <tr>
            <td>Резы</td>
            <td>{fmt(cost.cuts)} ₽</td>
          </tr>
          <tr className="total">
            <td>Итого</td>
            <td>{fmt(cost.total)} ₽</td>
          </tr>
        </tbody>
      </table>
      <p className="hint">
        Панелей: {Object.keys(panels).length}, крепежей: {Object.keys(joints).length}
      </p>
    </div>
  );
}
