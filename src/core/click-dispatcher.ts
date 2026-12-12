import { isElementInteractive, isElementVisible } from './dom-scanner';

export type SafeClickResult = { ok: true } | { ok: false; error: string };

export function dispatchSafeClick(el: HTMLElement): SafeClickResult {
  if (!el.isConnected || !isElementVisible(el) || !isElementInteractive(el)) {
    return { ok: false, error: 'Target element is no longer visible or interactive.' };
  }

  try {
    const eventInit: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
    };

    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...eventInit, pointerId: 1 }));
    }
    el.dispatchEvent(new MouseEvent('mousedown', eventInit));

    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerup', { ...eventInit, pointerId: 1 }));
    }
    el.dispatchEvent(new MouseEvent('mouseup', eventInit));

    el.click();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to dispatch click.',
    };
  }
}
