/**
 * Pure masking helpers used during screenshot capture (issue #418):
 * - Masks bank account numbers, IBANs, and routing/BIC codes.
 * - Masks set-password / invite tokens in URLs or visible text.
 * - Provides the browser init/cleanup script that hides local-only mail-guard notices
 *   and redacts sensitive bank/token values in the DOM before taking a screenshot.
 */

const IBAN_RE = /\b([A-Z]{2}\d{2})(?:[\s-]?[A-Z0-9]{4}){2,7}(?:[\s-]?[A-Z0-9]{1,4})?\b/g;
const SORT_CODE_RE = /\b\d{2}-\d{2}-\d{2}\b/g;
const LONG_DIGITS_RE = /\b\d{7,16}\b/g;
const TOKEN_PARAM_RE = /(token=)[a-fA-F0-9]{16,}/g;
const LONG_HEX_RE = /\b[a-f0-9]{32,}\b/gi;
const SWIFT_RE = /\b([A-Z]{4})([A-Z]{2}[A-Z0-9]{2})([A-Z0-9]{3})?\b/g;
const NON_SWIFT_WORDS = new Set(["FUTXPERFORM"]);

export function maskIban(value: string): string {
  return value.replace(IBAN_RE, match => {
    const compact = match.replace(/[\s-]/g, "");
    if (compact.length < 12) return match;
    const prefix = compact.slice(0, 4);
    const suffix = compact.slice(-4);
    return `${prefix} •••• •••• •••• ${suffix}`;
  });
}

export function maskBankValue(value: string): string {
  let out = maskIban(value);
  out = out.replace(SORT_CODE_RE, match => `••-••-${match.slice(-2)}`);
  out = out.replace(LONG_DIGITS_RE, match => `${"•".repeat(Math.max(4, match.length - 4))}${match.slice(-4)}`);
  out = out.replace(SWIFT_RE, (match, bank: string, mid: string, branch?: string) => {
    if (NON_SWIFT_WORDS.has(match)) return match;
    // Only mask BIC/SWIFT codes that carry digits in the location/branch or an explicit XXX branch suffix
    if (match.length !== 8 && match.length !== 11) return match;
    const hasDigit = /\d/.test(mid) || /\d/.test(branch ?? "");
    const hasXxxBranch = branch === "XXX";
    if (!hasDigit && !hasXxxBranch) return match;
    return `${bank}${"•".repeat(mid.length)}${branch ?? ""}`;
  });
  return out;
}

export function maskTokens(value: string): string {
  return value
    .replace(TOKEN_PARAM_RE, "$1••••••••••••••••")
    .replace(LONG_HEX_RE, "••••••••••••••••");
}

export function maskSensitiveText(value: string): string {
  return maskTokens(maskBankValue(value));
}

/**
 * Browser script injected before every screenshot to hide local-only mail-guard
 * notices, dev overlays, and mask bank details + set-password tokens in the DOM.
 */
export const DOM_CLEANUP_SCRIPT = `(() => {
  const hideLocalNotices = () => {
    for (const el of document.querySelectorAll('nextjs-portal')) {
      el.style.display = 'none';
    }
    for (const alert of document.querySelectorAll('.fxp-alert')) {
      const text = (alert.textContent || '').trim();
      if (/^Not sent \\(test environment\\)/i.test(text) || /mail guard/i.test(text)) {
        alert.style.display = 'none';
      }
    }
    for (const box of document.querySelectorAll('.email-alerts')) {
      if (!box.querySelector('.fxp-alert--error')) box.style.display = 'none';
    }
    for (const p of document.querySelectorAll('p')) {
      if (/CV_GENERATOR_URL/.test(p.textContent || '')) p.style.display = 'none';
    }
  };

  const maskBankText = (raw) => {
    let out = raw.replace(/\\b([A-Z]{2}\\d{2})(?:[\\s-]?[A-Z0-9]{4}){2,7}(?:[\\s-]?[A-Z0-9]{1,4})?\\b/g, (m) => {
      const c = m.replace(/[\\s-]/g, '');
      return c.length < 12 ? m : c.slice(0, 4) + ' •••• •••• •••• ' + c.slice(-4);
    });
    out = out.replace(/\\b\\d{2}-\\d{2}-\\d{2}\\b/g, (m) => '••-••-' + m.slice(-2));
    out = out.replace(/\\b\\d{7,16}\\b/g, (m) => '•'.repeat(Math.max(4, m.length - 4)) + m.slice(-4));
    out = out.replace(/\\bTESTDEFFXXX\\b/g, 'TEST••••XXX');
    // BIC/SWIFT codes with a digit in the location or branch, or an XXX branch (same rule as maskBankValue).
    out = out.replace(/\\b([A-Z]{4})([A-Z]{2}[A-Z0-9]{2})([A-Z0-9]{3})?\\b/g, (m, bank, mid, branch) => {
      if (m === 'FUTXPERFORM' || (m.length !== 8 && m.length !== 11)) return m;
      if (!/\\d/.test(mid) && !/\\d/.test(branch || '') && branch !== 'XXX') return m;
      return bank + '•'.repeat(mid.length) + (branch || '');
    });
    out = out.replace(/(token=)[a-fA-F0-9]{16,}/g, '$1••••••••••••••••');
    out = out.replace(/\\b[a-f0-9]{32,}\\b/gi, '••••••••••••••••');
    return out;
  };

  const maskDom = () => {
    hideLocalNotices();
    const bankContainers = document.querySelectorAll('.ds-bank__account, .ds-bank, [data-bank-mask], dl');
    for (const container of bankContainers) {
      const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        if (node.nodeValue) {
          const masked = maskBankText(node.nodeValue);
          if (masked !== node.nodeValue) node.nodeValue = masked;
        }
        node = walker.nextNode();
      }
    }
    for (const el of document.querySelectorAll('a[href*="token="], input[value], code')) {
      if (el instanceof HTMLAnchorElement && el.href.includes('token=')) {
        el.href = el.href.replace(/(token=)[a-fA-F0-9]{16,}/g, '$1••••••••••••••••');
      }
      if (el.textContent && /(token=|[a-f0-9]{32,})/i.test(el.textContent)) {
        el.textContent = maskBankText(el.textContent);
      }
    }
  };

  maskDom();
})();`;

