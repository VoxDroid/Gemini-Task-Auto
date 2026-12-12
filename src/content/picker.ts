import { getElementLabel } from '../core/matcher';
import { generateStableSelector } from '../core/selector-generator';
import type { ConfirmRule } from '../shared/types';

export interface PickerCallbacks {
  onPicked: (rule: ConfirmRule) => void;
  onCancel?: () => void;
}

export class ElementPicker {
  private active = false;
  private overlay: HTMLDivElement | null = null;
  private highlightBox: HTMLDivElement | null = null;
  private callbacks: PickerCallbacks;
  private moveHandler: ((e: MouseEvent) => void) | null = null;
  private clickHandler: ((e: MouseEvent) => void) | null = null;
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(callbacks: PickerCallbacks) {
    this.callbacks = callbacks;
  }

  isActive(): boolean {
    return this.active;
  }

  start(): void {
    if (this.active) return;
    this.active = true;

    const overlay = document.createElement('div');
    overlay.id = 'gta-picker-overlay';
    overlay.style.position = 'fixed';
    overlay.style.inset = '0';
    overlay.style.zIndex = '2147483646';
    overlay.style.pointerEvents = 'none';
    overlay.style.cursor = 'crosshair';

    const banner = document.createElement('div');
    banner.textContent = 'Picker active — click any target button to create a rule (Esc to cancel)';
    banner.style.position = 'fixed';
    banner.style.top = '12px';
    banner.style.left = '50%';
    banner.style.transform = 'translateX(-50%)';
    banner.style.padding = '7px 14px';
    banner.style.borderRadius = '8px';
    banner.style.background = '#141820';
    banner.style.border = '1px solid #d9822b';
    banner.style.color = '#ffbe76';
    banner.style.fontFamily = '"Inter", system-ui, sans-serif';
    banner.style.fontSize = '12px';
    banner.style.fontWeight = '600';

    const highlightBox = document.createElement('div');
    highlightBox.style.position = 'fixed';
    highlightBox.style.border = '2px solid #d9822b';
    highlightBox.style.background = 'rgba(217, 130, 43, 0.14)';
    highlightBox.style.borderRadius = '6px';
    highlightBox.style.pointerEvents = 'none';
    highlightBox.style.display = 'none';

    overlay.append(highlightBox, banner);
    document.body.appendChild(overlay);
    this.overlay = overlay;
    this.highlightBox = highlightBox;

    this.moveHandler = (e: MouseEvent) => {
      const target = this.resolveTarget(e.target);
      if (!target) {
        highlightBox.style.display = 'none';
        return;
      }
      const rect = target.getBoundingClientRect();
      highlightBox.style.display = 'block';
      highlightBox.style.left = `${rect.left}px`;
      highlightBox.style.top = `${rect.top}px`;
      highlightBox.style.width = `${rect.width}px`;
      highlightBox.style.height = `${rect.height}px`;
    };

    this.clickHandler = (e: MouseEvent) => {
      const target = this.resolveTarget(e.target);
      if (!target) return;
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      const selector = generateStableSelector(target);
      const label = getElementLabel(target) || 'Custom Target';
      const rule: ConfirmRule = {
        id: `rule-custom-${Date.now()}`,
        name: `Picked: ${label.slice(0, 32)}`,
        enabled: true,
        mode: 'selector',
        pattern: selector,
        requireContext: false,
        builtIn: false,
      };
      this.stop();
      this.callbacks.onPicked(rule);
    };

    this.keyHandler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        this.cancel();
      }
    };

    document.addEventListener('mousemove', this.moveHandler, true);
    document.addEventListener('click', this.clickHandler, true);
    document.addEventListener('keydown', this.keyHandler, true);
  }

  cancel(): void {
    if (!this.active) return;
    this.stop();
    this.callbacks.onCancel?.();
  }

  stop(): void {
    this.active = false;
    if (this.moveHandler) {
      document.removeEventListener('mousemove', this.moveHandler, true);
      this.moveHandler = null;
    }
    if (this.clickHandler) {
      document.removeEventListener('click', this.clickHandler, true);
      this.clickHandler = null;
    }
    if (this.keyHandler) {
      document.removeEventListener('keydown', this.keyHandler, true);
      this.keyHandler = null;
    }
    if (this.overlay && this.overlay.parentNode) {
      this.overlay.parentNode.removeChild(this.overlay);
    }
    this.overlay = null;
    this.highlightBox = null;
  }

  private resolveTarget(raw: EventTarget | null): HTMLElement | null {
    if (!(raw instanceof HTMLElement)) return null;
    if (raw.closest('#gta-hud-host') || raw.closest('#gta-picker-overlay')) {
      return null;
    }
    return raw.closest('button, [role="button"], .mdc-button, .mat-mdc-button-base, gem-button') as HTMLElement | null ?? raw;
  }
}
