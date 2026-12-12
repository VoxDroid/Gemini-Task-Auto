import { isSafeRegexPattern } from '../shared/defaults';
import { sendRuntimeMessage } from '../shared/messaging';
import { normalizeThreadInput } from '../shared/scope';
import type {
  AuditEntry,
  ConfirmRule,
  ExtensionConfig,
  MatchMode,
  MessageResponse,
  RuntimeMessage,
} from '../shared/types';

export interface OptionsRuntimeDeps {
  doc: Document;
  sendMessage: <T = unknown>(msg: RuntimeMessage) => Promise<MessageResponse<T>>;
}

export class OptionsController {
  private deps: OptionsRuntimeDeps;
  private config: ExtensionConfig | null = null;
  private auditEntries: AuditEntry[] = [];

  constructor(deps: OptionsRuntimeDeps) {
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
    const [cfgRes, logRes] = await Promise.all([
      this.deps.sendMessage<ExtensionConfig>({ type: 'GET_CONFIG' }),
      this.deps.sendMessage<AuditEntry[]>({ type: 'GET_AUDIT_LOG' }),
    ]);

    if (cfgRes.ok) {
      this.config = cfgRes.data;
      this.renderConfig(cfgRes.data);
    }
    if (logRes.ok) {
      this.auditEntries = logRes.data;
      this.renderAuditTable();
      this.updateSidebarStats();
    }
  }

  private updateSidebarStats(): void {
    if (this.config) {
      const enabledCount = this.config.rules.filter((r) => r.enabled).length;
      this.el('stat-rules-count').textContent = `${enabledCount}/${this.config.rules.length}`;
      this.el('stat-pins-count').textContent = String(this.config.pinnedThreads.length);
    }
    this.el('stat-events-count').textContent = String(this.auditEntries.length);
  }

  private bindEvents(): void {
    this.el('add-rule-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleAddRule();
    });

    this.deps.doc.querySelectorAll('input[name="scopeMode"]').forEach((radio) => {
      radio.addEventListener('change', (e) => {
        const value = (e.target as HTMLInputElement).value;
        void this.savePatch({ scopeMode: value === 'pinned' ? 'pinned' : 'all' });
      });
    });

    this.el('add-thread-form').addEventListener('submit', (e) => {
      e.preventDefault();
      void this.handleAddThread();
    });

    this.el('save-safety-btn').addEventListener('click', () => {
      void this.handleSaveSafety();
    });

    this.el('export-btn').addEventListener('click', () => {
      void this.handleExport();
    });

    this.el('import-btn').addEventListener('click', () => {
      void this.handleImport();
    });

    this.el('audit-filter').addEventListener('change', () => {
      this.renderAuditTable();
    });

