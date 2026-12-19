// Functions that run INSIDE a page: Playwright passes them to page.evaluate, Ardia gets them as `(<source>)(<json arg>)` through `ardia browse eval`. They close over nothing.

/**
 * Blurs personal data in the open page: every email and phone number in the text, every input that holds one, every mailto: and tel: link, and (with `mark`) every list or table row
 * and every player heading whose text lacks the mark of the throwaway data (staging holds a copy of production: real names). Idempotent. Answers how many nodes it blurred.
 */
export function blurPage(options) {
  const style = "filter: blur(7px) !important; user-select: none;";
  const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g, phone = /\+?\d[\d\s().-]{7,}\d/g;
  let count = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: node => {
    const parent = node.parentElement;
    if (!parent || /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA)$/.test(parent.tagName) || parent.closest("[data-pii]")) return NodeFilter.FILTER_REJECT;
    email.lastIndex = 0; phone.lastIndex = 0;
    return email.test(node.nodeValue ?? "") || phone.test(node.nodeValue ?? "") ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
  } });
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const node of nodes) {
    const text = node.nodeValue ?? "", fragment = document.createDocumentFragment();
    const hits = [...text.matchAll(email), ...text.matchAll(phone)].sort((a, b) => a.index - b.index);
    let at = 0;
    for (const hit of hits) {
      if (hit.index < at) continue;
      fragment.append(document.createTextNode(text.slice(at, hit.index)));
      const span = document.createElement("span"); span.dataset.pii = "1"; span.setAttribute("style", style); span.textContent = hit[0]; fragment.append(span);
      at = hit.index + hit[0].length; count++;
    }
    fragment.append(document.createTextNode(text.slice(at)));
    node.replaceWith(fragment);
  }
  for (const input of document.querySelectorAll("input, textarea")) {
    if (input.type === "password" || input.type === "file" || input.type === "checkbox" || input.type === "radio") continue;
    const value = String(input.value ?? "");
    email.lastIndex = 0; phone.lastIndex = 0;
    if (input.type === "email" || input.type === "tel" || email.test(value) || phone.test(value)) { input.setAttribute("style", `${input.getAttribute("style") ?? ""};${style}`); count++; }
  }
  for (const link of document.querySelectorAll('a[href^="mailto:"], a[href^="tel:"], a[href^="https://wa.me"]')) { link.setAttribute("style", `${link.getAttribute("style") ?? ""};${style}`); count++; }
  if (options?.mark) {
    const mark = String(options.mark).toLowerCase();
    for (const item of document.querySelectorAll("tbody tr, [role='row']:not(:has(th)), .ds-thread-list li, .activity-log li, .player-name-link")) {
      const text = (item.textContent ?? "").toLowerCase();
      if (text.trim() && !text.includes(mark) && !item.querySelector("[data-keep]")) { item.setAttribute("style", `${item.getAttribute("style") ?? ""};${style}`); count++; }
    }
  }
  return count;
}

