import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchSafeClick } from '../../src/core/click-dispatcher';
import {
  collectActionCandidates,
  isElementInteractive,
  isElementVisible,
  isExcludedRegion,
  resolveClickableTarget,
} from '../../src/core/dom-scanner';
import { getElementLabel, hasConfirmationContext, isNegativeLabel, matchCandidate } from '../../src/core/matcher';
import {
  ActionRateLimiter,
  ELEMENT_RETRY_DELAY_MS,
  MAX_ELEMENT_ATTEMPTS,
} from '../../src/core/rate-limiter';
import { evaluateSafety, extractContextContainer } from '../../src/core/safety-guard';
import { generateStableSelector } from '../../src/core/selector-generator';
import { createDefaultConfig } from '../../src/shared/defaults';
import {
  createGeminiShell,
  createMaterialButton,
  createPermissionDialog,
  setElementRect,
} from '../helpers/gemini-dom';

describe('core/safety-guard', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('extracts dialog or bounded ancestor containers and detects danger keywords', () => {
    const { container, allowBtn } = createPermissionDialog({
      body: 'This will permanently delete all calendar events.',
    });
    document.body.appendChild(container);
    expect(extractContextContainer(allowBtn)).toBe(container);

    const res = evaluateSafety(allowBtn, {
      safetyGuardEnabled: true,
      dangerKeywords: ['delete', 'permanently'],
    });
    expect(res.safe).toBe(false);
    expect(res.matchedKeyword).toBe('delete');

    const disabledGuard = evaluateSafety(allowBtn, {
      safetyGuardEnabled: false,
      dangerKeywords: ['delete'],
    });
    expect(disabledGuard.safe).toBe(true);

    const safeDialog = createPermissionDialog({
      body: 'Allow reading calendar events for today?',
    });
    document.body.appendChild(safeDialog.container);
    expect(
      evaluateSafety(safeDialog.allowBtn, {
        safetyGuardEnabled: true,
        dangerKeywords: ['', 'delete', 'revoke'],
      }).safe,
    ).toBe(true);
  });

  it('walks up bounded ancestors when no explicit dialog container exists and handles closest throwing', () => {
    const card = document.createElement('div');
    const wrapper = document.createElement('div');
    const inner = document.createElement('div');
    const text = document.createElement('span');
    text.textContent = 'Allow Workspace extension to read your draft message?';
    const btn = createMaterialButton('Allow');
    inner.append(text, btn);
    wrapper.appendChild(inner);
    card.appendChild(wrapper);
    document.body.appendChild(card);

    expect(extractContextContainer(btn)).toBe(card);

    // Stops walking when parent text exceeds 1500 chars
    const hugeWrap = document.createElement('div');
    hugeWrap.textContent = 'x'.repeat(1600);
    const smallBox = document.createElement('div');
    const smallText = document.createElement('span');
    smallText.textContent = 'Allow Workspace action?';
    const smallBtn = createMaterialButton('Allow');
    smallBox.append(smallText, smallBtn);
    hugeWrap.appendChild(smallBox);
    document.body.appendChild(hugeWrap);
    expect(extractContextContainer(smallBtn)).toBe(smallBox);

    // Walks ancestor with null textContent
    const nullParent = document.createElement('div');
    Object.defineProperty(nullParent, 'textContent', { configurable: true, value: null });
    const innerSpan = document.createElement('span');
    const nullWalkBtn = createMaterialButton('Ok');
    innerSpan.appendChild(nullWalkBtn);
    nullParent.appendChild(innerSpan);
    document.body.appendChild(nullParent);
    expect(extractContextContainer(nullWalkBtn)).toBe(nullParent);

    // Walks all 4 ancestors without finding a 20..500 char container -> returns outermost best
    const tinyWrap = document.createElement('div');
    let cur = tinyWrap;
    for (let i = 0; i < 5; i += 1) {
      const next = document.createElement('div');
      cur.appendChild(next);
      cur = next;
    }
    const tinyBtn = createMaterialButton('Go');
    cur.appendChild(tinyBtn);
    document.body.appendChild(tinyWrap);
    expect(extractContextContainer(tinyBtn)).toBeInstanceOf(HTMLElement);

    // Null textContent container fallback
    const emptyDialog = document.createElement('div');
    emptyDialog.setAttribute('role', 'dialog');
    Object.defineProperty(emptyDialog, 'textContent', { configurable: true, value: null });
    const emptyBtn = createMaterialButton('Allow');
    emptyDialog.appendChild(emptyBtn);
    document.body.appendChild(emptyDialog);
    expect(evaluateSafety(emptyBtn, { safetyGuardEnabled: true, dangerKeywords: ['delete'] }).snippet).toBe('');

    // Closest throws edge case + stops at BODY
    const orphan = createMaterialButton('Allow');
    document.body.appendChild(orphan);
    Object.defineProperty(orphan, 'closest', {
      configurable: true,
      value: () => {
        throw new Error('broken closest');
      },
    });
    expect(extractContextContainer(orphan)).toBe(orphan);
  });
});