    this.el('clear-audit-btn').addEventListener('click', () => {
      void this.handleClearAudit();
    });
  }

  private showBanner(text: string, isError: boolean = false): void {
    const banner = this.el('save-banner');
    banner.textContent = text;
    banner.classList.toggle('error', isError);
  }

  private async savePatch(patch: Partial<ExtensionConfig>, statusMsg = 'Saved'): Promise<void> {
    const res = await this.deps.sendMessage<ExtensionConfig>({ type: 'SET_CONFIG', patch });
    if (res.ok) {
      this.config = res.data;
      this.renderConfig(res.data);
      this.showBanner(statusMsg);
    } else {
      this.showBanner(res.error, true);
    }
  }

  private async handleAddRule(): Promise<void> {
    if (!this.config) return;
    const nameInput = this.el<HTMLInputElement>('rule-name');
    const modeSelect = this.el<HTMLSelectElement>('rule-mode');
    const patternInput = this.el<HTMLInputElement>('rule-pattern');
    const contextInput = this.el<HTMLInputElement>('rule-context');

    const name = nameInput.value.trim();
    const mode = modeSelect.value as MatchMode;
    const pattern = patternInput.value.trim();
    const requireContext = contextInput.checked;

    if (!name || !pattern) {
      this.showBanner('Rule name and pattern are required.', true);
      return;
    }
    if (mode === 'regex' && !isSafeRegexPattern(pattern)) {
      this.showBanner('Invalid or unsafe regex pattern.', true);
      return;
    }

    const newRule: ConfirmRule = {
      id: `rule-custom-${Date.now()}`,
      name,
      enabled: true,
      mode,
      pattern,
      requireContext,
      builtIn: false,
    };

    await this.savePatch({ rules: [...this.config.rules, newRule] }, 'Rule added');
    nameInput.value = '';
    patternInput.value = '';
  }

  private async handleAddThread(): Promise<void> {
    if (!this.config) return;
    const input = this.el<HTMLInputElement>('thread-input');
    const threadId = normalizeThreadInput(input.value);
    if (!threadId) {
      this.showBanner('Enter a valid Gemini thread ID or app URL.', true);
      return;
    }
    const nextPinned = this.config.pinnedThreads.includes(threadId)
      ? this.config.pinnedThreads
      : [...this.config.pinnedThreads, threadId];
    await this.savePatch({ pinnedThreads: nextPinned }, 'Thread pinned');
    input.value = '';
  }

  private async handleSaveSafety(): Promise<void> {
    const keywords = this.el<HTMLTextAreaElement>('danger-keywords')
      .value.split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    await this.savePatch(
      {
        confirmDelayMs: Number(this.el<HTMLInputElement>('delay-ms').value),
        cooldownMs: Number(this.el<HTMLInputElement>('cooldown-ms').value),
        burstLimit: Number(this.el<HTMLInputElement>('burst-limit').value),
        burstWindowMs: Number(this.el<HTMLInputElement>('burst-window-ms').value),
        strictContext: this.el<HTMLInputElement>('strict-context-toggle').checked,
        dangerKeywords: keywords,
      },
      'Safety & timing updated',
    );
  }

  private async handleExport(): Promise<void> {
    const res = await this.deps.sendMessage({ type: 'EXPORT_BACKUP' });
    if (res.ok) {
      this.el<HTMLTextAreaElement>('backup-json').value = JSON.stringify(res.data, null, 2);
      this.showBanner('Backup exported');
    }
  }

  private async handleImport(): Promise<void> {
    const json = this.el<HTMLTextAreaElement>('backup-json').value;
    const res = await this.deps.sendMessage<ExtensionConfig>({
      type: 'IMPORT_BACKUP',
      json,
    });
    if (res.ok) {
      this.config = res.data;
      this.renderConfig(res.data);
      this.showBanner('Backup imported');
    } else {
      this.showBanner(res.error, true);
    }
  }

  private async handleClearAudit(): Promise<void> {
    const res = await this.deps.sendMessage<AuditEntry[]>({ type: 'CLEAR_AUDIT_LOG' });
    if (res.ok) {
      this.auditEntries = [];
      this.renderAuditTable();
      this.updateSidebarStats();
      this.showBanner('Audit ledger cleared');
    }
  }

  private renderConfig(config: ExtensionConfig): void {
    this.renderRules(config);
    this.renderPinnedThreads(config);
    this.updateSidebarStats();

    this.deps.doc.querySelectorAll<HTMLInputElement>('input[name="scopeMode"]').forEach((radio) => {
      radio.checked = radio.value === config.scopeMode;
    });

    this.el<HTMLInputElement>('delay-ms').value = String(config.confirmDelayMs);
    this.el<HTMLInputElement>('cooldown-ms').value = String(config.cooldownMs);
    this.el<HTMLInputElement>('burst-limit').value = String(config.burstLimit);
    this.el<HTMLInputElement>('burst-window-ms').value = String(config.burstWindowMs);
    this.el<HTMLInputElement>('strict-context-toggle').checked = config.strictContext;
    this.el<HTMLTextAreaElement>('danger-keywords').value = config.dangerKeywords.join(', ');
  }

  private renderRules(config: ExtensionConfig): void {
    const doc = this.deps.doc;
    const container = this.el('rules-list');
    container.textContent = '';

    for (const rule of config.rules) {
      const row = doc.createElement('div');
      row.className = 'rule-row';

      const meta = doc.createElement('div');
      meta.className = 'rule-meta';

      const titleLine = doc.createElement('div');
      titleLine.className = 'rule-title-line';
      const title = doc.createElement('strong');
      title.textContent = rule.name;

      const modeBadge = doc.createElement('span');
      modeBadge.className = 'badge-pill mode';
      modeBadge.textContent = rule.mode;

      const kindBadge = doc.createElement('span');
      kindBadge.className = 'badge-pill';
      kindBadge.textContent = rule.builtIn ? 'Built-in' : 'Custom';

      titleLine.append(title, modeBadge, kindBadge);

      const pattern = doc.createElement('span');
      pattern.className = 'rule-pattern';
      pattern.textContent = rule.pattern;
      meta.append(titleLine, pattern);

      const controls = doc.createElement('div');
      controls.className = 'row-actions';

      const switchWrap = doc.createElement('label');
      switchWrap.className = 'switch';
      const toggle = doc.createElement('input');
      toggle.type = 'checkbox';
      toggle.checked = rule.enabled;
      toggle.setAttribute('aria-label', `Enable ${rule.name}`);
      toggle.addEventListener('change', () => {
        const nextRules = config.rules.map((r) =>
          r.id === rule.id ? { ...r, enabled: toggle.checked } : r,
        );
        void this.savePatch({ rules: nextRules });
      });
      const track = doc.createElement('span');
      track.className = 'switch-track';
      const thumb = doc.createElement('span');
      thumb.className = 'switch-thumb';
      track.appendChild(thumb);
      switchWrap.append(toggle, track);
      controls.appendChild(switchWrap);

      if (!rule.builtIn) {
        const removeBtn = doc.createElement('button');
        removeBtn.type = 'button';
        removeBtn.className = 'btn danger compact';
        removeBtn.textContent = 'Delete';
        removeBtn.addEventListener('click', () => {
          const nextRules = config.rules.filter((r) => r.id !== rule.id);
          void this.savePatch({ rules: nextRules }, 'Rule removed');
        });
        controls.appendChild(removeBtn);
      }

      row.append(meta, controls);
      container.appendChild(row);
    }
  }

  private renderPinnedThreads(config: ExtensionConfig): void {
    const doc = this.deps.doc;
    const list = this.el('pinned-threads-list');
    const emptyHint = this.el('pinned-empty-hint');
    list.textContent = '';
    emptyHint.classList.toggle('hidden', config.pinnedThreads.length > 0);

    for (const threadId of config.pinnedThreads) {
      const li = doc.createElement('li');
      const span = doc.createElement('span');
      span.textContent = threadId;
      const remove = doc.createElement('button');
      remove.type = 'button';
      remove.className = 'btn danger compact';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Unpin ${threadId}`);
      remove.addEventListener('click', () => {
        const next = config.pinnedThreads.filter((t) => t !== threadId);
        void this.savePatch({ pinnedThreads: next }, 'Thread unpinned');
      });
      li.append(span, remove);
      list.appendChild(li);
    }
  }

  private renderAuditTable(): void {
    const doc = this.deps.doc;
    const tbody = this.el('audit-tbody');
    const emptyHint = this.el('audit-empty-hint');
    const filter = this.el<HTMLSelectElement>('audit-filter').value;
    const filtered =
      filter === 'all'
        ? this.auditEntries
        : this.auditEntries.filter((e) => e.outcome === filter);

    tbody.textContent = '';
    emptyHint.classList.toggle('hidden', filtered.length > 0);

    for (const entry of filtered) {
      const tr = doc.createElement('tr');

      const timeTd = doc.createElement('td');
      timeTd.className = 'mono-cell';
      timeTd.textContent = new Date(entry.timestamp).toLocaleTimeString();

      const outcomeTd = doc.createElement('td');
      const pill = doc.createElement('span');
      pill.className = `outcome-pill ${entry.outcome}`;
      pill.textContent = entry.outcome.replace('_', ' ');
      outcomeTd.appendChild(pill);

      const btnTd = doc.createElement('td');
      btnTd.textContent = entry.buttonText || '-';

      const ruleTd = doc.createElement('td');
      ruleTd.textContent = entry.ruleName || '-';

      const threadTd = doc.createElement('td');
      threadTd.className = 'mono-cell';
      threadTd.textContent = entry.threadId ?? '-';

      const reasonTd = doc.createElement('td');
      reasonTd.textContent = entry.reason;

      tr.append(timeTd, outcomeTd, btnTd, ruleTd, threadTd, reasonTd);
      tbody.appendChild(tr);
    }
  }
}

export function createBrowserOptionsDeps(): OptionsRuntimeDeps {
  return {
    doc: document,
    sendMessage: (msg) => sendRuntimeMessage(msg),
  };
}
