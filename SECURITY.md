# Security Policy

## Scope & Privacy Guarantees

- **Local-only execution**: Gemini-Task-Auto makes zero network requests and stores all configuration and audit events locally via `chrome.storage`.
- **Origin isolation**: Content scripts run exclusively on `https://gemini.google.com/*`.
- **Safe defaults & defenses**:
  - Denies negative/cancel labels (`Don't allow`, `Cancel`, `Deny`, `Decline`, `Reject`) even with custom rules.
  - Excludes user input fields, user message history, navigation sidebars, and code blocks.
  - Validates custom regex rules against ReDoS nested quantifiers and strips prototype-pollution keys during JSON backup import.
  - Enforces a sliding-window burst circuit breaker to halt runaway prompt loops.

## Reporting a Vulnerability

Please report security issues privately through GitHub Security Advisories on this repository rather than opening a public issue. Include reproduction steps and affected versions so a fix can be verified and released promptly.
