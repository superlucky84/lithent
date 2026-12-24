import { WDom } from '@/types';
import { checkEventKey } from '@/utils/predicator';
import { updateEvent } from '@/utils/updateProps';
import {
  componentMap,
  getCurrentComponent,
  componentMapManualMode,
  runUnmountEffects,
} from '@/utils/universalRef';

export const unmount = (effectAction: () => void) => {
  const comp = getCurrentComponent();
  comp && comp.umts.push(effectAction);
};

export const runUnmountQueueFromWDom = (newWDom: WDom) => {
  const { compKey } = newWDom;

  if (compKey) {
    // A redraw queued before this removal still holds the node. Marking it
    // retired makes that stale redraw a no-op instead of drawing it back in.
    newWDom.il = true;
    runUnmountEffects(compKey);

    if (!componentMapManualMode) {
      componentMap.delete(compKey);
    }
  }
  // A portal host belongs to the caller and survives removal. Release its
  // handlers while leaving listeners on discarded ordinary DOM untouched.
  if (newWDom.tag === 'portal' && newWDom.el) {
    for (const key in newWDom.props) {
      if (checkEventKey(key)) {
        updateEvent(
          newWDom.el as HTMLElement,
          key,
          undefined,
          newWDom.props[key] as (e: Event) => void
        );
      }
    }
  }
  (newWDom.children || []).forEach(runUnmountQueueFromWDom);
};
