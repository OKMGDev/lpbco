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
  let previouslyFocused = null;
  let focusTrapHandler = null;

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

  function isLeatReady() {
    const sdk = window.LeatSDK;
    if (!sdk) return false;
    if (typeof sdk.isLoyaltyProgramActive === 'function' && !sdk.isLoyaltyProgramActive()) {
      return false;
    }
    return typeof sdk.renderWidget === 'function';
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

  function ensureHost() {
    let host = document.getElementById('lpbc-leat-host');
    if (host) return host;

    host = document.createElement('div');
    host.id = 'lpbc-leat-host';
    host.className = 'lpbc-leat';
    host.hidden = true;
    host.setAttribute('aria-hidden', 'true');
    host.innerHTML = `
      <div class="lpbc-leat__backdrop" data-lpbc-leat-close></div>
      <div
        class="lpbc-leat__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="lpbc-leat-title"
        tabindex="-1"
      >
        <button type="button" class="lpbc-leat__close" data-lpbc-leat-close aria-label="Close">
          <span aria-hidden="true">&times;</span>
        </button>
        <h2 id="lpbc-leat-title" class="lpbc-leat__title">Your rewards</h2>
        <div class="lpbc-leat__meta">
          <div class="lpbc-leat__points" data-lpbc-leat-points></div>
          <div class="lpbc-leat__tier" data-lpbc-leat-tier></div>
        </div>
        <div class="lpbc-leat__widget" data-lpbc-leat-widget></div>
      </div>
    `;
    document.body.appendChild(host);

    host.addEventListener('click', (event) => {
      if (event.target.closest('[data-lpbc-leat-close]')) {
        closeModal();
      }
    });

    return host;
  }

  function getFocusable(container) {
    return [...container.querySelectorAll(
      'a[href], button:not([disabled]), textarea, input, select, [tabindex]:not([tabindex="-1"])'
    )].filter((el) => !el.hasAttribute('disabled') && el.getAttribute('aria-hidden') !== 'true');
  }

  function trapFocus(panel) {
    releaseFocusTrap();
    focusTrapHandler = (event) => {
      if (event.key !== 'Tab') return;
      const focusable = getFocusable(panel);
      if (!focusable.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', focusTrapHandler);
  }

  function releaseFocusTrap() {
    if (focusTrapHandler) {
      document.removeEventListener('keydown', focusTrapHandler);
      focusTrapHandler = null;
    }
  }

  function closeModal() {
    const host = document.getElementById('lpbc-leat-host');
    if (!host || host.hidden) return;

    host.hidden = true;
    host.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('lpbc-leat-open');
    releaseFocusTrap();

    if (previouslyFocused && typeof previouslyFocused.focus === 'function') {
      previouslyFocused.focus();
    }
    previouslyFocused = null;
  }

  function openModal() {
    const host = ensureHost();
    const panel = host.querySelector('.lpbc-leat__panel');
    const widgetHost = host.querySelector('[data-lpbc-leat-widget]');
    const pointsHost = host.querySelector('[data-lpbc-leat-points]');
    const tierHost = host.querySelector('[data-lpbc-leat-tier]');
    const sdk = window.LeatSDK;

    previouslyFocused = document.activeElement;
    dismissHomepagePopup();

    if (pointsHost) pointsHost.innerHTML = '';
    if (tierHost) tierHost.innerHTML = '';
    if (widgetHost) widgetHost.innerHTML = '';

    try {
      if (pointsHost && typeof sdk.renderCustomerPoints === 'function') {
        sdk.renderCustomerPoints(pointsHost);
      }
      if (tierHost && typeof sdk.renderCustomerTier === 'function') {
        sdk.renderCustomerTier(tierHost);
      }
      if (widgetHost && typeof sdk.renderWidget === 'function') {
        sdk.renderWidget('rewards', widgetHost);
      }
    } catch (e) {
      closeModal();
      if (!window.location.pathname.includes('/pages/rewards')) {
        window.location.href = config().rewardsPath || FALLBACK_PATH;
      }
      return false;
    }

    host.hidden = false;
    host.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('lpbc-leat-open');

    if (panel) {
      panel.focus();
      trapFocus(panel);
    }

    return true;
  }

  function openLeat(mode) {
    const target = normalizeMode(mode);

    if (!isLeatReady()) {
      if (!window.location.pathname.includes('/pages/rewards')) {
        window.location.href = config().rewardsPath || FALLBACK_PATH;
      }
      return;
    }

    if (!isLoggedIn()) {
      if (target === 'signup' || target === 'login') {
        redirectToAccount(target);
        return;
      }
      // Logged-out "rewards" → static rewards page (redeem needs an account).
      if (!window.location.pathname.includes('/pages/rewards')) {
        window.location.href = config().rewardsPath || FALLBACK_PATH;
      }
      return;
    }

    // Logged-in visitors: points, tier, and rewards in the modal.
    if (!openModal()) return;

    // If SDK needs a tick after inject, retry once.
    window.setTimeout(() => {
      const widgetHost = document.querySelector('#lpbc-leat-host [data-lpbc-leat-widget]');
      if (widgetHost && !widgetHost.childElementCount && window.LeatSDK?.renderWidget) {
        try {
          window.LeatSDK.renderWidget('rewards', widgetHost);
        } catch (e) {
          // keep modal shell visible
        }
      }
    }, 300);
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

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      const host = document.getElementById('lpbc-leat-host');
      if (host && !host.hidden) {
        event.preventDefault();
        closeModal();
      }
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    ensureHost();
    const params = new URLSearchParams(window.location.search);
    const autoMode = params.get(OPEN_PARAM);
    if (autoMode && (MODES.has(autoMode) || LEGACY_TO_MODE[autoMode])) {
      openLeat(autoMode);
    }
  });

  window.LPBCLeat = Object.assign(window.LPBCLeat || {}, {
    open: openLeat,
    close: closeModal,
  });
})();
