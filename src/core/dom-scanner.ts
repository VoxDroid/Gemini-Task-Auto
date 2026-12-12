const EXCLUDED_ANCESTOR_SELECTOR = [
  'rich-textarea',
  'textarea',
  'input',
  '[contenteditable="true"]',
  'user-query',
  '[data-test-id="user-query"]',
  'bard-sidenav',
  'side-navigation-content',
  'nav',
  'pre',
  'code',
  'code-block',
  '#gta-hud-host',
].join(', ');

const ACTION_CANDIDATE_SELECTOR = [
  'button',
  '[role="button"]',
  '.mdc-button',
  '.mat-mdc-button-base',
  'md-filled-button',
  'md-tonal-button',
  'md-text-button',
  'md-outlined-button',
  'gem-button',
].join(', ');

const INNER_BUTTON_SELECTOR = 'button, [role="button"]';
const CUSTOM_WRAPPER_TAGS = new Set([
  'GEM-BUTTON',
  'MD-FILLED-BUTTON',
  'MD-TONAL-BUTTON',
  'MD-TEXT-BUTTON',
  'MD-OUTLINED-BUTTON',
]);

export function isElementVisible(el: Element): boolean {
  try {
    if (!el.isConnected) return false;
    if (el.hasAttribute('hidden')) return false;
    if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;

    const view = el.ownerDocument.defaultView ?? window;
    const style = view.getComputedStyle(el);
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

function isHtmlElement(node: Node | null | undefined): node is HTMLElement {
  return Boolean(node && node.nodeType === 1 && typeof (node as HTMLElement).click === 'function');
}

export function resolveClickableTarget(el: HTMLElement): HTMLElement {
  if (!CUSTOM_WRAPPER_TAGS.has(el.tagName)) {
    return el;
  }
  const innerLight = el.querySelector(INNER_BUTTON_SELECTOR);
  if (
    isHtmlElement(innerLight) &&
    isElementVisible(innerLight) &&
    isElementInteractive(innerLight)
  ) {
    return innerLight;
  }
  const shadow = (el as Element & { shadowRoot: ShadowRoot | null }).shadowRoot;
  if (shadow) {
    const innerShadow = shadow.querySelector(INNER_BUTTON_SELECTOR);
    if (
      isHtmlElement(innerShadow) &&
      isElementVisible(innerShadow) &&
      isElementInteractive(innerShadow)
    ) {
      return innerShadow;
    }
  }
  return el;
}

export function collectActionCandidates(
  root: Document | ShadowRoot | Element,
  extraSelectors: readonly string[] = [],
  maxNodes: number = 20000,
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
      for (let i = matched.length - 1; i >= 0; i -= 1) {
        const node = matched[i];
        if (isHtmlElement(node)) {
          const target = resolveClickableTarget(node);
          if (!seenElements.has(target)) {
            seenElements.add(target);
            results.push(target);
          }
        }
      }
    } catch {
      const fallback = currentRoot.querySelectorAll(ACTION_CANDIDATE_SELECTOR);
      for (let i = fallback.length - 1; i >= 0; i -= 1) {
        const node = fallback[i];
        if (isHtmlElement(node)) {
          const target = resolveClickableTarget(node);
          if (!seenElements.has(target)) {
            seenElements.add(target);
            results.push(target);
          }
        }
      }
    }

    const walkerRoot =
      currentRoot instanceof Document ? currentRoot.documentElement : currentRoot;
    if (!walkerRoot) continue;

    const elements = walkerRoot.querySelectorAll('*');
    for (let i = elements.length - 1; i >= 0; i -= 1) {
      inspected += 1;
      if (inspected >= maxNodes) break;
      const el = elements[i]!;
      const shadow = (el as Element & { shadowRoot: ShadowRoot | null }).shadowRoot;
      if (shadow && !visitedRoots.has(shadow)) {
        stack.push(shadow);
      }
      if (el.tagName === 'IFRAME') {
        try {
          const frameDoc = (el as HTMLIFrameElement).contentDocument;
          if (frameDoc && !visitedRoots.has(frameDoc)) {
            stack.push(frameDoc);
          }
        } catch {
          // Cross-origin iframe — ignore safely
        }
      }
    }
  }

  return results;
}