describe('core/rate-limiter', () => {
  it('enforces element dedupe, fingerprint cooldown, burst circuit breaker, and reset', () => {
    const limiter = new ActionRateLimiter();
    const opts = { cooldownMs: 1000, burstLimit: 4, burstWindowMs: 20000 };
    const b1 = document.createElement('button');
    const b2 = document.createElement('button');
    const b3 = document.createElement('button');

    expect(limiter.checkAndReserve(b1, 'fp1', opts, 1000)).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(limiter.checkAndReserve(b1, 'fp1', opts, 1100)).toEqual({
      allowed: false,
      reason: 'already_handled_element',
    });
    // Automatic hydration retry after ELEMENT_RETRY_DELAY_MS up to MAX_ELEMENT_ATTEMPTS
    expect(
      limiter.checkAndReserve(b1, 'fp1-retry', opts, 1000 + ELEMENT_RETRY_DELAY_MS + 10),
    ).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(
      limiter.checkAndReserve(b1, 'fp1-retry2', opts, 1000 + 2 * (ELEMENT_RETRY_DELAY_MS + 10)),
    ).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(
      limiter.checkAndReserve(b1, 'fp1-retry3', opts, 1000 + 3 * (ELEMENT_RETRY_DELAY_MS + 10)),
    ).toEqual({
      allowed: false,
      reason: 'max_attempts',
    });
    expect(MAX_ELEMENT_ATTEMPTS).toBe(3);

    limiter.reset();
    const burstOpts = { cooldownMs: 1000, burstLimit: 2, burstWindowMs: 5000 };
    expect(limiter.checkAndReserve(b1, 'fp1', burstOpts, 1000)).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(limiter.checkAndReserve(b2, 'fp1', burstOpts, 1500)).toEqual({
      allowed: false,
      reason: 'cooldown',
    });
    expect(limiter.checkAndReserve(b2, 'fp2', burstOpts, 2200)).toEqual({
      allowed: true,
      reason: 'ok',
    });
    expect(limiter.checkAndReserve(b3, 'fp3', burstOpts, 2500)).toEqual({
      allowed: false,
      reason: 'circuit_tripped',
    });
    expect(limiter.isTripped()).toBe(true);
    expect(limiter.checkAndReserve(b3, 'fp4', burstOpts, 9000)).toEqual({
      allowed: false,
      reason: 'circuit_tripped',
    });

    limiter.reset();
    expect(limiter.isTripped()).toBe(false);
    expect(limiter.checkAndReserve(b3, 'fp3', burstOpts, 9500)).toEqual({
      allowed: true,
      reason: 'ok',
    });
  });
});

