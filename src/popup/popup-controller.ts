import { getExtensionApi } from '../shared/browser-api';
import { sendRuntimeMessage } from '../shared/messaging';
import { extractThreadId, isSnoozed } from '../shared/scope';
import type {
  AuditEntry,
  ExtensionConfig,
  MessageResponse,
  RuntimeMessage,
  TabRuntimeStatus,
} from '../shared/types';

export interface PopupRuntimeDeps {
  doc: Document;
  sendMessage: <T = unknown>(msg: RuntimeMessage) => Promise<MessageResponse<T>>;
  queryActiveTab: () => Promise<chrome.tabs.Tab | null>;
  openOptionsPage: () => void;
}

export class PopupController {
  private deps: PopupRuntimeDeps;
  private config: ExtensionConfig | null = null;
  private activeTab: chrome.tabs.Tab | null = null;
  private tabStatus: TabRuntimeStatus | null = null;

  constructor(deps: PopupRuntimeDeps) {
    this.deps = deps;
  }

  private el<T extends HTMLElement>(id: string): T {
    return this.deps.doc.getElementById(id) as T;
  }

  async init(): Promise<void> {
    this.bindEvents();
    await this.refresh();
  }

  async refresh(): Promise<void> {
    this.activeTab = await this.deps.queryActiveTab();
    const [cfgRes, logRes, tabStatusRes] = await Promise.all([
      this.deps.sendMessage<ExtensionConfig>({ type: 'GET_CONFIG' }),
      this.deps.sendMessage<AuditEntry[]>({ type: 'GET_AUDIT_LOG' }),
      this.activeTab?.id !== undefined
        ? this.deps.sendMessage<TabRuntimeStatus | null>({
            type: 'GET_TAB_STATUS',
            tabId: this.activeTab.id,
          })
        : Promise.resolve({ ok: true as const, data: null }),
    ]);

    if (cfgRes.ok) {
      this.config = cfgRes.data;
    }
    this.tabStatus = tabStatusRes.ok ? tabStatusRes.data : null;

    if (this.config) {
      this.renderConfig(this.config, this.tabStatus);
    }
    if (logRes.ok) {
      this.renderRecentFeed(logRes.data);
    }
  }

