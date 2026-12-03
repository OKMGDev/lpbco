(() => {
  const EARN_SEL = '[data-lpbc-earn-rate]';
  const TABLE_SEL = '[data-lpbc-rewards-table]';
  const POINTS_VALUE_RE = /^\d+(\.\d+)?$/;
  const MAX_ATTEMPTS = 12;
  const AMOUNT = '1';

  let started = false;
  let amountPointsCache = null;
  let amountPointsPromise = null;
  let amountFillScheduled = false;
  let rewardsPromise = null;

  function getSdk() {
    return window.LeatSDK || null;
  }

  function isLeatReady() {
    const sdk = getSdk();
    if (!sdk || !sdk.initialized) return false;
    if (typeof sdk.isLoyaltyProgramActive === 'function' && !sdk.isLoyaltyProgramActive()) {
      return false;
    }
    return true;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function revealEarnRate(root) {
    if (!root || root.getAttribute('data-lpbc-earn-rate-ready') === 'true') return false;
    const valueEl = root.querySelector('.lpbc-earn-rate__points');
    const points = valueEl && valueEl.textContent ? valueEl.textContent.trim() : '';
    if (!POINTS_VALUE_RE.test(points)) return false;

    const fallback = root.querySelector('.lpbc-earn-rate__fallback');
    const live = root.querySelector('.lpbc-earn-rate__live');
    if (fallback) fallback.hidden = true;
    if (live) {
      live.hidden = false;
      live.removeAttribute('aria-hidden');
    }
    root.setAttribute('data-lpbc-earn-rate-ready', 'true');
    return true;
  }

  function applyAmountPoints(points) {
    if (points == null || !POINTS_VALUE_RE.test(String(points))) return;
    const text = String(points);
    document.querySelectorAll(EARN_SEL).forEach((root) => {
      const valueEl = root.querySelector('.lpbc-earn-rate__points');
      if (valueEl) valueEl.textContent = text;
      revealEarnRate(root);
    });
  }

  async function fetchAmountPointsOnce() {
    if (amountPointsCache != null) return amountPointsCache;
    if (amountPointsPromise) return amountPointsPromise;

    amountPointsPromise = (async () => {
      const sdk = getSdk();
      if (!sdk || !sdk.api || typeof sdk.api.calculateAmountPoints !== 'function') {
        return null;
      }
      try {
        const data = await sdk.api.calculateAmountPoints({ amount: AMOUNT });
        const points = data && data.points != null ? data.points : null;
        if (points != null && POINTS_VALUE_RE.test(String(points))) {
          amountPointsCache = points;
          return amountPointsCache;
        }
        return null;
      } catch (e) {
        return null;
      } finally {
        amountPointsPromise = null;
      }
    })();

    return amountPointsPromise;
  }

  async function fillEarnRates(attempt) {
    if (amountPointsCache != null) {
      applyAmountPoints(amountPointsCache);
      return true;
    }

    const points = await fetchAmountPointsOnce();
    if (points != null) {
      applyAmountPoints(points);
      return true;
    }

    if (attempt < MAX_ATTEMPTS) {
      window.setTimeout(() => {
        fillEarnRates(attempt + 1);
      }, 500);
    }
    return false;
  }

  function scheduleAmountFill() {
    if (amountPointsCache != null) {
      applyAmountPoints(amountPointsCache);
      return;
    }
    if (amountFillScheduled) return;
    amountFillScheduled = true;
    // Defer so we don't race Leat's own init/render cycle (early calls can hang).
    window.setTimeout(() => {
      amountFillScheduled = false;
      fillEarnRates(0);
    }, 300);
  }

  async function fetchRewards(sdk) {
    if (rewardsPromise) return rewardsPromise;

    rewardsPromise = (async () => {
      let rewards = null;
      try {
        if (sdk.api && typeof sdk.api.getRewards === 'function') {
          rewards = await sdk.api.getRewards();
        }
      } catch (e) {
        rewards = null;
      }
      if (!Array.isArray(rewards) || !rewards.length) {
        try {
          if (sdk.api && typeof sdk.api.getLoyaltyProgram === 'function') {
            const program = await sdk.api.getLoyaltyProgram();
            rewards = program && program.rewards;
          }
        } catch (e) {
          rewards = null;
        }
      }
      return Array.isArray(rewards) ? rewards : [];
    })().finally(() => {
      rewardsPromise = null;
    });

    return rewardsPromise;
  }

  function buildRewardRow(reward, options) {
    const title = escapeHtml(reward.title || 'Reward');
    const points = escapeHtml(String(reward.requiredPoints));
    const note = options.note
      ? `<span class="rewards-levels__reward-note">${escapeHtml(options.note)}</span>`
      : '';
    const levelCell = options.showLevel
      ? '<th scope="row" class="rewards-levels__level"></th>'
      : '';

    return (
      `<tr class="rewards-levels__row rewards-levels__row--bronze" style="--level-bg: ${options.bg}; --level-color: ${options.color};">` +
      levelCell +
      `<td class="rewards-levels__reward"><span class="rewards-levels__reward-main">${title}</span>${note}</td>` +
      `<td class="rewards-levels__points">${points}</td>` +
      '</tr>'
    );
  }

  function isOnlineReward(reward) {
    if (!reward || reward.requiredPoints == null || reward.requiredPoints === '') return false;
    // Online / Shopify-redeemable only. No name/type/count limits.
    return reward.isRedeemableOnStoreFront === true;
  }

  async function hydrateRewardsTable(table) {
    if (!table || table.getAttribute('data-lpbc-rewards-ready') === 'true') return true;
    if (!isLeatReady()) return false;

    const sdk = getSdk();
    const rewards = await fetchRewards(sdk);
    const filtered = rewards
      .filter(isOnlineReward)
      .sort((a, b) => Number(a.requiredPoints) - Number(b.requiredPoints));

    if (!filtered.length) return false;

    const tbody = table.querySelector('[data-lpbc-rewards-tbody]');
    if (!tbody) return false;

    const sample = tbody.querySelector('tr');
    const bg = (sample && sample.style.getPropertyValue('--level-bg')) || '#C6968B';
    const color = (sample && sample.style.getPropertyValue('--level-color')) || '#373737';
    const showLevel = table.getAttribute('data-show-level') === 'true';
    const note = table.getAttribute('data-reward-note') || '(Online only)';

    tbody.innerHTML = filtered
      .map((reward) => buildRewardRow(reward, { bg, color, showLevel, note }))
      .join('');
    table.setAttribute('data-lpbc-rewards-ready', 'true');
    return true;
  }

  async function hydrateAllTables(attempt) {
    const pending = Array.from(document.querySelectorAll(TABLE_SEL)).filter(
      (table) => table.getAttribute('data-lpbc-rewards-ready') !== 'true'
    );
    if (!pending.length) {
      scheduleAmountFill();
      return;
    }

    await Promise.all(pending.map((table) => hydrateRewardsTable(table)));

    const stillPending = Array.from(document.querySelectorAll(TABLE_SEL)).filter(
      (table) => table.getAttribute('data-lpbc-rewards-ready') !== 'true'
    );
    if (stillPending.length && attempt < MAX_ATTEMPTS) {
      window.setTimeout(() => {
        hydrateAllTables(attempt + 1);
      }, 500);
      return;
    }

    // Amount fill after rewards attempt (API warm), even if table kept fallbacks.
    scheduleAmountFill();
  }

  function start() {
    if (!isLeatReady()) return;
    if (started) {
      hydrateAllTables(0);
      return;
    }
    started = true;
    hydrateAllTables(0);
  }

  function waitForLeat(attempt) {
    if (isLeatReady()) {
      start();
      return;
    }
    if (attempt >= 48) return;
    window.setTimeout(() => waitForLeat(attempt + 1), 250);
  }

  document.addEventListener('leat:initialized', start);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => waitForLeat(0));
  } else {
    waitForLeat(0);
  }
})();
