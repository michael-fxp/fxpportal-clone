// In-page helper passed to Playwright page.evaluate or Ardia eval. Closes over nothing.

/**
 * Blurs any personal data in the open page that does not belong to our synthetic e738verify fixtures:
 * - emails not containing the prefix (e.g. e738verify)
 * - phone numbers not matching the synthetic fixture phone
 * - list/table rows and activity items not containing the throwaway mark (e.g. E738 Verify)
 */
export function blurPage(options) {
  const style = "filter: blur(7px) !important; user-select: none;";
  const prefix = String(options?.prefix ?? "e738verify").toLowerCase();
  const mark = String(options?.mark ?? "E738 Verify").toLowerCase();
  const allowedDigits = new Set((options?.allowedPhones ?? []).map(p => String(p).replace(/\D/g, "")).filter(Boolean));
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
  const phone = /\+?\d[\d\s().-]{7,}\d/g;
  const isSyntheticHit = text => {
    const lower = text.toLowerCase();
    if (lower.includes(prefix)) return true;
    const digits = text.replace(/\D/g, "");
    return digits.length >= 8 && allowedDigits.has(digits);
  };
  let count = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: node => {
      const parent = node.parentElement;
      if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(parent.tagName) || parent.closest("[data-pii]")) return NodeFilter.FILTER_REJECT;
      email.lastIndex = 0; phone.lastIndex = 0;
      const val = node.nodeValue ?? "";
      return email.test(val) || phone.test(val) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue ?? "";
    const hits = [...text.matchAll(email), ...text.matchAll(phone)].sort((a, b) => a.index - b.index);
    const toBlur = hits.filter(hit => !isSyntheticHit(hit[0]));
    if (!toBlur.length) continue;
    const fragment = document.createDocumentFragment();
    let at = 0;
    for (const hit of toBlur) {
      if (hit.index < at) continue;
      fragment.append(document.createTextNode(text.slice(at, hit.index)));
      const span = document.createElement("span");
      span.dataset.pii = "1";
      span.setAttribute("style", style);
      span.textContent = hit[0];
      fragment.append(span);
      at = hit.index + hit[0].length;
      count++;
    }
    fragment.append(document.createTextNode(text.slice(at)));
    node.replaceWith(fragment);
  }
  for (const link of document.querySelectorAll('a[href^="mailto:"], a[href^="tel:"], a[href^="https://wa.me"]')) {
    const combined = `${link.getAttribute("href") ?? ""} ${link.textContent ?? ""}`;
    if (!isSyntheticHit(combined)) {
      link.setAttribute("style", `${link.getAttribute("style") ?? ""};${style}`);
      count++;
    }
  }
  for (const item of document.querySelectorAll("tbody tr, [role='row']:not(:has(th)), .ds-thread-list li, .fxp-bell__list a, .fxp-notices-list a")) {
    // Keep evidence log / activity rows on an e738verify page (the page h1 has the mark).
    const h1 = (document.querySelector("h1")?.textContent ?? "").toLowerCase();
    const isActivityRow = !!item.closest("#review-activity");
    if (isActivityRow && h1.includes(mark)) continue;
    const text = (item.textContent ?? "").toLowerCase();
    if (text.trim() && !text.includes(mark) && !text.includes(prefix)) {
      item.setAttribute("style", `${item.getAttribute("style") ?? ""};${style}`);
      count++;
    }
  }
  return count;
}