  private bindEvents(): void {
    this.el('master-toggle').addEventListener('click', () => {
      void this.handleToggleEnabled();
    });
    this.el('reset-circuit-btn').addEventListener('click', () => {
      void this.handleResetCircuit();
    });
    this.el('scope-all-btn').addEventListener('click', () => {
      void this.updatePatch({ scopeMode: 'all' });
    });
    this.el('pin-thread-btn').addEventListener('click', () => {
      void this.handlePinActiveThread();
    });
    this.el<HTMLInputElement>('safety-toggle').addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      void this.updatePatch({ safetyGuardEnabled: checked });
    });
    this.el<HTMLInputElement>('dryrun-toggle').addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      void this.updatePatch({ dryRun: checked });
    });
    this.el<HTMLInputElement>('hud-toggle').addEventListener('change', (e) => {
      const checked = (e.target as HTMLInputElement).checked;
      void this.updatePatch({ showHud: checked });
    });
    this.el('reset-hud-btn').addEventListener('click', () => {
      void this.updatePatch({ hudPosition: null });
    });
    this.el('snooze-5m').addEventListener('click', () => {
      void this.handleSnooze(5 * 60 * 1000);
    });
    this.el('snooze-15m').addEventListener('click', () => {
      void this.handleSnooze(15 * 60 * 1000);
    });
    this.el('snooze-clear').addEventListener('click', () => {
      void this.handleSnooze(null);
    });
    this.el('scan-btn').addEventListener('click', () => {
      void this.handleTriggerScan();
    });
    this.el('options-btn').addEventListener('click', () => {
      this.deps.openOptionsPage();
    });
  }

  private async handleToggleEnabled(): Promise<void> {
    const res = await this.deps.sendMessage<ExtensionConfig>({ type: 'TOGGLE_ENABLED' });
    if (res.ok) {
      this.config = res.data;
      this.renderConfig(res.data, this.tabStatus);
    }
  }

  private async updatePatch(patch: Partial<ExtensionConfig>): Promise<void> {
    const res = await this.deps.sendMessage<ExtensionConfig>({ type: 'SET_CONFIG', patch });
    if (res.ok) {
      this.config = res.data;
      this.renderConfig(res.data, this.tabStatus);
    }
  }

  private async handlePinActiveThread(): Promise<void> {
    if (!this.config) return;
    const threadId = this.getActiveThreadId();
    if (!threadId) return;
    const exists = this.config.pinnedThreads.includes(threadId);
    const nextPinned = exists
      ? this.config.pinnedThreads
      : [...this.config.pinnedThreads, threadId];
    await this.updatePatch({ scopeMode: 'pinned', pinnedThreads: nextPinned });
  }

  private async handleSnooze(durationMs: number | null): Promise<void> {
    const res = await this.deps.sendMessage<ExtensionConfig>({
      type: 'SET_SNOOZE',
      durationMs,
    });
    if (res.ok) {
      this.config = res.data;
      this.renderConfig(res.data, this.tabStatus);
    }
  }

  private async handleResetCircuit(): Promise<void> {
    if (this.activeTab?.id === undefined) return;
    const res = await this.deps.sendMessage<TabRuntimeStatus>({
      type: 'RESET_CIRCUIT',
      tabId: this.activeTab.id,
    });
    if (res.ok) {
      if (this.tabStatus) {
        this.tabStatus = { ...this.tabStatus, circuitTripped: false };
      }
      if (this.config) {
        this.renderConfig(this.config, this.tabStatus);
      }
    }
  }

  private async handleTriggerScan(): Promise<void> {
    if (this.activeTab?.id === undefined) return;
    const res = await this.deps.sendMessage({
      type: 'TRIGGER_SCAN',
      tabId: this.activeTab.id,
    });
    if (res.ok) {
      await this.refresh();
    }
  }

  private getActiveThreadId(): string | null {
    if (this.tabStatus?.threadId) return this.tabStatus.threadId;
    if (this.activeTab?.url) return extractThreadId(this.activeTab.url);
    return null;
  }

  private renderConfig(config: ExtensionConfig, status: TabRuntimeStatus | null): void {
    const snoozed = isSnoozed(config);
    const tripped = Boolean(status?.circuitTripped);

    const lamp = this.el<HTMLImageElement>('status-lamp');
    const statusText = this.el('status-text');
    const masterBtn = this.el('master-toggle');
    const powerIcon = this.el<HTMLImageElement>('power-icon');
    const masterLabel = this.el('master-label');
    const masterPill = this.el('master-pill');

    masterBtn.setAttribute('aria-pressed', String(config.enabled));
    powerIcon.src = config.enabled
      ? 'assets/icons/icon-power-on.png'
      : 'assets/icons/icon-power-off.png';
    masterLabel.textContent = config.enabled ? 'Auto-Confirm ON' : 'Auto-Confirm OFF';
    masterPill.textContent = config.enabled ? 'ACTIVE' : 'PAUSED';

    if (tripped) {
      this.deps.doc.body.dataset.state = 'tripped';
      lamp.src = 'assets/icons/lamp-blocked.png';
      statusText.textContent = 'TRIPPED';
    } else if (!config.enabled) {
      this.deps.doc.body.dataset.state = 'off';
      lamp.src = 'assets/icons/lamp-idle.png';
      statusText.textContent = 'OFF';
    } else if (snoozed) {
      this.deps.doc.body.dataset.state = 'snoozed';
      lamp.src = 'assets/icons/lamp-blocked.png';
      statusText.textContent = 'SNOOZED';
    } else if (config.dryRun) {
      this.deps.doc.body.dataset.state = 'dry';
      lamp.src = 'assets/icons/lamp-blocked.png';
      statusText.textContent = 'DRY RUN';
    } else {
      this.deps.doc.body.dataset.state = 'armed';
      lamp.src = 'assets/icons/lamp-armed.png';
      statusText.textContent = 'ARMED';
    }

    this.el('circuit-banner').classList.toggle('hidden', !tripped);
    this.el('confirmed-count').textContent = String(status?.sessionConfirmed ?? 0);
    this.el('blocked-count').textContent = String(status?.sessionBlocked ?? 0);

    const activeThread = this.getActiveThreadId();
    this.el('thread-id').textContent = activeThread ?? 'No thread';

    this.el('scope-all-btn').classList.toggle('active', config.scopeMode === 'all');
    const pinThreadBtn = this.el<HTMLButtonElement>('pin-thread-btn');
    pinThreadBtn.classList.toggle('active', config.scopeMode === 'pinned');
    pinThreadBtn.disabled = !activeThread;
    pinThreadBtn.textContent =
      activeThread && config.pinnedThreads.includes(activeThread) ? 'Pinned' : 'Pin Thread';

    this.el<HTMLInputElement>('safety-toggle').checked = config.safetyGuardEnabled;
    this.el<HTMLInputElement>('dryrun-toggle').checked = config.dryRun;
    this.el<HTMLInputElement>('hud-toggle').checked = config.showHud;

    this.el('snooze-clear').classList.toggle('hidden', !snoozed);
    this.el('snooze-label').textContent = snoozed ? 'Snooze active' : 'Snooze';
  }

  private renderRecentFeed(entries: AuditEntry[]): void {
    const doc = this.deps.doc;
    const list = this.el('recent-list');
    this.el('feed-count').textContent = String(entries.length);

    list.textContent = '';
    if (entries.length === 0) {
      const empty = doc.createElement('li');
      empty.className = 'empty-row';
      empty.textContent = 'No confirmation events recorded yet.';
      list.appendChild(empty);
      return;
    }

    for (const entry of entries.slice(0, 4)) {
      const li = doc.createElement('li');
      const label = doc.createElement('span');
      label.textContent = entry.buttonText || entry.ruleName;
      const tag = doc.createElement('span');
      tag.className = `tag ${entry.outcome}`;
      tag.textContent = entry.outcome.replace('_', ' ');
      li.append(label, tag);
      list.appendChild(li);
    }
  }
}

export function createBrowserPopupDeps(): PopupRuntimeDeps {
  return {
    doc: document,
    sendMessage: (msg) => sendRuntimeMessage(msg),
    queryActiveTab: async () => {
      const api = getExtensionApi();
      const tabs = await api.tabs.query({ active: true, currentWindow: true });
      return tabs[0] ?? null;
    },
    openOptionsPage: () => {
      void getExtensionApi().runtime.openOptionsPage();
    },
  };
}
