import {useEffect} from 'react';

interface UseTvSpatialNavigationOptions {
  onBack?: () => void;
  disabled?: boolean;
}

const FOCUSABLE_SELECTOR = [
  '.tv-focusable',
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[role="button"]:not([aria-disabled="true"])',
  '[role="tab"]:not([aria-disabled="true"])',
  '[role="menuitem"]:not([aria-disabled="true"])',
  '[role="link"]:not([aria-disabled="true"])',
  '[role="slider"]:not([aria-disabled="true"])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function isElementVisible(el: HTMLElement): boolean {
  if ((el as HTMLButtonElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.closest('[aria-hidden="true"], [hidden], [inert]')) return false;
  if (el.tabIndex < 0 && !el.classList.contains('tv-focusable')) return false;

  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.opacity === '0' ||
    style.pointerEvents === 'none'
  ) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  return rect.width >= 6 && rect.height >= 6;
}

function getActiveScopeRoot(): HTMLElement {
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]'),
  ).filter(isElementVisible);
  if (dialogs.length > 0) {
    return dialogs[dialogs.length - 1];
  }
  return document.body;
}

function findScrollableRow(el: HTMLElement): HTMLElement | null {
  return el.closest<HTMLElement>('[data-tv-row="true"], [role="tablist"], nav, header, [data-tv-group="true"]');
}

function isHorizontallyInContainerView(el: HTMLElement, container: HTMLElement): boolean {
  const cr = container.getBoundingClientRect();
  const er = el.getBoundingClientRect();
  return er.right > cr.left - 16 && er.left < cr.right + 16;
}

function collectCandidates(scope: HTMLElement): HTMLElement[] {
  const raw = Array.from(scope.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  const unique = new Set<HTMLElement>();
  const result: HTMLElement[] = [];

  for (const el of raw) {
    if (unique.has(el)) continue;
    const playerUi = el.closest<HTMLElement>('[data-player-ui="true"]');
    if (playerUi && el.closest('[data-player-controls-active="false"]')) {
      continue;
    }
    if (!isElementVisible(el)) continue;
    unique.add(el);
    result.push(el);
  }
  return result;
}

function scoreDirectionalCandidate(
  activeRect: DOMRect,
  candidateRect: DOMRect,
  dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight',
): number {
  const cx = activeRect.left + activeRect.width / 2;
  const cy = activeRect.top + activeRect.height / 2;
  const nx = candidateRect.left + candidateRect.width / 2;
  const ny = candidateRect.top + candidateRect.height / 2;
  const dx = nx - cx;
  const dy = ny - cy;

  const overlapX =
    Math.min(activeRect.right, candidateRect.right) -
    Math.max(activeRect.left, candidateRect.left);
  const overlapY =
    Math.min(activeRect.bottom, candidateRect.bottom) -
    Math.max(activeRect.top, candidateRect.top);

  let primary = 0;
  let secondary = 0;
  let overlapBonus = 0;

  if (dir === 'ArrowRight') {
    if (dx <= 4) return Number.POSITIVE_INFINITY;
    primary = dx;
    secondary = Math.abs(dy);
    if (overlapY > 4) overlapBonus = -280;
  } else if (dir === 'ArrowLeft') {
    if (dx >= -4) return Number.POSITIVE_INFINITY;
    primary = -dx;
    secondary = Math.abs(dy);
    if (overlapY > 4) overlapBonus = -280;
  } else if (dir === 'ArrowDown') {
    if (dy <= 4) return Number.POSITIVE_INFINITY;
    primary = dy;
    secondary = Math.abs(dx);
    if (overlapX > 4) overlapBonus = -240;
  } else {
    if (dy >= -4) return Number.POSITIVE_INFINITY;
    primary = -dy;
    secondary = Math.abs(dx);
    if (overlapX > 4) overlapBonus = -240;
  }

  return (
    primary +
    secondary * (dir === 'ArrowLeft' || dir === 'ArrowRight' ? 3.0 : 1.85) +
    overlapBonus
  );
}

function focusElementSmoothly(el: HTMLElement) {
  try {
    el.focus({preventScroll: true});
  } catch {
    el.focus();
  }

  // RTL-safe horizontal scroll inside any carousel, tab bar, or scrollable shelf
  const row = el.closest<HTMLElement>('[data-tv-row="true"], [role="tablist"], .overflow-x-auto');
  if (row && row.scrollWidth > row.clientWidth + 4) {
    try {
      const rr = row.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const deltaX = er.left + er.width / 2 - (rr.left + rr.width / 2);
      if (Math.abs(deltaX) > 18) {
        row.scrollBy({left: deltaX, behavior: 'smooth'});
      }
    } catch {
      try {
        el.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
      } catch {
        // Ignore legacy WebView scroll option errors
      }
    }
  }

  // Vertical safe-zone alignment (keeps focused item clear of sticky header & mobile/TV dock)
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight;
  const topSafe = 96;
  const bottomSafe = 104;
  if (rect.top < topSafe || rect.bottom > vh - bottomSafe) {
    const targetTop = Math.max(
      0,
      window.scrollY + rect.top - Math.max(topSafe, (vh - rect.height) / 2),
    );
    window.scrollTo({top: targetTop, behavior: 'smooth'});
  }
}

function normalizeDirectionalKey(e: KeyboardEvent): 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight' | null {
  if (
    e.key === 'ArrowUp' ||
    e.key === 'ArrowDown' ||
    e.key === 'ArrowLeft' ||
    e.key === 'ArrowRight'
  ) {
    return e.key;
  }
  switch (e.keyCode) {
    case 19:
    case 38:
      return 'ArrowUp';
    case 20:
    case 40:
      return 'ArrowDown';
    case 21:
    case 37:
      return 'ArrowLeft';
    case 22:
    case 39:
      return 'ArrowRight';
    default:
      return null;
  }
}

