/**
 * StayFix Global Click Lock & Duplicate Action Prevention
 * 
 * - Prevents rapid repeated clicks on action buttons and links (1-2 second lock).
 * - Disables submit buttons immediately on valid form submission.
 * - Shows visual processing state (spinner + loading text) and preserves original text.
 * - Excludes non-action interactive controls (modals, dropdowns, tabs, collapses, back buttons, password toggles).
 * - Restores buttons automatically on BFCache navigation (pageshow) or submission cancel/error.
 * - Works transparently with CSRF protection, method-override, and HTML5 validation.
 */
(function () {
    'use strict';

    // Avoid duplicate initialization
    if (window.__StayFixClickLockInitialized) {
        return;
    }
    window.__StayFixClickLockInitialized = true;

    // Configuration
    var CONFIG = {
        lockDurationMs: 1500,        // 1.5 second temporary click lock for rapid clicks
        fallbackTimeoutMs: 8000,     // 8 second safety unlock in case of failed/stalled request
        loadingClass: 'is-loading'
    };

    // Inject fallback stylesheet for loading states if not already defined
    function ensureStyles() {
        if (!document.getElementById('stayfix-click-lock-style')) {
            var style = document.createElement('style');
            style.id = 'stayfix-click-lock-style';
            style.textContent = 
                '.btn.is-loading, .btn[data-click-locked="true"], a.btn.is-loading, a.btn[data-click-locked="true"] {' +
                '    pointer-events: none !important;' +
                '    opacity: 0.75 !important;' +
                '    cursor: not-allowed !important;' +
                '}' +
                '.btn .spinner-border-sm {' +
                '    vertical-align: -0.125em;' +
                '}';
            var head = document.head || document.getElementsByTagName('head')[0];
            if (head) {
                head.appendChild(style);
            }
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', ensureStyles);
    } else {
        ensureStyles();
    }

    /**
     * Determine if an element or its ancestors should be excluded from click locking.
     */
    function isExcluded(el) {
        if (!el || !(el instanceof Element)) return true;

        // 1. Explicit opt-out attribute
        if (el.hasAttribute('data-no-click-lock') || el.closest('[data-no-click-lock]')) {
            return true;
        }

        // 2. Explicit opt-in attribute overrides other generic exclusions
        if (el.hasAttribute('data-click-lock') || el.closest('[data-click-lock]')) {
            return false;
        }

        // 3. Bootstrap interactive components (modals, collapses, dropdowns, tabs, popovers, tooltips)
        if (
            el.closest(
                '[data-bs-toggle="collapse"], .navbar-toggler, .accordion-button,' +
                '[data-bs-toggle="dropdown"], .dropdown-toggle,' +
                '[data-bs-toggle="modal"], [data-bs-dismiss="modal"], .btn-close,' +
                '[data-bs-toggle="tab"], [data-bs-toggle="pill"], [role="tab"],' +
                '[data-bs-toggle="popover"], [data-bs-toggle="tooltip"]'
            )
        ) {
            return true;
        }

        // 4. Form reset buttons
        if (el.matches('button[type="reset"], input[type="reset"]')) {
            return true;
        }

        // 5. Back and Cancel buttons
        if (
            el.closest('[data-action="back"], .btn-back, [data-action="cancel"], .btn-cancel') ||
            (el.getAttribute('onclick') && el.getAttribute('onclick').indexOf('history.back') !== -1)
        ) {
            return true;
        }

        var textContent = (el.textContent || '').trim().toLowerCase();
        if (el.matches('button[type="button"]') && (textContent === 'cancel' || textContent === 'close')) {
            return true;
        }

        // 6. Password visibility togglers
        if (el.id === 'togglePassword' || el.closest('#togglePassword, [data-toggle-password]')) {
            return true;
        }

        // 7. Generic buttons of type="button" that do not submit forms
        if (el.matches('button[type="button"]')) {
            return true;
        }

        // 8. Anchor links that do not cause server navigation
        if (el.tagName === 'A') {
            var href = (el.getAttribute('href') || '').trim();
            if (
                !href ||
                href.indexOf('#') === 0 ||
                href.indexOf('javascript:') === 0 ||
                href.indexOf('mailto:') === 0 ||
                href.indexOf('tel:') === 0 ||
                el.hasAttribute('download')
            ) {
                return true;
            }
        }

        return false;
    }

    /**
     * Escape HTML helper for safe injection into innerHTML
     */
    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    /**
     * Derive an intelligent loading message based on button text
     */
    function deriveLoadingText(btn) {
        if (btn.dataset && btn.dataset.loadingText) {
            return btn.dataset.loadingText;
        }
        if (btn.hasAttribute && btn.hasAttribute('data-loading-text')) {
            return btn.getAttribute('data-loading-text');
        }

        var rawText = (btn.innerText || btn.textContent || '').trim();
        var lower = rawText.toLowerCase();

        if (lower.indexOf('submitting') !== -1 || lower.indexOf('submit') !== -1) return 'Submitting...';
        if (lower.indexOf('saving') !== -1 || lower.indexOf('save') !== -1) return 'Saving...';
        if (lower.indexOf('updating') !== -1 || lower.indexOf('update') !== -1) return 'Updating...';
        if (lower.indexOf('deleting') !== -1 || lower.indexOf('delete') !== -1 || lower.indexOf('remove') !== -1) return 'Deleting...';
        if (lower.indexOf('creating') !== -1 || lower.indexOf('create') !== -1) return 'Creating...';
        if (lower.indexOf('approving') !== -1 || lower.indexOf('approve') !== -1) return 'Approving...';
        if (lower.indexOf('sending') !== -1 || lower.indexOf('send') !== -1) return 'Sending...';
        if (lower.indexOf('logging') !== -1 || lower.indexOf('log in') !== -1 || lower.indexOf('login') !== -1) return 'Logging in...';
        if (lower.indexOf('register') !== -1 || lower.indexOf('sign up') !== -1) return 'Registering...';
        if (lower.indexOf('filtering') !== -1 || lower.indexOf('filter') !== -1) return 'Filtering...';

        return 'Processing...';
    }

    /**
     * Lock a submit button with disabled state and loading spinner
     */
    function lockSubmitButton(btn) {
        if (!btn) return;
        if (btn.dataset && btn.dataset.clickLocked === 'true') return;
        if (btn.getAttribute && btn.getAttribute('data-click-locked') === 'true') return;

        // Preserve original content and width
        if (btn.tagName === 'INPUT') {
            btn.dataset.originalValue = btn.value;
            btn.setAttribute('data-original-value', btn.value);
        } else {
            btn.dataset.originalHtml = btn.innerHTML;
        }

        var rect = btn.getBoundingClientRect();
        if (rect && rect.width > 0 && !btn.style.minWidth) {
            btn.style.minWidth = Math.ceil(rect.width) + 'px';
        }

        var loadingText = deriveLoadingText(btn);

        if (btn.tagName === 'INPUT') {
            btn.value = loadingText;
        } else {
            btn.innerHTML = '<span class="spinner-border spinner-border-sm me-2" role="status" aria-hidden="true"></span>' + escapeHtml(loadingText);
        }

        btn.classList.add(CONFIG.loadingClass, 'disabled');
        btn.setAttribute('aria-disabled', 'true');
        btn.setAttribute('data-click-locked', 'true');
        if (btn.dataset) btn.dataset.clickLocked = 'true';

        // Defer disabling the button so form data / button value is transmitted
        setTimeout(function () {
            btn.disabled = true;
        }, 0);
    }

    /**
     * Restore a button to its interactive state
     */
    function unlockButton(btn) {
        if (!btn) return;

        if (btn.dataset && btn.dataset.originalHtml !== undefined) {
            btn.innerHTML = btn.dataset.originalHtml;
            delete btn.dataset.originalHtml;
        }
        if (btn.dataset && btn.dataset.originalValue !== undefined) {
            btn.value = btn.dataset.originalValue;
            delete btn.dataset.originalValue;
        } else if (btn.hasAttribute && btn.hasAttribute('data-original-value')) {
            btn.value = btn.getAttribute('data-original-value');
            btn.removeAttribute('data-original-value');
        }

        btn.style.minWidth = '';
        btn.disabled = false;
        btn.classList.remove(CONFIG.loadingClass, 'disabled');
        btn.removeAttribute('aria-disabled');
        btn.removeAttribute('data-click-locked');
        if (btn.dataset) delete btn.dataset.clickLocked;
    }

    /**
     * Lock a navigation link styled as a button
     */
    function lockLink(link) {
        if (!link) return;
        if (link.dataset && link.dataset.clickLocked === 'true') return;
        if (link.getAttribute && link.getAttribute('data-click-locked') === 'true') return;

        link.setAttribute('data-click-locked', 'true');
        if (link.dataset) link.dataset.clickLocked = 'true';
        link.classList.add(CONFIG.loadingClass, 'disabled');
        link.setAttribute('aria-disabled', 'true');

        // Defer disabling pointer-events so initial navigation triggers
        setTimeout(function () {
            link.style.pointerEvents = 'none';
        }, 0);

        // Unlock after the temporary lock window so user isn't permanently locked out if navigation doesn't occur
        setTimeout(function () {
            unlockLink(link);
        }, CONFIG.lockDurationMs);
    }

    /**
     * Restore a navigation link
     */
    function unlockLink(link) {
        if (!link) return;
        link.removeAttribute('data-click-locked');
        if (link.dataset) delete link.dataset.clickLocked;
        link.classList.remove(CONFIG.loadingClass, 'disabled');
        link.removeAttribute('aria-disabled');
        link.style.pointerEvents = '';
    }

    /**
     * Find submit buttons in a form
     */
    function getFormSubmitButtons(form) {
        if (!form) return [];
        var buttons = form.querySelectorAll('button[type="submit"], input[type="submit"], button:not([type])');
        var result = [];
        for (var i = 0; i < buttons.length; i++) {
            if (!isExcluded(buttons[i])) {
                result.push(buttons[i]);
            }
        }
        return result;
    }

    /**
     * Lock a form and its submit buttons
     */
    function lockForm(form, triggerBtn) {
        if (!form) return;
        form.setAttribute('data-submitting', 'true');
        if (form.dataset) form.dataset.submitting = 'true';

        var buttons = getFormSubmitButtons(form);
        var primaryBtn = triggerBtn || buttons[0];

        if (primaryBtn) {
            lockSubmitButton(primaryBtn);
        }

        // Disable any other submit buttons in the form
        for (var i = 0; i < buttons.length; i++) {
            if (buttons[i] !== primaryBtn) {
                buttons[i].classList.add(CONFIG.loadingClass, 'disabled');
                buttons[i].setAttribute('aria-disabled', 'true');
                (function (b) {
                    setTimeout(function () {
                        b.disabled = true;
                    }, 0);
                })(buttons[i]);
            }
        }

        // Safety fallback timer
        if (form.dataset && form.dataset.lockTimeout) {
            clearTimeout(parseInt(form.dataset.lockTimeout, 10));
        }
        var timeoutId = setTimeout(function () {
            unlockForm(form);
        }, CONFIG.fallbackTimeoutMs);
        if (form.dataset) form.dataset.lockTimeout = String(timeoutId);
        form.setAttribute('data-lock-timeout', String(timeoutId));
    }

    /**
     * Unlock a form and restore its submit buttons
     */
    function unlockForm(form) {
        if (!form) return;

        var timeoutVal = (form.dataset && form.dataset.lockTimeout) || form.getAttribute('data-lock-timeout');
        if (timeoutVal) {
            clearTimeout(parseInt(timeoutVal, 10));
            if (form.dataset) delete form.dataset.lockTimeout;
            form.removeAttribute('data-lock-timeout');
        }

        form.removeAttribute('data-submitting');
        if (form.dataset) delete form.dataset.submitting;

        var buttons = getFormSubmitButtons(form);
        for (var i = 0; i < buttons.length; i++) {
            unlockButton(buttons[i]);
        }
    }

    /**
     * Unlock everything on the page (used on BFCache pageshow)
     */
    function unlockAll() {
        var submittingForms = document.querySelectorAll('form[data-submitting="true"]');
        for (var i = 0; i < submittingForms.length; i++) {
            unlockForm(submittingForms[i]);
        }

        var lockedElements = document.querySelectorAll('[data-click-locked="true"]');
        for (var j = 0; j < lockedElements.length; j++) {
            var el = lockedElements[j];
            if (el.tagName === 'A') {
                unlockLink(el);
            } else {
                unlockButton(el);
            }
        }
    }

    // Keep track of the submit button that was clicked
    var lastClickedSubmitBtn = null;

    // Capture phase click listener
    document.addEventListener('click', function (e) {
        var target = e.target.closest('button, input[type="submit"], input[type="button"], a');
        if (!target) return;

        if (isExcluded(target)) return;

        var isLocked = (target.dataset && target.dataset.clickLocked === 'true') ||
                       target.getAttribute('data-click-locked') === 'true' ||
                       target.disabled === true ||
                       target.classList.contains('disabled') ||
                       target.getAttribute('aria-disabled') === 'true';

        // 1. If element is currently locked or disabled, block duplicate action!
        if (isLocked) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return false;
        }

        // 2. If it's a submit button in a form
        var form = target.closest('form');
        var isSubmit = form && (target.type === 'submit' || !target.type || target.tagName === 'BUTTON');
        if (isSubmit) {
            lastClickedSubmitBtn = target;

            var formSubmitting = (form.dataset && form.dataset.submitting === 'true') ||
                                 form.getAttribute('data-submitting') === 'true';

            // If the form is already submitting, block the click!
            if (formSubmitting) {
                e.preventDefault();
                e.stopImmediatePropagation();
                return false;
            }

            // Rapid double-click lock on the submit button itself
            target.setAttribute('data-click-locked', 'true');
            if (target.dataset) target.dataset.clickLocked = 'true';
            setTimeout(function () {
                var stillSubmitting = (form.dataset && form.dataset.submitting === 'true') ||
                                      form.getAttribute('data-submitting') === 'true';
                // If the form didn't end up submitting (e.g. invalid form), release the lock
                if (!stillSubmitting) {
                    unlockButton(target);
                }
            }, CONFIG.lockDurationMs);
            return;
        }

        // 3. If it's an anchor navigation link styled as a button (or with data-click-lock)
        if (target.tagName === 'A' && (target.classList.contains('btn') || target.hasAttribute('data-click-lock'))) {
            lockLink(target);
            return;
        }

        // 4. Any other button explicitly marked with data-click-lock
        if (target.hasAttribute('data-click-lock')) {
            target.setAttribute('data-click-locked', 'true');
            if (target.dataset) target.dataset.clickLocked = 'true';
            setTimeout(function () {
                unlockButton(target);
            }, CONFIG.lockDurationMs);
        }
    }, true);

    // Form submit listener
    document.addEventListener('submit', function (e) {
        var form = e.target;
        if (!form || form.tagName !== 'FORM') return;

        if (isExcluded(form)) return;

        // If something cancelled the submit (e.g., inline onsubmit="return confirm(...)" returned false)
        if (e.defaultPrevented) return;

        // Check HTML5 validation
        if (typeof form.checkValidity === 'function' && !form.checkValidity()) {
            return;
        }

        var formSubmitting = (form.dataset && form.dataset.submitting === 'true') ||
                             form.getAttribute('data-submitting') === 'true';

        // Prevent duplicate submissions
        if (formSubmitting) {
            e.preventDefault();
            e.stopImmediatePropagation();
            return false;
        }

        // Lock form and submit button
        var triggerBtn = (lastClickedSubmitBtn && form.contains(lastClickedSubmitBtn)) ? lastClickedSubmitBtn : null;
        lockForm(form, triggerBtn);
    }, false);

    // If an input fails HTML5 validation, immediately unlock the form and buttons
    document.addEventListener('invalid', function (e) {
        var form = e.target.form;
        if (form) {
            unlockForm(form);
        }
    }, true);

    // Handle BFCache (back/forward cache navigation)
    window.addEventListener('pageshow', function () {
        unlockAll();
    });

    // Expose clean public API
    window.StayFixClickLock = {
        lockForm: lockForm,
        unlockForm: unlockForm,
        lockButton: lockSubmitButton,
        unlockButton: unlockButton,
        lockLink: lockLink,
        unlockLink: unlockLink,
        unlockAll: unlockAll,
        isExcluded: isExcluded
    };
})();
