import { isSafeRegexPattern } from '../shared/defaults';
import type { ConfirmRule, ExtensionConfig } from '../shared/types';
import { isElementInteractive, isElementVisible, isExcludedRegion } from './dom-scanner';
import { normalizeText } from './safety-guard';

const EXPLICIT_DIALOG_ANCESTOR = [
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

export function getElementLabel(el: HTMLElement): string {
  const mdcLabel = el.querySelector('.mdc-button__label');
  const raw =
    (mdcLabel?.textContent ?? '').trim() ||
    (el.innerText || el.textContent || '').trim() ||
    (el.getAttribute('aria-label') || '').trim() ||
    (el.getAttribute('title') || '').trim();
  return normalizeText(raw);
}

export function isNegativeLabel(label: string): boolean {
  const clean = normalizeText(label);
  if (!clean) return false;
  return NEGATIVE_LABEL_RE.test(clean) || NEGATIVE_SUBSTRING_RE.test(clean);
}

export function hasConfirmationContext(el: Element): boolean {
  try {
    if (el.closest(EXPLICIT_DIALOG_ANCESTOR) !== null) {
      return true;
    }
  } catch {
    return false;
  }

  // Paired-decision heuristic: check up to 4 ancestor levels for a paired negative button
  let scope: Element | null = el.parentElement;
  for (let depth = 0; scope && depth < 4; depth += 1) {
    const siblings = scope.querySelectorAll(
      'button, [role="button"], .mdc-button, .mat-mdc-button-base, gem-button',
    );
    if (siblings.length >= 2 && siblings.length <= 8) {
      for (const sib of siblings) {
        if (sib === el || !(sib instanceof HTMLElement)) continue;
        if (!isElementVisible(sib)) continue;
        const sibLabel = getElementLabel(sib);
        if (isNegativeLabel(sibLabel)) {
          return true;
        }
      }
    }
    scope = scope.parentElement;
  }

  return false;
}

function matchesRule(el: HTMLElement, label: string, rule: ConfirmRule): boolean {
  const normalizedPattern = normalizeText(rule.pattern);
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
