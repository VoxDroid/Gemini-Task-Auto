import type { EngineSnapshot } from '../core/engine';
import { getExtensionApi } from '../shared/browser-api';
import type { AuditEntry, HudPosition } from '../shared/types';

export const HUD_SAFE_MARGIN = 18;
const HUD_SNAP_TRANSITION =
  'left 0.24s cubic-bezier(0.22, 1, 0.36, 1), top 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
const DEFAULT_HUD_WIDTH = 220;
const DEFAULT_HUD_HEIGHT = 36;

export interface ClampedHudResult {
  x: number;
  y: number;
  snappedHome: boolean;
  clamped: boolean;
}

export function clampHudPosition(
  pos: HudPosition,
  viewport: { width: number; height: number },
  size: { width: number; height: number },
): ClampedHudResult {
  const safeWidth = Math.max(size.width, 1);
  const safeHeight = Math.max(size.height, 1);
  const maxX = Math.max(HUD_SAFE_MARGIN, Math.round(viewport.width - safeWidth - HUD_SAFE_MARGIN));
  const maxY = Math.max(HUD_SAFE_MARGIN, Math.round(viewport.height - safeHeight - HUD_SAFE_MARGIN));

  const farOutOfBounds =
    pos.x < -safeWidth * 0.35 ||
    pos.y < -safeHeight * 0.35 ||
    pos.x > viewport.width - safeWidth * 0.65 ||
    pos.y > viewport.height - safeHeight * 0.65;

  if (farOutOfBounds) {
    return { x: maxX, y: maxY, snappedHome: true, clamped: true };
  }

  const x = Math.min(maxX, Math.max(HUD_SAFE_MARGIN, Math.round(pos.x)));
  const y = Math.min(maxY, Math.max(HUD_SAFE_MARGIN, Math.round(pos.y)));
  return {
    x,
    y,
    snappedHome: false,
    clamped: x !== Math.round(pos.x) || y !== Math.round(pos.y),
  };
}

export interface HudHandlers {
  onToggle: () => void;
  onResetCircuit: () => void;
  onSavePosition: (pos: HudPosition | null) => void;
}

export class TaskAutoHud {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private lampImg: HTMLImageElement | null = null;
  private statusLabel: HTMLSpanElement | null = null;
  private countBadge: HTMLSpanElement | null = null;
  private toggleBtn: HTMLButtonElement | null = null;
  private resetBtn: HTMLButtonElement | null = null;
  private toastEl: HTMLDivElement | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private snapTimer: ReturnType<typeof setTimeout> | null = null;
  private currentPosition: HudPosition | null = null;
  private handlers: HudHandlers;
  private dragging = false;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private pointerMoveHandler: ((e: PointerEvent) => void) | null = null;
  private pointerUpHandler: (() => void) | null = null;
  private resizeHandler: (() => void) | null = null;

  constructor(handlers: HudHandlers) {
    this.handlers = handlers;
  }

  private getAssetUrl(relPath: string): string {
    try {
      return getExtensionApi().runtime.getURL(relPath);
    } catch {
      return relPath;
    }
  }

  private getHostMetrics(): { width: number; height: number } {
    const rect = this.host!.getBoundingClientRect();
    return {
      width: rect.width > 0 ? rect.width : DEFAULT_HUD_WIDTH,
      height: rect.height > 0 ? rect.height : DEFAULT_HUD_HEIGHT,
    };
  }

