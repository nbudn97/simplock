import { useScene } from '../store/sceneStore';
import { useUi } from '../store/uiStore';
import type { I18nKey } from '../i18n';

export type TourPosition = 'top' | 'right' | 'bottom' | 'left';

export interface TourStep {
  id: number;
  /** CSS-селектор целевого элемента (data-tour="..."); null — полноэкранный шаг без дырки */
  target: string | null;
  position?: TourPosition;
  titleKey: I18nKey;
  descKey: I18nKey;
  /** подготовка UI к шагу: выделить панель, переключить вкладку и т.п. */
  onShow?: () => void;
}

/** Подготовка шага «Настройте размеры»: панель должна быть выделена, вкладка — «Объект». */
function prepareDimensions() {
  const scene = useScene.getState();
  const panelId = Object.keys(scene.panels)[0];
  if (panelId) {
    scene.select({ type: 'panel', id: panelId });
  } else {
    // пустая сцена — тур сам создаёт первую панель, чтобы показать инспектор
    const id = scene.addPanel(500, 400);
    scene.select({ type: 'panel', id });
  }
  useUi.getState().setRightTab('object');
}

/** Подготовка шага «Калькуляция стоимости»: вкладка «Смета». */
function prepareCost() {
  useUi.getState().setRightTab('cost');
}

export const TOUR_STEPS: TourStep[] = [
  {
    id: 1,
    target: null,
    titleKey: 'tour.step1.title',
    descKey: 'tour.step1.desc',
  },
  {
    id: 2,
    target: "[data-tour='demo-section']",
    position: 'right',
    titleKey: 'tour.step2.title',
    descKey: 'tour.step2.desc',
  },
  {
    id: 3,
    target: "[data-tour='add-panel-button']",
    position: 'right',
    titleKey: 'tour.step3.title',
    descKey: 'tour.step3.desc',
  },
  {
    id: 4,
    target: "[data-tour='dimensions-panel']",
    position: 'left',
    titleKey: 'tour.step4.title',
    descKey: 'tour.step4.desc',
    onShow: prepareDimensions,
  },
  {
    id: 5,
    target: "[data-tour='canvas-3d']",
    position: 'top',
    titleKey: 'tour.step5.title',
    descKey: 'tour.step5.desc',
  },
  {
    id: 6,
    target: "[data-tour='view-controls']",
    position: 'top',
    titleKey: 'tour.step6.title',
    descKey: 'tour.step6.desc',
  },
  {
    id: 7,
    target: "[data-tour='library-button']",
    position: 'bottom',
    titleKey: 'tour.step7.title',
    descKey: 'tour.step7.desc',
  },
  {
    id: 8,
    target: "[data-tour='export-menu']",
    position: 'bottom',
    titleKey: 'tour.step8.title',
    descKey: 'tour.step8.desc',
  },
  {
    id: 9,
    target: "[data-tour='calculator']",
    position: 'left',
    titleKey: 'tour.step9.title',
    descKey: 'tour.step9.desc',
    onShow: prepareCost,
  },
  {
    id: 10,
    target: null,
    titleKey: 'tour.step10.title',
    descKey: 'tour.step10.desc',
  },
];