describe('core/dom-scanner', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('checks visibility, interactivity, excluded regions, and handles throwing DOM methods', () => {
    const btn = createMaterialButton('Allow');
    expect(isElementVisible(btn)).toBe(false); // not connected

    document.body.appendChild(btn);
    expect(isElementVisible(btn)).toBe(true);
    expect(isElementInteractive(btn)).toBe(true);

    btn.setAttribute('hidden', '');
    expect(isElementVisible(btn)).toBe(false);
    btn.removeAttribute('hidden');

    const hiddenParent = document.createElement('div');
    hiddenParent.setAttribute('aria-hidden', 'true');
    hiddenParent.appendChild(btn);
    document.body.appendChild(hiddenParent);
    expect(isElementVisible(btn)).toBe(false);

    document.body.appendChild(btn);
    btn.style.display = 'none';
    expect(isElementVisible(btn)).toBe(false);
    btn.style.display = 'block';
    btn.style.opacity = '';
    expect(isElementVisible(btn)).toBe(true);
    btn.style.opacity = '0.01';
    expect(isElementVisible(btn)).toBe(false);
    btn.style.opacity = '1';

    setElementRect(btn, { width: 0, height: 0 });
    expect(isElementVisible(btn)).toBe(false);
    setElementRect(btn);

    btn.disabled = true;
    expect(isElementInteractive(btn)).toBe(false);
    btn.disabled = false;
    btn.setAttribute('disabled', '');
    expect(isElementInteractive(btn)).toBe(false);
    btn.removeAttribute('disabled');
    btn.setAttribute('aria-disabled', 'true');
    expect(isElementInteractive(btn)).toBe(false);
    btn.removeAttribute('aria-disabled');
    btn.classList.add('mdc-button--disabled');
    expect(isElementInteractive(btn)).toBe(false);
    btn.classList.remove('mdc-button--disabled');
    btn.classList.add('mat-mdc-button-disabled');
    expect(isElementInteractive(btn)).toBe(false);

    const roleBtn = document.createElement('div');
    roleBtn.setAttribute('role', 'button');
    roleBtn.setAttribute('disabled', '');
    expect(isElementInteractive(roleBtn)).toBe(false);

    // Document without defaultView falls back to window cleanly in isElementVisible
    const headlessDoc = document.implementation.createHTMLDocument('no-view');
    const headlessBtn = headlessDoc.createElement('button');
    setElementRect(headlessBtn);
    headlessDoc.body.appendChild(headlessBtn);
    expect(isElementVisible(headlessBtn)).toBe(true);

    const throwingEl = document.createElement('button');
    document.body.appendChild(throwingEl);
    Object.defineProperty(throwingEl, 'getBoundingClientRect', {
      configurable: true,
      value: () => {
        throw new Error('rect err');
      },
    });
    expect(isElementVisible(throwingEl)).toBe(false);

    Object.defineProperty(throwingEl, 'classList', {
      configurable: true,
      get: () => {
        throw new Error('class err');
      },
    });
    expect(isElementInteractive(throwingEl)).toBe(false);

    Object.defineProperty(throwingEl, 'closest', {
      configurable: true,
      value: () => {
        throw new Error('closest err');
      },
    });
    expect(isExcludedRegion(throwingEl)).toBe(true);
  });

  it('collects candidates across light DOM, open shadow roots, extra selectors, and respects node budget', () => {
    const shell = createGeminiShell();
    const host = document.createElement('div');
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowBtn = createMaterialButton('Allow');
    shadow.appendChild(shadowBtn);
    shell.appendChild(host);

    const customTarget = document.createElement('div');
    customTarget.className = 'custom-approve';
    shell.appendChild(customTarget);

    // Unwraps gem-button / custom wrappers (light DOM, shadowRoot, and fallback when disabled)
    const gemLight = document.createElement('gem-button');
    const innerLightBtn = createMaterialButton('Allow');
    gemLight.appendChild(innerLightBtn);
    setElementRect(gemLight);
    shell.appendChild(gemLight);
    expect(resolveClickableTarget(gemLight)).toBe(innerLightBtn);

    const gemShadow = document.createElement('md-filled-button');
    const gemShadowRoot = gemShadow.attachShadow({ mode: 'open' });
    const innerShadowBtn = createMaterialButton('Allow');
    gemShadowRoot.appendChild(innerShadowBtn);
    setElementRect(gemShadow);
    shell.appendChild(gemShadow);
    expect(resolveClickableTarget(gemShadow)).toBe(innerShadowBtn);

    const gemDisabled = document.createElement('gem-button');
    const innerDisabled = createMaterialButton('Allow');
    innerDisabled.disabled = true;
    gemDisabled.appendChild(innerDisabled);
    setElementRect(gemDisabled);
    shell.appendChild(gemDisabled);
    expect(resolveClickableTarget(gemDisabled)).toBe(gemDisabled);

    // Accessible same-origin iframe & throwing cross-origin iframe
    const sameFrame = document.createElement('iframe');
    shell.appendChild(sameFrame);
    const frameDoc = sameFrame.contentDocument!;
    const frameBtn = frameDoc.createElement('button');
    frameBtn.textContent = 'Allow';
    setElementRect(frameBtn);
    frameDoc.body.appendChild(frameBtn);

    const crossFrame = document.createElement('iframe');
    Object.defineProperty(crossFrame, 'contentDocument', {
      configurable: true,
      get: () => {
        throw new Error('SecurityError');
      },
    });
    shell.appendChild(crossFrame);

    const candidates = collectActionCandidates(document, ['.custom-approve']);
    expect(candidates).toContain(shadowBtn);
    expect(candidates).toContain(customTarget);
    expect(candidates).toContain(innerLightBtn);
    expect(candidates).toContain(innerShadowBtn);
    expect(candidates).toContain(frameBtn);

    // Invalid custom selector falls back cleanly
    const fallbackCandidates = collectActionCandidates(document, ['[invalid=']);
    expect(fallbackCandidates).toContain(shadowBtn);

    // Node budget cap & Document with null documentElement
    const capped = collectActionCandidates(document, [], 1);
    expect(Array.isArray(capped)).toBe(true);
    const emptyDoc = document.implementation.createHTMLDocument('empty');
    emptyDoc.documentElement.remove();
    expect(collectActionCandidates(emptyDoc)).toEqual([]);
  });
});

