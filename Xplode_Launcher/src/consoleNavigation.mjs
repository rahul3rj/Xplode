export function nextDirectionalElement(current, candidates, direction) {
  if (!current || !candidates.length) return candidates[0] || null;
  const from = current.getBoundingClientRect();
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best = null;
  let bestScore = Infinity;
  for (const element of candidates) {
    if (element === current) continue;
    const rect = element.getBoundingClientRect();
    const dx = rect.left + rect.width / 2 - cx;
    const dy = rect.top + rect.height / 2 - cy;
    const primary = direction === "left" ? -dx : direction === "right" ? dx : direction === "up" ? -dy : dy;
    const secondary = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    if (primary <= 1) continue;
    const score = primary + secondary * 2.5 + (secondary > primary * 2 ? secondary : 0);
    if (score < bestScore) { best = element; bestScore = score; }
  }
  return best;
}

export function consoleNavigationTarget(current, candidates, direction) {
  const railItems = candidates.filter((element) => element.classList?.contains("xconsole-game"));
  const index = railItems.indexOf(current);
  if (index !== -1 && (direction === "left" || direction === "right")) {
    return railItems[(index + (direction === "right" ? 1 : -1) + railItems.length) % railItems.length];
  }
  const choices = index !== -1 ? candidates.filter((element) => !railItems.includes(element)) : candidates;
  const next = nextDirectionalElement(current, choices, direction);
  return index === -1 && railItems.includes(next) ? (railItems.find((element) => element.classList?.contains("is-selected")) || railItems[0]) : next;
}

export function createRepeatGate(firstDelay = 350, repeatDelay = 120) {
  const held = new Map();
  return (action, down, now, repeat = false) => {
    if (!down) { held.delete(action); return false; }
    if (!held.has(action)) { held.set(action, now + firstDelay); return true; }
    if (repeat && now >= held.get(action)) { held.set(action, now + repeatDelay); return true; }
    return false;
  };
}

export function visibleFocusable(root) {
  if (!root) return [];
  return [...root.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
    .filter((element) => element.getAttribute("tabindex") !== "-1" && !element.closest('[inert], [hidden], [aria-hidden="true"]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden");
}
