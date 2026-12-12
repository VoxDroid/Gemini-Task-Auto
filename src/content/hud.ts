import type { EngineSnapshot } from '../core/engine';
import type { AuditEntry, HudPosition } from '../shared/types';

export interface HudHandlers {
  onToggle: () => void;
  onStartPicker: () => void;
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
  private pickerBtn: HTMLButtonElement | null = null;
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
      :host { all: initial; font-family: "Inter", "Segoe UI", system-ui, sans-serif; }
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
        gap: 8px;
        padding: 6px 10px;
        border-radius: 12px;
        background: linear-gradient(180deg, #1a1e26 0%, #11141a 100%);
        border: 1px solid #2e3542;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.08);
        color: #eceff4;
        font-size: 12px;
        cursor: grab;
      }
      .gta-pill:active { cursor: grabbing; }
      .gta-lamp { width: 18px; height: 18px; object-fit: contain; pointer-events: none; }
      .gta-status {
        font-weight: 600;
        letter-spacing: 0.04em;
        font-size: 11px;
        text-transform: uppercase;
        color: #d8dee9;
      }
      .gta-count {
        min-width: 20px;
        padding: 2px 6px;
        border-radius: 999px;
        background: #0d1015;
        border: 1px solid #2a303c;
        font-family: "JetBrains Mono", "Consolas", monospace;
        font-size: 11px;
        text-align: center;
        color: #c89b54;
      }
      .gta-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        height: 26px;
        padding: 0 8px;
        border-radius: 7px;
        border: 1px solid #353d4b;
        background: #232833;
        color: #eceff4;
        font-size: 11px;
        font-weight: 600;
        cursor: pointer;
        transition: background 0.12s ease, border-color 0.12s ease;
      }
      .gta-btn:hover { background: #2d3442; border-color: #c89b54; }
      .gta-btn img { width: 15px; height: 15px; object-fit: contain; }
      .gta-btn-warn { border-color: #d9822b; color: #ffbe76; display: none; }
      .gta-toast {
        max-width: 260px;
        padding: 7px 11px;
        border-radius: 9px;
        background: #141820;
        border: 1px solid #2e3542;
        color: #e5e9f0;
        font-size: 11px;
        box-shadow: 0 8px 20px rgba(0, 0, 0, 0.4);
        display: none;
      }
      .gta-toast[data-kind="confirmed"] { border-color: #2fb36d; }
      .gta-toast[data-kind="blocked"] { border-color: #d9822b; }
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

    const pickerBtn = document.createElement('button');
    pickerBtn.type = 'button';
    pickerBtn.className = 'gta-btn';
    pickerBtn.title = 'Pick custom button rule';
    pickerBtn.innerHTML = `<img src="${this.getAssetUrl('assets/icons/icon-picker.png')}" alt=""><span>Pick</span>`;
    pickerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onStartPicker();
    });
    this.pickerBtn = pickerBtn;

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'gta-btn gta-btn-warn';
    resetBtn.textContent = 'Reset Trip';
    resetBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.handlers.onResetCircuit();
    });
    this.resetBtn = resetBtn;

    pill.append(lamp, label, count, toggleBtn, pickerBtn, resetBtn);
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
