import { isElementInteractive, isElementVisible } from './dom-scanner';

export type SafeClickResult = { ok: true } | { ok: false; error: string };

export function dispatchSafeClick(el: HTMLElement): SafeClickResult {
  if (!el.isConnected || !isElementVisible(el) || !isElementInteractive(el)) {
    return { ok: false, error: 'Target element is no longer visible or interactive.' };
  }

  try {
    try {
      el.focus({ preventScroll: true });
    } catch {
      // Non-focusable custom element — continue dispatching pointer/click
    }

    const rect = el.getBoundingClientRect();
    const clientX = Math.round(rect.left + rect.width / 2);
    const clientY = Math.round(rect.top + rect.height / 2);

    const eventInit: MouseEventInit = {
      bubbles: true,
      cancelable: true,
      composed: true,
      clientX,
      clientY,
      button: 0,
      buttons: 1,
    };

    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...eventInit, pointerId: 1 }));
    }
    el.dispatchEvent(new MouseEvent('mousedown', eventInit));

    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerup', { ...eventInit, pointerId: 1, buttons: 0 }));
    }
    el.dispatchEvent(new MouseEvent('mouseup', { ...eventInit, buttons: 0 }));

    el.click();
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Failed to dispatch click.',
    };
  }
}
