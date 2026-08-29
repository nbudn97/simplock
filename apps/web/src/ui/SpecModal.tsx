import { useMemo } from 'react';
import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import { buildSpec } from '../engine/cost';
import { useT } from '../i18n';

function download(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const num = (x: number) =>
  Number.isInteger(x) ? String(x) : x.toFixed(2).replace(/\.?0+$/, '');

export function SpecModal() {
  const specOpen = useUi((s) => s.specOpen);
  const setSpecOpen = useUi((s) => s.setSpecOpen);
  const panels = useScene((s) => s.panels);
  const joints = useScene((s) => s.joints);
  const prices = useScene((s) => s.prices);
  const t = useT();

  const spec = useMemo(
    () => buildSpec(Object.values(panels), joints, prices),
    [panels, joints, prices],
  );
  if (!specOpen) return null;
  if (!spec.panels.length) return null;

  const downloadCsv = () => {
    const rows: (string | number)[][] = [
      [t('spec.panel'), t('spec.length'), t('spec.width'), t('spec.qty'), t('spec.area'), t('spec.cost')],
      ...spec.panels.map((p) => [p.id, p.length, p.width, p.qty, num(p.areaSqm), num(p.cost)]),
      [],
      [t('spec.jointsL'), spec.jointsL],
      [t('spec.jointsT'), spec.jointsT],
      [t('spec.jointsX'), spec.jointsX],
      [t('spec.cuts'), spec.cuts],
      [t('spec.total'), num(spec.total)],
    ];
    const text =
      '\uFEFF' +
      rows
        .map((r) => r.map((c) => String(c).replace(/;/g, ',')).join(';'))
        .join('\r\n');
    download(text, 'simplock-spec.csv', 'text/csv;charset=utf-8');
  };

  const downloadJson = () => {
    const data = {
      generatedAt: new Date().toISOString(),
      panels: spec.panels,
      joints: { L: spec.jointsL, T: spec.jointsT, X: spec.jointsX },
      cuts: spec.cuts,
      areaSqm: spec.areaSqm,
      costs: {
        panels: spec.panelCost,
        joints: spec.jointsCost,
        cuts: spec.cutsCost,
        total: spec.total,
      },
    };
    download(JSON.stringify(data, null, 2), 'simplock-spec.json', 'application/json');
  };

  return (
    <div className="modal-backdrop" onClick={() => setSpecOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h3>{t('spec.title')}</h3>
          <button className="btn small" onClick={() => setSpecOpen(false)}>
            {t('modal.close')}
          </button>
        </div>
        <div className="modal-actions">
          <button className="btn primary" onClick={downloadCsv}>
            {t('spec.csv')}
          </button>
          <button className="btn" onClick={downloadJson}>
            {t('spec.json')}
          </button>
        </div>
        <div className="spec-table-wrap">
          <table className="cost">
            <tbody>
              <tr className="total">
                <td>{t('spec.panel')}</td>
                <td>{t('spec.length')}</td>
                <td>{t('spec.width')}</td>
                <td>{t('spec.qty')}</td>
                <td>{t('spec.area')}</td>
                <td>{t('spec.cost')}</td>
              </tr>
              {spec.panels.map((p) => (
                <tr key={p.id}>
                  <td>{p.id}</td>
                  <td>{Math.round(p.length)}</td>
                  <td>{Math.round(p.width)}</td>
                  <td>{p.qty}</td>
                  <td>{num(p.areaSqm)}</td>
                  <td>{num(p.cost)}</td>
                </tr>
              ))}
              <tr>
                <td colSpan={4}>{t('spec.jointsL')}</td>
                <td colSpan={2}>{spec.jointsL}</td>
              </tr>
              <tr>
                <td colSpan={4}>{t('spec.jointsT')}</td>
                <td colSpan={2}>{spec.jointsT}</td>
              </tr>
              <tr>
                <td colSpan={4}>{t('spec.jointsX')}</td>
                <td colSpan={2}>{spec.jointsX}</td>
              </tr>
              <tr>
                <td colSpan={4}>{t('spec.cuts')}</td>
                <td colSpan={2}>{spec.cuts}</td>
              </tr>
              <tr className="total">
                <td colSpan={4}>{t('spec.total')}</td>
                <td colSpan={2}>{num(spec.total)} ₽</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}