export function useTvSpatialNavigation({onBack, disabled = false}: UseTvSpatialNavigationOptions) {
  useEffect(() => {
    if (disabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      const isTextInput =
        tag === 'INPUT' || tag === 'TEXTAREA' || target?.isContentEditable === true;

      // Support Android TV / Google TV / Fire TV remote Back keys
      if (
        e.key === 'BrowserBack' ||
        e.key === 'GoBack' ||
        e.key === 'XF86Back' ||
        e.key === 'Escape' ||
        (!isTextInput && e.key === 'Backspace') ||
        e.keyCode === 4
      ) {
        if (
          document.fullscreenElement ||
          document.querySelector('[data-player-fullscreen-active="true"]')
        ) {
          return;
        }
        // If inside a text input and pressing Escape, blur first before navigating back
        if (isTextInput && e.key === 'Escape' && target) {
          target.blur();
          e.preventDefault();
          return;
        }
        if (onBack) {
          e.preventDefault();
          onBack();
        }
        return;
      }

      // Remote Search shortcut button
      if (!isTextInput && (e.key === 'Search' || e.keyCode === 84)) {
        const searchBtn = document.querySelector<HTMLElement>('[aria-label="بحث"]');
        if (searchBtn) {
          e.preventDefault();
          searchBtn.click();
          return;
        }
      }

      // Support TV remote OK / Center / Select / D-pad center on non-native interactive roles
      if (
        !isTextInput &&
        (e.key === 'Enter' ||
          e.key === 'Select' ||
          e.key === 'Accept' ||
          e.keyCode === 23 ||
          e.keyCode === 66) &&
        target &&
        tag !== 'BUTTON' &&
        tag !== 'A' &&
        tag !== 'SELECT' &&
        tag !== 'SUMMARY' &&
        (target.getAttribute('role') === 'button' ||
          target.getAttribute('role') === 'tab' ||
          target.getAttribute('role') === 'menuitem' ||
          target.getAttribute('role') === 'link')
      ) {
        e.preventDefault();
        target.click();
        return;
      }

      // ChannelUp / ChannelDown / PageUp / PageDown fast vertical scroll
      if (
        !isTextInput &&
        (e.key === 'ChannelUp' ||
          e.key === 'PageUp' ||
          e.key === 'ChannelDown' ||
          e.key === 'PageDown' ||
          e.keyCode === 166 ||
          e.keyCode === 167)
      ) {
        const dir =
          e.key === 'ChannelDown' || e.key === 'PageDown' || e.keyCode === 167 ? 1 : -1;
        window.scrollBy({top: dir * Math.round(window.innerHeight * 0.72), behavior: 'smooth'});
        e.preventDefault();
        return;
      }

      const dir = normalizeDirectionalKey(e);
      if (!dir) return;

      if (
        document.fullscreenElement ||
        document.querySelector('[data-player-fullscreen-active="true"]')
      ) {
        return;
      }

      if (tag === 'INPUT') {
        const inputType = (target as HTMLInputElement).type;
        if (inputType === 'range') return;
        if (
          (inputType === 'text' ||
            inputType === 'search' ||
            inputType === 'url' ||
            inputType === 'email' ||
            inputType === 'password' ||
            !inputType) &&
          (dir === 'ArrowLeft' || dir === 'ArrowRight')
        ) {
          return;
        }
      } else if (tag === 'TEXTAREA' || target?.isContentEditable) {
        return;
      } else if (tag === 'SELECT' && (dir === 'ArrowUp' || dir === 'ArrowDown')) {
        return;
      }

      if (
        (target?.dataset.playerContainer === 'true' || target?.getAttribute('role') === 'slider') &&
        (dir === 'ArrowLeft' || dir === 'ArrowRight')
      ) {
        return;
      }

      const scope = getActiveScopeRoot();
      const focusables = collectCandidates(scope);
      if (focusables.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active || active === document.body || !scope.contains(active) || !focusables.includes(active)) {
        const inView =
          focusables.find((el) => {
            const r = el.getBoundingClientRect();
            return r.top >= 40 && r.top < window.innerHeight * 0.85 && r.left >= -20 && r.right <= window.innerWidth + 20;
          }) || focusables[0];
        e.preventDefault();
        focusElementSmoothly(inView);
        return;
      }

      const activeRect = active.getBoundingClientRect();
      const isHorizontal = dir === 'ArrowLeft' || dir === 'ArrowRight';
      const activeRow = findScrollableRow(active);

      let bestCandidate: HTMLElement | null = null;
      let bestScore = Number.POSITIVE_INFINITY;

      // PASS 1: Stay inside current horizontal carousel / tablist / nav first
      if (isHorizontal && activeRow) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          if (!activeRow.contains(candidate)) continue;
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            dir,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      // PASS 2: Full 2D spatial search across active scope
      if (!bestCandidate) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          if (!isHorizontal) {
            const candRow = candidate.closest<HTMLElement>('[data-tv-row="true"]');
            if (candRow && candRow !== activeRow && !isHorizontallyInContainerView(candidate, candRow)) {
              continue;
            }
          }
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            dir,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      }

      // PASS 3: Vertical fallback (unfiltered) OR horizontal edge wrap inside multi-row grid (episodes/catalog)
      if (!bestCandidate && !isHorizontal) {
        for (const candidate of focusables) {
          if (candidate === active) continue;
          const score = scoreDirectionalCandidate(
            activeRect,
            candidate.getBoundingClientRect(),
            dir,
          );
          if (score < bestScore) {
            bestScore = score;
            bestCandidate = candidate;
          }
        }
      } else if (!bestCandidate && isHorizontal && !activeRow) {
        // Wrap smoothly to previous/next item in DOM order inside multi-row grids (e.g., episodes 1..30)
        const idx = focusables.indexOf(active);
        const step = dir === 'ArrowLeft' ? 1 : -1;
        const wrappedIdx = idx + step;
        if (wrappedIdx >= 0 && wrappedIdx < focusables.length) {
          bestCandidate = focusables[wrappedIdx];
        }
      }

      if (bestCandidate) {
        e.preventDefault();
        focusElementSmoothly(bestCandidate);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onBack, disabled]);
}