describe('core/matcher', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('extracts labels, guards negative labels, checks paired-decision context, and matches rules', () => {
    const config = createDefaultConfig();
    const shell = createGeminiShell();

    // Excluded region button is never matched
    const sideNavBtn = document.querySelector('bard-sidenav button') as HTMLElement;
    expect(matchCandidate(sideNavBtn, config)).toBeNull();

    // Standalone Allow without confirmation context is rejected under strictContext: true
    const strictConfig = { ...config, strictContext: true };
    const strayAllow = createMaterialButton('Allow');
    shell.appendChild(strayAllow);
    expect(matchCandidate(strayAllow, strictConfig)).toBeNull();

    // Paired decision heuristic (sibling Cancel makes Allow contextual even without role="dialog")
    const inlineCard = document.createElement('div');
    const cancelBtn = createMaterialButton('Cancel');
    const inlineAllow = createMaterialButton('Allow');
    inlineCard.append(cancelBtn, inlineAllow);
    shell.appendChild(inlineCard);
    expect(hasConfirmationContext(inlineAllow)).toBe(true);
    expect(matchCandidate(inlineAllow, strictConfig)?.rule.id).toBe('rule-allow');

    // Icon stripping + comment node + curly apostrophe normalization ("Don’t allow")
    const iconAllow = document.createElement('button');
    const matIcon = document.createElement('mat-icon');
    matIcon.textContent = 'check_circle';
    iconAllow.append(matIcon, document.createComment('ng'), document.createTextNode(' Allow '));
    setElementRect(iconAllow);
    shell.appendChild(iconAllow);
    expect(getElementLabel(iconAllow)).toBe('Allow');
    expect(isNegativeLabel('Don\u2019t allow')).toBe(true);

    // ShadowRoot host boundary climb & explicit Run Command phrase context
    const shadowCard = document.createElement('div');
    shadowCard.textContent = 'Run Command';
    const shadowRoot = shadowCard.attachShadow({ mode: 'open' });
    const shadowAllow = createMaterialButton('Allow');
    shadowRoot.appendChild(shadowAllow);
    shell.appendChild(shadowCard);
    expect(hasConfirmationContext(shadowAllow)).toBe(true);

    // Negative self-text guard blocks "Don't allow" even with contains/regex rules
    const { container, allowBtn, denyBtn } = createPermissionDialog({});
    shell.appendChild(container);
    expect(hasConfirmationContext(allowBtn)).toBe(true);
    const laxConfig = {
      ...config,
      rules: [
        {
          id: 'c1',
          name: 'Contains Allow',
          enabled: true,
          mode: 'contains' as const,
          pattern: 'Allow',
          requireContext: false,
          builtIn: false,
        },
        {
          id: 'r1',
          name: 'Regex Confirm',
          enabled: true,
          mode: 'regex' as const,
          pattern: '^Proceed$',
          requireContext: false,
          builtIn: false,
        },
        {
          id: 'r-bad',
          name: 'Bad Regex',
          enabled: true,
          mode: 'regex' as const,
          pattern: '(a+)+',
          requireContext: false,
          builtIn: false,
        },
        {
          id: 's1',
          name: 'Selector',
          enabled: true,
          mode: 'selector' as const,
          pattern: '.picked-target',
          requireContext: false,
          builtIn: false,
        },
        {
          id: 's-bad',
          name: 'Bad Selector',
          enabled: true,
          mode: 'selector' as const,
          pattern: '[broken',
          requireContext: false,
          builtIn: false,
        },
        {
          id: 'empty',
          name: 'Empty',
          enabled: true,
          mode: 'exact' as const,
          pattern: '   ',
          requireContext: false,
          builtIn: false,
        },
      ],
    };

    expect(isNegativeLabel("Don't allow")).toBe(true);
    expect(isNegativeLabel('')).toBe(false);
    expect(matchCandidate(denyBtn, laxConfig)).toBeNull();
    expect(matchCandidate(allowBtn, laxConfig)?.rule.id).toBe('c1');

    const proceedBtn = document.createElement('button');
    proceedBtn.setAttribute('aria-label', 'Proceed');
    setElementRect(proceedBtn);
    shell.appendChild(proceedBtn);
    expect(getElementLabel(proceedBtn)).toBe('Proceed');
    expect(matchCandidate(proceedBtn, laxConfig)?.rule.id).toBe('r1');

    const pickedBtn = document.createElement('button');
    pickedBtn.className = 'picked-target';
    pickedBtn.title = 'Custom';
    setElementRect(pickedBtn);
    shell.appendChild(pickedBtn);
    expect(matchCandidate(pickedBtn, laxConfig)?.rule.id).toBe('s1');

    // Disabled rule + non-visible sibling + selector matching empty-label element + throwing matches()
    const emptySelectorBtn = document.createElement('button');
    emptySelectorBtn.className = 'picked-target';
    setElementRect(emptySelectorBtn);
    shell.appendChild(emptySelectorBtn);
    const extraLax = {
      strictContext: false,
      rules: [
        {
          id: 'off',
          name: 'Off',
          enabled: false,
          mode: 'exact' as const,
          pattern: 'Allow',
          requireContext: false,
          builtIn: false,
        },
        ...laxConfig.rules,
      ],
    };
    expect(matchCandidate(emptySelectorBtn, extraLax)?.label).toBe('.picked-target');

    const throwingMatchesBtn = document.createElement('button');
    throwingMatchesBtn.textContent = 'Trigger';
    setElementRect(throwingMatchesBtn);
    throwingMatchesBtn.matches = (() => {
      throw new Error('bad matches');
    }) as unknown as typeof throwingMatchesBtn.matches;
    shell.appendChild(throwingMatchesBtn);
    expect(matchCandidate(throwingMatchesBtn, { strictContext: false, rules: [laxConfig.rules[3]!] })).toBeNull();

    // Empty-pattern rule skipped on unmatched button; strictContext: false with requireContext: true
    const unmatchedBtn = createMaterialButton('Unmatched');
    shell.appendChild(unmatchedBtn);
    expect(matchCandidate(unmatchedBtn, laxConfig)).toBeNull();

    const isolatedCard = document.createElement('div');
    const ctxRequiredBtn = createMaterialButton('Allow');
    isolatedCard.appendChild(ctxRequiredBtn);
    document.body.appendChild(isolatedCard);
    expect(
      matchCandidate(ctxRequiredBtn, {
        strictContext: false,
        rules: [
          {
            id: 'req-ctx',
            name: 'Req Ctx',
            enabled: true,
            mode: 'exact',
            pattern: 'Allow',
            requireContext: true,
            builtIn: false,
          },
        ],
      }),
    ).toBeNull();

    // Non-visible negative sibling does not satisfy paired-decision context
    const hiddenSibWrap = document.createElement('div');
    const hiddenCancel = createMaterialButton('Cancel');
    setElementRect(hiddenCancel, { width: 0, height: 0 });
    const lonelyAllow = createMaterialButton('Allow');
    hiddenSibWrap.append(hiddenCancel, lonelyAllow);
    document.body.appendChild(hiddenSibWrap);
    expect(hasConfirmationContext(lonelyAllow)).toBe(false);

    // Disconnected element hits stepParentAcrossShadow null return; null textContent scope handled
    expect(hasConfirmationContext(document.createElement('button'))).toBe(false);
    const nullScope = document.createElement('div');
    Object.defineProperty(nullScope, 'textContent', { configurable: true, value: null });
    const nullScopeBtn = createMaterialButton('Allow');
    nullScope.appendChild(nullScopeBtn);
    document.body.appendChild(nullScope);
    expect(hasConfirmationContext(nullScopeBtn)).toBe(false);

    // Disabled / hidden / broken closest branch
    pickedBtn.disabled = true;
    expect(matchCandidate(pickedBtn, laxConfig)).toBeNull();
    pickedBtn.disabled = false;
    setElementRect(pickedBtn, { width: 0, height: 0 });
    expect(matchCandidate(pickedBtn, laxConfig)).toBeNull();

    const brokenCtxBtn = createMaterialButton('Allow');
    shell.appendChild(brokenCtxBtn);
    Object.defineProperty(brokenCtxBtn, 'closest', {
      configurable: true,
      value: () => {
        throw new Error('fail');
      },
    });
    expect(hasConfirmationContext(brokenCtxBtn)).toBe(false);
  });
});