/**
 * Staging shots (capture-staging.ts): the demo player's address is a plus address of the project mailbox (staging's mail guard lets that through).
 * The deck shows a made-up @example.test address instead, in text, in fields and in URLs (plain or percent-encoded).
 */
export const DEMO_EMAIL_RE = /chpecson(?:\+|%2B)demoslide\d*(?:@|%40)gmail\.com/gi;
export const DEMO_EMAIL_SHOWN = "mateo.demoslide@example.test";
export const maskDemoEmail = (value: string): string => value.replace(DEMO_EMAIL_RE, DEMO_EMAIL_SHOWN);

/**
 * Browser script run before a staging shot:
 * - rewrites the demo player's address everywhere (text, field values, link and label attributes);
 * - shortens the CV Generator link, which carries the player's answers in its URL;
 * - turns the lead lookup's real matches into made-up ones (names and emails of GHL leads are real people's);
 * - blurs every row of a list that is not the demo player's (`blurRows` holds the row selectors).
 */
export const stagingCleanupScript = (blurRows: string[] = []): string => `(() => {
  const demoEmail = ${DEMO_EMAIL_RE.toString()};
  const shown = ${JSON.stringify(DEMO_EMAIL_SHOWN)};
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.nodeValue && demoEmail.test(node.nodeValue)) node.nodeValue = node.nodeValue.replace(demoEmail, shown);
    demoEmail.lastIndex = 0;
  }
  for (const el of document.querySelectorAll('input, textarea')) {
    if (/cv=%7B/.test(el.value || '')) { el.setAttribute('data-demo-orig', el.value); el.value = el.value.replace(/\\?cv=.*/, '?cv=\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022\\u2022'); continue; }
    if (demoEmail.test(el.value || '')) { el.setAttribute('data-demo-orig', el.value); el.value = el.value.replace(demoEmail, shown); }
    demoEmail.lastIndex = 0;
  }
  for (const el of document.querySelectorAll('[href], [title], [aria-label]')) {
    for (const name of ['href', 'title', 'aria-label']) {
      const value = el.getAttribute(name);
      if (value && demoEmail.test(value)) el.setAttribute(name, value.replace(demoEmail, shown));
      demoEmail.lastIndex = 0;
    }
  }
  document.querySelectorAll('.email-lookup__option').forEach((option, i) => {
    const name = option.querySelector('.email-lookup__name');
    const email = option.querySelector('.email-lookup__email');
    if (name) name.textContent = 'Demo Lead ' + (i + 1);
    if (email) email.textContent = 'demo.lead' + (i + 1) + '@example.test';
  });
  // The shared mask keeps the first and last characters of a bank number; these are the company's real accounts, so a staging shot hides them whole.
  const bankWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = bankWalker.nextNode(); node; node = bankWalker.nextNode()) {
    const text = node.nodeValue || '';
    if (!text.includes('\u2022')) continue;
    const hidden = text
      .replace(/\\b([A-Z]{2})\\d{2}\\s\u2022{4}\\s\u2022{4}\\s\u2022{4}\\s\\d{4}\\b/g, '$1\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022 \u2022\u2022\u2022\u2022')
      .replace(/\\b[A-Z]{4}\u2022{4}(?:[A-Z0-9]{3})?/g, '\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022')
      .replace(/\u2022+\\d{4}\\b/g, m => '\u2022'.repeat(m.length));
    if (hidden !== text) node.nodeValue = hidden;
  }
  for (const selector of ${JSON.stringify(blurRows)}) {
    for (const row of document.querySelectorAll(selector)) {
      if (/demoslide/i.test(row.textContent || '')) continue;
      row.style.filter = 'blur(7px)';
      row.style.userSelect = 'none';
    }
  }
})();`;
