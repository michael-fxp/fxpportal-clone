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
