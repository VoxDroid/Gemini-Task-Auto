import { isSafeRegexPattern } from '../shared/defaults';
import type { ConfirmRule, ExtensionConfig } from '../shared/types';
import { isElementInteractive, isElementVisible, isExcludedRegion } from './dom-scanner';
import { normalizeText } from './safety-guard';

const EXPLICIT_DIALOG_ANCESTOR = [
  '[data-test-id="confirmation-action-card"]',
  '[data-test-id="confirmation-buttons-row"]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  'mat-dialog-container',
  '.mat-mdc-dialog-container',
  '.cdk-overlay-pane',
  '[data-test-id*="confirm"]',
  '[data-test-id*="permission"]',
  '[data-test-id*="approval"]',
  '[class*="confirm"]',
  '[class*="permission"]',
  '[class*="approval"]',
].join(', ');

const NEGATIVE_LABEL_RE =
  /^(?:don'?t\s+allow|do\s+not\s+allow|disallow|never\s+allow|deny|decline|cancel|reject|dismiss|block|never|no|skip|close)\b/i;

const NEGATIVE_SUBSTRING_RE =
  /\b(?:don'?t\s+allow|do\s+not\s+allow|disallow|never\s+allow|deny|decline|cancel|reject)\b/i;

const CONTEXT_PHRASE_RE =
  /\b(?:don'?t\s+allow|do\s+not\s+allow|review risks|flagged as potentially unsafe|run command)\b/i;

const ICON_SKIP_SELECTOR =
  'mat-icon, .material-icons, .material-symbols-outlined, .google-symbols, svg, [aria-hidden="true"]';

export function normalizeLabelText(text: string): string {
  return normalizeText(text.replace(/[\u2018\u2019\u02bc]/g, "'"));
}

function extractVisibleTextWithoutIcons(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent as string;
  }
  if (!(node instanceof Element)) {
    return '';
  }
  try {
    if (node.matches(ICON_SKIP_SELECTOR)) {
      return '';
    }
  } catch {
    // Ignore exotic nodes with non-standard matches()
  }
  let out = '';
  for (const child of node.childNodes) {
    out += ` ${extractVisibleTextWithoutIcons(child)}`;
  }
  return out;
}

export function getElementLabel(el: HTMLElement): string {
  const mdcLabel = el.querySelector('.mdc-button__label');
  const raw =
    (mdcLabel?.textContent ?? '').trim() ||
    extractVisibleTextWithoutIcons(el).trim() ||
    (el.getAttribute('aria-label') || '').trim() ||
    (el.getAttribute('title') || '').trim();
  return normalizeLabelText(raw);
}

export function isNegativeLabel(label: string): boolean {
  const clean = normalizeLabelText(label);
  if (!clean) return false;
  return NEGATIVE_LABEL_RE.test(clean) || NEGATIVE_SUBSTRING_RE.test(clean);
}

function stepParentAcrossShadow(node: Element): Element | null {
  if (node.parentElement) return node.parentElement;
  const root = node.getRootNode();
  if (typeof ShadowRoot === 'function' && root instanceof ShadowRoot) {
    return root.host;
  }
  return null;
}

export function hasConfirmationContext(el: Element): boolean {
  try {
    if (el.closest(EXPLICIT_DIALOG_ANCESTOR) !== null) {
      return true;
    }
  } catch {
    return false;
  }

  let scope: Element | null = stepParentAcrossShadow(el);
  for (let depth = 0; scope && depth < 4; depth += 1) {
    if (scope.tagName === 'BODY' || scope.tagName === 'HTML') break;
    const siblings = scope.querySelectorAll(
      'button, [role="button"], .mdc-button, .mat-mdc-button-base, gem-button',
    );
    if (siblings.length >= 2 && siblings.length <= 30) {
      for (const sib of siblings) {
        if (sib === el || !(sib instanceof HTMLElement)) continue;
        if (!isElementVisible(sib)) continue;
        const sibLabel = getElementLabel(sib);
        if (isNegativeLabel(sibLabel)) {
          return true;
        }
      }
    }
    const scopeText = normalizeLabelText(scope.textContent ?? '');
    if (scopeText.length <= 2000 && CONTEXT_PHRASE_RE.test(scopeText)) {
      return true;
    }
    scope = stepParentAcrossShadow(scope);
  }

  return false;
}

function matchesRule(el: HTMLElement, label: string, rule: ConfirmRule): boolean {
  const normalizedPattern = normalizeLabelText(rule.pattern);
  if (!normalizedPattern) return false;

  switch (rule.mode) {
    case 'exact':
      return label.toLowerCase() === normalizedPattern.toLowerCase();
    case 'contains':
      return label.toLowerCase().includes(normalizedPattern.toLowerCase());
    case 'regex': {
      if (!isSafeRegexPattern(normalizedPattern)) return false;
      const re = new RegExp(normalizedPattern, 'i');
      return re.test(label);
    }
    case 'selector': {
      try {
        return el.matches(normalizedPattern);
      } catch {
        return false;
      }
    }
  }
}

export function matchCandidate(
  el: HTMLElement,
  config: Pick<ExtensionConfig, 'strictContext' | 'rules'>,
): { rule: ConfirmRule; label: string } | null {
  if (isExcludedRegion(el)) return null;
  if (!isElementVisible(el)) return null;
  if (!isElementInteractive(el)) return null;

  const label = getElementLabel(el);
  if (isNegativeLabel(label)) return null;

  for (const rule of config.rules) {
    if (!rule.enabled) continue;
    if (!matchesRule(el, label, rule)) continue;

    const needsContext =
      rule.mode !== 'selector' && (config.strictContext || rule.requireContext);
    if (needsContext && !hasConfirmationContext(el)) {
      continue;
    }

    return { rule, label: label || rule.pattern };
  }

  return null;
}
