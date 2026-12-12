const EXCLUDED_ANCESTOR_SELECTOR = [
  'rich-textarea',
  'textarea',
  'input',
  '[contenteditable="true"]',
  'user-query',
  '[data-test-id="user-query"]',
  'bard-sidenav',
  'side-navigation-v2',
  'nav',
  'pre',
  'code',
  'code-block',
  '#gta-hud-host',
  '#gta-picker-overlay',
].join(', ');

const ACTION_CANDIDATE_SELECTOR =
  'button, [role="button"], .mdc-button, .mat-mdc-button-base, gem-button';

export function isElementVisible(el: Element): boolean {
  try {
    if (!el.isConnected) return false;
    if (el.hasAttribute('hidden')) return false;
    if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;

    const style = window.getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.pointerEvents === 'none'
    ) {
      return false;
    }

    const opacity = Number.parseFloat(style.opacity || '1');
    if (Number.isFinite(opacity) && opacity <= 0.05) {
      return false;
    }

    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  } catch {
    return false;
  }
}

export function isElementInteractive(el: Element): boolean {
  try {
    if ((el as HTMLButtonElement).disabled === true) return false;
    if (el.hasAttribute('disabled')) return false;
    if (el.getAttribute('aria-disabled') === 'true') return false;
    if (
      el.classList.contains('mdc-button--disabled') ||
      el.classList.contains('mat-mdc-button-disabled')
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isExcludedRegion(el: Element): boolean {
  try {
    return el.closest(EXCLUDED_ANCESTOR_SELECTOR) !== null;
  } catch {
    return true;
  }
}

export function collectActionCandidates(
  root: Document | ShadowRoot | Element,
  extraSelectors: readonly string[] = [],
  maxNodes: number = 6000,
): HTMLElement[] {
  const results: HTMLElement[] = [];
  const seenElements = new Set<HTMLElement>();
  const visitedRoots = new WeakSet<object>();

  const combinedSelector =
    extraSelectors.length > 0
      ? `${ACTION_CANDIDATE_SELECTOR}, ${extraSelectors.join(', ')}`
      : ACTION_CANDIDATE_SELECTOR;

  const stack: Array<Document | ShadowRoot | Element> = [root];
  let inspected = 0;

  while (stack.length > 0 && inspected < maxNodes) {
    const currentRoot = stack.pop()!;
    visitedRoots.add(currentRoot);

    try {
      const matched = currentRoot.querySelectorAll(combinedSelector);
      for (const node of matched) {
        if (node instanceof HTMLElement && !seenElements.has(node)) {
          seenElements.add(node);
          results.push(node);
        }
      }
    } catch {
      // Fallback safely if an invalid custom selector slipped in
      const fallback = currentRoot.querySelectorAll(ACTION_CANDIDATE_SELECTOR);
      for (const node of fallback) {
        if (node instanceof HTMLElement && !seenElements.has(node)) {
          seenElements.add(node);
          results.push(node);
        }
      }
    }

    const walkerRoot =
      currentRoot instanceof Document ? currentRoot.documentElement : currentRoot;
    if (!walkerRoot) continue;

    const elements = walkerRoot.querySelectorAll('*');
    for (const el of elements) {
      inspected += 1;
      if (inspected >= maxNodes) break;
      const shadow = (el as Element & { shadowRoot: ShadowRoot | null }).shadowRoot;
      if (shadow && !visitedRoots.has(shadow)) {
        stack.push(shadow);
      }
    }
  }

  return results;
}
