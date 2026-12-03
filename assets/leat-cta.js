(() => {
  const OPEN_PARAM = 'leat-open';
  const FALLBACK_PATH = '/pages/rewards';
  const POPUP_STORAGE_KEY = 'lpbc_loyalty_popup_dismissed';
  const MODES = new Set(['signup', 'login', 'rewards']);
  const LEGACY_TO_MODE = {
    overview: 'rewards',
    loyalty: 'rewards',
    giftcard: 'rewards',
    'request-code': 'login',
    login: 'login',
    signup: 'signup',
    rewards: 'rewards',
  };

  const config = () => (window.LPBCLeat && window.LPBCLeat.config) || {};

  function normalizeMode(mode) {
    if (MODES.has(mode)) return mode;
    if (LEGACY_TO_MODE[mode]) return LEGACY_TO_MODE[mode];
    return 'signup';
  }

  function getOpenMode(href) {
    try {
      const url = new URL(href, window.location.origin);
      const raw = url.searchParams.get(OPEN_PARAM) || url.hash.replace(/^#leat-/, '');
      if (!raw) return null;
      if (MODES.has(raw) || LEGACY_TO_MODE[raw]) return normalizeMode(raw);
    } catch (e) {
      // ignore invalid URLs
    }
    return null;
  }

  function isLoggedIn() {
    return Boolean(config().loggedIn);
  }

  function isLeatActive() {
    const sdk = window.LeatSDK;
    if (!sdk) return false;
    if (typeof sdk.isLoyaltyProgramActive === 'function' && !sdk.isLoyaltyProgramActive()) {
      return false;
    }
    return true;
  }

  function dismissHomepagePopup() {
    const key = config().popupStorageKey || POPUP_STORAGE_KEY;
    try {
      window.localStorage.setItem(key, '1');
    } catch (e) {
      // ignore
    }

    document.querySelectorAll('.loyalty-popup').forEach((el) => {
      el.hidden = true;
    });
    document.documentElement.classList.remove('loyalty-popup-open');
  }

  function accountUrl(mode) {
    const cfg = config();
    if (mode === 'login') return cfg.loginUrl || '/customer_authentication/login';
    return cfg.signupUrl || cfg.loginUrl || '/customer_authentication/login';
  }

  function redirectToAccount(mode) {
    dismissHomepagePopup();
    window.location.href = accountUrl(mode);
  }

  function stripOpenParam() {
    try {
      const url = new URL(window.location.href);
      if (!url.searchParams.has(OPEN_PARAM)) return;
      url.searchParams.delete(OPEN_PARAM);
      const qs = url.searchParams.toString();
      const next = url.pathname + (qs ? `?${qs}` : '') + url.hash;
      window.history.replaceState({}, '', next);
    } catch (e) {
      // ignore
    }
  }

  function getPulseEl() {
    return document.querySelector('leat-pulse');
  }

  function findExpandControl(pulse) {
    const roots = [];
    if (pulse.shadowRoot) roots.push(pulse.shadowRoot);
    roots.push(pulse);

    const selectors = [
      'button[aria-label="Expand rewards"]',
      'button.pl-handle',
      'button[aria-label*="Expand" i]',
      'button[aria-expanded="false"]',
    ];

    for (const root of roots) {
      for (const sel of selectors) {
        try {
          const el = root.querySelector(sel);
          if (el) return { el, root: root === pulse ? 'light' : 'shadow' };
        } catch (e) {
          // Some browsers reject case-insensitive attribute selectors.
        }
      }
    }
    return null;
  }

  function logPulseInspection(pulse, match) {
    const shadowButtons = pulse.shadowRoot
      ? [...pulse.shadowRoot.querySelectorAll('button, [role="button"], a')].map((el) => ({
          tag: el.tagName,
          className: String(el.className || '').slice(0, 80),
          ariaLabel: el.getAttribute('aria-label'),
          ariaExpanded: el.getAttribute('aria-expanded'),
          text: (el.textContent || '').trim().slice(0, 60),
        }))
      : [];

    console.info('[LPBCLeat] Pulse inspection', {
      shadowOpen: Boolean(pulse.shadowRoot),
      lightChildCount: pulse.children.length,
      methods: Object.getOwnPropertyNames(Object.getPrototypeOf(pulse)).filter(
        (name) => typeof pulse[name] === 'function'
      ),
      shadowButtons,
      expandControl: match
        ? {
            root: match.root,
            tag: match.el.tagName,
            className: String(match.el.className || '').slice(0, 80),
            ariaLabel: match.el.getAttribute('aria-label'),
            ariaExpanded: match.el.getAttribute('aria-expanded'),
          }
        : null,
    });
  }

  function expandPulse() {
    const pulse = getPulseEl();
    if (!pulse) {
      console.info('[LPBCLeat] <leat-pulse> not found');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return false;
    }

    const match = findExpandControl(pulse);
    logPulseInspection(pulse, match);

    if (!match) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return false;
    }

    if (match.el.getAttribute('aria-expanded') !== 'true') {
      match.el.click();
    }
    return true;
  }

  function removeLegacyHost() {
    const host = document.getElementById('lpbc-leat-host');
    if (!host) return;
    host.remove();
    document.documentElement.classList.remove('lpbc-leat-open');
  }

  function fallbackToRewardsPage() {
    if (!window.location.pathname.includes('/pages/rewards')) {
      window.location.href = config().rewardsPath || FALLBACK_PATH;
    }
  }

  function openLeat(mode) {
    const target = normalizeMode(mode);

    if (!isLeatActive()) {
      fallbackToRewardsPage();
      return;
    }

    // Guests: dismiss homepage popup, then Shopify customer accounts (same as Pulse Join).
    if (!isLoggedIn()) {
      redirectToAccount(target === 'login' ? 'login' : 'signup');
      return;
    }

    // Logged-in: expand native Pulse. Never render #lpbc-leat-host.
    removeLegacyHost();
    if (getPulseEl()) {
      expandPulse();
      return;
    }

    // Pulse may still be mounting — retry briefly, then scroll only.
    let attempts = 0;
    const maxAttempts = 25;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (getPulseEl()) {
        window.clearInterval(timer);
        expandPulse();
        return;
      }
      if (attempts >= maxAttempts) {
        window.clearInterval(timer);
        console.info('[LPBCLeat] <leat-pulse> still missing after wait');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 100);
  }

  document.addEventListener(
    'click',
    (event) => {
      const link = event.target.closest('a[href]');
      if (!link) return;

      const href = link.getAttribute('href');
      if (!href) return;

      const modeFromHref = getOpenMode(href);
      if (modeFromHref) {
        event.preventDefault();
        openLeat(modeFromHref);
        return;
      }

      if (
        window.themeSettings &&
        window.themeSettings.leatInterceptRegister &&
        /\/account\/register\/?$/.test(href.split('?')[0])
      ) {
        event.preventDefault();
        openLeat('signup');
      }
    },
    true
  );

  document.addEventListener('DOMContentLoaded', () => {
    // Keep legacy host out of the DOM whenever Pulse is present (or expected).
    if (getPulseEl() || isLeatActive()) {
      removeLegacyHost();
    }

    const params = new URLSearchParams(window.location.search);
    const autoMode = params.get(OPEN_PARAM);
    if (autoMode && (MODES.has(autoMode) || LEGACY_TO_MODE[autoMode])) {
      openLeat(autoMode);
      stripOpenParam();
    }
  });

  window.LPBCLeat = Object.assign(window.LPBCLeat || {}, {
    open: openLeat,
    close: removeLegacyHost,
  });
})();
