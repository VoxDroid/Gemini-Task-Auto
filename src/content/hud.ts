import type { EngineSnapshot } from '../core/engine';
import type { AuditEntry, HudPosition } from '../shared/types';

export interface HudHandlers {
  onToggle: () => void;
  onResetCircuit: () => void;
  onSavePosition: (pos: HudPosition) => void;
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
  private handlers: HudHandlers;
  private dragging = false;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private pointerMoveHandler: ((e: PointerEvent) => void) | null = null;
  private pointerUpHandler: (() => void) | null = null;

  constructor(handlers: HudHandlers) {
    this.handlers = handlers;
  }

  private getAssetUrl(relPath: string): string {
    try {
      return chrome.runtime.getURL(relPath);
    } catch {
      return relPath;
    }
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
    this.applyPosition(position);

    const shadow = host.attachShadow({ mode: 'open' });
    this.shadow = shadow;

    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; font-family: "Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; }
      .gta-shell {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        gap: 7px;
        user-select: none;
      }
      .gta-pill {
        display: flex;
        align-items: center;
        gap: 8px;
        height: 36px;
        padding: 0 7px 0 11px;
        border-radius: 999px;
        background: #0d1117;
        border: 1px solid #222d3d;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.44);
        color: #f1f5f9;
        font-size: 12px;
        cursor: grab;
      }
      .gta-pill:active { cursor: grabbing; }
      .gta-lamp { width: 15px; height: 15px; object-fit: contain; pointer-events: none; }
      .gta-status {
        font-weight: 700;
        letter-spacing: 0.06em;
        font-size: 10.5px;
        text-transform: uppercase;
        color: #e2e8f0;
      }
      .gta-count {
        min-width: 22px;
        padding: 2px 7px;
        border-radius: 999px;
        background: rgba(16, 185, 129, 0.14);
        border: 1px solid rgba(16, 185, 129, 0.32);
        font-family: "JetBrains Mono", "Consolas", monospace;
        font-size: 11px;
        font-weight: 700;
        text-align: center;
        color: #34d399;
      }
      .gta-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 5px;
        height: 24px;
        padding: 0 9px;
        border-radius: 999px;
        border: 1px solid #2b374b;
        background: #161d28;
        color: #f1f5f9;
        font-family: inherit;
        font-size: 10.5px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.12s ease, border-color 0.12s ease;
      }
      .gta-btn:hover { background: #1e2736; border-color: #10b981; }
      .gta-btn img { width: 18px; height: 12px; object-fit: contain; }
      .gta-btn-warn {
        border-color: rgba(245, 158, 11, 0.45);
        background: rgba(245, 158, 11, 0.14);
        color: #fde68a;
        display: none;
      }
      .gta-toast {
        max-width: 280px;
        padding: 8px 12px;
        border-radius: 10px;
        background: #0d1117;
        border: 1px solid #222d3d;
        border-left: 3px solid #10b981;
        color: #e2e8f0;
        font-size: 11.5px;
        line-height: 1.4;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.42);
        display: none;
      }
      .gta-toast[data-kind="confirmed"] { border-left-color: #10b981; }
      .gta-toast[data-kind="blocked"] { border-left-color: #f59e0b; }
    `;

    const shell = document.createElement('div');
    shell.className = 'gta-shell';

    const toast = document.createElement('div');
    toast.className = 'gta-toast';
    toast.setAttribute('role', 'status');
    this.toastEl = toast;

    const pill = document.createElement('div');
    pill.className = 'gta-pill';
    pill.addEventListener('pointerdown', (e) => this.startDrag(e));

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
  }

  unmount(): void {
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    this.stopDragListeners();
    if (this.host && this.host.parentNode) {
      this.host.parentNode.removeChild(this.host);
    }
    this.host = null;
    this.shadow = null;
  }

  setVisible(visible: boolean): void {
    if (this.host) {
      this.host.style.display = visible ? 'block' : 'none';
    }
  }

  applyPosition(position: HudPosition | null): void {
    if (!this.host) return;
    if (position) {
      this.host.style.left = `${position.x}px`;
      this.host.style.top = `${position.y}px`;
      this.host.style.right = 'auto';
      this.host.style.bottom = 'auto';
    } else {
      this.host.style.left = 'auto';
      this.host.style.top = 'auto';
      this.host.style.right = '18px';
      this.host.style.bottom = '18px';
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
    const rect = this.host!.getBoundingClientRect();
    this.dragging = true;
    this.dragOffsetX = e.clientX - rect.left;
    this.dragOffsetY = e.clientY - rect.top;

    this.pointerMoveHandler = (moveEvent: PointerEvent) => {
      const x = Math.max(8, Math.round(moveEvent.clientX - this.dragOffsetX));
      const y = Math.max(8, Math.round(moveEvent.clientY - this.dragOffsetY));
      this.applyPosition({ x, y });
    };

    this.pointerUpHandler = () => {
      this.dragging = false;
      const finalRect = this.host!.getBoundingClientRect();
      this.handlers.onSavePosition({
        x: Math.max(8, Math.round(finalRect.left)),
        y: Math.max(8, Math.round(finalRect.top)),
      });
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