describe('core/selector-generator & click-dispatcher', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('generates stable selectors preferring data-test-id, static id, aria-label, or bounded path', () => {
    const wrap = document.createElement('div');
    wrap.setAttribute('data-test-id', 'approval-card');

    const b1 = document.createElement('button');
    b1.setAttribute('data-test-id', 'allow-btn');
    wrap.appendChild(b1);
    document.body.appendChild(wrap);
    expect(generateStableSelector(b1)).toBe('button[data-test-id="allow-btn"]');

    const b2 = document.createElement('button');
    b2.id = 'confirm-submit';
    wrap.appendChild(b2);
    expect(generateStableSelector(b2)).toBe('#confirm-submit');

    const b3 = document.createElement('button');
    b3.id = 'mat-mdc-button-12';
    b3.setAttribute('aria-label', 'Approve action');
    wrap.appendChild(b3);
    expect(generateStableSelector(b3)).toBe('button[aria-label="Approve action"]');

    const b4 = document.createElement('button');
    b4.className = '_ngcontent-abc-1 ng-star-inserted primary-confirm';
    wrap.appendChild(b4);
    const otherPrimary = document.createElement('button');
    otherPrimary.className = 'primary-confirm';
    document.body.appendChild(otherPrimary);
    const pathSel = generateStableSelector(b4);
    expect(pathSel).toContain('div[data-test-id="approval-card"]');
    expect(pathSel).toContain('button.primary-confirm');
    expect(pathSel).not.toContain('_ngcontent');

    // Non-unique test-id / static id / aria-label fall through; >2 stable classes capped at 2
    const origCss = globalThis.CSS;
    (globalThis as Record<string, unknown>).CSS = {
      escape: (v: string) => v.replace(/([^a-zA-Z0-9_-])/g, '\\$1'),
    };
    const dup1 = document.createElement('button');
    dup1.setAttribute('data-test-id', 'dup-tid');
    dup1.id = 'dup-id';
    dup1.setAttribute('aria-label', 'Dup Label');
    dup1.className = 'cls-a cls-b cls-c';
    const dup2 = document.createElement('button');
    dup2.setAttribute('data-test-id', 'dup-tid');
    dup2.id = 'dup-id';
    dup2.setAttribute('aria-label', 'Dup Label');
    dup2.className = 'cls-a cls-b cls-c';
    document.body.appendChild(dup1);
    document.body.appendChild(dup2);
    expect(document.querySelectorAll('button[data-test-id="dup-tid"]').length).toBe(2);
    expect(generateStableSelector(dup1)).toBe('button.cls-a.cls-b');

    // Throwing doc.querySelectorAll hits isUniqueInDoc catch path; body fallback returns tag
    const throwingDoc = {
      querySelectorAll: () => {
        throw new Error('invalid query');
      },
    } as unknown as Document;
    expect(generateStableSelector(dup1, throwingDoc)).toBe('button.cls-a.cls-b');
    expect(generateStableSelector(document.body, throwingDoc)).toBe('body');

    // Fallback when CSS.escape is absent
    (globalThis as Record<string, unknown>).CSS = undefined;
    const bare = document.createElement('span');
    document.body.appendChild(bare);
    expect(generateStableSelector(bare)).toBe('span');
    (globalThis as Record<string, unknown>).CSS = origCss;
  });

  it('dispatches pointer/mouse/click events safely and handles inactive or throwing elements', () => {
    const origPointer = globalThis.PointerEvent;
    class FakePointerEvent extends MouseEvent {}
    (globalThis as Record<string, unknown>).PointerEvent = FakePointerEvent;

    const btn = createMaterialButton('Allow');
    expect(dispatchSafeClick(btn).ok).toBe(false);

    document.body.appendChild(btn);
    const events: string[] = [];
    btn.addEventListener('pointerdown', () => events.push('pointerdown'));
    btn.addEventListener('mousedown', () => events.push('mousedown'));
    btn.addEventListener('pointerup', () => events.push('pointerup'));
    btn.addEventListener('mouseup', () => events.push('mouseup'));
    btn.addEventListener('click', () => events.push('click'));

    expect(dispatchSafeClick(btn)).toEqual({ ok: true });
    expect(events).toEqual(['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']);

    const throwBtn = createMaterialButton('Allow');
    document.body.appendChild(throwBtn);
    throwBtn.focus = () => {
      throw new Error('focus err');
    };
    throwBtn.click = () => {
      throw new Error('click threw');
    };
    expect(dispatchSafeClick(throwBtn)).toEqual({ ok: false, error: 'click threw' });

    const throwNonErrorBtn = createMaterialButton('Allow');
    document.body.appendChild(throwNonErrorBtn);
    throwNonErrorBtn.click = () => {
      throw 'non-error';
    };
    expect(dispatchSafeClick(throwNonErrorBtn)).toEqual({
      ok: false,
      error: 'Failed to dispatch click.',
    });

    // Environment without PointerEvent
    (globalThis as Record<string, unknown>).PointerEvent = undefined;
    const fallbackBtn = createMaterialButton('Allow');
    document.body.appendChild(fallbackBtn);
    const clickSpy = vi.fn();
    fallbackBtn.addEventListener('click', clickSpy);
    expect(dispatchSafeClick(fallbackBtn)).toEqual({ ok: true });
    expect(clickSpy).toHaveBeenCalledTimes(1);
    (globalThis as Record<string, unknown>).PointerEvent = origPointer;
  });

  it('covers non-interactive shadow inner buttons, SVG role=button nodes, and CSS.escape fallback', () => {
    const shell = createGeminiShell();
    const host = document.createElement('gem-button');
    const sr = host.attachShadow({ mode: 'open' });
    const disabledInner = document.createElement('button');
    disabledInner.disabled = true;
    sr.appendChild(disabledInner);
    shell.appendChild(host);
    expect(resolveClickableTarget(host)).toBe(host);

    const svgBtn = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svgBtn.setAttribute('role', 'button');
    shell.appendChild(svgBtn);
    expect(collectActionCandidates(shell)).not.toContain(svgBtn as unknown as HTMLElement);
    expect(collectActionCandidates(shell, ['[[[invalid'])).not.toContain(svgBtn as unknown as HTMLElement);

    const origCss = (globalThis as Record<string, unknown>).CSS;
    try {
      (globalThis as Record<string, unknown>).CSS = undefined;
      const target = document.createElement('button');
      target.id = 'custom:btn.1';
      shell.appendChild(target);
      expect(generateStableSelector(target, document)).toContain('custom\\:btn\\.1');
    } finally {
      (globalThis as Record<string, unknown>).CSS = origCss;
    }
  });
});
