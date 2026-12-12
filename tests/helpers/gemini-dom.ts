export function setElementRect(
  el: Element,
  rect: Partial<DOMRect> = { width: 96, height: 36, left: 40, top: 40, right: 136, bottom: 76 },
): void {
  const full: DOMRect = {
    x: rect.left ?? 40,
    y: rect.top ?? 40,
    left: rect.left ?? 40,
    top: rect.top ?? 40,
    width: rect.width ?? 96,
    height: rect.height ?? 36,
    right: rect.right ?? (rect.left ?? 40) + (rect.width ?? 96),
    bottom: rect.bottom ?? (rect.top ?? 40) + (rect.height ?? 36),
    toJSON: () => ({}),
  };
  Object.defineProperty(el, 'getBoundingClientRect', {
    configurable: true,
    value: () => full,
  });
}

export function createGeminiShell(url = 'https://gemini.google.com/app/2d1fa03f3ac8dfdf'): HTMLElement {
  Object.defineProperty(window, 'location', {
    configurable: true,
    value: new URL(url),
  });

  document.body.innerHTML = `
    <chat-app data-test-id="chat-app">
      <main>
        <side-navigation-v2>
          <bard-sidenav-container>
            <bard-sidenav><side-navigation-content><nav><button type="button">Allow</button></nav></side-navigation-content></bard-sidenav>
            <bard-sidenav-content>
              <chat-window>
                <infinite-scroller id="chat-history"></infinite-scroller>
                <input-container>
                  <rich-textarea contenteditable="true"><button type="button">Allow</button></rich-textarea>
                </input-container>
              </chat-window>
            </bard-sidenav-content>
          </bard-sidenav-container>
        </side-navigation-v2>
      </main>
    </chat-app>
  `;

  for (const btn of document.querySelectorAll('button')) {
    setElementRect(btn);
  }

  return document.getElementById('chat-history')!;
}

export function createMaterialButton(label: string, extraClasses: string[] = []): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = ['mdc-button', 'mat-mdc-button-base', ...extraClasses].join(' ');
  const span = document.createElement('span');
  span.className = 'mdc-button__label';
  span.textContent = label;
  btn.appendChild(span);
  setElementRect(btn);
  return btn;
}

export function createPermissionDialog(opts: {
  title?: string;
  body?: string;
  allowLabel?: string;
  denyLabel?: string;
  useCdkOverlay?: boolean;
}): { container: HTMLElement; allowBtn: HTMLButtonElement; denyBtn: HTMLButtonElement } {
  const container = document.createElement('div');
  if (opts.useCdkOverlay) {
    container.className = 'cdk-overlay-pane';
    const matDialog = document.createElement('mat-dialog-container');
    matDialog.setAttribute('role', 'dialog');
    container.appendChild(matDialog);
  } else {
    container.setAttribute('role', 'dialog');
    container.className = 'tool-permission-card';
  }

  const targetParent = container.querySelector('mat-dialog-container') ?? container;
  const heading = document.createElement('h3');
  heading.textContent = opts.title ?? 'Workspace Action Confirmation';
  const desc = document.createElement('p');
  desc.textContent = opts.body ?? 'Allow Gemini to read your calendar events for today?';

  const actions = document.createElement('div');
  actions.className = 'action-row';
  const denyBtn = createMaterialButton(opts.denyLabel ?? "Don't allow");
  const allowBtn = createMaterialButton(opts.allowLabel ?? 'Allow');
  actions.append(denyBtn, allowBtn);

  targetParent.append(heading, desc, actions);
  setElementRect(container, { width: 420, height: 180 });
  return { container, allowBtn, denyBtn };
}

export function createRunCommandCard(opts?: {
  command?: string;
  cwd?: string;
  disabled?: boolean;
}): { card: HTMLElement; allowBtn: HTMLButtonElement; denyBtn: HTMLButtonElement } {
  const card = document.createElement('section');
  card.setAttribute('data-card-style', 'draftApproval');
  card.setAttribute('data-compact', 'false');
  card.setAttribute('data-test-id', 'confirmation-action-card');

  const title = document.createElement('h3');
  title.textContent = 'Run Command';

  const warning = document.createElement('p');
  warning.textContent = 'This action has been flagged as potentially unsafe.';

  const box = document.createElement('div');
  const boxLabel = document.createElement('div');
  boxLabel.textContent = 'Command';
  const pre = document.createElement('pre');
  const code = document.createElement('code');
  code.textContent =
    opts?.command ??
    'gh pr merge 44 --merge --delete-branch\ngit checkout main\ngit status --short';
  pre.appendChild(code);

  const cwd = document.createElement('div');
  cwd.textContent = `Cwd: ${opts?.cwd ?? '/working_dir/c_2d1fa03f3ac8dfdf/artifacts/file_generation'}`;
  box.append(boxLabel, pre, cwd);

  const footer = document.createElement('div');
  const disclaimer = document.createElement('span');
  disclaimer.textContent = 'Review actions and info you may consider sensitive. Review risks';

  const buttonsRow = document.createElement('div');
  buttonsRow.setAttribute('data-test-id', 'confirmation-buttons-row');
  const rowInner = document.createElement('div');

  const denyBtn = document.createElement('button');
  denyBtn.type = 'button';
  denyBtn.setAttribute('data-test-id', 'confirmation-secondary-button-0');
  const denySpan = document.createElement('span');
  denySpan.textContent = "Don't allow";
  denyBtn.appendChild(denySpan);
  setElementRect(denyBtn, { width: 98, height: 36 });

  const allowBtn = document.createElement('button');
  allowBtn.type = 'button';
  allowBtn.setAttribute('data-test-id', 'confirmation-primary-button-0');
  const allowSpan = document.createElement('span');
  allowSpan.textContent = 'Allow';
  allowBtn.appendChild(allowSpan);
  setElementRect(allowBtn, { width: 61, height: 36 });

  if (opts?.disabled) {
    denyBtn.setAttribute('disabled', '');
    denyBtn.setAttribute('aria-disabled', 'true');
    allowBtn.setAttribute('disabled', '');
    allowBtn.setAttribute('aria-disabled', 'true');
  }

  rowInner.append(denyBtn, allowBtn);
  buttonsRow.appendChild(rowInner);
  footer.append(disclaimer, buttonsRow);

  card.append(title, warning, box, footer);
  setElementRect(card, { width: 520, height: 340 });
  return { card, allowBtn, denyBtn };
}
