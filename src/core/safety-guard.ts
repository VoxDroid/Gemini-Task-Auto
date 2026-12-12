import type { ExtensionConfig } from '../shared/types';

const CONTAINER_SELECTORS = [
  '[data-test-id="confirmation-action-card"]',
  '[data-card-style="draftApproval"]',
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
];

const STOP_TAGS = new Set([
  'BODY',
  'HTML',
  'MAIN',
  'CHAT-APP',
  'CHAT-WINDOW',
  'INFINITE-SCROLLER',
  'MODEL-RESPONSE',
]);

export function extractContextContainer(el: Element): Element {
  for (const selector of CONTAINER_SELECTORS) {
    try {
      const match = el.closest(selector);
      if (match && !STOP_TAGS.has(match.tagName)) {
        return match;
      }
    } catch {
      // Ignore selector edge cases on exotic nodes
    }
  }

  let current: Element | null = el.parentElement;
  let depth = 0;
  let best: Element = el;
  while (current && depth < 5) {
    if (STOP_TAGS.has(current.tagName)) break;
    const textLen = (current.textContent ?? '').trim().length;
    if (textLen > 1500) break;
    best = current;
    current = current.parentElement;
    depth += 1;
  }
  return best;
}

export function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function escapeRegexLiteral(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function evaluateSafety(
  el: Element,
  config: Pick<ExtensionConfig, 'safetyGuardEnabled' | 'dangerKeywords'>,
): { safe: boolean; matchedKeyword: string | null; snippet: string } {
  const container = extractContextContainer(el);
  const rawText = normalizeText(container.textContent ?? '');
  const snippet = rawText.slice(0, 280);

  if (!config.safetyGuardEnabled || config.dangerKeywords.length === 0) {
    return { safe: true, matchedKeyword: null, snippet };
  }

  for (const keyword of config.dangerKeywords) {
    const clean = normalizeText(keyword);
    if (!clean) continue;
    const pattern = new RegExp(`\\b${escapeRegexLiteral(clean)}\\b`, 'i');
    if (pattern.test(rawText)) {
      return { safe: false, matchedKeyword: clean, snippet };
    }
  }

  return { safe: true, matchedKeyword: null, snippet };
}