/** The facts of one approvals record: where the fold is, how often each fact shows, the page height and the visible controls. `facts`: { status, amount, expiry, package, reference }. */
export function measureRecord(facts) {
  const main = document.querySelector("main") || document.body;
  const visible = el => { const box = el.getBoundingClientRect(), css = getComputedStyle(el); return box.width > 0 && box.height > 0 && css.visibility !== "hidden" && css.display !== "none"; };
  const norm = text => (text || "").replace(/\s+/g, " ").trim();
  const text = norm(main.innerText);
  const subCount = needle => needle ? text.split(needle).length - 1 : 0;
  const all = [...main.querySelectorAll("*")].filter(visible);
  // leaf: the smallest visible elements whose text IS the fact (or starts with it plus " ·"), so list prices and prose do not count as the fact itself.
  const leafOf = (needle, mode) => !needle ? [] : all.filter(el => {
    const own = norm(el.innerText);
    if (!own) return false;
    const hit = mode === "exact" ? own === needle : own === needle || own.startsWith(`${needle} ·`) || own.startsWith(`${needle} (`);
    return hit && ![...el.children].some(child => visible(child) && (mode === "exact" ? norm(child.innerText) === needle : norm(child.innerText) === needle || norm(child.innerText).startsWith(`${needle} ·`)));
  });
  const boxOf = needle => {
    const el = all.find(candidate => norm(candidate.innerText).includes(needle) && ![...candidate.children].some(child => visible(child) && norm(child.innerText).includes(needle)));
    if (!el) return null;
    const box = el.getBoundingClientRect();
    return { top: Math.round(box.top + scrollY), bottom: Math.round(box.bottom + scrollY), inFold: box.bottom <= innerHeight && box.top >= 0 };
  };
  const fold = { status: facts.status ? boxOf(facts.status) : null, expiry: facts.expiry ? boxOf(facts.expiry) : null };
  const due = all.filter(el => /^(Amount due now|Paid in full|First payment received)\b/.test(norm(el.innerText)) && norm(el.innerText).includes(facts.amount)).sort((a, b) => norm(a.innerText).length - norm(b.innerText).length)[0];
  if (due) { const box = due.getBoundingClientRect(); fold.amountDue = { top: Math.round(box.top + scrollY), inFold: box.bottom <= innerHeight && box.top >= 0 }; } else fold.amountDue = null;
  const next = document.querySelector("[data-next-action]");
  if (next) { const box = next.getBoundingClientRect(); fold.nextAction = { label: norm(next.innerText), inFold: box.bottom <= innerHeight && box.top >= 0, top: Math.round(box.top + scrollY) }; } else fold.nextAction = null;
  const counts = {
    expiry: { text: subCount(facts.expiry), leaf: leafOf(facts.expiry, "start").length }, package: { text: subCount(facts.package), leaf: leafOf(facts.package, "start").length },
    reference: { text: subCount(facts.reference), leaf: leafOf(facts.reference, "exact").length }, amount: { text: subCount(facts.amount), leaf: leafOf(facts.amount, "exact").length },
  };
  const scrollers = [...document.querySelectorAll("*")].filter(el => { const css = getComputedStyle(el); return (css.overflowY === "auto" || css.overflowY === "scroll") && el.scrollHeight > el.clientHeight + 5; }).map(el => el.scrollHeight);
  const controls = [...main.querySelectorAll("button, a[href], [role=tab], summary")].filter(visible).filter(el => !el.disabled).map(el => norm(el.innerText || el.getAttribute("aria-label")));
  // A design-system progress ring (the readiness ring beside the status) is a chart the component draws, not an icon: it is counted apart.
  const svgs = [...document.querySelectorAll("main svg")].map(svg => ({ box: svg.getAttribute("viewBox") ?? "", ring: !!svg.closest(".ds-ring") }));
  return {
    viewport: [innerWidth, innerHeight], pageHeight: Math.max(document.documentElement.scrollHeight, ...scrollers, 0), domNodesMain: main.querySelectorAll("*").length,
    fold, counts, formsOpen: [...main.querySelectorAll("form")].filter(visible).length, inputsVisible: [...main.querySelectorAll("input,textarea,select")].filter(visible).length,
    controls, svgCount: svgs.length, svgRings: svgs.filter(svg => svg.ring).length, svgNotPhosphor: svgs.filter(svg => !svg.ring && svg.box !== "0 0 256 256").length,
  };
}

/** The labels a container shows, one per control: label elements, legends, headings and definition terms (the rows of a Player detail tab). */
export function labelsOf(selector) {
  const root = document.querySelector(selector);
  if (!root) return null;
  const visible = el => { const box = el.getBoundingClientRect(); return box.width > 0 && box.height > 0; };
  return [...root.querySelectorAll("label, legend, dt, .ds-selection__label")].filter(visible).map(node => (node.textContent ?? "").replace(/\s*\*$/, "").replace(/\s+/g, " ").trim()).filter(Boolean);
}

/** Where the "Next action" tile and the next-action button (data-next-action) of an approvals record sit: top in px and whether the whole element is in the first screen. */
export function nextActionBox() {
  const norm = text => (text || "").replace(/\s+/g, " ").trim();
  const box = el => { const rect = el.getBoundingClientRect(); return { top: Math.round(rect.top + scrollY), inFold: rect.top >= 0 && rect.bottom <= innerHeight }; };
  const label = [...document.querySelectorAll("main *")].find(el => !el.children.length && norm(el.textContent) === "Next action");
  const button = document.querySelector("[data-next-action]");
  return { tile: label ? { ...box(label.parentElement ?? label), text: norm((label.parentElement ?? label).innerText) } : null, button: button ? { ...box(button), label: norm(button.innerText) } : null };
}