  private getViewportMetrics(): { width: number; height: number } {
    return {
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }

  private clearSnapTimer(): void {
    if (this.snapTimer !== null) {
      clearTimeout(this.snapTimer);
      this.snapTimer = null;
    }
  }

  private setDefaultHomeDock(): void {
    const host = this.host!;
    host.style.transition = 'none';
    host.style.left = 'auto';
    host.style.top = 'auto';
    host.style.right = `${HUD_SAFE_MARGIN}px`;
    host.style.bottom = `${HUD_SAFE_MARGIN}px`;
  }

  private animateToCoordinates(x: number, y: number, finishAtDefaultDock: boolean): void {
    const host = this.host!;
    this.clearSnapTimer();
    host.style.right = 'auto';
    host.style.bottom = 'auto';
    host.style.transition = HUD_SNAP_TRANSITION;
    host.style.left = `${x}px`;
    host.style.top = `${y}px`;
    this.snapTimer = setTimeout(() => {
      this.snapTimer = null;
      if (finishAtDefaultDock) {
        this.setDefaultHomeDock();
      } else {
        this.host!.style.transition = 'none';
      }
    }, 260);
  }

  mount(visible: boolean, position: HudPosition | null): void {
    if (this.host) {
      this.setVisible(visible);
      this.applyPosition(position);
      return;
    }

    const host = document.createElement('div');
    host.id = 'gta-hud-host';
    host.style.position = 'fixed';
    host.style.zIndex = '2147483645';
    host.style.display = visible ? 'block' : 'none';
    this.host = host;

    const shadow = host.attachShadow({ mode: 'open' });
    this.shadow = shadow;

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; font-family: "JetBrains Mono", "Cascadia Mono", "Consolas", monospace; }
      .gta-shell {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 6px;
        user-select: none;
      }
      .gta-pill {
        display: flex;
        align-items: center;
        gap: 9px;
        height: 34px;
        padding: 0 7px 0 10px;
        border-radius: 2px;
        background: #141413;
        border: 1.5px solid #353330;
        border-left: 4px solid #e04826;
        box-shadow: 4px 4px 0 rgba(0, 0, 0, 0.55);
        color: #f3f1ea;
        font-size: 11px;
        cursor: grab;
      }
      .gta-pill:active { cursor: grabbing; }
      .gta-lamp { width: 13px; height: 13px; object-fit: contain; pointer-events: none; }
      .gta-status {
        font-weight: 700;
        letter-spacing: 0.09em;
        font-size: 10.5px;
        text-transform: uppercase;
        color: #f3f1ea;
      }
      .gta-count {
        min-width: 22px;
        padding: 2px 6px;
        border-radius: 2px;
        background: #e04826;
        font-size: 10.5px;
        font-weight: 700;
        text-align: center;
        color: #faf9f5;
      }
      .gta-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 22px;
        padding: 0 8px;
        border-radius: 2px;
        border: 1px solid #f3f1ea;
        background: #232220;
        color: #f3f1ea;
        font-family: inherit;
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        cursor: pointer;
      }
      .gta-btn:hover { background: #e04826; border-color: #e04826; color: #faf9f5; }
      .gta-btn img { width: 17px; height: 11px; object-fit: contain; }
      .gta-btn-warn {
        border-color: #e04826;
        background: #e04826;
        color: #faf9f5;
        display: none;
      }
      .gta-toast {
        max-width: 290px;
        padding: 7px 11px;
        border-radius: 2px;
        background: #f3f1ea;
        border: 1.5px solid #141413;
        border-left: 4px solid #1f7a4c;
        color: #141413;
        font-size: 11px;
        font-weight: 600;
        line-height: 1.35;
        box-shadow: 3px 3px 0 rgba(0, 0, 0, 0.55);
        display: none;
      }
      .gta-toast[data-kind="confirmed"] { border-left-color: #1f7a4c; }
      .gta-toast[data-kind="blocked"] { border-left-color: #e04826; }
    `;

    const shell = document.createElement('div');
    shell.className = 'gta-shell';

    const toast = document.createElement('div');
    toast.className = 'gta-toast';
    toast.setAttribute('role', 'status');
    this.toastEl = toast;

    const pill = document.createElement('div');
    pill.className = 'gta-pill';
    pill.title = 'Drag to reposition (double-click to reset to default safe dock)';
    pill.addEventListener('pointerdown', (e) => this.startDrag(e));
    pill.addEventListener('dblclick', (e) => {
      const target = e.target as Element | null;
      if (target?.closest('button')) return;
      this.resetPosition();
    });

    const lamp = document.createElement('img');
    lamp.className = 'gta-lamp';
    lamp.alt = 'Status lamp';
    lamp.src = this.getAssetUrl('assets/icons/lamp-armed.png');
    this.lampImg = lamp;

    const label = document.createElement('span');
    label.className = 'gta-status';
    label.textContent = 'AUTO ON';
    this.statusLabel = label;

    const count = document.createElement('span');
    count.className = 'gta-count';
    count.textContent = '0';
    this.countBadge = count;

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'gta-btn';
    toggleBtn.title = 'Toggle Auto Confirm';
    toggleBtn.innerHTML = `<img src="${this.getAssetUrl('assets/icons/icon-power-on.png')}" alt=""><span>Toggle</span>`;
    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onToggle();
    });
    this.toggleBtn = toggleBtn;

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'gta-btn gta-btn-warn';
    resetBtn.textContent = 'Reset Trip';
    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onResetCircuit();
    });
    this.resetBtn = resetBtn;

    pill.append(lamp, label, count, toggleBtn, resetBtn);
    shell.append(toast, pill);
    shadow.append(style, shell);

    document.body.appendChild(host);
    this.applyPosition(position);

    this.resizeHandler = () => {
      if (!this.dragging && this.currentPosition) {
        this.applyPosition(this.currentPosition, true);
      }
    };
    window.addEventListener('resize', this.resizeHandler);
  }

  unmount(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.clearSnapTimer();
    this.stopDragListeners();
    if (this.resizeHandler) {
      window.removeEventListener('resize', this.resizeHandler);
      this.resizeHandler = null;
    }
    if (this.host && this.host.parentNode) {
      this.host.parentNode.removeChild(this.host);
    }
    this.host = null;
    this.shadow = null;
    this.currentPosition = null;
  }

  setVisible(visible: boolean): void {
    if (this.host) {
      this.host.style.display = visible ? 'block' : 'none';
    }
  }

  resetPosition(): void {
    this.applyPosition(null, true);
    this.handlers.onSavePosition(null);
  }

  applyPosition(position: HudPosition | null, animate = false): void {
    if (!this.host) return;
    if (position) {
      const clamped = clampHudPosition(position, this.getViewportMetrics(), this.getHostMetrics());
      if (clamped.snappedHome) {
        this.currentPosition = null;
        if (animate) {
          this.animateToCoordinates(clamped.x, clamped.y, true);
        } else {
          this.clearSnapTimer();
          this.setDefaultHomeDock();
        }
        return;
      }

      this.currentPosition = { x: clamped.x, y: clamped.y };
      if (animate) {
        this.animateToCoordinates(clamped.x, clamped.y, false);
      } else {
        this.clearSnapTimer();
        this.host.style.transition = 'none';
        this.host.style.left = `${clamped.x}px`;
        this.host.style.top = `${clamped.y}px`;
        this.host.style.right = 'auto';
        this.host.style.bottom = 'auto';
      }
      return;
    }

    const wasCustomPositioned = this.currentPosition !== null;
    this.currentPosition = null;
    if (animate && wasCustomPositioned) {
      const { width, height } = this.getHostMetrics();
      const viewport = this.getViewportMetrics();
      const homeX = Math.max(HUD_SAFE_MARGIN, Math.round(viewport.width - width - HUD_SAFE_MARGIN));
      const homeY = Math.max(HUD_SAFE_MARGIN, Math.round(viewport.height - height - HUD_SAFE_MARGIN));
      this.animateToCoordinates(homeX, homeY, true);
    } else {
      this.clearSnapTimer();
      this.setDefaultHomeDock();
    }
  }

  updateStatus(snapshot: EngineSnapshot): void {
    if (!this.lampImg || !this.statusLabel || !this.countBadge || !this.toggleBtn || !this.resetBtn) {
      return;
    }

    this.countBadge.textContent = String(snapshot.sessionConfirmed);
    this.resetBtn.style.display = snapshot.circuitTripped ? 'inline-flex' : 'none';

    const toggleIcon = this.toggleBtn.querySelector('img')!;
    toggleIcon.src = this.getAssetUrl(
      snapshot.enabled ? 'assets/icons/icon-power-on.png' : 'assets/icons/icon-power-off.png',
    );

    if (snapshot.circuitTripped) {
      this.lampImg.src = this.getAssetUrl('assets/icons/lamp-blocked.png');
      this.statusLabel.textContent = 'TRIPPED';
      return;
    }
    if (!snapshot.enabled) {
      this.lampImg.src = this.getAssetUrl('assets/icons/lamp-idle.png');
      this.statusLabel.textContent = 'AUTO OFF';
      return;
    }
    if (snapshot.snoozed) {
      this.lampImg.src = this.getAssetUrl('assets/icons/lamp-blocked.png');
      this.statusLabel.textContent = 'SNOOZED';
      return;
    }
    if (!snapshot.inScope) {
      this.lampImg.src = this.getAssetUrl('assets/icons/lamp-idle.png');
      this.statusLabel.textContent = 'OUT OF SCOPE';
      return;
    }
    if (snapshot.dryRun) {
      this.lampImg.src = this.getAssetUrl('assets/icons/lamp-blocked.png');
      this.statusLabel.textContent = 'DRY RUN';
      return;
    }

    this.lampImg.src = this.getAssetUrl('assets/icons/lamp-armed.png');
    this.statusLabel.textContent = 'AUTO ON';
  }

  showAuditToast(entry: AuditEntry): void {
    if (!this.toastEl) return;
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
    const kind = entry.outcome === 'confirmed' || entry.outcome === 'dry_run' ? 'confirmed' : 'blocked';
    this.toastEl.setAttribute('data-kind', kind);
    this.toastEl.textContent = `${entry.buttonText}: ${entry.reason}`;
    this.toastEl.style.display = 'block';
    this.toastTimer = setTimeout(() => {
      this.toastEl!.style.display = 'none';
      this.toastTimer = null;
    }, 3200);
  }

  private startDrag(e: PointerEvent): void {
    const target = e.target as Element | null;
    if (target?.closest('button')) return;
    const host = this.host!;
    const rect = host.getBoundingClientRect();
    this.clearSnapTimer();
    this.dragging = true;
    this.dragOffsetX = e.clientX - rect.left;
    this.dragOffsetY = e.clientY - rect.top;

    let rawX = Math.round(rect.left);
    let rawY = Math.round(rect.top);

    host.style.transition = 'none';
    host.style.left = `${rawX}px`;
    host.style.top = `${rawY}px`;
    host.style.right = 'auto';
    host.style.bottom = 'auto';

    this.pointerMoveHandler = (moveEvent: PointerEvent) => {
      rawX = Math.round(moveEvent.clientX - this.dragOffsetX);
      rawY = Math.round(moveEvent.clientY - this.dragOffsetY);
      host.style.left = `${rawX}px`;
      host.style.top = `${rawY}px`;
    };

    this.pointerUpHandler = () => {
      this.dragging = false;
      const clamped = clampHudPosition(
        { x: rawX, y: rawY },
        this.getViewportMetrics(),
        this.getHostMetrics(),
      );
      if (clamped.snappedHome) {
        this.currentPosition = null;
        this.animateToCoordinates(clamped.x, clamped.y, true);
        this.handlers.onSavePosition(null);
      } else {
        this.currentPosition = { x: clamped.x, y: clamped.y };
        if (clamped.clamped) {
          this.animateToCoordinates(clamped.x, clamped.y, false);
        }
        this.handlers.onSavePosition({ x: clamped.x, y: clamped.y });
      }
      this.stopDragListeners();
    };

    window.addEventListener('pointermove', this.pointerMoveHandler);
    window.addEventListener('pointerup', this.pointerUpHandler);
  }

  private stopDragListeners(): void {
    if (this.pointerMoveHandler) {
      window.removeEventListener('pointermove', this.pointerMoveHandler);
      this.pointerMoveHandler = null;
    }
    if (this.pointerUpHandler) {
      window.removeEventListener('pointerup', this.pointerUpHandler);
      this.pointerUpHandler = null;
    }
  }
}
