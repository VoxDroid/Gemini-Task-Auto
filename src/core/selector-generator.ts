const EPHEMERAL_CLASS_RE =
  /^(?:_ngcontent-|_nghost-|ng-tns-|ng-star-inserted|ng-animating|cdk-focused|cdk-mouse-focused|cdk-program-focused|cdk-keyboard-focused|mat-mdc-button-touch-target|mat-ripple)/;

const DYNAMIC_ID_RE = /^(?:mat-|cdk-|ng-|mdc-).*-\d+$|^[0-9a-f]{8}-[0-9a-f]{4}-|^\d+$/i;

function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value);
  }
  return value.replace(/([^a-zA-Z0-9_-])/g, '\\$1');
}

function escapeAttrValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function isUniqueInDoc(selector: string, el: Element, doc: Document): boolean {
  try {
    const matches = doc.querySelectorAll(selector);
    return matches.length === 1 && matches[0] === el;
  } catch {
    return false;
  }
}

function getStableClasses(el: Element): string[] {
  const classes: string[] = [];
  for (const cls of el.classList) {
    if (!cls || EPHEMERAL_CLASS_RE.test(cls)) continue;
    classes.push(cls);
    if (classes.length >= 2) break;
  }
  return classes;
}

export function generateStableSelector(el: Element, doc: Document = document): string {
  const tag = el.tagName.toLowerCase();

  const testId = el.getAttribute('data-test-id');
  if (testId) {
    const sel = `${tag}[data-test-id="${escapeAttrValue(testId)}"]`;
    if (isUniqueInDoc(sel, el, doc)) return sel;
  }

  const id = el.getAttribute('id');
  if (id && !DYNAMIC_ID_RE.test(id)) {
    const sel = `#${cssEscape(id)}`;
    if (isUniqueInDoc(sel, el, doc)) return sel;
  }

  const ariaLabel = el.getAttribute('aria-label');
  if (ariaLabel) {
    const sel = `${tag}[aria-label="${escapeAttrValue(ariaLabel)}"]`;
    if (isUniqueInDoc(sel, el, doc)) return sel;
  }

  const parts: string[] = [];
  let current: Element | null = el;
  let depth = 0;

  while (current && depth < 4 && current.tagName !== 'BODY' && current.tagName !== 'HTML') {
    const curTag = current.tagName.toLowerCase();
    const curTestId = depth > 0 ? current.getAttribute('data-test-id') : null;
    if (curTestId) {
      parts.unshift(`${curTag}[data-test-id="${escapeAttrValue(curTestId)}"]`);
      break;
    }

    const stableClasses = getStableClasses(current);
    const segment =
      stableClasses.length > 0
        ? `${curTag}.${stableClasses.map(cssEscape).join('.')}`
        : curTag;

    parts.unshift(segment);
    const candidate = parts.join(' > ');
    if (isUniqueInDoc(candidate, el, doc)) {
      return candidate;
    }
    current = current.parentElement;
    depth += 1;
  }

  return parts.join(' > ') || tag;
}
