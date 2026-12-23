/**
 * QUAD - Event Processing (CEP) Client Controller (Zabbix 8.0)
 * Powers View 1 (Pipeline Dashboard & Drag-and-Drop), View 2 (Rule Inspector Modal),
 * View 3 (Guided 9-Template Wizard), View 4 (3-Stage Pro Editor with Structured Logical Cards & JS Presets),
 * and Unified Graphical RuleFlowVisualizer.
 */
(function () {
    'use strict';

    if (window.__QUAD_CEP_INITIALIZED__) {
        return;
    }
    window.__QUAD_CEP_INITIALIZED__ = true;

    try {
        if (window.self !== window.top) {
            document.body.classList.add('is-in-iframe');
        }
    } catch (e) {
        document.body.classList.add('is-in-iframe');
    }

    const CFG = window.QUAD_CEP_CONFIG || {};
    const STORAGE_KEY_REFRESH = 'quad_cep_refresh_rate';

    // Native Zabbix 8.0 CCepRuleHelper execute_when IDs
    const EXEC_EVENT_OCCURRED = 0;   // Stage 1
    const EXEC_EVENT_ADDED = 1;      // Stage 2
    const EXEC_EVENT_EVICTED = 2;    // Stage 3
    const EXEC_WINDOW_CLOSED = 3;    // Stage 3
    const EXEC_PATTERN_MATCHED = 4;  // Stage 2
    const EXEC_EVENT_CLOSED = 5;     // Stage 3 (Problem recovery)

    // Native Zabbix 8.0 scope (Applies to) IDs
    const SCOPE_CURRENT = 0;
    const SCOPE_OTHER = 1;
    const SCOPE_ALL = 2;

    // Native Zabbix 8.0 Operation Condition Type IDs (Section 1.2)
    const OPCOND_TAG_NAME = 25;
    const OPCOND_TAG_VALUE = 26;
    const OPCOND_PROBLEM_OPEN = 30;
    const OPCOND_EVENT_FIRST = 31;
    const OPCOND_EVENT_LAST = 32;
    const OPCOND_EVENT_SYMPTOM = 33;
    const OPCOND_EVENT_CLONED = 34;
    const OPCOND_EVENT_SUPPRESSED = 35;

    const BOOL_OPCOND_TYPES = [
        OPCOND_PROBLEM_OPEN,
        OPCOND_EVENT_SUPPRESSED,
        OPCOND_EVENT_FIRST,
        OPCOND_EVENT_LAST,
        OPCOND_EVENT_SYMPTOM,
        OPCOND_EVENT_CLONED
    ];

    const OP_EQUALS = 0;
    const OP_NOT_EQUALS = 1;
    const OP_CONTAINS = 2;
    const OP_NOT_CONTAINS = 3;
    const OP_IN = 4;
    const OP_GTE = 5;
    const OP_LTE = 6;
    const OP_NOT_IN = 7;
    const OP_YES = 10; // CONDITION_OPERATOR_YES (True)
    const OP_NO = 11;  // CONDITION_OPERATOR_NO (False)

    // Allowed Actions per execute_when hook (1:1 with CCepRuleHelper::OPERATION_TYPES_BY_EXECUTE_WHEN)
    const ALLOWED_ACTIONS_BY_EW = {
        0: [0, 1, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17],         // Event occurred
        1: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17],         // Event added
        2: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], // Event evicted
        3: [1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17],    // Window closed
        4: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17], // Pattern matched
        5: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]     // Event closed / Problem recovery
    };

    const VALID_OPCOND_TYPES = [25, 26, 30, 31, 32, 33, 34, 35];

    // Canonical display order in Pro Editor action dropdown (groups all 7 tag operations together)
    const ACTION_DISPLAY_ORDER = [0, 1, 2, 3, 4, 13, 5, 14, 15, 16, 17, 6, 7, 8, 9, 10, 11, 12];

    let refreshTimer = null;
    let wizardConditions = [];
    let proConditions = [];
    let proOperations = [];
    let draggedRow = null;
    let currentEditingRule = null;
    let lastInspectorRule = null;
    let lastInspectorData = null;
    let lastWizardMappedRule = null;

    const selectedRuleIds = new Set();
    let topView = 'rules'; // 'rules' | 'windows' | 'inspector'
    const inspectorState = {
        ruleId: 0,
        tab: 'windows',
        range: '24h',
        historyFilter: 'all',
        submode: 'timeline', // 'timeline' | 'table'
        orderMode: 'grouped', // 'grouped' | 'arrival'
        collapsedParents: {},
        historyViewMode: 'grouped', // 'grouped' | 'raw'
        collapsedHistGroups: {},
        selectedWindowId: 0,
        showUpdates: false,
        userPickedUpdates: false,
        rangeMode: 'full',
        userPickedRange: false,
        zoomFactor: 1,
        selectedEventId: 0,
        lastRuleJson: ''
    };

    const DEFAULT_WM_HELP = {
        0: {
            label: 'No Window',
            lead: 'Processes each problem immediately as it occurs.',
            detail: 'No events are kept in memory. Best for tag enrichment, severity changes, or dropping noise.',
            lead_html: 'Processes each problem immediately as it occurs.',
            detail_html: 'No events are kept in memory. Best for tag enrichment, severity changes, or dropping noise.'
        },
        1: {
            label: 'Sliding (Multiple)',
            lead: 'Keeps each problem for Duration based on its own timestamp.',
            detail: 'Runs operations when problems enter, close, or expire (or when Capacity is full). Other rules of this mode can still match the same problem.',
            lead_html: 'Keeps each problem for <strong>Duration</strong> based on its own timestamp.',
            detail_html: 'Runs operations when problems enter, close, or expire (or when <strong>Capacity</strong> is full). Other rules of this mode can still match the same problem.'
        },
        2: {
            label: 'Sliding (Once)',
            lead: 'Same per-problem sliding timer as Sliding (Multiple), limited to one rule.',
            detail: 'Only the first matching Sliding (Once) rule processes a problem; later rules of this mode skip it. Best for multi-step sequences.',
            lead_html: 'Same per-problem sliding timer as <strong>Sliding (Multiple)</strong>, limited to one rule.',
            detail_html: 'Only the <strong>first</strong> matching <strong>Sliding (Once)</strong> rule processes a problem; later rules of this mode skip it. Best for multi-step sequences.'
        },
        3: {
            label: 'Cause & Symptoms',
            lead: 'Fixed-length window: 1st problem becomes Cause [C], later ones become Symptoms [S].',
            detail: 'Window closes for all members at once when Duration ends. Only the first matching Cause & Symptoms rule runs per problem.',
            lead_html: 'Fixed-length window: 1st problem becomes Cause <strong>[C]</strong>, later ones become Symptoms <strong>[S]</strong>.',
            detail_html: 'Window closes for all members at once when <strong>Duration</strong> ends. Only the <strong>first</strong> matching <strong>Cause &amp; Symptoms</strong> rule runs per problem.'
        },
        4: {
            label: 'Pattern (JS)',
            lead: 'Keeps problems for Duration and runs a JavaScript check every second.',
            detail: 'Executes When Pattern Matches operations whenever the script returns "true". Best for thresholds and cross-event checks.',
            lead_html: 'Keeps problems for <strong>Duration</strong> and runs a JavaScript check every second.',
            detail_html: 'Executes <strong>When Pattern Matches</strong> operations whenever the script returns &quot;true&quot;. Best for thresholds and cross-event checks.'
        }
    };

    // Default presets for all 9 Wizard Templates (default empty Tag value row so operators see the expected filter fields)
    const SCENARIO_DEFAULTS = {
        1: {
            name: 'Enrich Core Service Problems with Environment Tags',
            subtitle: 'Applies changes immediately as each problem is created, without holding events in a time window.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        2: {
            name: 'Suppress Flapping Service Alerts',
            subtitle: 'Tracks problem frequency per host or tag and silences excessive repeats until the window expires.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        3: {
            name: 'Group Downstream Outage Symptoms Under Upstream Cause',
            subtitle: 'Groups related problems by site or tag so operators only see the upstream root cause during an outage.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        4: {
            name: 'Auto-Close Unresolved Problems Older Than 14 Days',
            subtitle: 'Keeps problems in a timer window and resolves them automatically if they are still open when time expires.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        5: {
            name: 'Clear Task Failures on Completion Success',
            subtitle: 'Tracks retry sequences per job and resolves previous failure problems as soon as recovery/success is reported.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        6: {
            name: 'Alert After Repeated Service Events',
            subtitle: 'Counts matching events within a time window and creates a single summary problem when the limit is met.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        7: {
            name: 'Cluster Quorum Loss Alert',
            subtitle: 'Counts unique failing members (by tag) rather than total alerts so single-node noise does not trigger a cluster alert.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        8: {
            name: 'Escalate Overlapping Host Problems',
            subtitle: 'Monitors open problems per host or service and escalates severity when distinct issues overlap.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        },
        9: {
            name: 'Hold New Problems for External Correlation',
            subtitle: 'Pauses visibility on creation; if the problem is not marked as a symptom before the timer ends, it unsuppresses automatically.',
            cond_label: '2. Conditions',
            conditions: [{ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }]
        }
    };

    function esc(str) {
        if (str === null || str === undefined) {
            return '';
        }
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function showToast(message, isError) {
        const banner = document.getElementById('cep-toast-banner');
        if (!banner) {
            return;
        }
        banner.textContent = message;
        banner.classList.toggle('is-error', Boolean(isError));
        banner.style.display = 'block';
        clearTimeout(banner._hideTimer);
        banner._hideTimer = setTimeout(function () {
            banner.style.display = 'none';
        }, 3400);
    }

    function openConfirmModal(opts) {
        const cfg = opts || {};
        const rootEl = document.getElementById('quad-cep-root') || document.body;
        const existing = document.getElementById('cep-confirm-modal-overlay');
        if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
        }

        const prevFocused = document.activeElement;
        const overlay = document.createElement('div');
        overlay.id = 'cep-confirm-modal-overlay';
        overlay.className = 'quad-modal-overlay cep-confirm-modal-overlay';
        overlay.setAttribute('role', 'alertdialog');
        overlay.setAttribute('aria-modal', 'true');
        overlay.setAttribute('aria-labelledby', 'cep-confirm-modal-title');

        const items = Array.isArray(cfg.warningItems) ? cfg.warningItems : [];
        const listHtml = items.length > 0
            ? '<ul class="cep-confirm-warning-list">' + items.map(function (item) {
                return '<li>' + esc(item) + '</li>';
            }).join('') + '</ul>'
            : '';

        const confirmBtnClass = cfg.confirmClass || 'cep-btn-danger';
        overlay.innerHTML =
            '<div class="quad-modal-dialog cep-modal-confirm">' +
                '<div class="quad-modal-header">' +
                    '<div class="cep-confirm-title-wrap">' +
                        '<svg class="cep-confirm-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
                            '<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>' +
                            '<line x1="12" y1="9" x2="12" y2="13"></line>' +
                            '<line x1="12" y1="17" x2="12.01" y2="17"></line>' +
                        '</svg>' +
                        '<h3 id="cep-confirm-modal-title" class="quad-modal-title">' + esc(cfg.title || 'Confirm action') + '</h3>' +
                    '</div>' +
                    '<button type="button" class="quad-modal-close js-cep-confirm-cancel" aria-label="Close">&times;</button>' +
                '</div>' +
                '<div class="quad-modal-body cep-confirm-body">' +
                    (cfg.targetHtml ? ('<p class="cep-confirm-target">' + cfg.targetHtml + '</p>') : '') +
                    (listHtml
                        ? '<div class="cep-confirm-warning-box"><span class="cep-confirm-warning-head">Warning</span>' + listHtml + '</div>'
                        : '') +
                '</div>' +
                '<div class="quad-modal-footer">' +
                    '<button type="button" class="btn-alt js-cep-confirm-cancel">' + esc(cfg.cancelLabel || 'Cancel') + '</button>' +
                    '<button type="button" class="btn ' + esc(confirmBtnClass) + ' js-cep-confirm-ok">' + esc(cfg.confirmLabel || 'Confirm') + '</button>' +
                '</div>' +
            '</div>';

        rootEl.appendChild(overlay);

        return new Promise(function (resolve) {
            let settled = false;
            const cancelBtn = overlay.querySelector('.quad-modal-footer .js-cep-confirm-cancel');

            function finish(result) {
                if (settled) return;
                settled = true;
                document.removeEventListener('keydown', onKeyDown, true);
                if (overlay.parentNode) {
                    overlay.parentNode.removeChild(overlay);
                }
                if (prevFocused && typeof prevFocused.focus === 'function') {
                    try {
                        prevFocused.focus();
                    } catch (e) {
                        // ignore focus restore failure
                    }
                }
                resolve(result);
            }

            function onKeyDown(e) {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    finish(false);
                }
            }

            overlay.addEventListener('click', function (e) {
                if (e.target === overlay || e.target.closest('.js-cep-confirm-cancel')) {
                    e.preventDefault();
                    finish(false);
                    return;
                }
                if (e.target.closest('.js-cep-confirm-ok')) {
                    e.preventDefault();
                    finish(true);
                }
            });

            document.addEventListener('keydown', onKeyDown, true);
            if (cancelBtn && typeof cancelBtn.focus === 'function') {
                cancelBtn.focus();
            }
        });
    }

    function confirmResetWindows(opts) {
        const cfg = opts || {};
        const bulkCount = parseInt(cfg.bulkCount, 10) || 0;
        let targetHtml = '';

        if (bulkCount > 0) {
            targetHtml = 'Clear all active time windows for <strong>' + bulkCount + ' selected rule' + (bulkCount === 1 ? '' : 's') + '</strong>.';
        } else {
            const label = String(cfg.ruleName || ('Rule #' + (parseInt(cfg.ruleId, 10) || 0))).trim();
            targetHtml = 'Clear all active time windows for <strong>' + esc(label) + '</strong>.';
            const hasCounts = (cfg.windowCount !== undefined && cfg.windowCount !== null);
            if (hasCounts) {
                const wc = parseInt(cfg.windowCount, 10) || 0;
                const ec = parseInt(cfg.eventCount, 10) || 0;
                targetHtml += ' <span class="cep-confirm-target-meta">(' +
                    wc + ' active window' + (wc === 1 ? '' : 's') + ', ' +
                    ec + ' tracked event' + (ec === 1 ? '' : 's') + ')</span>';
            }
        }

        return openConfirmModal({
            title: 'Reset active windows',
            targetHtml: targetHtml,
            warningItems: [
                'Active window state, tracked events, and correlation counters are discarded immediately.',
                'Pending "Window closed" operations will not run for cleared windows.',
                'New matching problems will start a fresh correlation window.'
            ],
            confirmLabel: 'Reset windows',
            cancelLabel: 'Cancel',
            confirmClass: 'cep-btn-danger'
        });
    }

    function isMacroValue(val) {
        const s = String(val === undefined || val === null ? '' : val).trim();
        return /^\{\$[A-Za-z0-9_.]+(?::(?:"(?:\\.|[^"])*"|[^}]+))?\}$/.test(s);
    }

    function durationToSeconds(str, allowYear = true) {
        const s = String(str === undefined || str === null ? '' : str).trim();
        if (!s || s === '0') {
            return 0;
        }
        if (isMacroValue(s)) {
            return -1;
        }
        if (/^\d+$/.test(s)) {
            return parseInt(s, 10);
        }
        const m = s.match(/^(\d+)\s*([smhdwySMHDWY])$/);
        if (!m) {
            return NaN;
        }
        const val = parseInt(m[1], 10);
        const unit = m[2].toLowerCase();
        if (unit === 's') return val;
        if (unit === 'm') return val * 60;
        if (unit === 'h') return val * 3600;
        if (unit === 'd') return val * 86400;
        if (unit === 'w') return val * 604800;
        if (unit === 'y') return allowYear ? (val * 31536000) : NaN;
        return NaN;
    }

    function indexToFormulaId(index) {
        let n = parseInt(index, 10);
        if (Number.isNaN(n) || n < 0) n = 0;
        let out = '';
        n += 1;
        while (n > 0) {
            const rem = (n - 1) % 26;
            out = String.fromCharCode(65 + rem) + out;
            n = Math.floor((n - 1) / 26);
        }
        return out;
    }

    function ensureConditionFormulaIds(condArray) {
        if (!Array.isArray(condArray)) return [];
        const used = {};
        let nextAuto = 0;
        condArray.forEach(function (c, i) {
            let fid = String(c.formulaid || '').trim().toUpperCase();
            if (!/^[A-Z]+$/.test(fid) || used[fid]) {
                do {
                    fid = indexToFormulaId(nextAuto++);
                } while (used[fid]);
            } else {
                while (indexToFormulaId(nextAuto) === fid) {
                    nextAuto++;
                }
            }
            used[fid] = true;
            c.formulaid = fid;
            if (i > nextAuto) nextAuto = i + 1;
        });
        return condArray;
    }

    function validateCustomFormulaClient(formula, condArray, contextLabel) {
        const f = String(formula || '').trim();
        if (!f) {
            return contextLabel + ' custom expression formula cannot be empty when Type of calculation is set to Custom expression.';
        }
        const definedIds = {};
        const duplicateIds = [];
        (condArray || []).forEach(function (c, idx) {
            const fid = String((c && c.formulaid) || indexToFormulaId(idx)).trim().toUpperCase();
            if (fid) {
                if (definedIds[fid]) {
                    duplicateIds.push(fid);
                }
                definedIds[fid] = true;
            }
        });
        if (duplicateIds.length > 0) {
            return contextLabel + ' has duplicate condition formula ID "' + duplicateIds[0] + '".';
        }

        // Tokenize: parens, and/or/not, formula IDs [A-Z]+
        const re = /\s*([()]|[A-Z]+|\band\b|\bor\b|\bnot\b)\s*/gy;
        let lastIndex = 0;
        const tokens = [];
        while (lastIndex < f.length) {
            re.lastIndex = lastIndex;
            const m = re.exec(f);
            if (!m) {
                return contextLabel + ' formula contains invalid syntax near "' + f.slice(lastIndex, lastIndex + 16) + '".';
            }
            tokens.push(m[1]);
            lastIndex = re.lastIndex;
        }
        if (tokens.length === 0) {
            return contextLabel + ' formula cannot be empty.';
        }

        let depth = 0;
        let expectOperand = true;
        let justSawNot = false;
        const usedIds = {};
        for (let i = 0; i < tokens.length; i++) {
            const tk = tokens[i];
            if (tk === '(') {
                if (!expectOperand) return contextLabel + ' formula missing operator before "(".';
                depth++;
                justSawNot = false;
            } else if (tk === ')') {
                if (expectOperand) return contextLabel + ' formula has empty or incomplete parentheses before ")".';
                depth--;
                if (depth < 0) return contextLabel + ' formula has unmatched ")".';
                expectOperand = false;
                justSawNot = false;
            } else if (tk === 'not') {
                if (!expectOperand || justSawNot) return contextLabel + ' formula unexpected "not" operator.';
                justSawNot = true;
            } else if (tk === 'and' || tk === 'or') {
                if (expectOperand) return contextLabel + ' formula unexpected "' + tk + '" operator.';
                expectOperand = true;
                justSawNot = false;
            } else {
                if ((tk === 'AND' || tk === 'OR' || tk === 'NOT') && !definedIds[tk]) {
                    return contextLabel + ' logical operator "' + tk + '" must be lowercase ("' + tk.toLowerCase() + '").';
                }
                if (!expectOperand) return contextLabel + ' formula missing operator before condition "' + tk + '".';
                if (!definedIds[tk]) {
                    return contextLabel + ' formula references undefined condition ID "' + tk + '".';
                }
                usedIds[tk] = true;
                expectOperand = false;
                justSawNot = false;
            }
        }
        if (expectOperand || depth !== 0) {
            return contextLabel + ' formula has unbalanced parentheses or trailing operator.';
        }
        const definedKeys = Object.keys(definedIds);
        for (let i = 0; i < definedKeys.length; i++) {
            if (!usedIds[definedKeys[i]]) {
                return contextLabel + ' condition ID "' + definedKeys[i] + '" is defined but not referenced in the formula.';
            }
        }
        return null;
    }

    function isValidTimePeriodClient(val) {
        const str = String(val || '');
        if (!str || str.length > 255) {
            return false;
        }
        const segs = str.split(';');
        for (let i = 0; i < segs.length; i++) {
            const m = segs[i].match(/^([1-7])(?:-([1-7]))?,([0-9]{1,2}):([0-9]{2})-([0-9]{1,2}):([0-9]{2})$/);
            if (!m) {
                return false;
            }
            const wdFrom = parseInt(m[1], 10);
            const wdTill = m[2] ? parseInt(m[2], 10) : wdFrom;
            const hFrom = parseInt(m[3], 10);
            const mFrom = parseInt(m[4], 10);
            const hTill = parseInt(m[5], 10);
            const mTill = parseInt(m[6], 10);
            if (wdFrom > wdTill || mFrom > 59 || mTill > 59) {
                return false;
            }
            const tFrom = hFrom * 3600 + mFrom * 60;
            const tTill = hTill * 3600 + mTill * 60;
            if (tFrom >= tTill || tTill > 86400) {
                return false;
            }
        }
        return true;
    }

    function parseTagList(raw) {
        const out = [];
        String(raw || '').split(',').forEach(function (p) {
            const t = p.trim();
            if (t && out.indexOf(t) === -1) {
                out.push(t);
            }
        });
        return out;
    }

    function severitiesOrDefault(sev) {
        return sev || { 0: 'Not classified', 1: 'Information', 2: 'Warning', 3: 'Average', 4: 'High', 5: 'Disaster' };
    }

    /**
     * Normalize an operation condition object (preserving Zabbix 8.0 25/26/30..35 + operator 10/11 + formulaid).
     */
    function normalizeOpCondition(oc) {
        if (!oc || typeof oc !== 'object') {
            return { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '', formulaid: '' };
        }
        const rawType = parseInt(oc.type, 10);
        const rawOp = parseInt(oc.operator, 10);
        const tag = String(oc.tag || '');
        const val = String(oc.value !== undefined ? oc.value : (oc.tag_value || ''));
        const fid = String(oc.formulaid || '').trim().toUpperCase();

        if (!Number.isNaN(rawType) && rawType < 25) {
            if (rawType === 0) return { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '', formulaid: fid };
            if (rawType === 11) return { type: OPCOND_PROBLEM_OPEN, operator: OP_NO, tag: '', value: '', formulaid: fid };
            if (rawType === 1) return { type: OPCOND_EVENT_SUPPRESSED, operator: OP_YES, tag: '', value: '', formulaid: fid };
            if (rawType === 2) return { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '', formulaid: fid };
            if (rawType === 3) return { type: OPCOND_EVENT_FIRST, operator: OP_YES, tag: '', value: '', formulaid: fid };
            if (rawType === 4) return { type: OPCOND_EVENT_FIRST, operator: OP_NO, tag: '', value: '', formulaid: fid };
            if (rawType === 12) return { type: OPCOND_EVENT_LAST, operator: OP_YES, tag: '', value: '', formulaid: fid };
            if (rawType === 13) return { type: OPCOND_EVENT_LAST, operator: OP_NO, tag: '', value: '', formulaid: fid };
            if (rawType === 5) return { type: OPCOND_EVENT_SYMPTOM, operator: OP_YES, tag: '', value: '', formulaid: fid };
            if (rawType === 6) return { type: OPCOND_EVENT_SYMPTOM, operator: OP_NO, tag: '', value: '', formulaid: fid };
            if (rawType === 7) return { type: OPCOND_EVENT_CLONED, operator: OP_YES, tag: '', value: '', formulaid: fid };
            if (rawType === 8) return { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '', formulaid: fid };
            if (rawType === 9) {
                return { type: OPCOND_TAG_NAME, operator: [0, 1, 2, 3].indexOf(rawOp) !== -1 ? rawOp : OP_EQUALS, tag: tag, value: '', formulaid: fid };
            }
            if (rawType === 10) {
                return { type: OPCOND_TAG_VALUE, operator: [0, 1, 2, 3, 5, 6].indexOf(rawOp) !== -1 ? rawOp : OP_EQUALS, tag: tag, value: val, formulaid: fid };
            }
            return { type: OPCOND_TAG_VALUE, operator: [0, 1, 2, 3, 5, 6].indexOf(rawOp) !== -1 ? rawOp : OP_EQUALS, tag: tag, value: val, formulaid: fid };
        }

        if (rawType === OPCOND_TAG_NAME) {
            return {
                type: OPCOND_TAG_NAME,
                operator: [0, 1, 2, 3].indexOf(rawOp) !== -1 ? rawOp : OP_EQUALS,
                tag: tag,
                value: '',
                formulaid: fid
            };
        }
        if (rawType === OPCOND_TAG_VALUE) {
            return {
                type: OPCOND_TAG_VALUE,
                operator: [0, 1, 2, 3, 5, 6].indexOf(rawOp) !== -1 ? rawOp : OP_EQUALS,
                tag: tag,
                value: val,
                formulaid: fid
            };
        }
        const safeType = BOOL_OPCOND_TYPES.indexOf(rawType) !== -1 ? rawType : OPCOND_PROBLEM_OPEN;
        const safeOp = (rawOp === OP_NO) ? OP_NO : OP_YES;
        return { type: safeType, operator: safeOp, tag: '', value: '', formulaid: fid };
    }

    /**
     * Enforce valid scope per Section 1.3.
     */
    function normalizeScopeForHook(ew, requestedScope) {
        const hook = parseInt(ew, 10) || 0;
        if (hook === EXEC_EVENT_OCCURRED) {
            return SCOPE_CURRENT;
        }
        if (hook === EXEC_WINDOW_CLOSED || hook === EXEC_PATTERN_MATCHED) {
            return SCOPE_ALL;
        }
        const sc = parseInt(requestedScope, 10);
        if (sc === SCOPE_CURRENT || sc === SCOPE_OTHER || sc === SCOPE_ALL) {
            return sc;
        }
        return SCOPE_CURRENT;
    }

    /**
     * Determine disallowed operation condition types for a given window mode and hook (Section 4.1).
     */
    function getDisallowedOpCondTypes(wm, ew, isScopeFilter) {
        const disallowed = [];
        if (wm === 0 || ew === EXEC_EVENT_OCCURRED) {
            disallowed.push(OPCOND_EVENT_FIRST, OPCOND_EVENT_LAST, OPCOND_EVENT_SYMPTOM);
        } else if (wm !== 3) {
            // Hide Symptom rank in Sliding and Pattern (JS) modes per Section 4.1
            disallowed.push(OPCOND_EVENT_SYMPTOM);
        }
        if (ew === EXEC_EVENT_CLOSED && !isScopeFilter) {
            // Triggering event on When Problem Recovers is already closed
            disallowed.push(OPCOND_PROBLEM_OPEN);
        }
        return disallowed;
    }

    async function apiRequest(action, params, method) {
        const httpMethod = method || 'POST';
        let url = 'zabbix.php?action=' + encodeURIComponent(action);
        const options = {
            method: httpMethod,
            headers: { 'X-Requested-With': 'XMLHttpRequest' }
        };

        if (httpMethod === 'GET' && params) {
            const qs = new URLSearchParams(params).toString();
            if (qs) {
                url += '&' + qs;
            }
        } else if (httpMethod !== 'GET') {
            const formData = new URLSearchParams();
            if (params) {
                Object.keys(params).forEach(function (k) {
                    formData.append(k, params[k]);
                });
            }
            const csrfToken = (CFG.csrf_tokens && CFG.csrf_tokens[action]) ? CFG.csrf_tokens[action] : '';
            if (csrfToken && (!params || params._csrf_token === undefined)) {
                formData.append('_csrf_token', csrfToken);
            }
            options.headers['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
            options.body = formData.toString();
        }

        const response = await fetch(url, options);
        const text = await response.text();
        try {
            return JSON.parse(text);
        } catch (err) {
            return { ok: false, error: 'Invalid JSON response from server.' };
        }
    }

    /* ======================================================================
       VIEW 1: DASHBOARD REFRESH & DRAG-AND-DROP REORDERING
       ====================================================================== */

    function stopNativeZabbixPageRefresh() {
        if (window.PageRefresh && typeof window.PageRefresh.stop === 'function') {
            window.PageRefresh.stop();
            window.PageRefresh.delay = null;
        }
    }

    function initAutoRefresh() {
        stopNativeZabbixPageRefresh();
        window.addEventListener('load', stopNativeZabbixPageRefresh);
        setTimeout(stopNativeZabbixPageRefresh, 200);

        const select = document.getElementById('cep-select-refresh-rate');
        const dot = document.getElementById('cep-refresh-dot');
        const btn = document.getElementById('cep-btn-refresh');
        if (!select) {
            return;
        }

        try {
            const saved = localStorage.getItem(STORAGE_KEY_REFRESH);
            if (saved !== null) {
                select.value = saved;
            }
        } catch (e) {}

        function scheduleNext() {
            if (refreshTimer) {
                clearInterval(refreshTimer);
                refreshTimer = null;
            }
            const sec = parseInt(select.value, 10) || 0;
            if (dot) {
                dot.classList.toggle('pulse', sec > 0);
                dot.classList.toggle('paused', sec <= 0);
            }
            if (sec > 0) {
                refreshTimer = setInterval(function () {
                    refreshDashboard(true);
                }, sec * 1000);
            }
        }

        select.addEventListener('change', function () {
            try {
                localStorage.setItem(STORAGE_KEY_REFRESH, select.value);
            } catch (e) {}
            scheduleNext();
        });

        if (btn) {
            btn.addEventListener('click', function () {
                refreshDashboard(false);
            });
        }

        scheduleNext();
    }

    function isEditorModalOpen() {
        const ids = ['cep-wizard-modal-overlay', 'cep-pro-modal-overlay', 'cep-confirm-modal-overlay'];
        return ids.some(function (id) {
            const el = document.getElementById(id);
            return Boolean(el && el.style.display && el.style.display !== 'none');
        });
    }

    function isInspectorModalOpen() {
        return topView === 'inspector' && inspectorState.ruleId > 0;
    }

    function syncTopChrome() {
        const breadcrumb = document.getElementById('cep-breadcrumb-row');
        const switcher = document.getElementById('cep-top-view-switcher');
        const kpiStrip = document.getElementById('cep-kpi-strip');
        const statusBanner = document.getElementById('cep-status-reason-banner');
        const viewRules = document.getElementById('cep-view-rules');
        const viewWindows = document.getElementById('cep-view-windows');
        const viewInspector = document.getElementById('cep-view-inspector');
        const pageTitle = document.getElementById('page-title-general');

        const isInspector = (topView === 'inspector');
        if (breadcrumb) breadcrumb.style.display = isInspector ? 'flex' : 'none';
        if (switcher) switcher.style.display = isInspector ? 'none' : 'inline-flex';
        if (kpiStrip) kpiStrip.style.display = isInspector ? 'none' : '';
        if (statusBanner && isInspector) {
            statusBanner.style.display = 'none';
        }
        if (viewRules) viewRules.style.display = (topView === 'rules') ? 'block' : 'none';
        if (viewWindows) viewWindows.style.display = (topView === 'windows') ? 'block' : 'none';
        if (viewInspector) viewInspector.style.display = isInspector ? 'block' : 'none';

        if (pageTitle) {
            pageTitle.textContent = isInspector ? 'Rule Inspector' : 'Event Processing';
        }

        document.querySelectorAll('.js-cep-top-view').forEach(function (btn) {
            btn.classList.toggle('is-active', btn.getAttribute('data-top-view') === topView);
        });
    }

    function syncBulkSelectionState() {
        const tbody = document.getElementById('cep-pipeline-tbody');
        const massBar = document.getElementById('cep-mass-action-bar');
        const countLabel = document.getElementById('cep-selected-count-label');
        const selectAll = document.getElementById('cep-select-all-rules');
        if (!tbody) return;

        const visibleCheckboxes = Array.from(tbody.querySelectorAll('.js-cep-row-select'));
        const visibleIds = new Set();
        visibleCheckboxes.forEach(function (chk) {
            const rid = parseInt(chk.value, 10);
            if (rid > 0) {
                visibleIds.add(rid);
                chk.checked = selectedRuleIds.has(rid);
            }
        });

        Array.from(selectedRuleIds).forEach(function (rid) {
            if (!visibleIds.has(rid)) {
                selectedRuleIds.delete(rid);
            }
        });

        const selCount = selectedRuleIds.size;
        if (massBar) {
            massBar.style.display = selCount > 0 ? 'flex' : 'none';
        }
        if (countLabel) {
            countLabel.textContent = selCount + ' selected';
        }
        if (selectAll) {
            selectAll.checked = visibleCheckboxes.length > 0 && visibleCheckboxes.every(function (chk) {
                return chk.checked;
            });
        }
    }

    function formatDurationSecondsClient(sec) {
        let s = Math.max(0, Math.round(sec));
        if (s <= 0) return '0s';
        const d = Math.floor(s / 86400);
        s %= 86400;
        const h = Math.floor(s / 3600);
        s %= 3600;
        const m = Math.floor(s / 60);
        s %= 60;
        const parts = [];
        if (d > 0) parts.push(d + 'd');
        if (h > 0) parts.push(h + 'h');
        if (m > 0) parts.push(m + 'm');
        if (s > 0 && d === 0) parts.push(s + 's');
        return parts.slice(0, 3).join(' ');
    }

    function renderAllWindowsView(windowsList) {
        const tbody = document.getElementById('cep-all-windows-tbody');
        const topWinCount = document.getElementById('cep-top-windows-count');
        const list = Array.isArray(windowsList) ? windowsList : (CFG.active_windows || []);
        if (topWinCount) {
            topWinCount.textContent = String(list.length);
        }
        if (!tbody) return;

        if (list.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" class="nothing-to-show">No active CEP windows open.</td></tr>';
            return;
        }

        const html = list.map(function (aw) {
            const wid = parseInt(aw.cep_windowid, 10) || 0;
            const rid = parseInt(aw.cep_ruleid, 10) || 0;
            const capRaw = String(aw.capacity !== undefined && aw.capacity !== null ? aw.capacity : '0').trim();
            const capTxt = (capRaw && capRaw !== '0') ? capRaw : 'Unlimited';
            const expAt = parseInt(aw.expires_at, 10) || 0;
            const srvNow = parseInt(aw.server_now, 10) || Math.floor(Date.now() / 1000);
            let expTxt = 'Indefinite';
            if (aw.is_macro_duration) {
                expTxt = 'Dynamic (' + (aw.duration || '') + ')';
            } else if (expAt > 0) {
                const diff = expAt - srvNow;
                expTxt = diff < 0
                    ? ('Overdue ' + formatDurationSecondsClient(Math.abs(diff)))
                    : formatDurationSecondsClient(diff);
            }
            const winBadge = String(aw.window_label || '') + (aw.duration ? (' · ' + aw.duration) : '');

            let actionsHtml = '<div class="cep-actions-cell" style="justify-content: flex-end;">' +
                '<button type="button" class="btn cep-btn-xs js-cep-open-window-timeline" data-ruleid="' + rid + '" data-windowid="' + wid + '">Open Timeline</button>';
            if (CFG.can_manage !== false) {
                actionsHtml += '<button type="button" class="btn-alt cep-btn-xs js-cep-reset-rule-windows" data-ruleid="' + rid + '" data-rulename="' + esc(aw.rule_name || ('Rule #' + rid)) + '">Reset</button>';
            }
            actionsHtml += '</div>';

            return '<tr>' +
                '<td><span class="cep-mono"><strong>#' + wid + '</strong></span></td>' +
                '<td><a href="javascript:void(0);" class="k8s-cluster-link js-cep-open-window-timeline" data-ruleid="' + rid + '" data-windowid="' + wid + '">' + esc(aw.rule_name || ('Rule #' + rid)) + '</a></td>' +
                '<td><span class="k8s-tag k8s-tag-info">' + esc(winBadge) + '</span></td>' +
                '<td><span class="cep-mono">' + esc(aw.group_by_summary || 'Global') + '</span></td>' +
                '<td class="cep-mono">' + (parseInt(aw.member_count, 10) || 0) + ' / ' + esc(capTxt) + '</td>' +
                '<td class="cep-mono">' + esc(expTxt) + '</td>' +
                '<td style="text-align: right;">' + actionsHtml + '</td>' +
                '</tr>';
        }).join('');
        tbody.innerHTML = html;
    }

    async function refreshDashboard(silent) {
        if (silent && isEditorModalOpen()) {
            return;
        }
        const overlay = document.getElementById('cep-tab-loading');
        const btn = document.getElementById('cep-btn-refresh');
        const form = document.getElementById('cep-filter-form');

        if (!silent && overlay && !isInspectorModalOpen()) {
            overlay.style.display = 'flex';
        }
        if (btn) {
            btn.classList.add('is-loading');
        }

        const params = { ajax: 1 };
        if (form) {
            const fd = new FormData(form);
            fd.forEach(function (val, key) {
                if (key !== 'action') {
                    params[key] = val;
                }
            });
        }

        try {
            const res = await apiRequest('cep.dashboard.view', params, 'GET');
            if (res && res.ok) {
                updateDashboardDom(res);
            }
            if (isInspectorModalOpen()) {
                await refreshOpenInspectorModal(true);
            }
        } catch (e) {
        } finally {
            if (overlay) {
                overlay.style.display = 'none';
            }
            if (btn) {
                btn.classList.remove('is-loading');
            }
        }
    }

    function updateDashboardDom(data) {
        if (data.stats) {
            const s = data.stats;
            const setTxt = function (id, val) {
                const el = document.getElementById(id);
                if (el) el.textContent = String(val);
            };
            const errRules = parseInt(s.rules_with_errors, 10) || 0;
            setTxt('cep-kpi-open-problems', parseInt(s.open_problems_cache, 10) || 0);
            setTxt('cep-kpi-active-windows', parseInt(s.active_windows, 10) || 0);
            setTxt('cep-kpi-problems-in-windows', parseInt(s.problems_in_windows, 10) || 0);
            setTxt('cep-kpi-suppressed-problems', parseInt(s.suppressed_problems, 10) || 0);
            setTxt('cep-kpi-discarded-events', parseInt(s.discarded_events, 10) || 0);
            setTxt('cep-kpi-rules-errors', errRules);

            const errEl = document.getElementById('cep-kpi-rules-errors');
            if (errEl) {
                errEl.classList.toggle('cep-kpi-value-critical', errRules > 0);
            }
        }

        if (data.health_banner) {
            const hb = data.health_banner;
            const banner = document.getElementById('cep-status-reason-banner');
            const badge = document.getElementById('cep-status-reason-badge');
            const textWrap = document.getElementById('cep-status-reason-text');
            const isHealthy = !hb.state || hb.state === 'healthy';

            if (banner) {
                banner.className = 'k8s-status-reason status-reason-' + (hb.state || 'healthy');
                banner.style.display = (isHealthy || topView === 'inspector') ? 'none' : '';
            }
            if (badge) {
                badge.className = 'status-badge ' + (hb.badge_class || 'status-healthy');
                badge.textContent = hb.badge_label || 'Healthy';
            }
            if (textWrap) {
                const span = textWrap.querySelector('span');
                if (span) {
                    span.textContent = hb.reason_text || '';
                }
            }
        }

        if (typeof data.table_html === 'string') {
            const container = document.getElementById('cep-pipeline-table-container');
            if (container) {
                container.innerHTML = data.table_html;
                initPipelineDragAndDrop();
                syncBulkSelectionState();
            }
        }

        if (Array.isArray(data.all_rules)) {
            CFG.all_rules = data.all_rules;
            const topRulesCnt = document.getElementById('cep-top-rules-count');
            if (topRulesCnt) {
                topRulesCnt.textContent = String(data.all_rules.length);
            }
        }
        if (Array.isArray(data.active_windows)) {
            CFG.active_windows = data.active_windows;
            renderAllWindowsView(data.active_windows);
        }
        if (data.tag_catalog && typeof data.tag_catalog === 'object') {
            CFG.tag_catalog = data.tag_catalog;
        }
    }

    function initPipelineDragAndDrop() {
        if (CFG.can_manage === false) {
            return;
        }
        const tbody = document.getElementById('cep-pipeline-tbody');
        if (!tbody) {
            return;
        }

        tbody.querySelectorAll('.cep-pipeline-row').forEach(function (row) {
            if (row.getAttribute('draggable') === 'false') {
                return;
            }
            row.addEventListener('dragstart', function (e) {
                if (e.target && e.target.closest('input, button, a, select, label')) {
                    e.preventDefault();
                    return;
                }
                draggedRow = row;
                row.classList.add('is-dragging');
                if (e.dataTransfer) {
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', row.getAttribute('data-ruleid') || '');
                }
            });

            row.addEventListener('dragend', function () {
                row.classList.remove('is-dragging');
                tbody.querySelectorAll('.cep-pipeline-row').forEach(function (r) {
                    r.classList.remove('drag-over-top', 'drag-over-bottom');
                });
                draggedRow = null;
            });

            row.addEventListener('dragover', function (e) {
                e.preventDefault();
                if (!draggedRow || draggedRow === row) {
                    return;
                }
                const rect = row.getBoundingClientRect();
                const midpoint = rect.top + rect.height / 2;
                row.classList.remove('drag-over-top', 'drag-over-bottom');
                row.classList.add(e.clientY < midpoint ? 'drag-over-top' : 'drag-over-bottom');
            });

            row.addEventListener('dragleave', function () {
                row.classList.remove('drag-over-top', 'drag-over-bottom');
            });

            row.addEventListener('drop', async function (e) {
                e.preventDefault();
                row.classList.remove('drag-over-top', 'drag-over-bottom');
                if (!draggedRow || draggedRow === row) {
                    return;
                }

                const prevStates = Array.from(tbody.querySelectorAll('.cep-pipeline-row')).map(function (r) {
                    const sb = r.querySelector('.cep-seq-badge');
                    return {
                        row: r,
                        sortorder: r.getAttribute('data-sortorder') || '',
                        badgeText: sb ? sb.textContent : ''
                    };
                });

                const rect = row.getBoundingClientRect();
                const midpoint = rect.top + rect.height / 2;
                if (e.clientY < midpoint) {
                    tbody.insertBefore(draggedRow, row);
                } else {
                    tbody.insertBefore(draggedRow, row.nextSibling);
                }

                const orderedIds = [];
                tbody.querySelectorAll('.cep-pipeline-row').forEach(function (r, idx) {
                    const rid = parseInt(r.getAttribute('data-ruleid'), 10);
                    if (rid > 0) {
                        orderedIds.push(rid);
                    }
                    r.setAttribute('data-sortorder', String(idx));
                    const seqBadge = r.querySelector('.cep-seq-badge');
                    if (seqBadge) {
                        seqBadge.textContent = '#' + (idx + 1);
                    }
                });

                const res = await apiRequest('cep.rule.manage', {
                    subaction: 'reorder',
                    ordered_ids: JSON.stringify(orderedIds)
                });
                if (res && res.ok) {
                    if (Array.isArray(CFG.all_rules)) {
                        orderedIds.forEach(function (rid, idx) {
                            const found = CFG.all_rules.find(function (item) {
                                return parseInt(item.cep_ruleid, 10) === rid;
                            });
                            if (found) {
                                found.sortorder = idx;
                            }
                        });
                    }
                    showToast(res.message || 'Execution order updated.');
                } else {
                    prevStates.forEach(function (st) {
                        st.row.setAttribute('data-sortorder', st.sortorder);
                        const sb = st.row.querySelector('.cep-seq-badge');
                        if (sb) {
                            sb.textContent = st.badgeText;
                        }
                        tbody.appendChild(st.row);
                    });
                    showToast((res && res.error) ? res.error : 'Failed to reorder rules.', true);
                }
            });
        });
    }

    /* ======================================================================
       VIEW 2: FULL-PAGE RULE INSPECTOR (Active Windows, History, Rule Flow)
       ====================================================================== */

    function renderInspectorSelectedWindow() {
        if (!lastInspectorData) return;
        const bodyEl = document.getElementById('cep-inspector-view-body');
        if (!bodyEl) return;

        const windows = Array.isArray(lastInspectorData.windows) ? lastInspectorData.windows : [];
        if (windows.length === 0) return;

        let targetWid = inspectorState.selectedWindowId;
        let winObj = windows.find(function (w) {
            return parseInt(w.cep_windowid, 10) === targetWid;
        });
        if (!winObj) {
            winObj = windows[0];
            targetWid = parseInt(winObj.cep_windowid, 10);
            inspectorState.selectedWindowId = targetWid;
        }

        const winSel = document.getElementById('cep-inspector-window-select');
        if (winSel) {
            winSel.value = String(targetWid);
        }

        bodyEl.querySelectorAll('.cep-window-panel').forEach(function (panel) {
            const pid = parseInt(panel.getAttribute('data-window-id'), 10);
            const activePanel = (pid === targetWid);
            panel.style.display = activePanel ? 'block' : 'none';
            if (!activePanel) return;

            panel.querySelectorAll('.js-cep-win-submode').forEach(function (btn) {
                btn.classList.toggle('is-active', btn.getAttribute('data-submode') === inspectorState.submode);
            });

            const orderMode = inspectorState.orderMode === 'arrival' ? 'arrival' : 'grouped';
            const collapsedMap = inspectorState.collapsedParents || {};
            panel.querySelectorAll('.js-cep-win-order').forEach(function (btn) {
                btn.classList.toggle('is-active', btn.getAttribute('data-win-order') === orderMode);
            });

            const tblEl = panel.querySelector('.cep-win-members-table');
            if (tblEl) {
                tblEl.classList.toggle('is-flat-arrival', orderMode === 'arrival');
                const tbody = tblEl.querySelector('tbody');
                if (tbody) {
                    const rows = Array.prototype.slice.call(tbody.querySelectorAll('tr.cep-win-member-row'));
                    if (rows.length > 1) {
                        rows.sort(function (ra, rb) {
                            const attr = orderMode === 'arrival' ? 'data-arrival-rank' : 'data-grouped-rank';
                            return (parseInt(ra.getAttribute(attr), 10) || 0) - (parseInt(rb.getAttribute(attr), 10) || 0);
                        });
                        rows.forEach(function (r) {
                            tbody.appendChild(r);
                            const pid = parseInt(r.getAttribute('data-parent-eventid') || '0', 10);
                            const hideRow = (orderMode === 'grouped' && pid > 0 && Boolean(collapsedMap[pid]));
                            r.style.display = hideRow ? 'none' : '';
                        });
                    }
                    tbody.querySelectorAll('.js-cep-toggle-win-group').forEach(function (gBtn) {
                        const pid = parseInt(gBtn.getAttribute('data-target-parent') || '0', 10);
                        const isCol = Boolean(pid > 0 && collapsedMap[pid]);
                        gBtn.setAttribute('aria-expanded', isCol ? 'false' : 'true');
                        const caret = gBtn.querySelector('.cep-group-caret');
                        if (caret) {
                            caret.innerHTML = isCol ? '&#9656;' : '&#9662;';
                        }
                    });
                }
            }

            const tlWrap = panel.querySelector('.cep-window-timeline-wrap');
            const tblWrap = panel.querySelector('.cep-window-table-wrap');
            if (tlWrap) tlWrap.style.display = (inspectorState.submode === 'timeline') ? 'block' : 'none';
            if (tblWrap) tblWrap.style.display = (inspectorState.submode === 'table') ? 'block' : 'none';

            if (inspectorState.submode === 'timeline' && window.QuadCepWindowTimeline) {
                const mountEl = document.getElementById('cep-window-timeline-root-' + targetWid);
                if (mountEl) {
                    const winMembers = Array.isArray(winObj.members) ? winObj.members : [];
                    const winCtx = lastInspectorData.window_context || {};
                    if (!inspectorState.userPickedUpdates) {
                        inspectorState.showUpdates = winMembers.some(function (m) {
                            return Array.isArray(m.updates) && m.updates.length > 0;
                        });
                    }
                    if (!inspectorState.userPickedRange) {
                        const durSec = parseInt(winObj.duration_sec || winCtx.duration_sec || 0, 10) || 0;
                        const nowSnap = parseInt(winCtx.server_now || 0, 10) || Math.floor(Date.now() / 1000);
                        let minClk = 0;
                        winMembers.forEach(function (m) {
                            const c = parseInt(m.clock || 0, 10) || 0;
                            if (c > 0 && (minClk === 0 || c < minClk)) {
                                minClk = c;
                            }
                        });
                        if (durSec > 3600 && minClk > 0 && (nowSnap - minClk) < durSec * 0.15) {
                            inspectorState.rangeMode = 'events';
                        } else {
                            inspectorState.rangeMode = 'full';
                        }
                    }

                    window.QuadCepWindowTimeline.render(
                        mountEl,
                        winObj,
                        winCtx,
                        {
                            zoomFactor: inspectorState.zoomFactor,
                            showUpdates: inspectorState.showUpdates,
                            rangeMode: inspectorState.rangeMode,
                            selectedEventId: inspectorState.selectedEventId,
                            orderMode: orderMode,
                            collapsedParents: collapsedMap
                        },
                        {
                            onRangeModeChange: function (rm) {
                                inspectorState.userPickedRange = true;
                                inspectorState.rangeMode = rm;
                                inspectorState.zoomFactor = 1;
                                renderInspectorSelectedWindow();
                            },
                            onZoomChange: function (z) {
                                inspectorState.zoomFactor = z;
                                renderInspectorSelectedWindow();
                            },
                            onToggleUpdates: function (upd) {
                                inspectorState.userPickedUpdates = true;
                                inspectorState.showUpdates = upd;
                                renderInspectorSelectedWindow();
                            },
                            onSelectEvent: function (eid) {
                                inspectorState.selectedEventId = eid;
                                renderInspectorSelectedWindow();
                            },
                            onToggleGroup: function (pid, forceVal) {
                                if (!inspectorState.collapsedParents) {
                                    inspectorState.collapsedParents = {};
                                }
                                const nextCollapsed = (typeof forceVal === 'boolean')
                                    ? forceVal
                                    : !inspectorState.collapsedParents[pid];
                                inspectorState.collapsedParents[pid] = nextCollapsed;
                                if (nextCollapsed && winObj && Array.isArray(winObj.members)) {
                                    const curSel = inspectorState.selectedEventId;
                                    const selMem = winObj.members.find(function (m) { return parseInt(m.eventid, 10) === curSel; });
                                    if (selMem && parseInt(selMem.group_parent_id || 0, 10) === pid) {
                                        inspectorState.selectedEventId = pid;
                                    }
                                }
                                renderInspectorSelectedWindow();
                            }
                        }
                    );
                }
            }
        });
    }

    function applyHistoryClientFilter(filterKey) {
        inspectorState.historyFilter = filterKey || 'all';
        const bodyEl = document.getElementById('cep-inspector-view-body');
        if (!bodyEl) return;

        const viewMode = inspectorState.historyViewMode === 'raw' ? 'raw' : 'grouped';
        bodyEl.querySelectorAll('.js-cep-history-filter').forEach(function (btn) {
            btn.classList.toggle('is-active', btn.getAttribute('data-history-filter') === inspectorState.historyFilter);
        });
        bodyEl.querySelectorAll('.js-cep-history-viewmode').forEach(function (btn) {
            btn.classList.toggle('is-active', btn.getAttribute('data-hist-view') === viewMode);
        });

        const groupedPane = document.getElementById('cep-history-grouped-pane');
        const rawPane = document.getElementById('cep-history-raw-pane');
        if (groupedPane) groupedPane.style.display = (viewMode === 'grouped') ? 'block' : 'none';
        if (rawPane) rawPane.style.display = (viewMode === 'raw') ? 'block' : 'none';

        let visibleProblems = 0;
        const lifeRows = bodyEl.querySelectorAll('.cep-history-lifecycle-row');
        lifeRows.forEach(function (tr) {
            const cats = (tr.getAttribute('data-categories') || '').split(',');
            const show = (inspectorState.historyFilter === 'all' || cats.indexOf(inspectorState.historyFilter) !== -1);
            tr.style.display = show ? '' : 'none';
            if (show) visibleProblems++;
        });

        const collapsedHist = inspectorState.collapsedHistGroups || {};
        bodyEl.querySelectorAll('.cep-hist-incident-card').forEach(function (card) {
            const gKey = card.getAttribute('data-hist-group') || '';
            let grpVis = 0;
            card.querySelectorAll('.cep-history-lifecycle-row').forEach(function (tr) {
                if (tr.style.display !== 'none') grpVis++;
            });
            card.style.display = grpVis > 0 ? '' : 'none';
            const cntEl = card.querySelector('.js-hist-group-count');
            const sumEl = card.querySelector('.js-hist-group-summary');
            if (cntEl) cntEl.textContent = String(grpVis);
            if (sumEl) {
                sumEl.textContent = grpVis + (card.classList.contains('is-incident') ? ' correlated problem(s)' : ' problem(s)');
            }
            const isCol = Boolean(gKey && collapsedHist[gKey]);
            const bodyBox = card.querySelector('.cep-hist-incident-body');
            if (bodyBox) bodyBox.style.display = isCol ? 'none' : '';
            const tBtn = card.querySelector('.js-cep-toggle-hist-group');
            if (tBtn) {
                tBtn.setAttribute('aria-expanded', isCol ? 'false' : 'true');
                const caret = tBtn.querySelector('.cep-group-caret');
                if (caret) caret.innerHTML = isCol ? '&#9656;' : '&#9662;';
            }
        });

        let visibleRaw = 0;
        const rawRows = bodyEl.querySelectorAll('.cep-history-row');
        rawRows.forEach(function (tr) {
            const et = tr.getAttribute('data-entry-type') || '';
            const show = (inspectorState.historyFilter === 'all' || inspectorState.historyFilter === et);
            tr.style.display = show ? '' : 'none';
            if (show) visibleRaw++;
        });

        const activeVis = (viewMode === 'raw') ? visibleRaw : visibleProblems;
        const tableWrap = document.getElementById('cep-history-table-wrap');
        const emptyBox = document.getElementById('cep-history-empty-box');
        const countLabel = document.getElementById('cep-history-showing-count');
        if (tableWrap) tableWrap.style.display = activeVis > 0 ? 'block' : 'none';
        if (emptyBox) emptyBox.style.display = activeVis === 0 ? 'block' : 'none';
        if (countLabel) {
            countLabel.textContent = (viewMode === 'raw')
                ? ('Showing ' + activeVis + ' audit entry(s)')
                : ('Showing ' + activeVis + ' problem(s)');
        }
    }

    async function openInspectorModal(ruleId, initialTab, silent, opts) {
        const options = opts || {};
        const rid = parseInt(ruleId, 10) || 0;
        if (rid <= 0) return;

        const isSameRule = (inspectorState.ruleId === rid);
        inspectorState.ruleId = rid;
        if (initialTab) {
            if (initialTab === 'suppressed' || initialTab === 'closed' || initialTab === 'audit') {
                inspectorState.tab = 'history';
                inspectorState.historyFilter = (initialTab === 'audit') ? 'modified' : initialTab;
            } else {
                inspectorState.tab = initialTab;
            }
        }
        if (options.historyFilter) {
            inspectorState.historyFilter = options.historyFilter;
        } else if (!isSameRule && !initialTab) {
            inspectorState.historyFilter = 'all';
        }
        if (options.range) {
            inspectorState.range = options.range;
        }
        if (options.selectedWindowId !== undefined) {
            inspectorState.selectedWindowId = parseInt(options.selectedWindowId, 10) || 0;
        } else if (!isSameRule) {
            inspectorState.selectedWindowId = 0;
            inspectorState.orderMode = 'grouped';
            inspectorState.collapsedParents = {};
            inspectorState.historyViewMode = 'grouped';
            inspectorState.collapsedHistGroups = {};
            inspectorState.rangeMode = 'full';
            inspectorState.userPickedRange = false;
            inspectorState.showUpdates = false;
            inspectorState.userPickedUpdates = false;
            inspectorState.zoomFactor = 1;
            inspectorState.selectedEventId = 0;
            inspectorState.lastRuleJson = '';
        }

        topView = 'inspector';
        syncTopChrome();

        const bodyEl = document.getElementById('cep-inspector-view-body');
        const resetBtn = document.getElementById('cep-btn-reset-windows');
        const editRuleBtn = document.getElementById('cep-btn-edit-inspector-rule');
        const titleEditBtn = document.getElementById('cep-inspector-title-edit');
        const titleStaticEl = document.getElementById('cep-inspector-title-text');
        const breadcrumbTitle = document.getElementById('cep-breadcrumb-title');
        const winBadge = document.getElementById('cep-inspector-window-badge');
        const statusBadge = document.getElementById('cep-inspector-status-badge');
        const metaEl = document.getElementById('cep-inspector-rule-meta');
        if (!bodyEl) return;

        if (!silent) {
            bodyEl.innerHTML = '<div style="padding: 32px; text-align: center;"><div class="quad-spinner" style="margin: 0 auto 10px auto;"></div>Loading rule inspector...</div>';
        }
        if (resetBtn) resetBtn.setAttribute('data-ruleid', String(rid));
        if (editRuleBtn) editRuleBtn.setAttribute('data-ruleid', String(rid));
        if (titleEditBtn) titleEditBtn.setAttribute('data-ruleid', String(rid));

        const res = await apiRequest('cep.inspector.view', {
            cep_ruleid: rid,
            tab: inspectorState.tab || 'windows',
            range: inspectorState.range || '24h',
            history_filter: inspectorState.historyFilter || 'all'
        }, 'GET');

        if (res && res.ok) {
            lastInspectorData = res;
            lastInspectorRule = res.rule || null;
            inspectorState.tab = res.active_tab || inspectorState.tab;
            inspectorState.range = res.range || inspectorState.range;
            inspectorState.historyFilter = res.history_filter || inspectorState.historyFilter;

            const ruleObj = res.rule || {};
            const ruleWm = (ruleObj.window_mode !== undefined) ? parseInt(ruleObj.window_mode, 10) : -1;
            const cleanName = String(res.rule_name || ('Rule #' + rid)).replace(/\s*\u00b7\s*NONE$/i, '').trim();
            const winCount = (res.counts && res.counts.windows !== undefined) ? parseInt(res.counts.windows, 10) : 0;

            if (titleEditBtn) titleEditBtn.textContent = cleanName;
            if (titleStaticEl) titleStaticEl.textContent = cleanName;
            if (breadcrumbTitle) breadcrumbTitle.textContent = cleanName;

            if (winBadge) {
                const wmLabels = CFG.window_modes || {};
                const wmTxt = wmLabels[ruleWm] || 'No Window';
                const durTxt = (ruleWm !== 0 && ruleObj.duration && ruleObj.duration !== '0') ? (' · ' + ruleObj.duration) : '';
                winBadge.textContent = wmTxt + durTxt;
                winBadge.className = 'k8s-tag ' + (ruleWm !== 0 ? 'k8s-tag-info' : 'k8s-tag-secondary');
            }
            if (statusBadge) {
                const isEn = parseInt(ruleObj.status, 10) === 0;
                statusBadge.textContent = isEn ? 'Enabled' : 'Disabled';
                statusBadge.className = 'status-badge ' + (isEn ? 'status-healthy' : 'status-secondary');
            }
            if (metaEl) {
                const scenMatch = String(ruleObj.scenario_type || '').match(/^scenario_(\d+)$/);
                const scenId = scenMatch ? parseInt(scenMatch[1], 10) : 0;
                const scenMeta = (scenId > 0 && CFG.scenarios && CFG.scenarios[scenId])
                    ? ('Template ' + scenId + ': ' + CFG.scenarios[scenId].short)
                    : 'Pro Rule';
                const flowTxt = parseInt(ruleObj.stop, 10) === 1 ? 'Stop' : 'Continue';
                metaEl.textContent = scenMeta + ' · Flow: ' + flowTxt;
            }
            if (resetBtn) {
                resetBtn.style.display = (CFG.can_manage !== false && ruleWm !== 0 && winCount > 0) ? '' : 'none';
            }

            // Preserve existing Rule Flow SVG & zoom during silent auto-refresh if rule definition hasn't changed
            const newRuleJson = JSON.stringify(ruleObj);
            let savedFlowNode = null;
            if (silent && inspectorState.lastRuleJson === newRuleJson) {
                const prevFlow = document.getElementById('cep-inspector-flow-visualizer');
                if (prevFlow && prevFlow.firstChild) {
                    savedFlowNode = prevFlow;
                }
            }

            bodyEl.innerHTML = res.html || '';
            renderInspectorSelectedWindow();
            applyHistoryClientFilter(inspectorState.historyFilter);

            const flowEl = document.getElementById('cep-inspector-flow-visualizer');
            if (flowEl && res.rule) {
                if (savedFlowNode && flowEl.parentNode) {
                    flowEl.parentNode.replaceChild(savedFlowNode, flowEl);
                } else {
                    inspectorState.lastRuleJson = newRuleJson;
                    const inspScenMatch = String(res.rule.scenario_type || '').match(/^scenario_(\d+)$/);
                    const inspScenId = inspScenMatch ? parseInt(inspScenMatch[1], 10) : 0;
                    const canEditInspRule = (CFG.can_manage !== false);
                    renderRuleFlowVisualizer(flowEl, res.rule, {
                        autoHighlightOnClick: false,
                        resolveNodeLink: function (meta) {
                            const sectionRef = inspScenId > 0
                                ? ('Template #' + inspScenId + ' \u00b7 ' + resolveWizardFlowTarget(inspScenId, res.rule, meta).label)
                                : ('Pro Rule \u00b7 ' + resolveProFlowLabel(res.rule, meta));
                            return {
                                ruleName: cleanName,
                                sourceRef: sectionRef,
                                actionLabel: 'Edit in rule \u2197',
                                canJump: canEditInspRule
                            };
                        },
                        onJumpToNode: canEditInspRule ? async function (meta) {
                            const fullRes = await apiRequest('cep.rule.manage', {
                                subaction: 'get_rule',
                                cep_ruleid: rid
                            }, 'GET');
                            const targetRule = (fullRes && fullRes.ok && fullRes.rule) ? fullRes.rule : res.rule;
                            const sMatch = String(targetRule.scenario_type || '').match(/^scenario_(\d+)$/);
                            const sid = sMatch ? parseInt(sMatch[1], 10) : 0;
                            if (sid > 0) {
                                openWizardModal(targetRule);
                                setTimeout(function () {
                                    highlightWizardFlowNode(sid, targetRule, meta);
                                }, 90);
                            } else {
                                openProModal(targetRule);
                                setTimeout(function () {
                                    highlightProFlowNode(meta);
                                }, 90);
                            }
                        } : undefined
                    });
                }
            }
        } else if (!silent) {
            bodyEl.innerHTML = '<div class="quad-notice-box msg-details">Unable to load Rule Inspector data.</div>';
        }
    }

    async function refreshOpenInspectorModal(silent) {
        if (!isInspectorModalOpen()) {
            return;
        }
        await openInspectorModal(inspectorState.ruleId, inspectorState.tab, Boolean(silent));
    }

    /* ======================================================================
       LIVE DATABASE TAG AUTOCOMPLETE COMBOBOX (Section 2.1)
       ====================================================================== */

    let tagAcActiveInput = null;
    let tagAcActiveIndex = -1;
    let tagAcSuggestions = [];

    const INTERNAL_AUTOCOMPLETE_TAGS = {
        cep_accepted: true,
        cep_burst_counted: true,
        cep_quorum_counted: true
    };

    function isInternalHelperTag(tagName) {
        const key = String(tagName || '').trim().toLowerCase();
        return Boolean(key && INTERNAL_AUTOCOMPLETE_TAGS[key]);
    }

    function getTagCatalog() {
        const cat = CFG.tag_catalog || {};
        const rawTags = Array.isArray(cat.tags) ? cat.tags : [];
        const rawMap = (cat.values_by_tag && typeof cat.values_by_tag === 'object') ? cat.values_by_tag : {};
        const filteredTags = rawTags.filter(function (t) {
            return !isInternalHelperTag(t);
        });
        const filteredMap = {};
        Object.keys(rawMap).forEach(function (k) {
            if (!isInternalHelperTag(k)) {
                filteredMap[k] = rawMap[k];
            }
        });
        return {
            tags: filteredTags,
            values_by_tag: filteredMap
        };
    }

    function resolvePairedTagName(inputEl) {
        const pairSel = inputEl.getAttribute('data-cep-tag-pair');
        if (pairSel) {
            const pairEl = document.querySelector(pairSel);
            if (pairEl) {
                return String(pairEl.value || '').trim();
            }
        }
        const row = inputEl.closest('.cep-logic-row, .cep-pro-op-main-row, .cep-check-row, .cep-js-preset-fields');
        if (row) {
            const sibling = row.querySelector('.js-cond-tag, .js-pro-op-tag, .js-pro-oc-tag, .js-preset-tag-key');
            if (sibling) {
                return String(sibling.value || '').trim();
            }
        }
        return '';
    }

    function computeTagSuggestions(inputEl) {
        const mode = inputEl.getAttribute('data-cep-tag-ac') || 'name';
        const rawVal = String(inputEl.value || '');
        let query = rawVal.trim().toLowerCase();
        let pool = [];
        let maxResults = 24;

        if (mode === 'host') {
            pool = Object.values(CFG.hosts || {});
            maxResults = 60;
        } else if (mode === 'hostgroup') {
            pool = Object.values(CFG.hostgroups || {});
            maxResults = 60;
        } else {
            const catalog = getTagCatalog();
            if (mode === 'csv') {
                const parts = rawVal.split(',');
                query = String(parts[parts.length - 1] || '').trim().toLowerCase();
                pool = catalog.tags;
            } else if (mode === 'value') {
                const tagName = resolvePairedTagName(inputEl);
                if (tagName && Array.isArray(catalog.values_by_tag[tagName]) && catalog.values_by_tag[tagName].length > 0) {
                    pool = catalog.values_by_tag[tagName];
                } else if (tagName) {
                    const lowerKey = Object.keys(catalog.values_by_tag).find(function (k) {
                        return k.toLowerCase() === tagName.toLowerCase();
                    });
                    if (lowerKey && Array.isArray(catalog.values_by_tag[lowerKey])) {
                        pool = catalog.values_by_tag[lowerKey];
                    }
                }
                if (pool.length === 0) {
                    const seen = {};
                    Object.keys(catalog.values_by_tag).forEach(function (k) {
                        (catalog.values_by_tag[k] || []).forEach(function (v) {
                            if (v && !seen[v]) {
                                seen[v] = true;
                                pool.push(v);
                            }
                        });
                    });
                }
            } else {
                pool = catalog.tags;
            }
        }

        const matches = pool.filter(function (item) {
            const s = String(item || '').trim();
            if (!s) return false;
            if ((mode === 'name' || mode === 'csv') && isInternalHelperTag(s)) return false;
            if (!query) return true;
            return s.toLowerCase().indexOf(query) !== -1;
        });

        matches.sort(function (a, b) {
            const al = String(a).toLowerCase();
            const bl = String(b).toLowerCase();
            if (query) {
                const aStarts = al.indexOf(query) === 0 ? 0 : 1;
                const bStarts = bl.indexOf(query) === 0 ? 0 : 1;
                if (aStarts !== bStarts) return aStarts - bStarts;
            }
            return al.localeCompare(bl);
        });

        return matches.slice(0, maxResults);
    }

    function applyTagSuggestion(inputEl, chosen) {
        if (!inputEl) return;
        const mode = inputEl.getAttribute('data-cep-tag-ac') || 'name';
        if (mode === 'csv') {
            const parts = String(inputEl.value || '').split(',');
            parts[parts.length - 1] = (parts.length > 1 ? ' ' : '') + chosen;
            inputEl.value = parts.map(function (p, idx) {
                return idx === 0 ? p.trim() : (' ' + p.trim());
            }).join(',');
        } else {
            inputEl.value = chosen;
        }
        inputEl.dispatchEvent(new Event('input', { bubbles: true }));
        inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function initTagAutocomplete(root) {
        if (!root) return;
        let dropdown = document.getElementById('cep-tag-ac-dropdown');
        if (!dropdown) {
            dropdown = document.createElement('div');
            dropdown.id = 'cep-tag-ac-dropdown';
            dropdown.className = 'cep-tag-ac-dropdown';
            dropdown.style.display = 'none';
            root.appendChild(dropdown);
        }

        function hideDropdown() {
            dropdown.style.display = 'none';
            tagAcActiveInput = null;
            tagAcActiveIndex = -1;
            tagAcSuggestions = [];
        }

        function positionAndRender(inputEl) {
            const items = computeTagSuggestions(inputEl);
            tagAcSuggestions = items;
            tagAcActiveInput = inputEl;
            tagAcActiveIndex = -1;

            if (items.length === 0) {
                dropdown.style.display = 'none';
                return;
            }

            let html = '';
            items.forEach(function (val, i) {
                html += '<div class="cep-tag-ac-item" data-ac-idx="' + i + '">' + esc(val) + '</div>';
            });
            dropdown.innerHTML = html;

            const rect = inputEl.getBoundingClientRect();
            const minWidth = Math.max(rect.width, 180);
            dropdown.style.minWidth = minWidth + 'px';
            dropdown.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - minWidth - 12)) + 'px';
            const spaceBelow = window.innerHeight - rect.bottom;
            if (spaceBelow < 180 && rect.top > 200) {
                dropdown.style.top = 'auto';
                dropdown.style.bottom = (window.innerHeight - rect.top + 4) + 'px';
            } else {
                dropdown.style.bottom = 'auto';
                dropdown.style.top = (rect.bottom + 4) + 'px';
            }
            dropdown.style.display = 'block';
        }

        function highlightActive() {
            dropdown.querySelectorAll('.cep-tag-ac-item').forEach(function (el, idx) {
                const active = idx === tagAcActiveIndex;
                el.classList.toggle('is-active', active);
                if (active && typeof el.scrollIntoView === 'function') {
                    el.scrollIntoView({ block: 'nearest' });
                }
            });
        }

        root.addEventListener('focusin', function (e) {
            const target = e.target.closest('input[data-cep-tag-ac]');
            if (target) {
                positionAndRender(target);
            }
        });

        root.addEventListener('input', function (e) {
            const target = e.target.closest('input[data-cep-tag-ac]');
            if (target) {
                positionAndRender(target);
            }
        });

        root.addEventListener('keydown', function (e) {
            const target = e.target.closest('input[data-cep-tag-ac]');
            if (!target || dropdown.style.display === 'none' || tagAcSuggestions.length === 0) {
                return;
            }
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                tagAcActiveIndex = (tagAcActiveIndex + 1) % tagAcSuggestions.length;
                highlightActive();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                tagAcActiveIndex = (tagAcActiveIndex <= 0) ? (tagAcSuggestions.length - 1) : (tagAcActiveIndex - 1);
                highlightActive();
            } else if (e.key === 'Enter' && tagAcActiveIndex >= 0 && tagAcSuggestions[tagAcActiveIndex] !== undefined) {
                e.preventDefault();
                applyTagSuggestion(target, tagAcSuggestions[tagAcActiveIndex]);
                hideDropdown();
            } else if (e.key === 'Escape') {
                hideDropdown();
            }
        });

        dropdown.addEventListener('mousedown', function (e) {
            const item = e.target.closest('.cep-tag-ac-item');
            if (item && tagAcActiveInput) {
                e.preventDefault();
                const idx = parseInt(item.getAttribute('data-ac-idx'), 10);
                if (!Number.isNaN(idx) && tagAcSuggestions[idx] !== undefined) {
                    applyTagSuggestion(tagAcActiveInput, tagAcSuggestions[idx]);
                }
                hideDropdown();
            }
        });

        ['mousedown', 'click'].forEach(function (evName) {
            document.addEventListener(evName, function (e) {
                if (!e.target.closest('#cep-tag-ac-dropdown') && !e.target.closest('input[data-cep-tag-ac]')) {
                    hideDropdown();
                }
            });
        });

        root.addEventListener('focusout', function () {
            setTimeout(function () {
                const active = document.activeElement;
                if (!active || (!active.closest('#cep-tag-ac-dropdown') && !active.matches('input[data-cep-tag-ac]'))) {
                    hideDropdown();
                }
            }, 120);
        });

        root.querySelectorAll('.quad-modal-body').forEach(function (mb) {
            mb.addEventListener('scroll', function () {
                if (dropdown.style.display !== 'none') {
                    hideDropdown();
                }
            }, { passive: true });
        });
    }

    /* ======================================================================
       STRUCTURED LOGICAL CONDITION CARDS (Section 4.3, matching cep_rule.c:234)
       ====================================================================== */

    function getRuleConditionGroupKey(c) {
        const t = parseInt(c.type, 10) || 0;
        if (t === 4) {
            return 'tagval:' + String(c.tag || '').trim().toLowerCase();
        }
        return 'type:' + t;
    }

    function getOpConditionGroupKey(c) {
        const norm = normalizeOpCondition(c);
        if (norm.type === OPCOND_TAG_VALUE) {
            return 'tagval:' + String(norm.tag || '').trim().toLowerCase();
        }
        return 'type:' + norm.type;
    }

    /**
     * Compute boolean divider word (AND vs OR) between row i-1 and row i per Section 4.3 & cep_rule.c:234.
     */
    function computeDividerWord(evalType, prevCond, currCond, isOpCard) {
        const rawEv = parseInt(evalType, 10);
        const ev = !Number.isNaN(rawEv) ? rawEv : 0;
        if (ev === 1) return 'AND';
        if (ev === 2) return 'OR';
        if (ev === 3) return 'EXPR';
        const keyPrev = isOpCard ? getOpConditionGroupKey(prevCond) : getRuleConditionGroupKey(prevCond);
        const keyCurr = isOpCard ? getOpConditionGroupKey(currCond) : getRuleConditionGroupKey(currCond);
        return (keyPrev === keyCurr) ? 'OR' : 'AND';
    }

    function renderLogicDividerHtml(word, divIdx) {
        const cls = word === 'OR' ? 'is-or' : (word === 'EXPR' ? 'is-expr' : 'is-and');
        return '<div class="cep-logic-divider" data-div-idx="' + divIdx + '">' +
            '<span class="cep-logic-divider-stem"></span>' +
            '<span class="cep-logic-divider-pill ' + cls + '">' + esc(word) + '</span>' +
            '<span class="cep-logic-divider-line"></span>' +
            '</div>';
    }

    /**
     * Refresh AND/OR divider pills in-place without rebuilding <input> elements (preserves typing focus).
     */
    function refreshLogicDividersInPlace(rowsContainer, condArray, evalType, isOpCard) {
        if (!rowsContainer || !Array.isArray(condArray)) return;
        const cardEl = rowsContainer.closest('.cep-logic-card');
        if (cardEl) {
            const fBar = cardEl.querySelector('.cep-formula-bar');
            if (fBar) {
                fBar.style.display = (parseInt(evalType, 10) === 3) ? 'flex' : 'none';
            }
        }
        rowsContainer.querySelectorAll('.cep-logic-divider').forEach(function (divEl) {
            const idx = parseInt(divEl.getAttribute('data-div-idx'), 10);
            if (!Number.isNaN(idx) && idx > 0 && condArray[idx - 1] && condArray[idx]) {
                const word = computeDividerWord(evalType, condArray[idx - 1], condArray[idx], isOpCard);
                const pill = divEl.querySelector('.cep-logic-divider-pill');
                if (pill) {
                    pill.textContent = word;
                    pill.className = 'cep-logic-divider-pill ' + (word === 'OR' ? 'is-or' : (word === 'EXPR' ? 'is-expr' : 'is-and'));
                }
            }
        });
    }

    function syncEntityConditionId(cond, catalogMap, idField) {
        if (!cond || !idField) return;
        const op = parseInt(cond.operator, 10);
        if (op !== 0 && op !== 1) {
            cond[idField] = 0;
            return;
        }
        const target = String(cond.value || '').trim();
        if (!target) {
            cond[idField] = 0;
            return;
        }
        const targetLower = target.toLowerCase();
        let matchedId = 0;
        Object.keys(catalogMap || {}).some(function (idStr) {
            const name = String(catalogMap[idStr] || '');
            if (name === target || name.toLowerCase() === targetLower) {
                matchedId = parseInt(idStr, 10) || 0;
                if (name !== target) {
                    cond.value = name;
                }
                return true;
            }
            return false;
        });
        cond[idField] = matchedId;
    }

    function renderRuleLogicCard(containerId, evalSelectId, condArray, onChangeCallback) {
        const container = document.getElementById(containerId);
        if (!container) return;
        const evalEl = document.getElementById(evalSelectId);
        const rawEval = evalEl ? parseInt(evalEl.value, 10) : 0;
        const evalType = !Number.isNaN(rawEval) ? rawEval : 0;

        const formulaWrapId = containerId.replace('_conditions_list', '_formula_wrap');
        const formulaWrapEl = document.getElementById(formulaWrapId);
        if (formulaWrapEl) {
            formulaWrapEl.style.display = (evalType === 3) ? 'flex' : 'none';
        }

        if (!Array.isArray(condArray) || condArray.length === 0) {
            container.innerHTML = '<div class="cep-logic-empty">No filter conditions configured — matches all incoming problems.</div>';
            return;
        }

        ensureConditionFormulaIds(condArray);

        const hosts = CFG.hosts || {};
        const groups = CFG.hostgroups || {};
        const severities = severitiesOrDefault(CFG.severities);

        let html = '';
        condArray.forEach(function (c, idx) {
            if (idx > 0) {
                html += renderLogicDividerHtml(computeDividerWord(evalType, condArray[idx - 1], c, false), idx);
            }

            const letter = String(c.formulaid || indexToFormulaId(idx)).toUpperCase();
            const rawType = parseInt(c.type, 10);
            const type = !Number.isNaN(rawType) ? rawType : 4;
            const rawOp = parseInt(c.operator, 10);
            const op = !Number.isNaN(rawOp) ? rawOp : 0;

            html += '<div class="cep-logic-row" data-cond-idx="' + idx + '">';
            if (evalType === 3) {
                html += '<input type="text" class="quad-input cep-logic-letter-input js-cond-fid" data-idx="' + idx + '" value="' + esc(letter) + '" maxlength="4" title="Condition ID used in custom expression formula">';
            } else {
                html += '<span class="cep-logic-letter">' + esc(letter) + '</span>';
            }
            html += '<div class="cep-logic-controls">';

            html += '<select class="quad-select cep-input-sm js-cond-type" data-idx="' + idx + '">';
            [
                [4, 'Tag value'],
                [3, 'Tag name'],
                [0, 'Host group'],
                [1, 'Host'],
                [2, 'Problem name'],
                [5, 'Severity'],
                [6, 'Time period']
            ].forEach(function (pair) {
                html += '<option value="' + pair[0] + '" ' + (type === pair[0] ? 'selected' : '') + '>' + esc(pair[1]) + '</option>';
            });
            html += '</select>';

            const tagInputId = containerId + '_tag_' + idx;
            if (type === 4) {
                html += '<input type="text" id="' + esc(tagInputId) + '" class="quad-input cep-input-sm js-cond-tag" data-cep-tag-ac="name" autocomplete="off" data-idx="' + idx + '" value="' + esc(c.tag || '') + '" placeholder="Tag name">';
            }

            if (type === 3) {
                html += '<select class="quad-select js-cond-op" data-idx="' + idx + '">';
                [
                    [0, 'equals'],
                    [1, 'does not equal'],
                    [2, 'contains'],
                    [3, 'does not contain']
                ].forEach(function (opPair) {
                    html += '<option value="' + opPair[0] + '" ' + (op === opPair[0] ? 'selected' : '') + '>' + esc(opPair[1]) + '</option>';
                });
                html += '</select>';
                html += '<input type="text" id="' + esc(tagInputId) + '" class="quad-input cep-input-sm js-cond-tag" data-cep-tag-ac="name" autocomplete="off" data-idx="' + idx + '" value="' + esc(c.tag || '') + '" placeholder="Tag name">';
            } else if (type === 6) {
                html += '<select class="quad-select js-cond-op" data-idx="' + idx + '">';
                [
                    [4, 'in'],
                    [7, 'not in']
                ].forEach(function (opPair) {
                    const effOp = (op === 4 || op === 7) ? op : 4;
                    html += '<option value="' + opPair[0] + '" ' + (effOp === opPair[0] ? 'selected' : '') + '>' + esc(opPair[1]) + '</option>';
                });
                html += '</select>';
            } else {
                html += '<select class="quad-select js-cond-op" data-idx="' + idx + '">';
                const ops = (type === 5)
                    ? [[0, 'equals'], [1, 'does not equal'], [5, '>='], [6, '<=']]
                    : (type === 0 || type === 1 || type === 2)
                        ? [[0, 'equals'], [1, 'does not equal'], [2, 'contains'], [3, 'does not contain']]
                        : [[0, 'equals'], [1, 'does not equal'], [2, 'contains'], [3, 'does not contain'], [5, '>='], [6, '<=']];
                ops.forEach(function (opPair) {
                    html += '<option value="' + opPair[0] + '" ' + (op === opPair[0] ? 'selected' : '') + '>' + esc(opPair[1]) + '</option>';
                });
                html += '</select>';
            }

            if (type === 0) {
                const isExact = (op === 0 || op === 1);
                if (isExact) {
                    if (!String(c.value || '').trim() && c.groupid > 0 && groups[c.groupid] !== undefined) {
                        c.value = String(groups[c.groupid]);
                    }
                    syncEntityConditionId(c, groups, 'groupid');
                    html += '<input type="text" class="quad-input cep-input-sm cep-cond-entity-input js-cond-val" data-cep-tag-ac="hostgroup" autocomplete="off" data-idx="' + idx + '" value="' + esc(c.value || '') + '" placeholder="Host group name">';
                } else {
                    c.groupid = 0;
                    html += '<input type="text" class="quad-input cep-input-sm cep-cond-entity-input js-cond-val" data-idx="' + idx + '" value="' + esc(c.value || '') + '" placeholder="Substring...">';
                }
            } else if (type === 1) {
                const isExact = (op === 0 || op === 1);
                if (isExact) {
                    if (!String(c.value || '').trim() && c.hostid > 0 && hosts[c.hostid] !== undefined) {
                        c.value = String(hosts[c.hostid]);
                    }
                    syncEntityConditionId(c, hosts, 'hostid');
                    html += '<input type="text" class="quad-input cep-input-sm cep-cond-entity-input js-cond-val" data-cep-tag-ac="host" autocomplete="off" data-idx="' + idx + '" value="' + esc(c.value || '') + '" placeholder="Host name">';
                } else {
                    c.hostid = 0;
                    html += '<input type="text" class="quad-input cep-input-sm cep-cond-entity-input js-cond-val" data-idx="' + idx + '" value="' + esc(c.value || '') + '" placeholder="Substring...">';
                }
            } else if (type === 5) {
                html += '<select class="quad-select cep-input-sm js-cond-val" data-idx="' + idx + '">';
                Object.keys(severities).forEach(function (sk) {
                    const curSevStr = (c.value !== undefined && c.value !== null && String(c.value) !== '') ? String(c.value) : '3';
                    const sel = curSevStr === String(sk) ? 'selected' : '';
                    html += '<option value="' + esc(sk) + '" ' + sel + '>' + esc(severities[sk]) + '</option>';
                });
                html += '</select>';
            } else if (type !== 3) {
                const ph = type === 6 ? '1-7,00:00-24:00' : (type === 2 ? 'Problem name pattern' : 'Tag value');
                const acAttr = type === 4 ? ' data-cep-tag-ac="value" data-cep-tag-pair="#' + esc(tagInputId) + '" autocomplete="off"' : '';
                html += '<input type="text" class="quad-input cep-input-sm js-cond-val"' + acAttr + ' data-idx="' + idx + '" value="' + esc(c.value || '') + '" placeholder="' + esc(ph) + '">';
            }

            html += '</div>';
            html += '<button type="button" class="k8s-action-btn cep-action-btn-danger js-cond-remove" data-idx="' + idx + '" title="Remove condition">&times;</button>';
            html += '</div>';
        });

        container.innerHTML = html;

        container.querySelectorAll('.js-cond-fid').forEach(function (el) {
            el.addEventListener('input', function () {
                const i = parseInt(el.getAttribute('data-idx'), 10);
                condArray[i].formulaid = String(el.value || '').toUpperCase().replace(/[^A-Z]/g, '');
                if (onChangeCallback) onChangeCallback();
            });
        });

        container.querySelectorAll('.js-cond-type').forEach(function (el) {
            el.addEventListener('change', function () {
                const i = parseInt(el.getAttribute('data-idx'), 10);
                const prevType = parseInt(condArray[i].type, 10);
                const newType = parseInt(el.value, 10);
                condArray[i].type = newType;
                condArray[i].groupid = 0;
                condArray[i].hostid = 0;
                if (prevType !== newType) {
                    if (!(newType === 3 || newType === 4)) {
                        condArray[i].tag = '';
                    }
                    condArray[i].value = (newType === 5) ? '3' : (newType === 6 ? '1-7,00:00-24:00' : '');
                } else if (newType === 6 && !String(condArray[i].value || '').trim()) {
                    condArray[i].value = '1-7,00:00-24:00';
                }
                if (newType === 6) {
                    condArray[i].operator = 4;
                } else if (newType === 5) {
                    condArray[i].operator = 5;
                    if (condArray[i].value === '' || condArray[i].value === undefined) condArray[i].value = '3';
                } else {
                    condArray[i].operator = 0;
                }
                renderRuleLogicCard(containerId, evalSelectId, condArray, onChangeCallback);
                if (onChangeCallback) onChangeCallback();
            });
        });

        container.querySelectorAll('.js-cond-op').forEach(function (el) {
            el.addEventListener('change', function () {
                const i = parseInt(el.getAttribute('data-idx'), 10);
                const prevOp = parseInt(condArray[i].operator, 10);
                const newOp = parseInt(el.value, 10);
                const cType = parseInt(condArray[i].type, 10);
                condArray[i].operator = newOp;
                if (cType === 0 || cType === 1) {
                    const prevExact = (prevOp === 0 || prevOp === 1);
                    const newExact = (newOp === 0 || newOp === 1);
                    if (newExact) {
                        syncEntityConditionId(condArray[i], cType === 0 ? groups : hosts, cType === 0 ? 'groupid' : 'hostid');
                    } else {
                        if (cType === 0) condArray[i].groupid = 0;
                        else condArray[i].hostid = 0;
                    }
                    if (prevExact !== newExact) {
                        renderRuleLogicCard(containerId, evalSelectId, condArray, onChangeCallback);
                    }
                }
                if (onChangeCallback) onChangeCallback();
            });
        });

        container.querySelectorAll('.js-cond-tag').forEach(function (el) {
            el.addEventListener('input', function () {
                const i = parseInt(el.getAttribute('data-idx'), 10);
                condArray[i].tag = el.value;
                const curEval = evalEl ? (parseInt(evalEl.value, 10) || 0) : 0;
                refreshLogicDividersInPlace(container, condArray, curEval, false);
                if (onChangeCallback) onChangeCallback();
            });
        });

        container.querySelectorAll('.js-cond-val').forEach(function (el) {
            const syncVal = function () {
                const i = parseInt(el.getAttribute('data-idx'), 10);
                condArray[i].value = el.value;
                const cType = parseInt(condArray[i].type, 10);
                if (cType === 0) {
                    syncEntityConditionId(condArray[i], groups, 'groupid');
                } else if (cType === 1) {
                    syncEntityConditionId(condArray[i], hosts, 'hostid');
                }
                if (onChangeCallback) onChangeCallback();
            };
            el.addEventListener('input', syncVal);
            el.addEventListener('change', syncVal);
        });

        container.querySelectorAll('.js-cond-remove').forEach(function (el) {
            el.addEventListener('click', function () {
                const i = parseInt(el.getAttribute('data-idx'), 10);
                condArray.splice(i, 1);
                renderRuleLogicCard(containerId, evalSelectId, condArray, onChangeCallback);
                if (onChangeCallback) onChangeCallback();
            });
        });
    }

    /**
     * Build HTML for an Operation Structured Logical Condition Card (filter or scope_filter, Section 4.3).
     * Inspects (type, operator) 10/11 together and prevents duplicate boolean state categories in the same card.
     */
    function renderOpLogicCardHtml(cardKind, titleText, emptyText, opIdx, condArray, evalType, disallowedTypes, warnUnfiltered, formulaStr) {
        const opCondLabels = CFG.op_condition_labels || {
            26: 'Tag value',
            25: 'Tag name',
            30: 'Problem state',
            35: 'Suppression state',
            31: 'First in window',
            32: 'Last in window',
            33: 'Symptom rank',
            34: 'Cloned state'
        };
        const stateLabels = CFG.op_condition_state_labels || {
            30: { 10: 'is opened', 11: 'is not opened' },
            35: { 10: 'is suppressed', 11: 'is not suppressed' },
            31: { 10: 'is first event', 11: 'is not first event' },
            32: { 10: 'is last event', 11: 'is not last event' },
            33: { 10: 'is symptom', 11: 'is not symptom' },
            34: { 10: 'is cloned', 11: 'is not cloned' }
        };

        const orderedTypeCodes = [
            OPCOND_TAG_VALUE,
            OPCOND_TAG_NAME,
            OPCOND_PROBLEM_OPEN,
            OPCOND_EVENT_SUPPRESSED,
            OPCOND_EVENT_FIRST,
            OPCOND_EVENT_LAST,
            OPCOND_EVENT_SYMPTOM,
            OPCOND_EVENT_CLONED
        ];

        // Normalize all entries in-place
        for (let k = 0; k < condArray.length; k++) {
            const norm = normalizeOpCondition(condArray[k]);
            if (disallowedTypes.indexOf(norm.type) !== -1) {
                norm.type = OPCOND_TAG_VALUE;
                norm.operator = OP_EQUALS;
            }
            condArray[k] = norm;
        }
        ensureConditionFormulaIds(condArray);

        const usedBoolTypes = {};
        condArray.forEach(function (c, i) {
            if (BOOL_OPCOND_TYPES.indexOf(c.type) !== -1 && usedBoolTypes[c.type] === undefined) {
                usedBoolTypes[c.type] = i;
            }
        });

        const rawEv = parseInt(evalType, 10);
        const ev = !Number.isNaN(rawEv) ? rawEv : 0;
        const isEmpty = condArray.length === 0;
        let html = '<div class="cep-logic-card cep-op-logic-card'
            + (warnUnfiltered ? ' is-unfiltered-warn' : '')
            + (isEmpty && !warnUnfiltered ? ' is-empty' : '')
            + '" data-card-kind="' + esc(cardKind) + '" data-opidx="' + opIdx + '">';
        html += '<div class="cep-logic-hdr">';
        html += '<div class="cep-logic-hdr-left">';
        html += '<span class="cep-logic-title">' + esc(titleText) + '</span>';
        if (!isEmpty) {
            html += '<label class="cep-logic-match-wrap">';
            html += '<span>Type of calculation:</span>';
            html += '<select class="quad-select cep-logic-eval-select js-pro-op-card-eval" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '">';
            html += '<option value="0" ' + (ev === 0 ? 'selected' : '') + '>And/Or</option>';
            html += '<option value="1" ' + (ev === 1 ? 'selected' : '') + '>And</option>';
            html += '<option value="2" ' + (ev === 2 ? 'selected' : '') + '>Or</option>';
            html += '<option value="3" ' + (ev === 3 ? 'selected' : '') + '>Custom expression</option>';
            html += '</select>';
            html += '</label>';
        }
        html += '</div>';
        html += '<button type="button" class="btn-alt cep-btn-xs js-pro-op-add-cond" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '">+ Add Condition</button>';
        html += '</div>';

        if (!isEmpty || warnUnfiltered) {
            html += '<div class="cep-logic-rows" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '">';
            if (isEmpty) {
                html += '<div class="cep-logic-empty is-warn">' + esc(emptyText) + '</div>';
            } else {
            condArray.forEach(function (oc, cIdx) {
                if (cIdx > 0) {
                    html += renderLogicDividerHtml(computeDividerWord(ev, condArray[cIdx - 1], oc, true), cIdx);
                }
                const letter = String(oc.formulaid || indexToFormulaId(cIdx)).toUpperCase();
                const ocType = oc.type;
                const ocOp = oc.operator;

                html += '<div class="cep-logic-row" data-cidx="' + cIdx + '">';
                if (ev === 3) {
                    html += '<input type="text" class="quad-input cep-logic-letter-input js-pro-oc-fid" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '" value="' + esc(letter) + '" maxlength="4" title="Condition ID used in formula">';
                } else {
                    html += '<span class="cep-logic-letter">' + esc(letter) + '</span>';
                }
                html += '<div class="cep-logic-controls">';

                html += '<select class="quad-select cep-input-sm js-pro-oc-type" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '">';
                orderedTypeCodes.forEach(function (tCode) {
                    if (disallowedTypes.indexOf(tCode) !== -1) {
                        return;
                    }
                    if (BOOL_OPCOND_TYPES.indexOf(tCode) !== -1 && usedBoolTypes[tCode] !== undefined && usedBoolTypes[tCode] !== cIdx) {
                        return;
                    }
                    html += '<option value="' + tCode + '" ' + (ocType === tCode ? 'selected' : '') + '>' + esc(opCondLabels[tCode] || ('Type ' + tCode)) + '</option>';
                });
                html += '</select>';

                const ocTagInputId = 'pro_oc_tag_' + esc(cardKind) + '_' + opIdx + '_' + cIdx;
                if (ocType === OPCOND_TAG_NAME) {
                    html += '<select class="quad-select js-pro-oc-op" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '">';
                    [
                        [0, 'equals'],
                        [1, 'does not equal'],
                        [2, 'contains'],
                        [3, 'does not contain']
                    ].forEach(function (pair) {
                        html += '<option value="' + pair[0] + '" ' + (ocOp === pair[0] ? 'selected' : '') + '>' + esc(pair[1]) + '</option>';
                    });
                    html += '</select>';
                    html += '<input type="text" id="' + ocTagInputId + '" class="quad-input cep-input-sm js-pro-oc-tag" data-cep-tag-ac="name" autocomplete="off" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '" value="' + esc(oc.tag || '') + '" placeholder="Tag name">';
                } else if (ocType === OPCOND_TAG_VALUE) {
                    html += '<input type="text" id="' + ocTagInputId + '" class="quad-input cep-input-sm js-pro-oc-tag" data-cep-tag-ac="name" autocomplete="off" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '" value="' + esc(oc.tag || '') + '" placeholder="Tag name">';
                    html += '<select class="quad-select js-pro-oc-op" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '">';
                    [
                        [0, 'equals'],
                        [1, 'does not equal'],
                        [2, 'contains'],
                        [3, 'does not contain'],
                        [5, '>='],
                        [6, '<=']
                    ].forEach(function (pair) {
                        html += '<option value="' + pair[0] + '" ' + (ocOp === pair[0] ? 'selected' : '') + '>' + esc(pair[1]) + '</option>';
                    });
                    html += '</select>';
                    html += '<input type="text" class="quad-input cep-input-sm js-pro-oc-val" data-cep-tag-ac="value" data-cep-tag-pair="#' + ocTagInputId + '" autocomplete="off" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '" value="' + esc(oc.value || '') + '" placeholder="Tag value">';
                } else {
                    const stMap = stateLabels[ocType] || { 10: 'is true', 11: 'is false' };
                    html += '<select class="quad-select cep-oc-state-select js-pro-oc-op" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '">';
                    html += '<option value="10" ' + (ocOp !== OP_NO ? 'selected' : '') + '>' + esc(stMap[10]) + '</option>';
                    html += '<option value="11" ' + (ocOp === OP_NO ? 'selected' : '') + '>' + esc(stMap[11]) + '</option>';
                    html += '</select>';
                }

                html += '</div>';
                html += '<button type="button" class="k8s-action-btn cep-action-btn-danger js-pro-oc-del" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" data-cidx="' + cIdx + '" title="Remove condition">&times;</button>';
                html += '</div>';
            });
            }
            html += '</div>';
        }
        html += '<div class="cep-formula-bar" style="display: ' + (!isEmpty && ev === 3 ? 'flex' : 'none') + ';">';
        html += '<label class="cep-formula-label">Formula:</label>';
        html += '<input type="text" class="quad-input cep-formula-input js-pro-op-formula" data-opidx="' + opIdx + '" data-kind="' + esc(cardKind) + '" value="' + esc(formulaStr || '') + '" placeholder="e.g. A and (B or C)" autocomplete="off">';
        html += '</div>';
        html += '</div>';

        return html;
    }

    /* ======================================================================
       SECTION 3.2: 4 GENERIC JS PRESETS & DETERMINISTIC CLIENT-SIDE WIZARD MAPPER
       ====================================================================== */

    function buildJsPresetScript(presetId, params) {
        const p = params || {};
        if (presetId === 'upstream_downstream') {
            const parentTag = JSON.stringify(String(p.parentTag || 'role'));
            const parentVal = JSON.stringify(String(p.parentVal !== undefined ? p.parentVal : 'upstream'));
            const childTag = JSON.stringify(String(p.childTag || 'role'));
            const childVal = JSON.stringify(String(p.childVal !== undefined ? p.childVal : 'downstream'));
            return 'var events = cep_get_events();\n' +
                'var parentTag = ' + parentTag + ';\n' +
                'var parentVal = ' + parentVal + ';\n' +
                'var childTag = ' + childTag + ';\n' +
                'var childVal = ' + childVal + ';\n' +
                'function hasTag(ev, key, val) {\n' +
                '    if (!ev.tags) {\n' +
                '        return false;\n' +
                '    }\n' +
                '    for (var t = 0; t < ev.tags.length; t++) {\n' +
                '        if (ev.tags[t].tag === key && (val === "" || ev.tags[t].value === val)) {\n' +
                '            return true;\n' +
                '        }\n' +
                '    }\n' +
                '    return false;\n' +
                '}\n' +
                'var hasOpenParent = false;\n' +
                'var hasUnsuppressedChild = false;\n' +
                'for (var i = 0; i < events.length; i++) {\n' +
                '    var e = events[i];\n' +
                '    if (e.is_open && hasTag(e, parentTag, parentVal)) {\n' +
                '        hasOpenParent = true;\n' +
                '    }\n' +
                '    if (e.is_open && !e.is_suppressed && hasTag(e, childTag, childVal)) {\n' +
                '        hasUnsuppressedChild = true;\n' +
                '    }\n' +
                '}\n' +
                'return (hasOpenParent && hasUnsuppressedChild) ? "true" : "false";';
        }

        if (presetId === 'quorum_loss') {
            const entityTag = JSON.stringify(String(p.entityTag !== undefined ? p.entityTag : 'node'));
            const minK = Math.max(2, parseInt(p.minDistinctCount, 10) || 2);
            return 'var events = cep_get_events();\n' +
                'if (events.length === 0 || events[events.length - 1].is_copied) {\n' +
                '    return "false";\n' +
                '}\n' +
                'var entityTag = ' + entityTag + ';\n' +
                'var minDistinctCount = ' + minK + ';\n' +
                'function hasTag(ev, key, val) {\n' +
                '    if (!ev.tags) {\n' +
                '        return false;\n' +
                '    }\n' +
                '    for (var t = 0; t < ev.tags.length; t++) {\n' +
                '        if (ev.tags[t].tag === key && (val === "" || ev.tags[t].value === val)) {\n' +
                '            return true;\n' +
                '        }\n' +
                '    }\n' +
                '    return false;\n' +
                '}\n' +
                'var seen = {};\n' +
                'var distinctCount = 0;\n' +
                'for (var i = 0; i < events.length; i++) {\n' +
                '    var e = events[i];\n' +
                '    if (e.is_copied && e.is_open) {\n' +
                '        return "false";\n' +
                '    }\n' +
                '    if (e.is_open && !e.is_copied && !hasTag(e, "cep_quorum_counted", "1") && e.tags) {\n' +
                '        for (var j = 0; j < e.tags.length; j++) {\n' +
                '            if (e.tags[j].tag === entityTag && e.tags[j].value !== "") {\n' +
                '                var val = e.tags[j].value;\n' +
                '                if (!seen[val]) {\n' +
                '                    seen[val] = true;\n' +
                '                    distinctCount++;\n' +
                '                }\n' +
                '            }\n' +
                '        }\n' +
                '    }\n' +
                '}\n' +
                'return distinctCount >= minDistinctCount ? "true" : "false";';
        }

        if (presetId === 'compound_escalation') {
            const minM = Math.max(2, parseInt(p.minDistinctNames, 10) || 2);
            const targetSev = Math.max(1, Math.min(5, parseInt(p.targetSeverity, 10) || 4));
            return 'var events = cep_get_events();\n' +
                'var minDistinctNames = ' + minM + ';\n' +
                'var targetSeverity = ' + targetSev + ';\n' +
                'var names = {};\n' +
                'var distinctNames = 0;\n' +
                'var needsEscalation = false;\n' +
                'var hasHigherSeverity = false;\n' +
                'for (var i = 0; i < events.length; i++) {\n' +
                '    var e = events[i];\n' +
                '    if (e.is_open) {\n' +
                '        if (!names[e.name]) {\n' +
                '            names[e.name] = true;\n' +
                '            distinctNames++;\n' +
                '        }\n' +
                '        if (e.severity < targetSeverity) {\n' +
                '            needsEscalation = true;\n' +
                '        } else if (e.severity > targetSeverity) {\n' +
                '            hasHigherSeverity = true;\n' +
                '        }\n' +
                '    }\n' +
                '}\n' +
                'return (distinctNames >= minDistinctNames && needsEscalation && !hasHigherSeverity) ? "true" : "false";';
        }

        const minCycles = Math.max(1, parseInt(p.minResolvedCycles, 10) || 2);
        return 'var events = cep_get_events();\n' +
            'var minResolvedCycles = ' + minCycles + ';\n' +
            'var resolvedByName = {};\n' +
            'var openUnsuppressedByName = {};\n' +
            'for (var i = 0; i < events.length; i++) {\n' +
            '    var e = events[i];\n' +
            '    var key = e.name || "";\n' +
            '    if (!e.is_open) {\n' +
            '        resolvedByName[key] = (resolvedByName[key] || 0) + 1;\n' +
            '    } else if (!e.is_suppressed) {\n' +
            '        openUnsuppressedByName[key] = true;\n' +
            '    }\n' +
            '}\n' +
            'for (var name in openUnsuppressedByName) {\n' +
            '    if (Object.prototype.hasOwnProperty.call(openUnsuppressedByName, name)) {\n' +
            '        if ((resolvedByName[name] || 0) >= minResolvedCycles) {\n' +
            '            return "true";\n' +
            '        }\n' +
            '    }\n' +
            '}\n' +
            'return "false";';
    }

    function makeClientOp(ew, action, scope, extra) {
        const ex = extra || {};
        const normScope = normalizeScopeForHook(ew, scope);
        const rawSev = parseInt(ex.severity, 10);
        const rawEval = parseInt(ex.evaltype, 10);
        const rawScopeEval = parseInt(ex.scope_evaltype, 10);
        return {
            execute_when: ew,
            action: action,
            scope: normScope,
            applies_to: normScope,
            tag: String(ex.tag || ''),
            new_tag: String(ex.new_tag || ''),
            value: String(ex.value !== undefined ? ex.value : ''),
            severity: !Number.isNaN(rawSev) ? rawSev : 0,
            evaltype: !Number.isNaN(rawEval) ? rawEval : 0,
            formula: String(ex.formula || ''),
            conditions: Array.isArray(ex.conditions) ? ex.conditions : [],
            scope_evaltype: !Number.isNaN(rawScopeEval) ? rawScopeEval : 0,
            scope_formula: String(ex.scope_formula || ''),
            scope_conditions: Array.isArray(ex.scope_conditions) ? ex.scope_conditions : []
        };
    }

    function normalizeTargetConditionsClient(rawConds) {
        if (!Array.isArray(rawConds)) return [];
        const out = [];
        let idx = 0;
        rawConds.forEach(function (cond) {
            if (!cond || typeof cond !== 'object') return;
            const rawFid = String(cond.formulaid || '').trim().toUpperCase();
            const fid = /^[A-Z]+$/.test(rawFid) ? rawFid : indexToFormulaId(idx);
            const rawType = parseInt(cond.type, 10);
            const rawOp = parseInt(cond.operator, 10);
            out.push({
                type: !Number.isNaN(rawType) ? rawType : 4,
                operator: !Number.isNaN(rawOp) ? rawOp : 0,
                tag: String(cond.tag || '').trim(),
                value: String(cond.value || '').trim(),
                groupid: parseInt(cond.groupid, 10) || 0,
                hostid: parseInt(cond.hostid, 10) || 0,
                formulaid: fid
            });
            idx++;
        });
        return out;
    }

    /**
     * Synchronous 1:1 client-side mirror of WizardMapper.php for zero-desync LIVE RULE FLOW rendering.
     */
    function mapWizardPayloadClientSide(input) {
        const scenId = Math.max(1, Math.min(9, parseInt(input.scenario_id, 10) || 1));
        const cleanConds = normalizeTargetConditionsClient(input.conditions);
        const hasProp = function (k) {
            return Object.prototype.hasOwnProperty.call(input, k);
        };

        const rawStatus = parseInt(input.status, 10);
        const rawSort = (input.sortorder !== undefined && input.sortorder !== '') ? parseInt(input.sortorder, 10) : NaN;
        const rawEval = parseInt(input.evaltype, 10);
        const safeEval = (!Number.isNaN(rawEval) && [0, 1, 2, 3].indexOf(rawEval) !== -1) ? rawEval : 0;

        let ruleName = String(input.name || '').trim();
        if (!ruleName) {
            ruleName = (CFG.scenarios && CFG.scenarios[scenId] && CFG.scenarios[scenId].title)
                ? CFG.scenarios[scenId].title
                : 'Wizard CEP Rule';
        }

        const rule = {
            cep_ruleid: parseInt(input.cep_ruleid, 10) || 0,
            name: ruleName,
            status: !Number.isNaN(rawStatus) ? rawStatus : 0,
            sortorder: !Number.isNaN(rawSort) ? rawSort : -1,
            evaltype: safeEval,
            formula: safeEval === 3 ? String(input.formula || '').trim() : '',
            stop: 1,
            window_mode: 0,
            duration: '0',
            capacity: 0,
            group_by_host: 0,
            group_by_group: 0,
            event_count_tag: '',
            script: '',
            scenario_type: 'scenario_' + scenId,
            conditions: cleanConds,
            group_by_tags: [],
            operations: []
        };
        if (hasProp('description')) {
            rule.description = String(input.description || '').trim();
        }

        if (scenId === 1) {
            if (input.s1_action_choice === 'ignore' || input.s1_action_choice === 'drop' || input.s1_action_choice === 'discard') {
                rule.stop = 1;
                rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 0, SCOPE_CURRENT));
            } else {
                const contVal = hasProp('s1_continue') ? String(input.s1_continue) : '1';
                rule.stop = contVal === '0' ? 1 : 0;
                if (input.s1_mod_tag_enabled) {
                    const tn = String(input.s1_tag_name || '').trim();
                    const tv = String(input.s1_tag_value || '').trim();
                    rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 5, SCOPE_CURRENT, { tag: tn, value: tv }));
                }
                if (input.s1_mod_severity_enabled) {
                    const sm = input.s1_severity_mode;
                    const act = sm === 'increase' ? 8 : (sm === 'decrease' ? 9 : 7);
                    const rawS1Sev = parseInt(input.s1_severity_value, 10);
                    const safeS1Sev = Math.max(0, Math.min(5, !Number.isNaN(rawS1Sev) ? rawS1Sev : 4));
                    rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, act, SCOPE_CURRENT, { severity: safeS1Sev }));
                }
                if (input.s1_mod_name_enabled) {
                    rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 10, SCOPE_CURRENT, { value: String(input.s1_new_name || '').trim() }));
                }
            }
            return rule;
        }

        if (scenId === 2) {
            const isOsc = input.s2_method === 'oscillation';
            rule.duration = String(hasProp('s2_duration') ? input.s2_duration : '1h').trim() || '1h';
            rule.group_by_host = hasProp('s2_group_host') ? (input.s2_group_host ? 1 : 0) : 1;
            rule.group_by_group = input.s2_group_hostgroup ? 1 : 0;
            rule.group_by_tags = parseTagList(input.s2_group_tags);
            const rawSupMode = hasProp('s2_suppress_mode') ? String(input.s2_suppress_mode) : (isOsc ? 'duration' : 'indefinite');
            const supDur = rawSupMode === 'duration'
                ? (String(hasProp('s2_suppress_duration') ? input.s2_suppress_duration : (isOsc ? '30m' : '1h')).trim() || '30m')
                : '0';

            const rTagOn = hasProp('s2_reason_tag_enabled') ? Boolean(Number(input.s2_reason_tag_enabled) || input.s2_reason_tag_enabled === true) : true;
            const rTagName = String(hasProp('s2_reason_tag_name') ? input.s2_reason_tag_name : 'suppressed_by').trim();
            const rTagVal = String(hasProp('s2_reason_tag_value') ? input.s2_reason_tag_value : 'flapping').trim();

            if (isOsc) {
                rule.window_mode = 4;
                rule.capacity = 0;
                const cycles = Math.max(1, parseInt(input.s2_oscillation_cycles, 10) || 2);
                rule.script = buildJsPresetScript('oscillation_flapping', { minResolvedCycles: cycles });
                const oscScope = [
                    { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                    { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '' }
                ];
                if (rTagOn && rTagName !== '') {
                    rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                        tag: rTagName,
                        value: rTagVal,
                        scope_conditions: oscScope
                    }));
                }
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 3, SCOPE_ALL, {
                    value: supDur,
                    scope_conditions: oscScope
                }));
            } else {
                rule.window_mode = 1;
                const keepVisible = Math.max(1, parseInt(input.s2_capacity, 10) || 1);
                const extraAct = String(input.s2_extra_action || 'suppress');
                let cntMode = hasProp('s2_count_mode') ? String(input.s2_count_mode) : (extraAct === 'close' ? 'total' : 'active');
                if (extraAct === 'close' && cntMode === 'active') {
                    cntMode = 'total';
                }
                const cntTag = String(hasProp('s2_count_tag') ? input.s2_count_tag : 'repetition').trim();
                const useCnt = (cntMode !== 'off' && cntTag !== '');

                const firstYes = [{ type: OPCOND_EVENT_FIRST, operator: OP_YES, tag: '', value: '' }];
                const firstNo = [{ type: OPCOND_EVENT_FIRST, operator: OP_NO, tag: '', value: '' }];

                if (keepVisible === 1) {
                    rule.capacity = 0;
                    if (useCnt) {
                        rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 5, SCOPE_OTHER, {
                            tag: cntTag,
                            value: '0',
                            conditions: firstNo,
                            scope_conditions: [
                                { type: OPCOND_EVENT_FIRST, operator: OP_YES, tag: '', value: '' },
                                { type: OPCOND_TAG_NAME, operator: OP_NOT_EQUALS, tag: cntTag, value: '' }
                            ]
                        }));
                        rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 15, SCOPE_OTHER, {
                            tag: cntTag,
                            conditions: firstNo,
                            scope_conditions: firstYes
                        }));
                    }
                    if (extraAct === 'close') {
                        rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 1, SCOPE_CURRENT, { conditions: firstNo }));
                    } else {
                        if (rTagOn && rTagName !== '') {
                            rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 5, SCOPE_CURRENT, {
                                tag: rTagName,
                                value: rTagVal,
                                conditions: firstNo
                            }));
                        }
                        rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 3, SCOPE_CURRENT, {
                            value: supDur,
                            conditions: firstNo
                        }));
                        if (useCnt && cntMode === 'active') {
                            rule.operations.push(makeClientOp(EXEC_EVENT_CLOSED, 16, SCOPE_OTHER, {
                                tag: cntTag,
                                conditions: firstNo,
                                scope_conditions: firstYes
                            }));
                        }
                    }
                    rule.operations.push(makeClientOp(EXEC_EVENT_CLOSED, 2, SCOPE_CURRENT, { conditions: firstYes }));
                    if (extraAct !== 'close') {
                        rule.operations.push(makeClientOp(EXEC_WINDOW_CLOSED, 1, SCOPE_ALL, {
                            scope_conditions: [
                                { type: OPCOND_EVENT_FIRST, operator: OP_NO, tag: '', value: '' },
                                { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                                { type: OPCOND_EVENT_SUPPRESSED, operator: OP_YES, tag: '', value: '' }
                            ]
                        }));
                    }
                } else {
                    rule.capacity = keepVisible;
                    const evictExtra = [
                        { type: OPCOND_TAG_VALUE, operator: OP_NOT_EQUALS, tag: 'cep_accepted', value: '1' },
                        { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }
                    ];
                    rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 5, SCOPE_CURRENT, { tag: 'cep_accepted', value: '1' }));
                    if (useCnt) {
                        rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 5, SCOPE_OTHER, {
                            tag: cntTag,
                            value: '0',
                            conditions: evictExtra,
                            scope_conditions: [
                                { type: OPCOND_EVENT_FIRST, operator: OP_YES, tag: '', value: '' },
                                { type: OPCOND_TAG_NAME, operator: OP_NOT_EQUALS, tag: cntTag, value: '' }
                            ]
                        }));
                        rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 15, SCOPE_OTHER, {
                            tag: cntTag,
                            conditions: evictExtra,
                            scope_conditions: firstYes
                        }));
                    }
                    if (extraAct === 'close') {
                        rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 1, SCOPE_CURRENT, { conditions: evictExtra }));
                    } else {
                        if (rTagOn && rTagName !== '') {
                            rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 5, SCOPE_CURRENT, {
                                tag: rTagName,
                                value: rTagVal,
                                conditions: evictExtra
                            }));
                        }
                        rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 3, SCOPE_CURRENT, {
                            value: supDur,
                            conditions: evictExtra
                        }));
                    }
                }
            }
            return rule;
        }

        if (scenId === 3) {
            rule.duration = String(hasProp('s3_duration') ? input.s3_duration : '7d').trim() || '7d';
            rule.capacity = 0;
            if (input.s3_group_type === 'hostgroup') {
                rule.group_by_group = 1;
            } else {
                const gt = parseTagList(hasProp('s3_group_tag') ? input.s3_group_tag : 'site');
                rule.group_by_tags = gt.length ? gt : ['site'];
            }
            const pTag = String(hasProp('s3_parent_tag') ? input.s3_parent_tag : 'role').trim() || 'role';
            const pVal = String(hasProp('s3_parent_val') ? input.s3_parent_val : 'upstream').trim();
            const cTag = String(hasProp('s3_child_tag') ? input.s3_child_tag : 'role').trim() || 'role';
            const cVal = String(hasProp('s3_child_val') ? input.s3_child_val : 'downstream').trim();

            const pCond = pVal !== ''
                ? { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: pTag, value: pVal }
                : { type: OPCOND_TAG_NAME, operator: OP_EQUALS, tag: pTag, value: '' };
            const notPCond = pVal !== ''
                ? { type: OPCOND_TAG_VALUE, operator: OP_NOT_EQUALS, tag: pTag, value: pVal }
                : { type: OPCOND_TAG_NAME, operator: OP_NOT_EQUALS, tag: pTag, value: '' };
            const cCond = cVal !== ''
                ? { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: cTag, value: cVal }
                : { type: OPCOND_TAG_NAME, operator: OP_EQUALS, tag: cTag, value: '' };

            if (input.s3_option === 'order_independent_js') {
                rule.window_mode = 4;
                rule.script = buildJsPresetScript('upstream_downstream', {
                    parentTag: pTag,
                    parentVal: pVal,
                    childTag: cTag,
                    childVal: cVal
                });
                const recAct = input.s3_b_recovery_action === 'close' ? 1 : 4;
                const bTagOn = Boolean(input.s3_b_tag_enabled);
                const bTagName = String(hasProp('s3_b_tag_name') ? input.s3_b_tag_name : 'suppressed_by').trim();
                const bTagVal = String(hasProp('s3_b_tag_value') ? input.s3_b_tag_value : 'upstream_outage').trim();
                const unsupScope = [
                    cCond,
                    { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                    { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '' }
                ];
                const supScope = [
                    cCond,
                    { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                    { type: OPCOND_EVENT_SUPPRESSED, operator: OP_YES, tag: '', value: '' }
                ];
                if (bTagOn && bTagName !== '') {
                    rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                        tag: bTagName,
                        value: bTagVal,
                        scope_conditions: unsupScope
                    }));
                }
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 3, SCOPE_ALL, {
                    value: '0',
                    scope_conditions: unsupScope
                }));
                rule.operations.push(makeClientOp(EXEC_EVENT_CLOSED, 2, SCOPE_CURRENT, { conditions: [pCond] }));
                if (recAct === 4 && bTagOn && bTagName !== '') {
                    rule.operations.push(makeClientOp(EXEC_WINDOW_CLOSED, 6, SCOPE_ALL, {
                        tag: bTagName,
                        scope_conditions: supScope
                    }));
                }
                rule.operations.push(makeClientOp(EXEC_WINDOW_CLOSED, recAct, SCOPE_ALL, {
                    scope_conditions: supScope
                }));
            } else {
                rule.window_mode = 3;
                const aCntOn = hasProp('s3_a_count_enabled') ? Boolean(Number(input.s3_a_count_enabled) || input.s3_a_count_enabled === true) : false;
                const aCntTag = String(hasProp('s3_a_count_tag') ? input.s3_a_count_tag : 'symptoms').trim();
                rule.event_count_tag = (aCntOn && aCntTag !== '') ? aCntTag : '';
                rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 2, SCOPE_CURRENT, {
                    conditions: [notPCond, { type: OPCOND_EVENT_SYMPTOM, operator: OP_NO, tag: '', value: '' }]
                }));
                rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 3, SCOPE_CURRENT, {
                    value: '0',
                    conditions: [cCond, { type: OPCOND_EVENT_SYMPTOM, operator: OP_YES, tag: '', value: '' }]
                }));
                rule.operations.push(makeClientOp(EXEC_EVENT_CLOSED, 2, SCOPE_CURRENT, { conditions: [pCond] }));
                rule.operations.push(makeClientOp(EXEC_WINDOW_CLOSED, 1, SCOPE_ALL, {
                    scope_conditions: [
                        cCond,
                        { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                        { type: OPCOND_EVENT_SYMPTOM, operator: OP_YES, tag: '', value: '' }
                    ]
                }));
            }
            return rule;
        }

        if (scenId === 4) {
            rule.window_mode = 1;
            rule.duration = String(hasProp('s4_duration') ? input.s4_duration : '14d').trim() || '14d';
            if (input.s4_audit_tag_enabled) {
                const tn = String(hasProp('s4_audit_tag_name') ? input.s4_audit_tag_name : 'closed_by').trim();
                if (tn) {
                    rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 5, SCOPE_CURRENT, {
                        tag: tn,
                        value: String(hasProp('s4_audit_tag_value') ? input.s4_audit_tag_value : 'expired').trim(),
                        conditions: [{ type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }]
                    }));
                }
            }
            rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 1, SCOPE_CURRENT, {
                conditions: [{ type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }]
            }));
            return rule;
        }

        if (scenId === 5) {
            rule.window_mode = 2;
            rule.duration = String(hasProp('s5_duration') ? input.s5_duration : '2h').trim() || '2h';
            rule.group_by_host = hasProp('s5_group_host') ? (input.s5_group_host ? 1 : 0) : 1;
            rule.group_by_tags = parseTagList(hasProp('s5_group_tags') ? input.s5_group_tags : 'job_id');
            const st = String(hasProp('s5_success_tag') ? input.s5_success_tag : 'status').trim() || 'status';
            const sv = String(hasProp('s5_success_val') ? input.s5_success_val : 'success').trim();
            const sCond = sv !== ''
                ? { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: st, value: sv }
                : { type: OPCOND_TAG_NAME, operator: OP_EQUALS, tag: st, value: '' };
            rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 2, SCOPE_CURRENT, { conditions: [sCond] }));
            rule.operations.push(makeClientOp(EXEC_WINDOW_CLOSED, 1, SCOPE_ALL, {
                scope_conditions: [{ type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }]
            }));
            return rule;
        }

        if (scenId === 6) {
            rule.window_mode = 4;
            rule.duration = String(hasProp('s6_duration') ? input.s6_duration : '5m').trim() || '5m';
            rule.group_by_host = hasProp('s6_group_host') ? (input.s6_group_host ? 1 : 0) : 1;
            rule.group_by_group = input.s6_group_hostgroup ? 1 : 0;
            rule.group_by_tags = parseTagList(input.s6_group_tags);
            const n = Math.max(2, parseInt(input.s6_threshold_n, 10) || 3);
            const nm = String(hasProp('s6_new_alert_name') ? input.s6_new_alert_name : 'Repeated event threshold exceeded').trim() || 'Repeated event threshold exceeded';
            const rawSev6 = parseInt(input.s6_new_alert_severity, 10);
            const sev = Math.max(0, Math.min(5, !Number.isNaN(rawSev6) ? rawSev6 : 4));
            const clonedTrue = [{ type: OPCOND_EVENT_CLONED, operator: OP_YES, tag: '', value: '' }];
            const clonedFalse = [{ type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' }];
            const countedScope = [
                { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' },
                { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }
            ];
            const s6CntOn = hasProp('s6_count_enabled') ? Boolean(Number(input.s6_count_enabled) || input.s6_count_enabled === true) : true;
            const s6CntTag = String(hasProp('s6_count_tag') ? input.s6_count_tag : 'repetition').trim();

            const burstHeader = 'var events = cep_get_events();\n' +
                'if (events.length === 0 || events[events.length - 1].is_copied) {\n' +
                '    return "false";\n' +
                '}\n' +
                'function hasTag(ev, key, val) {\n' +
                '    if (!ev.tags) {\n' +
                '        return false;\n' +
                '    }\n' +
                '    for (var t = 0; t < ev.tags.length; t++) {\n' +
                '        if (ev.tags[t].tag === key && (val === "" || ev.tags[t].value === val)) {\n' +
                '            return true;\n' +
                '        }\n' +
                '    }\n' +
                '    return false;\n' +
                '}\n' +
                'var count = 0;\n' +
                'for (var i = 0; i < events.length; i++) {\n' +
                '    var e = events[i];\n' +
                '    if (e.is_copied && e.is_open) {\n' +
                '        return "false";\n' +
                '    }\n';

            if (input.s6_hide_raw === 'yes_continuous') {
                rule.script = burstHeader +
                    '    if (!e.is_copied && e.is_open && !hasTag(e, "cep_burst_counted", "1")) {\n' +
                    '        count++;\n' +
                    '    }\n' +
                    '}\n' +
                    'return count >= ' + n + ' ? "true" : "false";';
            } else {
                rule.script = burstHeader +
                    '    if (!e.is_copied && e.is_open && !e.is_suppressed && !hasTag(e, "cep_burst_counted", "1")) {\n' +
                    '        count++;\n' +
                    '    }\n' +
                    '}\n' +
                    'return count >= ' + n + ' ? "true" : "false";';
            }

            rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 10, SCOPE_CURRENT, { value: nm, conditions: clonedTrue }));
            rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 7, SCOPE_CURRENT, { severity: sev, conditions: clonedTrue }));
            if (s6CntOn && s6CntTag !== '') {
                rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 5, SCOPE_CURRENT, { tag: s6CntTag, value: String(n), conditions: clonedTrue }));
            }
            rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 4, SCOPE_CURRENT, { conditions: clonedTrue }));

            if (s6CntOn && s6CntTag !== '') {
                rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 15, SCOPE_OTHER, {
                    tag: s6CntTag,
                    conditions: clonedFalse,
                    scope_conditions: [
                        { type: OPCOND_EVENT_CLONED, operator: OP_YES, tag: '', value: '' },
                        { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }
                    ]
                }));
            }

            if (input.s6_hide_raw === 'yes_continuous') {
                rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 5, SCOPE_CURRENT, {
                    tag: 'suppressed_by',
                    value: 'threshold',
                    conditions: clonedFalse
                }));
                rule.operations.push(makeClientOp(EXEC_EVENT_ADDED, 3, SCOPE_CURRENT, {
                    value: '0',
                    conditions: clonedFalse
                }));
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 12, SCOPE_ALL, {
                    scope_conditions: clonedFalse
                }));
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                    tag: 'cep_burst_counted',
                    value: '1',
                    scope_conditions: countedScope
                }));
            } else {
                const rawUnsupp = [
                    { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                    { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' },
                    { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '' }
                ];
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 12, SCOPE_ALL, {
                    scope_conditions: clonedFalse
                }));
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                    tag: 'suppressed_by',
                    value: 'threshold',
                    scope_conditions: rawUnsupp
                }));
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 3, SCOPE_ALL, { value: '0', scope_conditions: rawUnsupp }));
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                    tag: 'cep_burst_counted',
                    value: '1',
                    scope_conditions: countedScope
                }));
            }
            return rule;
        }

        if (scenId === 7) {
            rule.window_mode = 4;
            rule.duration = String(hasProp('s7_duration') ? input.s7_duration : '10m').trim() || '10m';
            rule.group_by_host = input.s7_group_host ? 1 : 0;
            rule.group_by_group = input.s7_group_hostgroup ? 1 : 0;
            rule.group_by_tags = parseTagList(hasProp('s7_group_tags') ? input.s7_group_tags : 'cluster');
            const entTag = String(hasProp('s7_entity_tag') ? input.s7_entity_tag : 'node').trim() || 'node';
            const minK = Math.max(2, parseInt(input.s7_min_distinct, 10) || 2);
            const nm = String(hasProp('s7_alert_name') ? input.s7_alert_name : 'Quorum loss: Multiple distinct entities failing').trim() || 'Quorum loss: Multiple distinct entities failing';
            const sev = parseInt(input.s7_alert_severity, 10);
            const safeSev = Math.max(0, Math.min(5, Number.isNaN(sev) ? 5 : sev));
            const clonedTrue = [{ type: OPCOND_EVENT_CLONED, operator: OP_YES, tag: '', value: '' }];

            rule.script = buildJsPresetScript('quorum_loss', { entityTag: entTag, minDistinctCount: minK });
            rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 10, SCOPE_CURRENT, { value: nm, conditions: clonedTrue }));
            rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 7, SCOPE_CURRENT, { severity: safeSev, conditions: clonedTrue }));
            rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 4, SCOPE_CURRENT, { conditions: clonedTrue }));
            rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 12, SCOPE_ALL, {
                scope_conditions: [
                    { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' }
                ]
            }));
            if (input.s7_suppress_members === 'yes') {
                const qMemScope = [
                    { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                    { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' },
                    { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '' }
                ];
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                    tag: 'suppressed_by',
                    value: 'quorum',
                    scope_conditions: qMemScope
                }));
                rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 3, SCOPE_ALL, {
                    value: '0',
                    scope_conditions: qMemScope
                }));
            }
            rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                tag: 'cep_quorum_counted',
                value: '1',
                scope_conditions: [
                    { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' },
                    { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }
                ]
            }));
            return rule;
        }

        if (scenId === 8) {
            rule.window_mode = 4;
            rule.duration = String(hasProp('s8_duration') ? input.s8_duration : '10m').trim() || '10m';
            rule.group_by_host = hasProp('s8_group_host') ? (input.s8_group_host ? 1 : 0) : 1;
            rule.group_by_group = input.s8_group_hostgroup ? 1 : 0;
            rule.group_by_tags = parseTagList(input.s8_group_tags);
            const minM = Math.max(2, parseInt(input.s8_min_signals, 10) || 2);
            const tSev = Math.max(1, Math.min(5, parseInt(input.s8_target_severity, 10) || 4));
            rule.script = buildJsPresetScript('compound_escalation', { minDistinctNames: minM, targetSeverity: tSev });

            const openScope = [{ type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }];
            rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 7, SCOPE_ALL, { severity: tSev, scope_conditions: openScope }));
            if (input.s8_tag_enabled) {
                const tn = String(hasProp('s8_tag_name') ? input.s8_tag_name : 'escalation').trim();
                if (tn) {
                    rule.operations.push(makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                        tag: tn,
                        value: String(hasProp('s8_tag_value') ? input.s8_tag_value : 'multiple').trim(),
                        scope_conditions: openScope
                    }));
                }
            }
            return rule;
        }

        // Scenario 9: Quarantine for External RCA
        rule.window_mode = 1;
        rule.duration = String(hasProp('s9_duration') ? input.s9_duration : '30s').trim() || '30s';
        const trk = String(hasProp('s9_tracking_tag') ? input.s9_tracking_tag : 'correlation').trim() || 'correlation';
        rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 3, SCOPE_CURRENT, { value: '0' }));
        rule.operations.push(makeClientOp(EXEC_EVENT_OCCURRED, 5, SCOPE_CURRENT, { tag: trk, value: 'pending' }));
        const evConds = [
            { type: OPCOND_EVENT_SYMPTOM, operator: OP_NO, tag: '', value: '' },
            { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: trk, value: 'pending' },
            { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }
        ];
        rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 4, SCOPE_CURRENT, { conditions: evConds }));
        rule.operations.push(makeClientOp(EXEC_EVENT_EVICTED, 5, SCOPE_CURRENT, { tag: trk, value: 'standalone', conditions: evConds }));
        return rule;
    }

    /* ======================================================================
       VIEW 3: GUIDED 9-TEMPLATE WIZARD MODAL (Sections 2.1 & 2.2)
       ====================================================================== */

    function ruleHasActiveWindows(ruleObj) {
        if (!ruleObj) return false;
        const rid = parseInt(ruleObj.cep_ruleid, 10) || 0;
        if (rid <= 0 || parseInt(ruleObj.status, 10) !== 0) return false;
        if (ruleObj.counts && parseInt(ruleObj.counts.windows, 10) > 0) return true;
        if (Array.isArray(CFG.all_rules)) {
            const cached = CFG.all_rules.find(function (item) {
                return parseInt(item.cep_ruleid, 10) === rid;
            });
            if (cached && cached.counts && parseInt(cached.counts.windows, 10) > 0) {
                return true;
            }
        }
        return false;
    }

    function syncWizardDynamicControls() {
        const s1Choice = document.querySelector('input[name="s1_action_choice"]:checked');
        const s1ModBox = document.getElementById('wiz_s1_modify_box');
        const s1ContBox = document.getElementById('wiz_s1_continue_box');
        if (s1Choice && s1ModBox && s1ContBox) {
            const isMod = s1Choice.value === 'modify';
            s1ModBox.style.display = isMod ? 'flex' : 'none';
            s1ContBox.style.display = isMod ? 'block' : 'none';
        }

        const s2Method = document.querySelector('input[name="s2_method"]:checked');
        const s2CapWrap = document.getElementById('wiz_s2_capacity_wrap');
        const s2CapIn = document.getElementById('s2_capacity');
        const s2CycWrap = document.getElementById('wiz_s2_cycles_wrap');
        const s2ExtraBox = document.getElementById('wiz_s2_extra_action_box');
        const s2ExtraAct = document.querySelector('input[name="s2_extra_action"]:checked');
        const s2CountBox = document.getElementById('wiz_s2_count_box');
        const s2CountActiveOpt = document.getElementById('wiz_s2_count_active_opt');
        const s2CountActiveRadio = document.querySelector('input[name="s2_count_mode"][value="active"]');
        const s2CountTotalRadio = document.querySelector('input[name="s2_count_mode"][value="total"]');
        const s2CountTagRow = document.getElementById('wiz_s2_count_tag_row');
        const s2SupDurRow = document.getElementById('wiz_s2_suppress_dur_row');
        const s2SupMode = document.getElementById('s2_suppress_mode');
        const s2SupDurIn = document.getElementById('s2_suppress_duration');
        const s2ReasonBox = document.getElementById('wiz_s2_reason_tag_box');

        const isOsc = Boolean(s2Method && s2Method.value === 'oscillation');
        const isNewWizRule = (parseInt((document.getElementById('wiz_cep_ruleid') || {}).value, 10) || 0) === 0;
        const wizFormEl = document.getElementById('cep-wizard-form');
        if (wizFormEl && s2SupMode && s2SupDurIn && isNewWizRule) {
            const prevMethod = wizFormEl._lastS2Method;
            if (prevMethod !== undefined && prevMethod !== (isOsc ? 'oscillation' : 'sliding')) {
                if (isOsc) {
                    s2SupMode.value = 'duration';
                    if (!s2SupDurIn.value || s2SupDurIn.value === '0' || s2SupDurIn.value === '1h') {
                        s2SupDurIn.value = '30m';
                    }
                } else {
                    s2SupMode.value = 'indefinite';
                }
            }
            wizFormEl._lastS2Method = isOsc ? 'oscillation' : 'sliding';
        }

        if (s2CapWrap) s2CapWrap.style.display = isOsc ? 'none' : 'block';
        if (s2CycWrap) s2CycWrap.style.display = isOsc ? 'block' : 'none';
        if (s2ExtraBox) s2ExtraBox.style.display = isOsc ? 'none' : 'block';
        if (s2CountBox) s2CountBox.style.display = isOsc ? 'none' : 'block';

        const keepCap = s2CapIn ? (parseInt(s2CapIn.value, 10) || 1) : 1;
        const isCloseExtra = Boolean(!isOsc && s2ExtraAct && s2ExtraAct.value === 'close');
        const canTrackActive = (!isOsc && !isCloseExtra && keepCap === 1);
        if (s2CountActiveRadio) {
            s2CountActiveRadio.disabled = !canTrackActive;
            if (!canTrackActive && s2CountActiveRadio.checked && s2CountTotalRadio) {
                s2CountTotalRadio.checked = true;
            }
        }
        if (s2CountActiveOpt) {
            s2CountActiveOpt.style.opacity = canTrackActive ? '1' : '0.55';
        }
        const curCntModeEl = document.querySelector('input[name="s2_count_mode"]:checked');
        if (s2CountTagRow) {
            s2CountTagRow.style.display = (curCntModeEl && curCntModeEl.value === 'off') ? 'none' : 'flex';
        }

        const showS2SuppressDur = isOsc || Boolean(s2ExtraAct && s2ExtraAct.value === 'suppress');
        if (s2SupDurRow) s2SupDurRow.style.display = showS2SuppressDur ? 'block' : 'none';
        if (s2ReasonBox) s2ReasonBox.style.display = showS2SuppressDur ? 'block' : 'none';
        if (s2SupMode && s2SupDurIn) {
            const isTimed = s2SupMode.value === 'duration';
            s2SupDurIn.style.display = (showS2SuppressDur && isTimed) ? 'inline-block' : 'none';
            if (isTimed && (!s2SupDurIn.value || s2SupDurIn.value === '0')) {
                s2SupDurIn.value = isOsc ? '30m' : '1h';
            }
        }

        const s3Opt = document.querySelector('input[name="s3_option"]:checked');
        const s3ACountBox = document.getElementById('wiz_s3_option_a_count_box');
        const s3RecBox = document.getElementById('wiz_s3_option_b_recovery_box');
        const s3TagBox = document.getElementById('wiz_s3_option_b_tag_box');
        const isS3OptB = Boolean(s3Opt && s3Opt.value === 'order_independent_js');
        if (s3ACountBox) {
            s3ACountBox.style.display = isS3OptB ? 'none' : 'block';
        }
        if (s3RecBox) {
            s3RecBox.style.display = isS3OptB ? 'block' : 'none';
        }
        if (s3TagBox) {
            s3TagBox.style.display = isS3OptB ? 'block' : 'none';
        }
        const s3GroupType = document.getElementById('s3_group_type');
        const s3GroupTag = document.getElementById('s3_group_tag');
        if (s3GroupType && s3GroupTag) {
            s3GroupTag.style.display = (s3GroupType.value === 'hostgroup') ? 'none' : 'inline-block';
        }
    }

    function openWizardModal(existingRule) {
        const overlay = document.getElementById('cep-wizard-modal-overlay');
        if (!overlay) return;
        overlay.style.display = 'flex';
        const wizVisEl = document.getElementById('cep-wizard-flow-visualizer');
        if (wizVisEl) {
            wizVisEl._cepFcActiveMatch = null;
        }

        const advSec = document.getElementById('cep-wizard-advanced-section');
        const advBtn = document.getElementById('cep-btn-toggle-advanced-scenarios');
        if (advSec && advBtn) {
            advSec.style.display = 'none';
            advBtn.setAttribute('aria-expanded', 'false');
            advBtn.textContent = '+ Show 5 Advanced Templates';
        }

        currentEditingRule = (existingRule && existingRule.cep_ruleid) ? existingRule : null;

        const formEl = document.getElementById('cep-wizard-form');
        const sortEl = document.getElementById('wiz_sortorder');
        const statusEl = document.getElementById('wiz_status');

        if (existingRule && existingRule.cep_ruleid) {
            if (formEl) formEl.reset();
            let scenId = 1;
            const m = String(existingRule.scenario_type || '').match(/^scenario_(\d+)$/);
            if (m) {
                scenId = parseInt(m[1], 10);
            }
            if (existingRule.wizard_meta) {
                try {
                    const parsedMeta = JSON.parse(existingRule.wizard_meta);
                    if (parsedMeta && parsedMeta.scenario_id) {
                        scenId = parseInt(parsedMeta.scenario_id, 10) || scenId;
                    }
                } catch (e) {}
            }
            document.getElementById('wiz_cep_ruleid').value = String(existingRule.cep_ruleid);
            if (sortEl) sortEl.value = String(existingRule.sortorder !== undefined ? existingRule.sortorder : -1);
            if (statusEl) statusEl.value = String(existingRule.status !== undefined ? existingRule.status : 0);
            selectWizardScenario(scenId, existingRule);
        } else {
            if (formEl) formEl.reset();
            document.getElementById('wiz_cep_ruleid').value = '0';
            if (sortEl) sortEl.value = '-1';
            if (statusEl) statusEl.value = '0';
            showWizardStep(1);
        }
    }

    function showWizardStep(stepNum) {
        const step1 = document.getElementById('cep-wizard-step-1');
        const step2 = document.getElementById('cep-wizard-step-2');
        const modalTitle = document.getElementById('cep-wizard-modal-title');
        const badge = document.getElementById('cep-wizard-step-badge');
        const backTopBtn = document.getElementById('cep-btn-wizard-back-top');
        const convertBtn = document.getElementById('cep-btn-convert-to-pro');
        const saveBtn = document.getElementById('cep-btn-wizard-save');
        const resetWrap = document.getElementById('wiz_reset_windows_wrap');
        const resetChk = document.getElementById('wiz_reset_active_windows');
        const valPill = document.getElementById('wiz_validation_summary_pill');

        const cloneBtn = document.getElementById('cep-btn-wizard-clone');
        const deleteBtn = document.getElementById('cep-btn-wizard-delete');

        if (stepNum === 1) {
            if (step1) step1.style.display = 'block';
            if (step2) step2.style.display = 'none';
            if (modalTitle) modalTitle.textContent = 'Rule wizard';
            if (badge) badge.textContent = 'Step 1 of 2';
            if (saveBtn) saveBtn.style.display = 'none';
            if (cloneBtn) cloneBtn.style.display = 'none';
            if (deleteBtn) deleteBtn.style.display = 'none';
            if (resetWrap) resetWrap.style.display = 'none';
            if (valPill) {
                valPill.style.display = 'none';
                valPill.innerHTML = '';
            }
        } else {
            const rid = parseInt(document.getElementById('wiz_cep_ruleid').value, 10) || 0;
            const isEdit = rid > 0;
            if (step1) step1.style.display = 'none';
            if (step2) step2.style.display = 'block';
            if (modalTitle) {
                modalTitle.textContent = 'Rule wizard';
            }
            if (badge) {
                badge.textContent = isEdit ? 'Edit rule' : 'Step 2 of 2';
            }
            if (backTopBtn) backTopBtn.style.display = isEdit ? 'none' : 'inline-flex';
            if (convertBtn) convertBtn.style.display = 'inline-flex';
            if (cloneBtn) cloneBtn.style.display = isEdit ? 'inline-flex' : 'none';
            if (deleteBtn) deleteBtn.style.display = isEdit ? 'inline-flex' : 'none';
            if (saveBtn) {
                saveBtn.style.display = 'inline-flex';
                saveBtn.textContent = isEdit ? 'Update' : 'Add';
            }
            if (resetWrap) {
                resetWrap.style.display = (isEdit && ruleHasActiveWindows(currentEditingRule)) ? 'inline-flex' : 'none';
            }
            if (resetChk) {
                resetChk.checked = true;
            }
            if (valPill) {
                valPill.style.display = 'inline-flex';
            }
        }
    }

    function selectWizardScenario(scenarioId, existingRule) {
        const scenId = Math.max(1, Math.min(9, parseInt(scenarioId, 10) || 1));
        document.getElementById('wiz_scenario_id').value = String(scenId);

        const scenarios = CFG.scenarios || {};
        const scenMeta = scenarios[scenId] || {};
        const defaults = SCENARIO_DEFAULTS[scenId] || SCENARIO_DEFAULTS[1];

        const numBadge = document.getElementById('wiz_selected_num_badge');
        const titleEl = document.getElementById('wiz_selected_title');
        const subtitleEl = document.getElementById('wiz_selected_subtitle');
        const condLabel = document.getElementById('wiz_cond_section_label');
        const evalEl = document.getElementById('wiz_evaltype');

        if (numBadge) numBadge.textContent = 'Template #' + scenId;
        if (titleEl) titleEl.textContent = scenMeta.title || defaults.name;
        if (subtitleEl) subtitleEl.textContent = scenMeta.subtitle || defaults.subtitle || '';
        if (condLabel) condLabel.textContent = defaults.cond_label || '2. Conditions';

        document.querySelectorAll('.cep-scenario-panel').forEach(function (panel) {
            const pid = parseInt(panel.getAttribute('data-scenario-panel'), 10);
            panel.style.display = (pid === scenId) ? 'block' : 'none';
        });

        if (existingRule) {
            document.getElementById('wiz_rule_name').value = existingRule.name || defaults.name;
            if (evalEl) {
                const re = parseInt(existingRule.evaltype, 10);
                evalEl.value = (!Number.isNaN(re) && re >= 0 && re <= 3) ? String(re) : '0';
            }
            const wizFormulaEl = document.getElementById('wiz_formula');
            if (wizFormulaEl) {
                wizFormulaEl.value = String(existingRule.formula || '');
            }
            wizardConditions = Array.isArray(existingRule.conditions)
                ? JSON.parse(JSON.stringify(existingRule.conditions))
                : JSON.parse(JSON.stringify(defaults.conditions));

            let populated = false;
            if (existingRule.wizard_meta) {
                try {
                    const meta = JSON.parse(existingRule.wizard_meta);
                    if (meta && meta.inputs && parseInt(meta.schema_v, 10) >= 3) {
                        populateWizardInputs(meta.inputs);
                        const existOps = Array.isArray(existingRule.operations) ? existingRule.operations : [];
                        if (scenId === 2) {
                            if (meta.inputs.s2_count_mode === undefined) {
                                const hasInc = existOps.some(function (o) { return parseInt(o.action, 10) === 15; });
                                const hasDec = existOps.some(function (o) { return parseInt(o.action, 10) === 16; });
                                const legacyMode = hasInc ? (hasDec ? 'active' : 'total') : 'off';
                                const rEl = document.querySelector('input[name="s2_count_mode"][value="' + legacyMode + '"]');
                                if (rEl) rEl.checked = true;
                            }
                            if (meta.inputs.s2_reason_tag_enabled === undefined) {
                                const hasReason = existOps.some(function (o) {
                                    return parseInt(o.action, 10) === 5 && o.tag !== 'cep_accepted' && o.value !== '0';
                                });
                                const rcEl = document.getElementById('s2_reason_tag_enabled');
                                if (rcEl) rcEl.checked = hasReason;
                            }
                        }
                        if (scenId === 3) {
                            if (meta.inputs.s3_a_count_enabled === undefined) {
                                const acEl = document.getElementById('s3_a_count_enabled');
                                const atEl = document.getElementById('s3_a_count_tag');
                                const hasEvCnt = Boolean(existingRule.event_count_tag && String(existingRule.event_count_tag).trim() !== '');
                                if (acEl) acEl.checked = hasEvCnt;
                                if (atEl && hasEvCnt) atEl.value = String(existingRule.event_count_tag).trim();
                            }
                            if (meta.inputs.s3_b_tag_enabled === undefined) {
                                const hasLegacyTagOp = existOps.some(function (o) {
                                    return parseInt(o.execute_when, 10) === EXEC_PATTERN_MATCHED && parseInt(o.action, 10) === 5;
                                });
                                const chkEl = document.getElementById('s3_b_tag_enabled');
                                if (chkEl && meta.inputs.s3_option === 'order_independent_js' && !hasLegacyTagOp) {
                                    chkEl.checked = false;
                                }
                            }
                        }
                        if (scenId === 6 && meta.inputs.s6_count_enabled === undefined) {
                            const hasS6Inc = existOps.some(function (o) { return parseInt(o.action, 10) === 15; });
                            const s6Chk = document.getElementById('s6_count_enabled');
                            if (s6Chk) s6Chk.checked = hasS6Inc;
                        }
                        populated = true;
                    }
                } catch (e) {}
            }
            if (!populated) {
                populateWizardInputsFromRule(scenId, existingRule);
            }
        } else {
            const formEl = document.getElementById('cep-wizard-form');
            if (formEl) {
                formEl.reset();
                formEl._lastS2Method = 'sliding';
            }
            document.getElementById('wiz_cep_ruleid').value = '0';
            document.getElementById('wiz_scenario_id').value = String(scenId);
            const sortEl = document.getElementById('wiz_sortorder');
            const statusEl = document.getElementById('wiz_status');
            if (sortEl) sortEl.value = '-1';
            if (statusEl) statusEl.value = '0';
            if (evalEl) evalEl.value = '0';
            const wizFormulaEl = document.getElementById('wiz_formula');
            if (wizFormulaEl) wizFormulaEl.value = '';
            document.getElementById('wiz_rule_name').value = defaults.name;
            wizardConditions = JSON.parse(JSON.stringify(defaults.conditions));
        }

        syncWizardDynamicControls();
        renderRuleLogicCard('wiz_conditions_list', 'wiz_evaltype', wizardConditions, updateWizardPreview);
        showWizardStep(2);
        updateWizardPreview();
    }

    function populateWizardInputs(inputs) {
        const setVal = function (id, val) {
            const el = document.getElementById(id);
            if (el && val !== undefined) el.value = String(val);
        };
        const setChk = function (id, val) {
            const el = document.getElementById(id);
            if (el && val !== undefined) el.checked = Boolean(Number(val) || val === true);
        };
        const setRadio = function (name, val) {
            if (val === undefined) return;
            const r = document.querySelector('input[name="' + name + '"][value="' + val + '"]');
            if (r) r.checked = true;
        };

        if (inputs.evaltype !== undefined) setVal('wiz_evaltype', inputs.evaltype);
        if (inputs.formula !== undefined) setVal('wiz_formula', inputs.formula);

        setRadio('s1_action_choice', inputs.s1_action_choice);
        setChk('s1_mod_tag_enabled', inputs.s1_mod_tag_enabled);
        setVal('s1_tag_name', inputs.s1_tag_name);
        setVal('s1_tag_value', inputs.s1_tag_value);
        setChk('s1_mod_severity_enabled', inputs.s1_mod_severity_enabled);
        setVal('s1_severity_mode', inputs.s1_severity_mode);
        setVal('s1_severity_value', inputs.s1_severity_value);
        setChk('s1_mod_name_enabled', inputs.s1_mod_name_enabled);
        setVal('s1_new_name', inputs.s1_new_name);
        setVal('s1_continue', inputs.s1_continue);

        setRadio('s2_method', inputs.s2_method);
        setChk('s2_group_host', inputs.s2_group_host);
        setChk('s2_group_hostgroup', inputs.s2_group_hostgroup);
        setVal('s2_group_tags', inputs.s2_group_tags);
        setVal('s2_capacity', inputs.s2_capacity);
        setVal('s2_oscillation_cycles', inputs.s2_oscillation_cycles);
        setVal('s2_duration', inputs.s2_duration);
        setRadio('s2_extra_action', inputs.s2_extra_action);
        setRadio('s2_count_mode', inputs.s2_count_mode);
        setVal('s2_count_tag', inputs.s2_count_tag);
        setVal('s2_suppress_mode', inputs.s2_suppress_mode);
        setVal('s2_suppress_duration', inputs.s2_suppress_duration);
        setChk('s2_reason_tag_enabled', inputs.s2_reason_tag_enabled);
        setVal('s2_reason_tag_name', inputs.s2_reason_tag_name);
        setVal('s2_reason_tag_value', inputs.s2_reason_tag_value);

        setRadio('s3_option', inputs.s3_option);
        setVal('s3_group_type', inputs.s3_group_type);
        setVal('s3_group_tag', inputs.s3_group_tag);
        setVal('s3_duration', inputs.s3_duration);
        setVal('s3_parent_tag', inputs.s3_parent_tag);
        setVal('s3_parent_val', inputs.s3_parent_val);
        setVal('s3_child_tag', inputs.s3_child_tag);
        setVal('s3_child_val', inputs.s3_child_val);
        setChk('s3_a_count_enabled', inputs.s3_a_count_enabled);
        setVal('s3_a_count_tag', inputs.s3_a_count_tag);
        setRadio('s3_b_recovery_action', inputs.s3_b_recovery_action);
        setChk('s3_b_tag_enabled', inputs.s3_b_tag_enabled);
        setVal('s3_b_tag_name', inputs.s3_b_tag_name);
        setVal('s3_b_tag_value', inputs.s3_b_tag_value);

        setVal('s4_duration', inputs.s4_duration);
        setChk('s4_audit_tag_enabled', inputs.s4_audit_tag_enabled);
        setVal('s4_audit_tag_name', inputs.s4_audit_tag_name);
        setVal('s4_audit_tag_value', inputs.s4_audit_tag_value);

        setChk('s5_group_host', inputs.s5_group_host);
        setVal('s5_group_tags', inputs.s5_group_tags);
        setVal('s5_duration', inputs.s5_duration);
        setVal('s5_success_tag', inputs.s5_success_tag);
        setVal('s5_success_val', inputs.s5_success_val);

        setChk('s6_group_host', inputs.s6_group_host);
        setChk('s6_group_hostgroup', inputs.s6_group_hostgroup);
        setVal('s6_group_tags', inputs.s6_group_tags);
        setVal('s6_threshold_n', inputs.s6_threshold_n);
        setVal('s6_duration', inputs.s6_duration);
        setVal('s6_hide_raw', inputs.s6_hide_raw);
        setVal('s6_new_alert_name', inputs.s6_new_alert_name);
        setVal('s6_new_alert_severity', inputs.s6_new_alert_severity);
        setChk('s6_count_enabled', inputs.s6_count_enabled);
        setVal('s6_count_tag', inputs.s6_count_tag);

        setChk('s7_group_host', inputs.s7_group_host);
        setChk('s7_group_hostgroup', inputs.s7_group_hostgroup);
        setVal('s7_group_tags', inputs.s7_group_tags);
        setVal('s7_entity_tag', inputs.s7_entity_tag);
        setVal('s7_min_distinct', inputs.s7_min_distinct);
        setVal('s7_duration', inputs.s7_duration);
        setVal('s7_suppress_members', inputs.s7_suppress_members);
        setVal('s7_alert_name', inputs.s7_alert_name);
        setVal('s7_alert_severity', inputs.s7_alert_severity);

        setChk('s8_group_host', inputs.s8_group_host);
        setChk('s8_group_hostgroup', inputs.s8_group_hostgroup);
        setVal('s8_group_tags', inputs.s8_group_tags);
        setVal('s8_min_signals', inputs.s8_min_signals);
        setVal('s8_duration', inputs.s8_duration);
        setVal('s8_target_severity', inputs.s8_target_severity);
        setChk('s8_tag_enabled', inputs.s8_tag_enabled);
        setVal('s8_tag_name', inputs.s8_tag_name);
        setVal('s8_tag_value', inputs.s8_tag_value);

        setVal('s9_duration', inputs.s9_duration);
        setVal('s9_tracking_tag', inputs.s9_tracking_tag);
    }

    function populateWizardInputsFromRule(scenId, rule) {
        const ops = Array.isArray(rule.operations) ? rule.operations : [];
        const gtags = Array.isArray(rule.group_by_tags) ? rule.group_by_tags : [];
        const dur = (rule.duration && rule.duration !== '0') ? rule.duration : '';

        if (scenId === 1) {
            const hasDiscard = ops.some(function (o) { return parseInt(o.action, 10) === 0; });
            const tagOp = ops.find(function (o) { return parseInt(o.action, 10) === 5; });
            const sevOp = ops.find(function (o) {
                const a = parseInt(o.action, 10);
                return a === 7 || a === 8 || a === 9;
            });
            const nameOp = ops.find(function (o) { return parseInt(o.action, 10) === 10; });
            populateWizardInputs({
                s1_action_choice: hasDiscard ? 'ignore' : 'modify',
                s1_mod_tag_enabled: Boolean(tagOp),
                s1_tag_name: tagOp ? (tagOp.tag || '') : 'environment',
                s1_tag_value: tagOp ? (tagOp.value !== undefined ? tagOp.value : '') : '',
                s1_mod_severity_enabled: Boolean(sevOp),
                s1_severity_mode: sevOp ? (parseInt(sevOp.action, 10) === 8 ? 'increase' : (parseInt(sevOp.action, 10) === 9 ? 'decrease' : 'set')) : 'set',
                s1_severity_value: (sevOp && !Number.isNaN(parseInt(sevOp.severity, 10))) ? parseInt(sevOp.severity, 10) : 4,
                s1_mod_name_enabled: Boolean(nameOp),
                s1_new_name: nameOp ? (nameOp.value || '') : '',
                s1_continue: parseInt(rule.stop, 10) === 1 ? '0' : '1'
            });
        } else if (scenId === 2) {
            const isOsc = parseInt(rule.window_mode, 10) === 4;
            const supOp = ops.find(function (o) { return parseInt(o.action, 10) === 3; });
            const supVal = supOp ? String(supOp.value || '0').trim() : '0';
            const cycMatch = String(rule.script || '').match(/minResolvedCycles\s*=\s*(\d+)/);
            const incOp = ops.find(function (o) { return parseInt(o.action, 10) === 15; });
            const decOp = ops.find(function (o) { return parseInt(o.action, 10) === 16; });
            const reasonOp = ops.find(function (o) {
                return parseInt(o.action, 10) === 5 && o.tag !== 'cep_accepted' && o.value !== '0';
            });
            const ruleCap = parseInt(rule.capacity, 10) || 0;
            populateWizardInputs({
                s2_method: isOsc ? 'oscillation' : 'sliding',
                s2_group_host: Boolean(rule.group_by_host),
                s2_group_hostgroup: Boolean(rule.group_by_group),
                s2_group_tags: gtags.join(', '),
                s2_capacity: ruleCap > 0 ? ruleCap : 1,
                s2_oscillation_cycles: cycMatch ? (parseInt(cycMatch[1], 10) || 2) : 2,
                s2_duration: dur || '1h',
                s2_extra_action: supOp ? 'suppress' : 'close',
                s2_count_mode: incOp ? (decOp ? 'active' : 'total') : 'off',
                s2_count_tag: incOp ? (incOp.tag || 'repetition') : 'repetition',
                s2_suppress_mode: (supVal && supVal !== '0') ? 'duration' : 'indefinite',
                s2_suppress_duration: (supVal && supVal !== '0') ? supVal : (isOsc ? '30m' : '1h'),
                s2_reason_tag_enabled: Boolean(reasonOp),
                s2_reason_tag_name: reasonOp ? (reasonOp.tag || 'suppressed_by') : 'suppressed_by',
                s2_reason_tag_value: reasonOp ? (reasonOp.value !== undefined ? reasonOp.value : 'flapping') : 'flapping'
            });
        } else if (scenId === 3) {
            const isJs = parseInt(rule.window_mode, 10) === 4;
            let pTag = 'role', pVal = 'upstream', cTag = 'role', cVal = 'downstream';
            ops.forEach(function (o) {
                const act = parseInt(o.action, 10);
                if (act === 5 || act === 6) {
                    return;
                }
                const ew = parseInt(o.execute_when, 10);
                const list = (ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED)
                    ? (o.scope_conditions || [])
                    : (o.conditions || []);
                list.forEach(function (c) {
                    const nc = normalizeOpCondition(c);
                    if ((nc.type === OPCOND_TAG_VALUE || nc.type === OPCOND_TAG_NAME) && nc.tag) {
                        if (ew === EXEC_EVENT_CLOSED) {
                            pTag = nc.tag;
                            pVal = nc.value || '';
                        } else {
                            cTag = nc.tag;
                            cVal = nc.value || '';
                        }
                    }
                });
            });
            const winCloseOp = ops.find(function (o) {
                const act = parseInt(o.action, 10);
                return parseInt(o.execute_when, 10) === EXEC_WINDOW_CLOSED && (act === 1 || act === 4);
            });
            const bTagOp = ops.find(function (o) {
                return parseInt(o.execute_when, 10) === EXEC_PATTERN_MATCHED && parseInt(o.action, 10) === 5;
            });
            const evCntTag = String(rule.event_count_tag || '').trim();
            populateWizardInputs({
                s3_option: isJs ? 'order_independent_js' : 'cause_symptoms',
                s3_group_type: rule.group_by_group ? 'hostgroup' : 'tag',
                s3_group_tag: gtags[0] || 'site',
                s3_duration: dur || '7d',
                s3_parent_tag: pTag,
                s3_parent_val: pVal,
                s3_child_tag: cTag,
                s3_child_val: cVal,
                s3_a_count_enabled: !isJs ? Boolean(evCntTag !== '') : true,
                s3_a_count_tag: evCntTag !== '' ? evCntTag : 'symptoms',
                s3_b_recovery_action: (winCloseOp && parseInt(winCloseOp.action, 10) === 1) ? 'close' : 'unsuppress',
                s3_b_tag_enabled: isJs ? Boolean(bTagOp) : true,
                s3_b_tag_name: bTagOp ? (bTagOp.tag || 'suppressed_by') : 'suppressed_by',
                s3_b_tag_value: bTagOp ? (bTagOp.value !== undefined ? bTagOp.value : 'upstream_outage') : 'upstream_outage'
            });
        } else if (scenId === 4) {
            const tagOp = ops.find(function (o) { return parseInt(o.action, 10) === 5; });
            populateWizardInputs({
                s4_duration: dur || '14d',
                s4_audit_tag_enabled: Boolean(tagOp),
                s4_audit_tag_name: tagOp ? (tagOp.tag || '') : 'closed_by',
                s4_audit_tag_value: tagOp ? (tagOp.value !== undefined ? tagOp.value : '') : 'expired'
            });
        } else if (scenId === 5) {
            const closeWinOp = ops.find(function (o) { return parseInt(o.action, 10) === 2; });
            const tc = closeWinOp && Array.isArray(closeWinOp.conditions)
                ? closeWinOp.conditions.map(normalizeOpCondition).find(function (c) {
                    return c.type === OPCOND_TAG_VALUE || c.type === OPCOND_TAG_NAME;
                })
                : null;
            populateWizardInputs({
                s5_group_host: Boolean(rule.group_by_host),
                s5_group_tags: gtags.join(', ') || 'job_id',
                s5_duration: dur || '2h',
                s5_success_tag: tc ? (tc.tag || '') : 'status',
                s5_success_val: tc ? (tc.value !== undefined ? tc.value : '') : 'success'
            });
        } else if (scenId === 6) {
            const nameOp = ops.find(function (o) { return parseInt(o.action, 10) === 10; });
            const sevOp = ops.find(function (o) { return parseInt(o.action, 10) === 7; });
            const incOp = ops.find(function (o) { return parseInt(o.action, 10) === 15; });
            const hasSuppressOnAdded = ops.some(function (o) {
                return parseInt(o.action, 10) === 3 && parseInt(o.execute_when, 10) === EXEC_EVENT_ADDED;
            });
            const tm = String(rule.script || '').match(/>=\s*(\d+)/);
            populateWizardInputs({
                s6_group_host: Boolean(rule.group_by_host),
                s6_group_hostgroup: Boolean(rule.group_by_group),
                s6_group_tags: gtags.join(', '),
                s6_threshold_n: tm ? (parseInt(tm[1], 10) || 3) : 3,
                s6_duration: dur || '5m',
                s6_hide_raw: hasSuppressOnAdded ? 'yes_continuous' : 'no_threshold_only',
                s6_new_alert_name: nameOp ? (nameOp.value || 'Repeated event threshold exceeded') : 'Repeated event threshold exceeded',
                s6_new_alert_severity: (sevOp && !Number.isNaN(parseInt(sevOp.severity, 10))) ? parseInt(sevOp.severity, 10) : 4,
                s6_count_enabled: Boolean(incOp),
                s6_count_tag: incOp ? (incOp.tag || 'repetition') : 'repetition'
            });
        } else if (scenId === 7) {
            const nameOp = ops.find(function (o) { return parseInt(o.action, 10) === 10; });
            const sevOp = ops.find(function (o) { return parseInt(o.action, 10) === 7; });
            const hasSup = ops.some(function (o) {
                return parseInt(o.action, 10) === 3 && parseInt(o.execute_when, 10) === EXEC_PATTERN_MATCHED;
            });
            const etMatch = String(rule.script || '').match(/entityTag\s*=\s*"([^"]*)"/);
            const kmMatch = String(rule.script || '').match(/minDistinctCount\s*=\s*(\d+)/);
            populateWizardInputs({
                s7_group_host: Boolean(rule.group_by_host),
                s7_group_hostgroup: Boolean(rule.group_by_group),
                s7_group_tags: gtags.join(', ') || 'cluster',
                s7_entity_tag: etMatch ? etMatch[1] : 'node',
                s7_min_distinct: kmMatch ? (parseInt(kmMatch[1], 10) || 2) : 2,
                s7_duration: dur || '10m',
                s7_suppress_members: hasSup ? 'yes' : 'no',
                s7_alert_name: nameOp ? (nameOp.value || 'Quorum loss: Multiple distinct entities failing') : 'Quorum loss: Multiple distinct entities failing',
                s7_alert_severity: (sevOp && !Number.isNaN(parseInt(sevOp.severity, 10))) ? parseInt(sevOp.severity, 10) : 5
            });
        } else if (scenId === 8) {
            const sevOp = ops.find(function (o) { return parseInt(o.action, 10) === 7; });
            const tagOp = ops.find(function (o) { return parseInt(o.action, 10) === 5; });
            const mmMatch = String(rule.script || '').match(/minDistinctNames\s*=\s*(\d+)/);
            populateWizardInputs({
                s8_group_host: Boolean(rule.group_by_host),
                s8_group_hostgroup: Boolean(rule.group_by_group),
                s8_group_tags: gtags.join(', '),
                s8_min_signals: mmMatch ? (parseInt(mmMatch[1], 10) || 2) : 2,
                s8_duration: dur || '10m',
                s8_target_severity: (sevOp && !Number.isNaN(parseInt(sevOp.severity, 10))) ? parseInt(sevOp.severity, 10) : 4,
                s8_tag_enabled: Boolean(tagOp),
                s8_tag_name: tagOp ? (tagOp.tag || '') : 'escalation',
                s8_tag_value: tagOp ? (tagOp.value !== undefined ? tagOp.value : '') : 'multiple'
            });
        } else if (scenId === 9) {
            const tagOp = ops.find(function (o) { return parseInt(o.action, 10) === 5; });
            populateWizardInputs({
                s9_duration: dur || '30s',
                s9_tracking_tag: tagOp ? (tagOp.tag || 'correlation') : 'correlation'
            });
        }
    }

    function collectWizardPayload() {
        const val = function (id) {
            const el = document.getElementById(id);
            return el ? el.value : '';
        };
        const chk = function (id) {
            const el = document.getElementById(id);
            return el && el.checked ? 1 : 0;
        };
        const radio = function (name, defVal) {
            const el = document.querySelector('input[name="' + name + '"]:checked');
            return el ? el.value : defVal;
        };

        const rawSort = parseInt(val('wiz_sortorder'), 10);
        const rawStatus = parseInt(val('wiz_status'), 10);
        const rawEval = parseInt(val('wiz_evaltype'), 10);
        const rawS1Sev = parseInt(val('s1_severity_value'), 10);
        const rawS6Sev = parseInt(val('s6_new_alert_severity'), 10);
        const rawS7Sev = parseInt(val('s7_alert_severity'), 10);
        const rawS8Sev = parseInt(val('s8_target_severity'), 10);
        const wizResetWrap = document.getElementById('wiz_reset_windows_wrap');
        const s2SupMode = val('s2_suppress_mode') || 'indefinite';

        return {
            mode: 'wizard',
            cep_ruleid: parseInt(val('wiz_cep_ruleid'), 10) || 0,
            scenario_id: parseInt(val('wiz_scenario_id'), 10) || 1,
            sortorder: Number.isNaN(rawSort) ? -1 : rawSort,
            status: Number.isNaN(rawStatus) ? 0 : rawStatus,
            evaltype: Number.isNaN(rawEval) ? 0 : rawEval,
            formula: val('wiz_formula'),
            reset_active_windows: (wizResetWrap && wizResetWrap.style.display !== 'none' && chk('wiz_reset_active_windows')) ? 1 : 0,
            name: val('wiz_rule_name'),
            conditions: wizardConditions,

            // Template #1
            s1_action_choice: radio('s1_action_choice', 'modify'),
            s1_mod_tag_enabled: chk('s1_mod_tag_enabled'),
            s1_tag_name: val('s1_tag_name'),
            s1_tag_value: val('s1_tag_value'),
            s1_mod_severity_enabled: chk('s1_mod_severity_enabled'),
            s1_severity_mode: val('s1_severity_mode'),
            s1_severity_value: Number.isNaN(rawS1Sev) ? 4 : rawS1Sev,
            s1_mod_name_enabled: chk('s1_mod_name_enabled'),
            s1_new_name: val('s1_new_name'),
            s1_continue: val('s1_continue'),

            // Template #2
            s2_method: radio('s2_method', 'sliding'),
            s2_group_host: chk('s2_group_host'),
            s2_group_hostgroup: chk('s2_group_hostgroup'),
            s2_group_tags: val('s2_group_tags'),
            s2_capacity: parseInt(val('s2_capacity'), 10) || 1,
            s2_oscillation_cycles: parseInt(val('s2_oscillation_cycles'), 10) || 2,
            s2_duration: val('s2_duration'),
            s2_extra_action: radio('s2_extra_action', 'suppress'),
            s2_count_mode: radio('s2_count_mode', 'active'),
            s2_count_tag: val('s2_count_tag'),
            s2_suppress_mode: s2SupMode,
            s2_suppress_duration: s2SupMode === 'duration' ? (val('s2_suppress_duration') || '30m') : '0',
            s2_reason_tag_enabled: chk('s2_reason_tag_enabled'),
            s2_reason_tag_name: val('s2_reason_tag_name'),
            s2_reason_tag_value: val('s2_reason_tag_value'),

            // Template #3
            s3_option: radio('s3_option', 'cause_symptoms'),
            s3_group_type: val('s3_group_type'),
            s3_group_tag: val('s3_group_tag'),
            s3_duration: val('s3_duration'),
            s3_parent_tag: val('s3_parent_tag'),
            s3_parent_val: val('s3_parent_val'),
            s3_child_tag: val('s3_child_tag'),
            s3_child_val: val('s3_child_val'),
            s3_a_count_enabled: chk('s3_a_count_enabled'),
            s3_a_count_tag: val('s3_a_count_tag'),
            s3_b_recovery_action: radio('s3_b_recovery_action', 'unsuppress'),
            s3_b_tag_enabled: chk('s3_b_tag_enabled'),
            s3_b_tag_name: val('s3_b_tag_name'),
            s3_b_tag_value: val('s3_b_tag_value'),

            // Template #4
            s4_duration: val('s4_duration'),
            s4_audit_tag_enabled: chk('s4_audit_tag_enabled'),
            s4_audit_tag_name: val('s4_audit_tag_name'),
            s4_audit_tag_value: val('s4_audit_tag_value'),

            // Template #5
            s5_group_host: chk('s5_group_host'),
            s5_group_tags: val('s5_group_tags'),
            s5_duration: val('s5_duration'),
            s5_success_tag: val('s5_success_tag'),
            s5_success_val: val('s5_success_val'),

            // Template #6
            s6_group_host: chk('s6_group_host'),
            s6_group_hostgroup: chk('s6_group_hostgroup'),
            s6_group_tags: val('s6_group_tags'),
            s6_threshold_n: parseInt(val('s6_threshold_n'), 10) || 3,
            s6_duration: val('s6_duration'),
            s6_hide_raw: val('s6_hide_raw'),
            s6_new_alert_name: val('s6_new_alert_name'),
            s6_new_alert_severity: Number.isNaN(rawS6Sev) ? 4 : rawS6Sev,
            s6_count_enabled: chk('s6_count_enabled'),
            s6_count_tag: val('s6_count_tag'),

            // Template #7
            s7_group_host: chk('s7_group_host'),
            s7_group_hostgroup: chk('s7_group_hostgroup'),
            s7_group_tags: val('s7_group_tags'),
            s7_entity_tag: val('s7_entity_tag'),
            s7_min_distinct: parseInt(val('s7_min_distinct'), 10) || 2,
            s7_duration: val('s7_duration'),
            s7_suppress_members: val('s7_suppress_members'),
            s7_alert_name: val('s7_alert_name'),
            s7_alert_severity: Number.isNaN(rawS7Sev) ? 5 : rawS7Sev,

            // Template #8
            s8_group_host: chk('s8_group_host'),
            s8_group_hostgroup: chk('s8_group_hostgroup'),
            s8_group_tags: val('s8_group_tags'),
            s8_min_signals: parseInt(val('s8_min_signals'), 10) || 2,
            s8_duration: val('s8_duration'),
            s8_target_severity: Number.isNaN(rawS8Sev) ? 4 : rawS8Sev,
            s8_tag_enabled: chk('s8_tag_enabled'),
            s8_tag_name: val('s8_tag_name'),
            s8_tag_value: val('s8_tag_value'),

            // Template #9
            s9_duration: val('s9_duration'),
            s9_tracking_tag: val('s9_tracking_tag')
        };
    }

    function validateRuleConditionsDom(condArray, listContainerEl) {
        const errors = [];
        (condArray || []).forEach(function (cond, idx) {
            if (!cond || typeof cond !== 'object') return;
            const cType = parseInt(cond.type, 10);
            const rawOp = parseInt(cond.operator, 10);
            const cOp = !Number.isNaN(rawOp) ? rawOp : OP_EQUALS;
            const cTag = String(cond.tag || '').trim();
            const cVal = String(cond.value !== undefined ? cond.value : (cond.tag_value || '')).trim();
            const cHostId = parseInt(cond.hostid, 10) || 0;
            const cGroupId = parseInt(cond.groupid, 10) || 0;
            const fid = String(cond.formulaid || indexToFormulaId(idx)).trim().toUpperCase();
            const rowEl = listContainerEl ? listContainerEl.querySelector('.cep-logic-row[data-cond-idx="' + idx + '"]') : null;
            const markField = function (sel) {
                if (!rowEl) return;
                const el = rowEl.querySelector(sel);
                if (el) el.classList.add('is-invalid');
            };

            if (cType === 0 && cGroupId <= 0 && cVal === '') {
                markField('.js-cond-val');
                errors.push('Condition ' + fid + ': Host group cannot be empty.');
            } else if (cType === 1 && cHostId <= 0 && cVal === '') {
                markField('.js-cond-val');
                errors.push('Condition ' + fid + ': Host cannot be empty.');
            } else if (cType === 2 && cVal === '') {
                markField('.js-cond-val');
                errors.push('Condition ' + fid + ': Problem name pattern cannot be empty.');
            } else if (cType === 3 && cTag === '' && cVal === '') {
                markField('.js-cond-tag');
                errors.push('Condition ' + fid + ': Tag name cannot be empty.');
            } else if (cType === 4) {
                const needsVal = [OP_CONTAINS, OP_NOT_CONTAINS, OP_GTE, OP_LTE].indexOf(cOp) !== -1;
                if (cTag === '') {
                    markField('.js-cond-tag');
                    if (needsVal && cVal === '') markField('.js-cond-val');
                    errors.push('Condition ' + fid + ': Tag name cannot be empty.');
                } else if (needsVal && cVal === '') {
                    markField('.js-cond-val');
                    errors.push('Condition ' + fid + ': Tag value cannot be empty for the selected operator.');
                }
            } else if (cType === 6) {
                if (cVal === '') {
                    markField('.js-cond-val');
                    errors.push('Condition ' + fid + ': Time period cannot be empty (expected e.g. 1-7,00:00-24:00).');
                } else if (cVal.length > 255) {
                    markField('.js-cond-val');
                    errors.push('Condition ' + fid + ': Time period must not exceed 255 characters.');
                } else if (!isValidTimePeriodClient(cVal)) {
                    markField('.js-cond-val');
                    errors.push('Condition ' + fid + ': Time period "' + cVal + '" has invalid syntax (expected e.g. 1-7,00:00-24:00).');
                }
            }
        });
        return errors;
    }

    function evaluateWizardValidation(payload) {
        const step2 = document.getElementById('cep-wizard-step-2');
        if (step2) {
            step2.querySelectorAll('.is-invalid').forEach(function (el) {
                el.classList.remove('is-invalid');
            });
        }

        const p = payload || collectWizardPayload();
        const scenId = Math.max(1, Math.min(9, parseInt(p.scenario_id, 10) || 1));
        const errors = [];
        const markEl = function (id) {
            const el = document.getElementById(id);
            if (el) el.classList.add('is-invalid');
        };
        const reqInput = function (id, msg) {
            const el = document.getElementById(id);
            if (el && String(el.value || '').trim() === '') {
                el.classList.add('is-invalid');
                errors.push(msg);
            }
        };
        const durInput = function (id, label, isSuppress) {
            const el = document.getElementById(id);
            const raw = el ? String(el.value || '').trim() : '';
            const sec = durationToSeconds(raw, Boolean(isSuppress));
            const ok = isSuppress
                ? (!isMacroValue(raw) && !Number.isNaN(sec) && sec >= 1 && sec <= 157680000)
                : (isMacroValue(raw) || (!Number.isNaN(sec) && sec >= 1 && sec <= 31536000));
            if (!raw || !ok) {
                if (el) el.classList.add('is-invalid');
                errors.push(isSuppress
                    ? (label + ' must use s/m/h/d/w/y between 1s and 5y.')
                    : (label + ' must use s/m/h/d/w between 1s and 365d (or {$MACRO}).'));
            }
        };

        if (!String(p.name || '').trim()) {
            markEl('wiz_rule_name');
            errors.push('Rule name cannot be empty.');
        }

        const condErrs = validateRuleConditionsDom(wizardConditions, document.getElementById('wiz_conditions_list'));
        condErrs.forEach(function (msg) {
            errors.push(msg);
        });

        if (parseInt(p.evaltype, 10) === 3) {
            if (!wizardConditions || wizardConditions.length === 0) {
                markEl('wiz_formula');
                errors.push('Conditions custom expression requires at least one condition.');
            } else {
                const formulaErr = validateCustomFormulaClient(p.formula, wizardConditions, 'Conditions');
                if (formulaErr) {
                    markEl('wiz_formula');
                    errors.push(formulaErr);
                }
            }
        }

        if (scenId === 1) {
            if (p.s1_action_choice === 'modify') {
                if (!p.s1_mod_tag_enabled && !p.s1_mod_severity_enabled && !p.s1_mod_name_enabled) {
                    errors.push('Select at least one modification.');
                }
                if (p.s1_mod_tag_enabled) {
                    reqInput('s1_tag_name', 'Tag name cannot be empty.');
                }
                if (p.s1_mod_name_enabled) {
                    reqInput('s1_new_name', 'New problem name cannot be empty.');
                }
            }
        } else if (scenId === 2) {
            durInput('s2_duration', 'Window duration', false);
            if (p.s2_method !== 'oscillation' && p.s2_count_mode !== 'off') {
                reqInput('s2_count_tag', 'Counter tag name cannot be empty.');
            }
            const showS2Sup = (p.s2_method === 'oscillation' || p.s2_extra_action === 'suppress');
            if (showS2Sup && ((document.getElementById('s2_suppress_mode') || {}).value === 'duration')) {
                durInput('s2_suppress_duration', 'Suppress duration', true);
            }
            if (showS2Sup && p.s2_reason_tag_enabled) {
                reqInput('s2_reason_tag_name', 'Suppressed tag name cannot be empty.');
            }
        } else if (scenId === 3) {
            durInput('s3_duration', 'Max outage duration', false);
            if (p.s3_group_type === 'tag') {
                reqInput('s3_group_tag', 'Topology group tag cannot be empty.');
            }
            reqInput('s3_parent_tag', 'Upstream tag name cannot be empty.');
            reqInput('s3_child_tag', 'Downstream tag name cannot be empty.');
            if (p.s3_option !== 'order_independent_js' && p.s3_a_count_enabled) {
                reqInput('s3_a_count_tag', 'Symptom count tag name cannot be empty.');
            }
            if (p.s3_option === 'order_independent_js' && p.s3_b_tag_enabled) {
                reqInput('s3_b_tag_name', 'Suppressed tag name cannot be empty.');
            }
        } else if (scenId === 4) {
            durInput('s4_duration', 'Auto-close duration', false);
            if (p.s4_audit_tag_enabled) {
                reqInput('s4_audit_tag_name', 'Audit tag name cannot be empty.');
            }
        } else if (scenId === 5) {
            durInput('s5_duration', 'Grace duration', false);
            reqInput('s5_success_tag', 'Recovery tag name cannot be empty.');
        } else if (scenId === 6) {
            durInput('s6_duration', 'Window duration', false);
            reqInput('s6_new_alert_name', 'Escalated alert name cannot be empty.');
            if (p.s6_count_enabled) {
                reqInput('s6_count_tag', 'Counter tag name cannot be empty.');
            }
        } else if (scenId === 7) {
            durInput('s7_duration', 'Window duration', false);
            reqInput('s7_entity_tag', 'Entity tag cannot be empty.');
            reqInput('s7_alert_name', 'Alert name cannot be empty.');
        } else if (scenId === 8) {
            durInput('s8_duration', 'Window duration', false);
            if (p.s8_tag_enabled) {
                reqInput('s8_tag_name', 'Tag name cannot be empty.');
            }
        } else if (scenId === 9) {
            durInput('s9_duration', 'Hold duration', false);
            reqInput('s9_tracking_tag', 'Tracking tag name cannot be empty.');
        }

        const oscNotice = document.getElementById('wiz_s2_osc_scope_notice');
        let hasOscWarning = false;
        if (scenId === 2 && p.s2_method === 'oscillation' && p.s2_group_host && parseTagList(p.s2_group_tags).length === 0) {
            const hasNarrowFilter = (wizardConditions || []).some(function (c) {
                const ct = parseInt(c && c.type, 10);
                return ct === 2 || ct === 3 || ct === 4;
            });
            if (!hasNarrowFilter) {
                hasOscWarning = true;
            }
        }
        if (oscNotice) {
            oscNotice.style.display = hasOscWarning ? 'flex' : 'none';
        }

        const step2Visible = Boolean(step2 && step2.style.display !== 'none');
        const valPill = document.getElementById('wiz_validation_summary_pill');
        const saveBtn = document.getElementById('cep-btn-wizard-save');
        if (valPill && step2Visible) {
            valPill.style.display = 'inline-flex';
            if (errors.length > 0) {
                valPill.innerHTML = '<span class="k8s-tag k8s-tag-danger">Validation error</span>' +
                    '<span class="cep-footer-validation-msg is-error">' + esc(errors[0]) + '</span>';
            } else if (hasOscWarning) {
                valPill.innerHTML = '<span class="k8s-tag k8s-tag-warning">Validation: 1 warning</span>';
            } else {
                valPill.innerHTML = '<span class="k8s-tag k8s-tag-success">Validation passed</span>';
            }
        }
        if (saveBtn) {
            saveBtn.disabled = errors.length > 0;
            saveBtn.style.opacity = errors.length > 0 ? '0.5' : '1';
        }

        return { ok: errors.length === 0, errors: errors };
    }

    function updateWizardPreview() {
        syncWizardDynamicControls();

        const visualizerEl = document.getElementById('cep-wizard-flow-visualizer');
        if (!visualizerEl) return;

        const payload = collectWizardPayload();
        const mappedRule = mapWizardPayloadClientSide(payload);
        lastWizardMappedRule = mappedRule;

        const wmLabels = CFG.window_modes || {};
        const modeBadge = document.getElementById('wiz_flow_mode_badge');
        if (modeBadge) {
            modeBadge.textContent = wmLabels[mappedRule.window_mode] || 'No Window';
        }

        const wizScenId = parseInt(payload.scenario_id, 10) || 1;
        renderRuleFlowVisualizer(visualizerEl, mappedRule, {
            resolveNodeLink: function (meta, r, ctx) {
                const target = resolveWizardFlowTarget(wizScenId, mappedRule, meta);
                return {
                    ruleName: mappedRule.name || '',
                    sourceRef: target.label,
                    actionLabel: (ctx && ctx.isLightbox) ? 'Jump to field \u2197' : 'Highlight field'
                };
            },
            onSelectNode: function (meta) {
                highlightWizardFlowNode(wizScenId, mappedRule, meta);
            }
        });
        evaluateWizardValidation(payload);
    }

    async function saveWizardRule() {
        const payload = collectWizardPayload();
        const validation = evaluateWizardValidation(payload);
        if (!validation.ok) {
            showToast(validation.errors[0] || 'Validation failed.', true);
            return;
        }
        const res = await apiRequest('cep.rule.save', {
            payload: JSON.stringify(payload)
        });

        if (res && res.ok) {
            document.getElementById('cep-wizard-modal-overlay').style.display = 'none';
            if (res.windows_reset_requested && !res.windows_reset) {
                showToast(res.message || res.warning || 'Rule saved, but active time windows could not be reset.', true);
            } else {
                showToast(res.message || 'Rule saved.');
            }
            refreshDashboard(false);
        } else {
            showToast((res && res.error) ? res.error : 'Failed to save rule.', true);
        }
    }

    /* ======================================================================
       VIEW 4: PRO EDITOR MODAL (Sections 3.2, 4.1, 4.2 & 4.3)
       ====================================================================== */

    function isProCapacityLimited() {
        const capModeEl = document.querySelector('input[name="pro_capacity_mode"]:checked');
        return Boolean(capModeEl && capModeEl.value === 'limited');
    }

    function getDynamicEvictedLabel(wm, isLimitedCap) {
        if (wm === 3) {
            return isLimitedCap ? 'When Capacity Full' : 'When Event Evicted';
        }
        return isLimitedCap ? 'When Capacity Full or Expired' : 'When Duration Expires';
    }

    function syncProWindowControls() {
        const wm = parseInt((document.getElementById('pro_window_mode') || {}).value, 10) || 0;
        const isLimitedCap = isProCapacityLimited();

        const paramsRow = document.getElementById('pro_window_params_row');
        const scriptBox = document.getElementById('pro_pattern_script_box');
        const eventCountWrap = document.getElementById('pro_event_count_wrap');
        const eventCountMode = document.getElementById('pro_event_count_mode');
        const eventCountTag = document.getElementById('pro_event_count_tag');
        const capValEl = document.getElementById('pro_capacity_val');
        const groupTagChk = document.getElementById('pro_group_tag_chk');
        const groupTagsEl = document.getElementById('pro_group_tags');

        const helpStrip = document.getElementById('pro_window_mode_help_strip');
        const stage1Title = document.getElementById('pro_stage_1_title');
        const stage2Box = document.getElementById('pro_stage_2_box');
        const stage3Box = document.getElementById('pro_stage_3_box');

        if (helpStrip) helpStrip.style.display = 'flex';
        updateProWindowModeHelpStrip(wm);

        if (paramsRow) paramsRow.style.display = (wm === 0) ? 'none' : 'flex';
        if (scriptBox) scriptBox.style.display = (wm === 4) ? 'block' : 'none';
        if (eventCountWrap) eventCountWrap.style.display = (wm === 3) ? 'flex' : 'none';
        if (eventCountMode && eventCountTag) {
            eventCountTag.style.display = (wm === 3 && eventCountMode.value === 'yes') ? 'inline-block' : 'none';
        }
        if (capValEl) capValEl.style.display = isLimitedCap ? 'inline-block' : 'none';
        if (groupTagChk && groupTagsEl) {
            groupTagsEl.style.display = groupTagChk.checked ? 'inline-block' : 'none';
        }

        if (stage1Title) {
            stage1Title.textContent = 'On problem creation';
        }
        if (stage2Box) stage2Box.style.display = (wm === 0) ? 'none' : 'block';
        if (stage3Box) stage3Box.style.display = (wm === 0) ? 'none' : 'block';
    }

    function renderProJsPresetBar(presetId) {
        const bar = document.getElementById('pro_js_preset_params_bar');
        const fields = document.getElementById('pro_js_preset_fields');
        if (!bar || !fields) return;

        if (!presetId) {
            bar.style.display = 'none';
            fields.innerHTML = '';
            return;
        }

        const sevs = severitiesOrDefault(CFG.severities);
        let html = '';

        if (presetId === 'upstream_downstream') {
            html += '<div class="cep-check-row">' +
                '<span>Parent tag:</span>' +
                '<input type="text" id="pro_preset_parent_tag" class="quad-input cep-input-xs js-preset-tag-key" data-cep-tag-ac="name" autocomplete="off" value="role">' +
                '<span>=</span>' +
                '<input type="text" id="pro_preset_parent_val" class="quad-input cep-input-xs" data-cep-tag-ac="value" data-cep-tag-pair="#pro_preset_parent_tag" autocomplete="off" value="upstream">' +
                '<span style="margin-left: 8px;">Child tag:</span>' +
                '<input type="text" id="pro_preset_child_tag" class="quad-input cep-input-xs" data-cep-tag-ac="name" autocomplete="off" value="role">' +
                '<span>=</span>' +
                '<input type="text" id="pro_preset_child_val" class="quad-input cep-input-xs" data-cep-tag-ac="value" data-cep-tag-pair="#pro_preset_child_tag" autocomplete="off" value="downstream">' +
                '</div>';
        } else if (presetId === 'quorum_loss') {
            html += '<div class="cep-check-row">' +
                '<span>Entity tag key:</span>' +
                '<input type="text" id="pro_preset_entity_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="node" placeholder="node, link, instance">' +
                '<span>Min distinct failing (K):</span>' +
                '<input type="number" id="pro_preset_min_k" class="quad-input cep-input-xs" value="2" min="2" max="500">' +
                '</div>';
        } else if (presetId === 'compound_escalation') {
            html += '<div class="cep-check-row">' +
                '<span>Min distinct signals (M):</span>' +
                '<input type="number" id="pro_preset_min_m" class="quad-input cep-input-xs" value="2" min="2" max="100">' +
                '<span>Target severity:</span>' +
                '<select id="pro_preset_target_sev" class="quad-select cep-input-sm">';
            Object.keys(sevs).forEach(function (sk) {
                const sc = parseInt(sk, 10);
                if (sc === 0) return;
                html += '<option value="' + sc + '" ' + (sc === 4 ? 'selected' : '') + '>' + esc(sevs[sk]) + '</option>';
            });
            html += '</select></div>';
        } else if (presetId === 'oscillation_flapping') {
            html += '<div class="cep-check-row">' +
                '<span>Min resolved cycles (N):</span>' +
                '<input type="number" id="pro_preset_min_cycles" class="quad-input cep-input-xs" value="2" min="1" max="500">' +
                '</div>';
        }

        fields.innerHTML = html;
        bar.style.display = 'flex';
    }

    function applyProJsPreset() {
        const sel = document.getElementById('pro_js_preset_select');
        if (!sel || !sel.value) return;
        const presetId = sel.value;
        const syncOps = Boolean((document.getElementById('pro_js_preset_sync_ops') || {}).checked);
        const val = function (id, def) {
            const el = document.getElementById(id);
            return el ? el.value : def;
        };

        let script = '';
        if (presetId === 'upstream_downstream') {
            const pTag = String(val('pro_preset_parent_tag', 'role')).trim() || 'role';
            const pVal = String(val('pro_preset_parent_val', 'upstream')).trim();
            const cTag = String(val('pro_preset_child_tag', 'role')).trim() || 'role';
            const cVal = String(val('pro_preset_child_val', 'downstream')).trim();
            script = buildJsPresetScript('upstream_downstream', {
                parentTag: pTag,
                parentVal: pVal,
                childTag: cTag,
                childVal: cVal
            });
            if (syncOps) {
                const cCond = cVal !== ''
                    ? { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: cTag, value: cVal }
                    : { type: OPCOND_TAG_NAME, operator: OP_EQUALS, tag: cTag, value: '' };
                const pCond = pVal !== ''
                    ? { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: pTag, value: pVal }
                    : { type: OPCOND_TAG_NAME, operator: OP_EQUALS, tag: pTag, value: '' };
                proOperations = [
                    makeClientOp(EXEC_PATTERN_MATCHED, 3, SCOPE_ALL, {
                        value: '0',
                        scope_conditions: [
                            cCond,
                            { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                            { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '' }
                        ]
                    }),
                    makeClientOp(EXEC_EVENT_CLOSED, 2, SCOPE_CURRENT, { conditions: [pCond] }),
                    makeClientOp(EXEC_WINDOW_CLOSED, 4, SCOPE_ALL, {
                        scope_conditions: [
                            cCond,
                            { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                            { type: OPCOND_EVENT_SUPPRESSED, operator: OP_YES, tag: '', value: '' }
                        ]
                    })
                ];
            }
        } else if (presetId === 'quorum_loss') {
            const eTag = String(val('pro_preset_entity_tag', 'node')).trim() || 'node';
            const minK = parseInt(val('pro_preset_min_k', '2'), 10) || 2;
            script = buildJsPresetScript('quorum_loss', { entityTag: eTag, minDistinctCount: minK });
            if (syncOps) {
                const clonedTrue = [{ type: OPCOND_EVENT_CLONED, operator: OP_YES, tag: '', value: '' }];
                proOperations = [
                    makeClientOp(EXEC_EVENT_OCCURRED, 10, SCOPE_CURRENT, { value: 'Quorum loss: Multiple distinct entities failing', conditions: clonedTrue }),
                    makeClientOp(EXEC_EVENT_OCCURRED, 7, SCOPE_CURRENT, { severity: 5, conditions: clonedTrue }),
                    makeClientOp(EXEC_EVENT_OCCURRED, 4, SCOPE_CURRENT, { conditions: clonedTrue }),
                    makeClientOp(EXEC_PATTERN_MATCHED, 12, SCOPE_ALL, {
                        scope_conditions: [
                            { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' }
                        ]
                    }),
                    makeClientOp(EXEC_PATTERN_MATCHED, 5, SCOPE_ALL, {
                        tag: 'cep_quorum_counted',
                        value: '1',
                        scope_conditions: [
                            { type: OPCOND_EVENT_CLONED, operator: OP_NO, tag: '', value: '' },
                            { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }
                        ]
                    })
                ];
            }
        } else if (presetId === 'compound_escalation') {
            const minM = parseInt(val('pro_preset_min_m', '2'), 10) || 2;
            const tSev = parseInt(val('pro_preset_target_sev', '4'), 10) || 4;
            script = buildJsPresetScript('compound_escalation', { minDistinctNames: minM, targetSeverity: tSev });
            if (syncOps) {
                proOperations = [
                    makeClientOp(EXEC_PATTERN_MATCHED, 7, SCOPE_ALL, {
                        severity: tSev,
                        scope_conditions: [{ type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' }]
                    })
                ];
            }
        } else if (presetId === 'oscillation_flapping') {
            const minC = parseInt(val('pro_preset_min_cycles', '2'), 10) || 2;
            script = buildJsPresetScript('oscillation_flapping', { minResolvedCycles: minC });
            if (syncOps) {
                proOperations = [
                    makeClientOp(EXEC_PATTERN_MATCHED, 3, SCOPE_ALL, {
                        value: '0',
                        scope_conditions: [
                            { type: OPCOND_PROBLEM_OPEN, operator: OP_YES, tag: '', value: '' },
                            { type: OPCOND_EVENT_SUPPRESSED, operator: OP_NO, tag: '', value: '' }
                        ]
                    })
                ];
            }
        }

        const scriptArea = document.getElementById('pro_script');
        if (scriptArea) {
            scriptArea.value = script;
        }
        renderProTimelineOperations();
        evaluateProGuardrails();
        showToast('JavaScript preset loaded.');
    }

    function openProModal(existingRule) {
        const overlay = document.getElementById('cep-pro-modal-overlay');
        if (!overlay) return;
        overlay.style.display = 'flex';
        const proVisEl = document.getElementById('cep-pro-flow-visualizer');
        if (proVisEl) {
            proVisEl._cepFcActiveMatch = null;
        }

        const proResetWrap = document.getElementById('pro_reset_windows_wrap');
        const proResetChk = document.getElementById('pro_reset_active_windows');
        const evCountModeEl = document.getElementById('pro_event_count_mode');
        const evCountTagEl = document.getElementById('pro_event_count_tag');
        const presetSel = document.getElementById('pro_js_preset_select');
        if (presetSel) {
            presetSel.value = '';
            renderProJsPresetBar('');
        }

        if (existingRule && existingRule.cep_ruleid !== undefined) {
            const rid = parseInt(existingRule.cep_ruleid, 10) || 0;
            document.getElementById('pro_cep_ruleid').value = String(rid);
            document.getElementById('pro_rule_name').value = existingRule.name || '';
            const existSort = parseInt(existingRule.sortorder, 10);
            document.getElementById('pro_sortorder').value = String((rid > 0 && !Number.isNaN(existSort) && existSort >= 0) ? existSort : -1);
            document.getElementById('pro_stop_after').checked = Boolean(parseInt(existingRule.stop, 10) === 1);
            document.getElementById('pro_status_enabled').checked = Boolean(parseInt(existingRule.status, 10) === 0);
            const rawEval = parseInt(existingRule.evaltype, 10);
            document.getElementById('pro_evaltype').value = (!Number.isNaN(rawEval) && rawEval >= 0 && rawEval <= 3) ? String(rawEval) : '0';
            const proFormulaEl = document.getElementById('pro_formula');
            if (proFormulaEl) {
                proFormulaEl.value = String(existingRule.formula || '');
            }

            const rawWm = parseInt(existingRule.window_mode, 10);
            const wm = !Number.isNaN(rawWm) ? rawWm : 0;
            document.getElementById('pro_duration').value = (existingRule.duration && existingRule.duration !== '0') ? existingRule.duration : '10m';

            const capRaw = String(existingRule.capacity !== undefined && existingRule.capacity !== null ? existingRule.capacity : '0').trim();
            const capIsMacro = isMacroValue(capRaw);
            const capNum = parseInt(capRaw, 10);
            const isLimitedCap = capIsMacro || (!Number.isNaN(capNum) && capNum > 0);
            const capRadio = document.querySelector('input[name="pro_capacity_mode"][value="' + (isLimitedCap ? 'limited' : 'unlimited') + '"]');
            if (capRadio) capRadio.checked = true;
            document.getElementById('pro_capacity_val').value = capIsMacro ? capRaw : ((!Number.isNaN(capNum) && capNum > 0) ? String(capNum) : '5');

            document.getElementById('pro_group_host').checked = Boolean(existingRule.group_by_host);
            document.getElementById('pro_group_hostgroup').checked = Boolean(existingRule.group_by_group);
            const gtags = Array.isArray(existingRule.group_by_tags) ? existingRule.group_by_tags : [];
            document.getElementById('pro_group_tag_chk').checked = gtags.length > 0;
            document.getElementById('pro_group_tags').value = gtags.join(', ');

            const evCountTag = String(existingRule.event_count_tag || '').trim();
            if (evCountModeEl) evCountModeEl.value = evCountTag !== '' ? 'yes' : 'no';
            if (evCountTagEl) evCountTagEl.value = evCountTag;

            document.getElementById('pro_script').value = existingRule.script || '';
            setProWindowMode(wm);

            proConditions = Array.isArray(existingRule.conditions)
                ? JSON.parse(JSON.stringify(existingRule.conditions))
                : [];
            proOperations = Array.isArray(existingRule.operations)
                ? JSON.parse(JSON.stringify(existingRule.operations)).map(normalizeProOpInMemory)
                : [];

            document.getElementById('cep-btn-pro-save').textContent = rid > 0 ? 'Update' : 'Add';
            const proCloneBtn = document.getElementById('cep-btn-pro-clone');
            const proDeleteBtn = document.getElementById('cep-btn-pro-delete');
            if (proCloneBtn) proCloneBtn.style.display = rid > 0 ? 'inline-flex' : 'none';
            if (proDeleteBtn) proDeleteBtn.style.display = rid > 0 ? 'inline-flex' : 'none';
            if (proResetWrap) {
                proResetWrap.style.display = (rid > 0 && ruleHasActiveWindows(existingRule)) ? 'inline-flex' : 'none';
            }
            if (proResetChk) {
                proResetChk.checked = true;
            }
        } else {
            document.getElementById('pro_cep_ruleid').value = '0';
            document.getElementById('pro_rule_name').value = 'Custom Multi-Stage Rule';
            document.getElementById('pro_sortorder').value = '-1';
            document.getElementById('pro_stop_after').checked = true;
            document.getElementById('pro_status_enabled').checked = true;
            document.getElementById('pro_evaltype').value = '0';
            const proFormulaEl = document.getElementById('pro_formula');
            if (proFormulaEl) {
                proFormulaEl.value = '';
            }

            document.getElementById('pro_duration').value = '10m';
            const capRadio = document.querySelector('input[name="pro_capacity_mode"][value="limited"]');
            if (capRadio) capRadio.checked = true;
            document.getElementById('pro_capacity_val').value = '5';
            document.getElementById('pro_group_host').checked = true;
            document.getElementById('pro_group_hostgroup').checked = false;
            document.getElementById('pro_group_tag_chk').checked = false;
            document.getElementById('pro_group_tags').value = '';
            if (evCountModeEl) evCountModeEl.value = 'no';
            if (evCountTagEl) evCountTagEl.value = '';
            document.getElementById('pro_script').value = '';
            setProWindowMode(1);

            proConditions = [
                { type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 }
            ];
            proOperations = [
                makeClientOp(EXEC_EVENT_OCCURRED, 5, SCOPE_CURRENT, { tag: 'environment', value: 'production' }),
                makeClientOp(EXEC_EVENT_ADDED, 8, SCOPE_CURRENT, {
                    conditions: [{ type: OPCOND_EVENT_FIRST, operator: OP_YES, tag: '', value: '' }]
                }),
                makeClientOp(EXEC_EVENT_EVICTED, 1, SCOPE_CURRENT)
            ];

            document.getElementById('cep-btn-pro-save').textContent = 'Add';
            const proCloneBtn = document.getElementById('cep-btn-pro-clone');
            const proDeleteBtn = document.getElementById('cep-btn-pro-delete');
            if (proCloneBtn) proCloneBtn.style.display = 'none';
            if (proDeleteBtn) proDeleteBtn.style.display = 'none';
            if (proResetWrap) {
                proResetWrap.style.display = 'none';
            }
        }

        renderRuleLogicCard('pro_conditions_list', 'pro_evaltype', proConditions, evaluateProGuardrails);
        renderProTimelineOperations();
        evaluateProGuardrails();
    }

    function normalizeProOpInMemory(op) {
        const rawEw = parseInt(op.execute_when, 10);
        const ew = [0, 1, 2, 3, 4, 5].indexOf(rawEw) !== -1
            ? rawEw
            : EXEC_EVENT_OCCURRED;
        const reqScope = op.scope !== undefined ? op.scope : op.applies_to;
        const scope = normalizeScopeForHook(ew, reqScope);

        let filterConds = Array.isArray(op.conditions) ? op.conditions.map(normalizeOpCondition) : [];
        let scopeConds = Array.isArray(op.scope_conditions) ? op.scope_conditions.map(normalizeOpCondition) : [];
        const rawFe = parseInt(op.evaltype, 10);
        const rawSe = parseInt(op.scope_evaltype, 10);
        let filterEval = !Number.isNaN(rawFe) ? rawFe : 0;
        let scopeEval = !Number.isNaN(rawSe) ? rawSe : 0;
        let filterFormula = String(op.formula || '');
        let scopeFormula = String(op.scope_formula || '');

        if ((ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED) && scopeConds.length === 0 && filterConds.length > 0) {
            scopeConds = filterConds;
            scopeEval = filterEval;
            scopeFormula = filterFormula;
            filterConds = [];
            filterEval = 0;
            filterFormula = '';
        } else if (scope === SCOPE_CURRENT) {
            scopeConds = [];
            scopeEval = 0;
            scopeFormula = '';
        }

        const rawAct = parseInt(op.action, 10);
        const rawSev = parseInt(op.severity, 10);

        return {
            execute_when: ew,
            action: !Number.isNaN(rawAct) ? rawAct : 0,
            scope: scope,
            applies_to: scope,
            tag: String(op.tag || ''),
            new_tag: String(op.new_tag || ''),
            value: String(op.value !== undefined && op.value !== null ? op.value : ''),
            severity: !Number.isNaN(rawSev) ? rawSev : 0,
            evaltype: filterEval,
            formula: filterFormula,
            conditions: filterConds,
            scope_evaltype: scopeEval,
            scope_formula: scopeFormula,
            scope_conditions: scopeConds
        };
    }

    function updateProWindowModeHelpStrip(wm) {
        const wmHelpMap = CFG.window_mode_help || DEFAULT_WM_HELP;
        const info = wmHelpMap[wm] || DEFAULT_WM_HELP[wm] || DEFAULT_WM_HELP[0];
        const leadEl = document.getElementById('pro_wm_help_lead');
        const detailEl = document.getElementById('pro_wm_help_detail');
        if (leadEl) {
            if (info.lead_html) leadEl.innerHTML = info.lead_html;
            else leadEl.textContent = info.lead || '';
        }
        if (detailEl) {
            if (info.detail_html) detailEl.innerHTML = info.detail_html;
            else detailEl.textContent = info.detail || '';
        }
    }

    function setProWindowMode(wmCode) {
        const wm = parseInt(wmCode, 10) || 0;
        document.getElementById('pro_window_mode').value = String(wm);

        document.querySelectorAll('.js-pro-wm-btn').forEach(function (btn) {
            const bwm = parseInt(btn.getAttribute('data-wm'), 10);
            btn.classList.toggle('is-active', bwm === wm);
        });

        updateProWindowModeHelpStrip(wm);
        syncProWindowControls();
    }

    function getStageForHook(ew) {
        if (ew === EXEC_EVENT_OCCURRED) return 1;
        if (ew === EXEC_EVENT_ADDED || ew === EXEC_PATTERN_MATCHED) return 2;
        return 3;
    }

    /**
     * Compute coherent per-stage operation numbering (1., 2., ...) per Section 4.2.
     */
    function computeStageNumberMap(ops, wm) {
        const counts = { 1: 0, 2: 0, 3: 0 };
        const labels = [];
        ops.forEach(function (op) {
            const ew = parseInt(op.execute_when, 10) || 0;
            if (wm === 0 && ew !== EXEC_EVENT_OCCURRED) {
                labels.push('');
                return;
            }
            const st = getStageForHook(ew);
            counts[st] = (counts[st] || 0) + 1;
            labels.push(counts[st] + '.');
        });
        return labels;
    }

    function findAdjacentSameHookIndex(ops, idx, dir, wm) {
        const targetEw = parseInt(ops[idx].execute_when, 10) || 0;
        let cur = idx + dir;
        while (cur >= 0 && cur < ops.length) {
            const curEw = parseInt(ops[cur].execute_when, 10) || 0;
            if (wm === 0 && curEw !== EXEC_EVENT_OCCURRED) {
                cur += dir;
                continue;
            }
            // Only allow reordering when the immediate visible neighbor shares the exact same execute_when hook (Section 4.2)
            return (curEw === targetEw) ? cur : -1;
        }
        return -1;
    }

    const HOOK_ORDER_RANK = { 0: 0, 1: 1, 4: 2, 2: 3, 5: 4, 3: 5 };

    function renderProTimelineOperations() {
        const s1El = document.getElementById('pro_stage_1_ops');
        const s2El = document.getElementById('pro_stage_2_ops');
        const s3El = document.getElementById('pro_stage_3_ops');
        if (!s1El || !s2El || !s3El) return;

        syncProWindowControls();

        s1El.innerHTML = '';
        s2El.innerHTML = '';
        s3El.innerHTML = '';

        const rawWm = parseInt((document.getElementById('pro_window_mode') || {}).value, 10);
        const wm = !Number.isNaN(rawWm) ? rawWm : 0;
        const isLimitedCap = isProCapacityLimited();
        const evictedLabel = getDynamicEvictedLabel(wm, isLimitedCap);
        const hideEvictedHook = false;

        const defaultActionLabels = {
            0: 'Discard',
            1: 'Close problem',
            2: 'Close (window)',
            3: 'Suppress',
            4: 'Unsuppress',
            5: 'Set tag',
            6: 'Remove tag',
            7: 'Set severity',
            8: 'Increase severity',
            9: 'Decrease severity',
            10: 'Set name',
            11: 'Clone first event',
            12: 'Clone last event',
            13: 'Add tag',
            14: 'Set tag value',
            15: 'Increase tag value',
            16: 'Decrease tag value',
            17: 'Rename tag'
        };
        const actLabels = Object.assign({}, defaultActionLabels, CFG.action_labels || {});
        const applyLabels = CFG.applies_to_labels || {
            0: 'Current event',
            1: 'Other events',
            2: 'All window events'
        };
        const sevLabels = severitiesOrDefault(CFG.severities);

        // Normalize hooks/scopes/actions first so stage numbering & neighbor checks are 100% consistent
        proOperations.forEach(function (op, origIdx) {
            op._origIdx = origIdx;
            const rawEw = parseInt(op.execute_when, 10);
            let ew = !Number.isNaN(rawEw) ? rawEw : EXEC_EVENT_OCCURRED;
            if (ew === EXEC_PATTERN_MATCHED && wm !== 4) {
                ew = EXEC_EVENT_ADDED;
                op.execute_when = ew;
            }
            if (hideEvictedHook && ew === EXEC_EVENT_EVICTED) {
                ew = EXEC_WINDOW_CLOSED;
                op.execute_when = ew;
            }
            const allowedActions = ALLOWED_ACTIONS_BY_EW[ew] || ALLOWED_ACTIONS_BY_EW[0];
            let act = parseInt(op.action, 10);
            if (Number.isNaN(act) || allowedActions.indexOf(act) === -1) {
                act = allowedActions[0];
                op.action = act;
            }
            const oldScope = op.scope !== undefined ? op.scope : op.applies_to;
            const normScope = normalizeScopeForHook(ew, oldScope);
            if ((ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED)
                    && (!Array.isArray(op.scope_conditions) || op.scope_conditions.length === 0)
                    && Array.isArray(op.conditions) && op.conditions.length > 0) {
                op.scope_conditions = op.conditions;
                op.scope_evaltype = op.evaltype || 0;
                op.scope_formula = op.formula || '';
                op.conditions = [];
                op.evaltype = 0;
                op.formula = '';
            }
            op.scope = normScope;
            op.applies_to = normScope;
            if (!Array.isArray(op.conditions)) op.conditions = [];
            if (!Array.isArray(op.scope_conditions)) op.scope_conditions = [];
        });

        // Keep proOperations grouped deterministically in canonical hook order [0, 1, 4, 2, 5, 3]
        proOperations.sort(function (a, b) {
            const ra = HOOK_ORDER_RANK[a.execute_when] !== undefined ? HOOK_ORDER_RANK[a.execute_when] : 99;
            const rb = HOOK_ORDER_RANK[b.execute_when] !== undefined ? HOOK_ORDER_RANK[b.execute_when] : 99;
            if (ra !== rb) return ra - rb;
            return (a._origIdx || 0) - (b._origIdx || 0);
        });
        proOperations.forEach(function (op) { delete op._origIdx; });

        const stageLabels = computeStageNumberMap(proOperations, wm);

        proOperations.forEach(function (op, globalIdx) {
            const ew = parseInt(op.execute_when, 10) || 0;
            if (wm === 0 && ew !== EXEC_EVENT_OCCURRED) {
                return;
            }

            const stage = getStageForHook(ew);
            const targetContainer = (stage === 1) ? s1El : ((stage === 2) ? s2El : s3El);
            const stageNum = stageLabels[globalIdx] || '1.';
            const allowedActions = ALLOWED_ACTIONS_BY_EW[ew] || ALLOWED_ACTIONS_BY_EW[0];
            const act = parseInt(op.action, 10);
            const scope = op.scope;

            const prevSameIdx = findAdjacentSameHookIndex(proOperations, globalIdx, -1, wm);
            const nextSameIdx = findAdjacentSameHookIndex(proOperations, globalIdx, 1, wm);

            const card = document.createElement('div');
            card.className = 'cep-pro-op-card';
            card.setAttribute('data-op-index', String(globalIdx));

            let html = '<div class="cep-pro-op-main-row">';
            html += '<span class="cep-stage-op-badge is-stage-' + stage + '">' + esc(stageNum) + '</span>';

            // Execute When selector (omitted in Stage 1 where only When Event Occurs exists)
            if (stage !== 1) {
                html += '<select class="quad-select cep-op-select js-pro-op-ew" data-idx="' + globalIdx + '">';
                let ewOptions = [];
                if (stage === 2) {
                    ewOptions = (wm === 4)
                        ? [[EXEC_EVENT_ADDED, 'When Event Joins Window'], [EXEC_PATTERN_MATCHED, 'When Pattern Matches']]
                        : [[EXEC_EVENT_ADDED, 'When Event Joins Window']];
                } else {
                    if (!hideEvictedHook) {
                        ewOptions.push([EXEC_EVENT_EVICTED, evictedLabel]);
                    }
                    ewOptions.push([EXEC_EVENT_CLOSED, 'When Problem Recovers']);
                    ewOptions.push([EXEC_WINDOW_CLOSED, 'When Window Closes']);
                }
                ewOptions.forEach(function (pair) {
                    html += '<option value="' + pair[0] + '" ' + (ew === pair[0] ? 'selected' : '') + '>' + esc(pair[1]) + '</option>';
                });
                html += '</select>';
            }

            // Action selector (grouped by canonical ACTION_DISPLAY_ORDER, filtered strictly by hook)
            html += '<select class="quad-select cep-op-select js-pro-op-act" data-idx="' + globalIdx + '">';
            ACTION_DISPLAY_ORDER.forEach(function (aCode) {
                if (allowedActions.indexOf(aCode) === -1 || actLabels[aCode] === undefined) return;
                html += '<option value="' + aCode + '" ' + (act === aCode ? 'selected' : '') + '>' + esc(actLabels[aCode]) + '</option>';
            });
            html += '</select>';

            // Action parameters (all 18 Zabbix 8.0 operation types)
            const opTagInputId = 'pro_op_tag_' + globalIdx;
            if (act === 5 || act === 13 || act === 14) {
                html += '<input type="text" id="' + opTagInputId + '" class="quad-input cep-op-param-input js-pro-op-tag" data-cep-tag-ac="name" autocomplete="off" data-idx="' + globalIdx + '" value="' + esc(op.tag || '') + '" placeholder="Tag name">';
                html += '<span>=</span>';
                html += '<input type="text" class="quad-input cep-op-param-input js-pro-op-val" data-cep-tag-ac="value" data-cep-tag-pair="#' + opTagInputId + '" autocomplete="off" data-idx="' + globalIdx + '" value="' + esc(op.value || '') + '" placeholder="Value">';
            } else if (act === 6 || act === 15 || act === 16) {
                html += '<input type="text" id="' + opTagInputId + '" class="quad-input cep-op-param-input js-pro-op-tag" data-cep-tag-ac="name" autocomplete="off" data-idx="' + globalIdx + '" value="' + esc(op.tag || '') + '" placeholder="Tag name">';
            } else if (act === 17) {
                html += '<input type="text" id="' + opTagInputId + '" class="quad-input cep-op-param-input js-pro-op-tag" data-cep-tag-ac="name" autocomplete="off" data-idx="' + globalIdx + '" value="' + esc(op.tag || '') + '" placeholder="Old tag name">';
                html += '<span>&rarr;</span>';
                html += '<input type="text" class="quad-input cep-op-param-input js-pro-op-newtag" data-cep-tag-ac="name" autocomplete="off" data-idx="' + globalIdx + '" value="' + esc(op.new_tag || '') + '" placeholder="New tag name">';
            } else if (act === 7) {
                const rawOpSev = parseInt(op.severity, 10);
                const curSev = !Number.isNaN(rawOpSev) ? rawOpSev : 0;
                html += '<select class="quad-select cep-op-select-compact js-pro-op-sev" data-idx="' + globalIdx + '">';
                Object.keys(sevLabels).forEach(function (sk) {
                    const sc = parseInt(sk, 10);
                    html += '<option value="' + sc + '" ' + (curSev === sc ? 'selected' : '') + '>' + esc(sevLabels[sk]) + '</option>';
                });
                html += '</select>';
            } else if (act === 10) {
                html += '<input type="text" class="quad-input cep-op-param-input js-pro-op-val" data-idx="' + globalIdx + '" value="' + esc(op.value || '') + '" placeholder="New problem name">';
            } else if (act === 3) {
                const rawSupVal = String(op.value || '').trim();
                const isTimedSuppress = Boolean(rawSupVal !== '' && rawSupVal !== '0');
                html += '<select class="quad-select cep-op-select-compact js-pro-op-sup-mode" data-idx="' + globalIdx + '">';
                html += '<option value="indefinite" ' + (!isTimedSuppress ? 'selected' : '') + '>Indefinitely</option>';
                html += '<option value="duration" ' + (isTimedSuppress ? 'selected' : '') + '>For duration</option>';
                html += '</select>';
                if (isTimedSuppress) {
                    html += '<input type="text" class="quad-input cep-input-xs js-pro-op-val" data-idx="' + globalIdx + '" value="' + esc(rawSupVal) + '" title="Suppress duration (e.g. 30m, 1h, 1d)" placeholder="1h">';
                }
            }

            // Scope Lock Badge (Stages 2/3 window-wide hooks only) or Selectable Applies-To Dropdown
            if (ew === EXEC_EVENT_OCCURRED) {
                // Stage 1 only acts on the current incoming event; omit redundant badge.
            } else if (ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED) {
                html += '<label class="cep-op-apply-wrap"><span>Applies to:</span>' +
                    '<span class="cep-scope-lock-badge is-window-wide" title="Locked to All window events; filter target events using Target events filter below"><strong>All window events</strong></span>' +
                    '</label>';
            } else {
                html += '<label class="cep-op-apply-wrap"><span>Applies to:</span>';
                html += '<select class="quad-select cep-op-select-compact js-pro-op-apply" data-idx="' + globalIdx + '">';
                [SCOPE_CURRENT, SCOPE_OTHER, SCOPE_ALL].forEach(function (apCode) {
                    html += '<option value="' + apCode + '" ' + (scope === apCode ? 'selected' : '') + '>' + esc(applyLabels[apCode]) + '</option>';
                });
                html += '</select></label>';
            }

            // Same-hook [↑] [↓] & [x] controls (Section 4.2)
            html += '<div class="cep-pro-op-actions">';
            html += '<button type="button" class="k8s-action-btn js-pro-op-up" data-idx="' + globalIdx + '" data-swap="' + prevSameIdx + '" ' +
                (prevSameIdx === -1 ? 'disabled title="Can only reorder adjacent operations with the same trigger hook"' : 'title="Move up within same trigger hook"') + '>&uarr;</button>';
            html += '<button type="button" class="k8s-action-btn js-pro-op-down" data-idx="' + globalIdx + '" data-swap="' + nextSameIdx + '" ' +
                (nextSameIdx === -1 ? 'disabled title="Can only reorder adjacent operations with the same trigger hook"' : 'title="Move down within same trigger hook"') + '>&darr;</button>';
            html += '<button type="button" class="k8s-action-btn cep-action-btn-danger js-pro-op-remove" data-idx="' + globalIdx + '" title="Remove operation">&times;</button>';
            html += '</div>';
            html += '</div>'; // end .cep-pro-op-main-row

            // Structured Logical Condition Cards per Section 1.3, 4.1 & 4.3
            html += '<div class="cep-pro-op-cards-grid">';
            if (ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED) {
                const warnUnf = op.scope_conditions.length === 0 && (act === 1 || act === 3 || act === 4);
                html += renderOpLogicCardHtml(
                    'scope',
                    'Target events filter',
                    warnUnf
                        ? 'UNFILTERED — Action will apply to ALL events in the window (add conditions to filter target events).'
                        : 'No filter conditions — applies to all events in the window.',
                    globalIdx,
                    op.scope_conditions,
                    op.scope_evaltype,
                    getDisallowedOpCondTypes(wm, ew, true),
                    warnUnf,
                    op.scope_formula || ''
                );
            } else if (scope === SCOPE_CURRENT) {
                html += renderOpLogicCardHtml(
                    'filter',
                    'Operation conditions',
                    'No conditions — executes for every event reaching this hook.',
                    globalIdx,
                    op.conditions,
                    op.evaltype,
                    getDisallowedOpCondTypes(wm, ew, false),
                    false,
                    op.formula || ''
                );
            } else {
                // Other events (1) or All window events (2) on Event added / Evicted / Event closed -> TWO separate condition cards!
                const warnUnf = op.scope_conditions.length === 0 && (act === 1 || act === 3 || act === 4);
                html += renderOpLogicCardHtml(
                    'filter',
                    'Operation conditions',
                    'Any triggering event reaching this hook.',
                    globalIdx,
                    op.conditions,
                    op.evaltype,
                    getDisallowedOpCondTypes(wm, ew, false),
                    false,
                    op.formula || ''
                );
                html += renderOpLogicCardHtml(
                    'scope',
                    'Target events filter (' + (scope === SCOPE_OTHER ? 'other window events' : 'all window events') + ')',
                    warnUnf
                        ? 'UNFILTERED — Action will modify ALL ' + (scope === SCOPE_OTHER ? 'other ' : '') + 'events in the window.'
                        : 'No target filter — applies to all ' + (scope === SCOPE_OTHER ? 'other ' : '') + 'events in the window.',
                    globalIdx,
                    op.scope_conditions,
                    op.scope_evaltype,
                    getDisallowedOpCondTypes(wm, ew, true),
                    warnUnf,
                    op.scope_formula || ''
                );
            }
            html += '</div>';

            card.innerHTML = html;
            targetContainer.appendChild(card);
        });

        [s1El, s2El, s3El].forEach(function (el) {
            if (el.children.length === 0) {
                el.innerHTML = '<div class="cep-field-hint" style="padding: 4px 6px;">No operations configured in this stage.</div>';
            }
        });

        bindProOperationEvents();
    }

    function getTargetCondArrayForOp(op, kind) {
        if (kind === 'scope') {
            if (!Array.isArray(op.scope_conditions)) op.scope_conditions = [];
            return op.scope_conditions;
        }
        if (!Array.isArray(op.conditions)) op.conditions = [];
        return op.conditions;
    }

    function pickDefaultOpCondForCard(wm, ew, isScopeCard, existingConds) {
        const disallowed = getDisallowedOpCondTypes(wm, ew, isScopeCard);
        const candidates = (wm === 3)
            ? [OPCOND_EVENT_SYMPTOM, OPCOND_PROBLEM_OPEN, OPCOND_EVENT_SUPPRESSED, OPCOND_TAG_VALUE]
            : [OPCOND_PROBLEM_OPEN, OPCOND_EVENT_SUPPRESSED, OPCOND_EVENT_FIRST, OPCOND_EVENT_CLONED, OPCOND_TAG_VALUE];
        for (let i = 0; i < candidates.length; i++) {
            const code = candidates[i];
            if (disallowed.indexOf(code) !== -1) continue;
            if (BOOL_OPCOND_TYPES.indexOf(code) !== -1) {
                const alreadyUsed = existingConds.some(function (c) { return c.type === code; });
                if (alreadyUsed) continue;
                return { type: code, operator: OP_YES, tag: '', value: '' };
            }
            return { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: '', value: '' };
        }
        return { type: OPCOND_TAG_VALUE, operator: OP_EQUALS, tag: '', value: '' };
    }

    function bindProOperationEvents() {
        const modal = document.getElementById('cep-pro-modal-overlay');
        if (!modal) return;
        const wm = parseInt((document.getElementById('pro_window_mode') || {}).value, 10) || 0;

        modal.querySelectorAll('.js-pro-op-ew').forEach(function (el) {
            el.addEventListener('change', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                const prevEw = proOperations[idx].execute_when;
                const nextEw = parseInt(el.value, 10);
                proOperations[idx].execute_when = nextEw;
                if ((nextEw === EXEC_WINDOW_CLOSED || nextEw === EXEC_PATTERN_MATCHED)
                        && (prevEw !== EXEC_WINDOW_CLOSED && prevEw !== EXEC_PATTERN_MATCHED)
                        && proOperations[idx].scope_conditions.length === 0
                        && proOperations[idx].conditions.length > 0) {
                    proOperations[idx].scope_conditions = proOperations[idx].conditions;
                    proOperations[idx].scope_evaltype = proOperations[idx].evaltype || 0;
                    proOperations[idx].scope_formula = proOperations[idx].formula || '';
                    proOperations[idx].conditions = [];
                    proOperations[idx].evaltype = 0;
                    proOperations[idx].formula = '';
                }
                proOperations[idx].scope = normalizeScopeForHook(nextEw, proOperations[idx].scope);
                proOperations[idx].applies_to = proOperations[idx].scope;
                const disallowedFilter = getDisallowedOpCondTypes(wm, nextEw, false);
                if (Array.isArray(proOperations[idx].conditions) && disallowedFilter.length > 0) {
                    proOperations[idx].conditions = proOperations[idx].conditions.filter(function (c) {
                        return disallowedFilter.indexOf(parseInt(c.type, 10)) === -1;
                    });
                }
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-act').forEach(function (el) {
            el.addEventListener('change', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                const prevAct = parseInt(proOperations[idx].action, 10);
                const nextAct = parseInt(el.value, 10);
                proOperations[idx].action = nextAct;
                if (nextAct !== 17) {
                    proOperations[idx].new_tag = '';
                }
                if (nextAct === 3) {
                    if (prevAct !== 3) {
                        proOperations[idx].value = '0';
                    }
                } else if (prevAct === 3 || prevAct === 10 || [5, 13, 14, 10].indexOf(nextAct) === -1) {
                    proOperations[idx].value = '';
                }
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-apply').forEach(function (el) {
            el.addEventListener('change', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                const sc = parseInt(el.value, 10) || 0;
                proOperations[idx].scope = sc;
                proOperations[idx].applies_to = sc;
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-tag').forEach(function (el) {
            el.addEventListener('input', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                proOperations[idx].tag = el.value;
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-newtag').forEach(function (el) {
            el.addEventListener('input', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                proOperations[idx].new_tag = el.value;
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-val').forEach(function (el) {
            el.addEventListener('input', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                proOperations[idx].value = el.value;
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-sev').forEach(function (el) {
            el.addEventListener('change', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                proOperations[idx].severity = parseInt(el.value, 10);
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-sup-mode').forEach(function (el) {
            el.addEventListener('change', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                proOperations[idx].value = (el.value === 'duration') ? '1h' : '0';
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-card-eval').forEach(function (el) {
            el.addEventListener('change', function () {
                const idx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const prevEv = kind === 'scope' ? (proOperations[idx].scope_evaltype || 0) : (proOperations[idx].evaltype || 0);
                const ev = parseInt(el.value, 10) || 0;
                if (kind === 'scope') {
                    proOperations[idx].scope_evaltype = ev;
                } else {
                    proOperations[idx].evaltype = ev;
                }
                if (prevEv === 3 || ev === 3) {
                    renderProTimelineOperations();
                } else {
                    const cardEl = el.closest('.cep-logic-card');
                    const rowsEl = cardEl ? cardEl.querySelector('.cep-logic-rows') : null;
                    refreshLogicDividersInPlace(rowsEl, getTargetCondArrayForOp(proOperations[idx], kind), ev, true);
                }
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-formula').forEach(function (el) {
            el.addEventListener('input', function () {
                const idx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                if (kind === 'scope') {
                    proOperations[idx].scope_formula = el.value;
                } else {
                    proOperations[idx].formula = el.value;
                }
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-add-cond').forEach(function (el) {
            el.addEventListener('click', function () {
                const idx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const list = getTargetCondArrayForOp(proOperations[idx], kind);
                const ew = parseInt(proOperations[idx].execute_when, 10) || 0;
                list.push(pickDefaultOpCondForCard(wm, ew, kind === 'scope', list));
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-op-up, .js-pro-op-down').forEach(function (el) {
            el.addEventListener('click', function () {
                if (el.disabled) return;
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                const swapIdx = parseInt(el.getAttribute('data-swap'), 10);
                if (!Number.isNaN(idx) && !Number.isNaN(swapIdx) && swapIdx >= 0 && swapIdx < proOperations.length) {
                    const tmp = proOperations[swapIdx];
                    proOperations[swapIdx] = proOperations[idx];
                    proOperations[idx] = tmp;
                    renderProTimelineOperations();
                    evaluateProGuardrails();
                }
            });
        });

        modal.querySelectorAll('.js-pro-op-remove').forEach(function (el) {
            el.addEventListener('click', function () {
                const idx = parseInt(el.getAttribute('data-idx'), 10);
                proOperations.splice(idx, 1);
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-oc-fid').forEach(function (el) {
            el.addEventListener('input', function () {
                const opIdx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const cIdx = parseInt(el.getAttribute('data-cidx'), 10);
                const list = getTargetCondArrayForOp(proOperations[opIdx], kind);
                list[cIdx].formulaid = String(el.value || '').toUpperCase().replace(/[^A-Z]/g, '');
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-oc-type').forEach(function (el) {
            el.addEventListener('change', function () {
                const opIdx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const cIdx = parseInt(el.getAttribute('data-cidx'), 10);
                const list = getTargetCondArrayForOp(proOperations[opIdx], kind);
                const nextType = parseInt(el.value, 10);
                const prevFid = list[cIdx] && list[cIdx].formulaid ? list[cIdx].formulaid : '';
                list[cIdx] = (nextType === OPCOND_TAG_NAME || nextType === OPCOND_TAG_VALUE)
                    ? { type: nextType, operator: OP_EQUALS, tag: list[cIdx].tag || '', value: nextType === OPCOND_TAG_VALUE ? (list[cIdx].value || '') : '', formulaid: prevFid }
                    : { type: nextType, operator: OP_YES, tag: '', value: '', formulaid: prevFid };
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-oc-op').forEach(function (el) {
            el.addEventListener('change', function () {
                const opIdx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const cIdx = parseInt(el.getAttribute('data-cidx'), 10);
                const list = getTargetCondArrayForOp(proOperations[opIdx], kind);
                list[cIdx].operator = parseInt(el.value, 10);
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-oc-tag').forEach(function (el) {
            el.addEventListener('input', function () {
                const opIdx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const cIdx = parseInt(el.getAttribute('data-cidx'), 10);
                const list = getTargetCondArrayForOp(proOperations[opIdx], kind);
                list[cIdx].tag = el.value;
                const ev = (kind === 'scope') ? (proOperations[opIdx].scope_evaltype || 0) : (proOperations[opIdx].evaltype || 0);
                refreshLogicDividersInPlace(el.closest('.cep-logic-rows'), list, ev, true);
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-oc-val').forEach(function (el) {
            el.addEventListener('input', function () {
                const opIdx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const cIdx = parseInt(el.getAttribute('data-cidx'), 10);
                const list = getTargetCondArrayForOp(proOperations[opIdx], kind);
                list[cIdx].value = el.value;
                evaluateProGuardrails();
            });
        });

        modal.querySelectorAll('.js-pro-oc-del').forEach(function (el) {
            el.addEventListener('click', function () {
                const opIdx = parseInt(el.getAttribute('data-opidx'), 10);
                const kind = el.getAttribute('data-kind') || 'filter';
                const cIdx = parseInt(el.getAttribute('data-cidx'), 10);
                const list = getTargetCondArrayForOp(proOperations[opIdx], kind);
                list.splice(cIdx, 1);
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });
    }

    function severityMaskClient(op, sev) {
        let mask = 0;
        for (let s = 0; s <= 5; s++) {
            let ok = true;
            if (op === OP_EQUALS) ok = (s === sev);
            else if (op === OP_NOT_EQUALS) ok = (s !== sev);
            else if (op === OP_GTE) ok = (s >= sev);
            else if (op === OP_LTE) ok = (s <= sev);
            if (ok) mask |= (1 << s);
        }
        return mask;
    }

    function stringPredicatesOverlapClient(opA, valA, opB, valB) {
        if (opA === OP_EQUALS && opB === OP_EQUALS) return valA === valB;
        if ((opA === OP_EQUALS && opB === OP_NOT_EQUALS) || (opB === OP_EQUALS && opA === OP_NOT_EQUALS)) {
            return valA !== valB;
        }
        return true;
    }

    function jsSingleConditionsOverlap(ca, cb) {
        const ta = parseInt(ca && ca.type, 10);
        const tb = parseInt(cb && cb.type, 10);
        if (ta !== tb) return true;

        const rawOpA = parseInt(ca.operator, 10);
        const rawOpB = parseInt(cb.operator, 10);
        const opA = !Number.isNaN(rawOpA) ? rawOpA : OP_EQUALS;
        const opB = !Number.isNaN(rawOpB) ? rawOpB : OP_EQUALS;

        if (ta === 5) { // Severity
            return (severityMaskClient(opA, parseInt(ca.value, 10) || 0) & severityMaskClient(opB, parseInt(cb.value, 10) || 0)) !== 0;
        }
        if (ta === 1) { // Host
            const idA = parseInt(ca.hostid, 10) || 0;
            const idB = parseInt(cb.hostid, 10) || 0;
            const vA = String(ca.value || '').trim().toLowerCase();
            const vB = String(cb.value || '').trim().toLowerCase();
            const same = (idA > 0 && idB > 0) ? (idA === idB) : (vA === vB);
            if (opA === OP_EQUALS && opB === OP_EQUALS) return same;
            if ((opA === OP_EQUALS && opB === OP_NOT_EQUALS) || (opB === OP_EQUALS && opA === OP_NOT_EQUALS)) return !same;
            return true;
        }
        if (ta === 0) { // Host group (event can have multiple groups)
            const idA = parseInt(ca.groupid, 10) || 0;
            const idB = parseInt(cb.groupid, 10) || 0;
            const vA = String(ca.value || '').trim().toLowerCase();
            const vB = String(cb.value || '').trim().toLowerCase();
            const same = (idA > 0 && idB > 0) ? (idA === idB) : (vA === vB);
            if ((opA === OP_EQUALS && opB === OP_NOT_EQUALS) || (opB === OP_EQUALS && opA === OP_NOT_EQUALS)) return !same;
            return true;
        }
        if (ta === 4) { // Tag value
            const tagA = String(ca.tag || '').trim().toLowerCase();
            const tagB = String(cb.tag || '').trim().toLowerCase();
            if (tagA !== tagB) return true;
            const valA = String(ca.value || '').trim().toLowerCase();
            const valB = String(cb.value || '').trim().toLowerCase();
            return stringPredicatesOverlapClient(opA, valA, opB, valB);
        }
        if (ta === 2) { // Event name
            const valA = String(ca.value || '').trim().toLowerCase();
            const valB = String(cb.value || '').trim().toLowerCase();
            return stringPredicatesOverlapClient(opA, valA, opB, valB);
        }
        if (ta === 3) { // Tag name
            const valA = String(ca.value !== undefined && ca.value !== '' ? ca.value : (ca.tag || '')).trim().toLowerCase();
            const valB = String(cb.value !== undefined && cb.value !== '' ? cb.value : (cb.tag || '')).trim().toLowerCase();
            if ((opA === OP_EQUALS && opB === OP_NOT_EQUALS) || (opB === OP_EQUALS && opA === OP_NOT_EQUALS)) {
                return valA !== valB;
            }
            return true;
        }
        return true;
    }

    function groupConditionsForOverlapClient(conds, evaltype) {
        const groups = {};
        (conds || []).forEach(function (c, idx) {
            if (!c || typeof c !== 'object') return;
            const t = parseInt(c.type, 10);
            let key;
            if (evaltype === 1) { // AND
                key = 'c_' + t + '_' + idx;
                if (t === 4) {
                    key = 'tv:' + String(c.tag || '').trim().toLowerCase();
                } else if (t === 0 || t === 1 || t === 5) {
                    key = 't:' + t;
                }
            } else { // AND/OR
                key = (t === 4)
                    ? ('tv:' + String(c.tag || '').trim().toLowerCase())
                    : ('t:' + t);
            }
            if (!groups[key]) groups[key] = [];
            groups[key].push(c);
        });
        return groups;
    }

    function jsConditionsOverlap(ruleA, ruleB) {
        const condsA = Array.isArray(ruleA) ? ruleA : (Array.isArray(ruleA && ruleA.conditions) ? ruleA.conditions : []);
        const condsB = Array.isArray(ruleB) ? ruleB : (Array.isArray(ruleB && ruleB.conditions) ? ruleB.conditions : []);
        if (condsA.length === 0 || condsB.length === 0) {
            return true;
        }
        const evalA = Array.isArray(ruleA) ? 0 : (parseInt(ruleA && ruleA.evaltype, 10) || 0);
        const evalB = Array.isArray(ruleB) ? 0 : (parseInt(ruleB && ruleB.evaltype, 10) || 0);

        if ((evalA === 0 || evalA === 1) && (evalB === 0 || evalB === 1)) {
            const gA = groupConditionsForOverlapClient(condsA, evalA);
            const gB = groupConditionsForOverlapClient(condsB, evalB);
            const keysA = Object.keys(gA);
            for (let i = 0; i < keysA.length; i++) {
                const k = keysA[i];
                if (!gB[k]) continue;
                const listA = gA[k];
                const listB = gB[k];
                let anyOk = false;
                for (let a = 0; a < listA.length && !anyOk; a++) {
                    for (let b = 0; b < listB.length; b++) {
                        if (jsSingleConditionsOverlap(listA[a], listB[b])) {
                            anyOk = true;
                            break;
                        }
                    }
                }
                if (!anyOk) return false;
            }
            return true;
        }

        return condsA.some(function (ca) {
            return condsB.some(function (cb) {
                return jsSingleConditionsOverlap(ca, cb);
            });
        });
    }

    /**
     * Client-side JS lexer stripping comments and optionally string/regex literals
     * (mirrors CepValidator::stripJsTokens).
     */
    function stripJsTokensClient(src, stripStringsAndRegex) {
        const s = String(src || '');
        const len = s.length;
        let out = '';
        let i = 0;
        let lastNonWs = '';

        while (i < len) {
            const ch = s[i];
            const next = (i + 1 < len) ? s[i + 1] : '';

            if (ch === '/' && next === '/') {
                i += 2;
                while (i < len && s[i] !== '\n' && s[i] !== '\r') i++;
                out += ' ';
                continue;
            }
            if (ch === '/' && next === '*') {
                i += 2;
                while (i + 1 < len && !(s[i] === '*' && s[i + 1] === '/')) i++;
                i = Math.min(len, i + 2);
                out += ' ';
                continue;
            }
            if (ch === '"' || ch === "'" || ch === '`') {
                const quote = ch;
                let buf = ch;
                i++;
                while (i < len) {
                    const c = s[i];
                    buf += c;
                    if (c === '\\' && i + 1 < len) {
                        i++;
                        buf += s[i];
                        i++;
                        continue;
                    }
                    i++;
                    if (c === quote) break;
                }
                out += stripStringsAndRegex ? (quote + quote) : buf;
                lastNonWs = quote;
                continue;
            }
            if (ch === '/' && stripStringsAndRegex
                    && (lastNonWs === '' || '(=,[!&|?:;{}+-*~^<>%'.indexOf(lastNonWs) !== -1)) {
                let j = i + 1;
                let inClass = false;
                let closed = false;
                while (j < len && s[j] !== '\n' && s[j] !== '\r') {
                    const rc = s[j];
                    if (rc === '\\' && j + 1 < len) {
                        j += 2;
                        continue;
                    }
                    if (rc === '[') inClass = true;
                    else if (rc === ']') inClass = false;
                    else if (rc === '/' && !inClass) {
                        closed = true;
                        j++;
                        while (j < len && /[a-zA-Z]/.test(s[j])) j++;
                        break;
                    }
                    j++;
                }
                if (closed) {
                    out += ' /r/ ';
                    i = j;
                    lastNonWs = '/';
                    continue;
                }
            }

            out += ch;
            if (!/\s/.test(ch)) lastNonWs = ch;
            i++;
        }
        return out;
    }

    function escapeRegexClient(str) {
        return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }

    function analyzePatternScriptClient(rawScript, items) {
        let hasError = false;
        const noComments = stripJsTokensClient(rawScript, false);
        const codeOnly = stripJsTokensClient(rawScript, true);

        if (/\b(?:Curl)?HttpRequest\b/i.test(codeOnly)) {
            hasError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'HttpRequest is forbidden inside Pattern (JS) scripts because pattern evaluation runs under the CEP window mutex lock.'
            });
        }

        const hasHostDot = /\.\s*host(?:id)?\b/.test(codeOnly);
        const hasHostBracket = /\[\s*(['"])host(?:id)?\1\s*\]/.test(noComments);

        const arrayVars = [];
        const reArr = /\b(?:var|let|const)?\s*([a-zA-Z_$][\w$]*)\s*=\s*cep_get_events\s*\(\s*\)/g;
        let m;
        while ((m = reArr.exec(codeOnly)) !== null) {
            if (arrayVars.indexOf(m[1]) === -1) arrayVars.push(m[1]);
        }

        const arrSources = ['cep_get_events\\s*\\(\\s*\\)'].concat(arrayVars.map(escapeRegexClient));
        const arrPat = '(?:' + arrSources.join('|') + ')';

        const eventVars = [];
        const reEv = new RegExp('\\b(?:var|let|const)?\\s*([a-zA-Z_$][\\w$]*)\\s*=\\s*' + arrPat + '\\s*\\[[^\\]]+\\]', 'g');
        while ((m = reEv.exec(codeOnly)) !== null) {
            if (eventVars.indexOf(m[1]) === -1) eventVars.push(m[1]);
        }

        const allowedProps = [
            'eventid', 'name', 'severity', 'clock', 'ns',
            'tags', 'is_open', 'is_suppressed', 'is_symptom', 'is_copied'
        ];
        const invalidProps = {};

        if (eventVars.length > 0) {
            const evPat = '(?:' + eventVars.map(escapeRegexClient).join('|') + ')';
            const reDot = new RegExp('\\b' + evPat + '\\s*\\.\\s*([a-zA-Z_$][\\w$]*)\\b', 'g');
            while ((m = reDot.exec(codeOnly)) !== null) {
                if (allowedProps.indexOf(m[1]) === -1) invalidProps[m[1]] = true;
            }
            const reBr = new RegExp('\\b' + evPat + '\\s*\\[\\s*([\'"])([a-zA-Z_$][\\w$]*)\\1\\s*\\]', 'g');
            while ((m = reBr.exec(noComments)) !== null) {
                if (allowedProps.indexOf(m[2]) === -1) invalidProps[m[2]] = true;
            }
        }

        const reChainedDot = new RegExp(arrPat + '\\s*\\[[^\\]]+\\]\\s*\\.\\s*([a-zA-Z_$][\\w$]*)\\b', 'g');
        while ((m = reChainedDot.exec(codeOnly)) !== null) {
            if (allowedProps.indexOf(m[1]) === -1) invalidProps[m[1]] = true;
        }
        const reChainedBr = new RegExp(arrPat + '\\s*\\[[^\\]]+\\]\\s*\\[\\s*([\'"])([a-zA-Z_$][\\w$]*)\\1\\s*\\]', 'g');
        while ((m = reChainedBr.exec(noComments)) !== null) {
            if (allowedProps.indexOf(m[2]) === -1) invalidProps[m[2]] = true;
        }

        if (hasHostDot || hasHostBracket || invalidProps.host || invalidProps.hostid) {
            hasError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'Invalid event property (.host / .hostid): cep_get_events() proxy objects do not expose host fields. Isolate hosts via Group by: Host or event tags.'
            });
            delete invalidProps.host;
            delete invalidProps.hostid;
        }

        const badKeys = Object.keys(invalidProps);
        if (badKeys.length > 0) {
            hasError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'Unsupported cep_get_events() proxy property (' + badKeys.map(function (k) { return '.' + k; }).join(', ') + '). Available properties are: eventid, name, severity, clock, ns, tags, is_open, is_suppressed, is_symptom, is_copied.'
            });
        }

        return hasError;
    }

    function buildCurrentProRuleObject() {
        const rawWm = parseInt((document.getElementById('pro_window_mode') || {}).value, 10);
        const wm = !Number.isNaN(rawWm) ? rawWm : 0;
        const rawSort = parseInt((document.getElementById('pro_sortorder') || {}).value, 10);
        const sortorder = !Number.isNaN(rawSort) ? rawSort : -1;
        const rawEval = parseInt((document.getElementById('pro_evaltype') || {}).value, 10);
        const evaltype = !Number.isNaN(rawEval) ? rawEval : 0;
        const formula = evaltype === 3 ? String((document.getElementById('pro_formula') || {}).value || '').trim() : '';

        const isLim = isProCapacityLimited();
        const rawCap = String((document.getElementById('pro_capacity_val') || {}).value || '').trim();
        const capVal = isLim
            ? (isMacroValue(rawCap) ? rawCap : (/^\d+$/.test(rawCap) ? Math.min(2147483647, parseInt(rawCap, 10)) : rawCap))
            : 0;

        const tagChk = document.getElementById('pro_group_tag_chk');
        const rawTags = (wm !== 0 && tagChk && tagChk.checked)
            ? String((document.getElementById('pro_group_tags') || {}).value || '')
            : '';
        const gtags = parseTagList(rawTags);

        const evCountMode = document.getElementById('pro_event_count_mode');
        const evCountTagEl = document.getElementById('pro_event_count_tag');
        const evCountTag = (wm === 3 && evCountMode && evCountMode.value === 'yes' && evCountTagEl)
            ? String(evCountTagEl.value || '').trim()
            : '';

        const activeOps = [];
        proOperations.forEach(function (op, globalIdx) {
            const rawEw = parseInt(op.execute_when, 10);
            const ew = !Number.isNaN(rawEw) ? rawEw : EXEC_EVENT_OCCURRED;
            if (wm === 0 && ew !== EXEC_EVENT_OCCURRED) {
                return;
            }
            activeOps.push(Object.assign({}, op, { _opIndex: globalIdx }));
        });

        return {
            cep_ruleid: parseInt((document.getElementById('pro_cep_ruleid') || {}).value, 10) || 0,
            name: String((document.getElementById('pro_rule_name') || {}).value || '').trim(),
            sortorder: sortorder,
            stop: (document.getElementById('pro_stop_after') || {}).checked ? 1 : 0,
            status: (document.getElementById('pro_status_enabled') || {}).checked ? 0 : 1,
            evaltype: evaltype,
            formula: formula,
            window_mode: wm,
            duration: wm === 0 ? '0' : String((document.getElementById('pro_duration') || {}).value || '').trim(),
            capacity: wm === 0 ? 0 : capVal,
            group_by_host: (wm !== 0 && (document.getElementById('pro_group_host') || {}).checked) ? 1 : 0,
            group_by_group: (wm !== 0 && (document.getElementById('pro_group_hostgroup') || {}).checked) ? 1 : 0,
            group_by_tags: gtags,
            event_count_tag: evCountTag,
            script: wm === 4 ? String((document.getElementById('pro_script') || {}).value || '').trim() : '',
            conditions: proConditions,
            operations: activeOps
        };
    }

    function evaluateProGuardrails() {
        syncProWindowControls();

        const proOverlay = document.getElementById('cep-pro-modal-overlay');
        if (proOverlay) {
            proOverlay.querySelectorAll('.is-invalid').forEach(function (el) {
                el.classList.remove('is-invalid');
            });
        }
        const markInvalid = function (el) {
            if (el) el.classList.add('is-invalid');
        };

        const ruleObj = buildCurrentProRuleObject();
        const wm = ruleObj.window_mode;
        const durStr = String(ruleObj.duration || '').trim();
        const durIsMacro = isMacroValue(durStr);
        const durationSec = durationToSeconds(durStr, false);
        const currentRuleId = ruleObj.cep_ruleid;
        const isEnabled = (ruleObj.status === 0);
        const ops = ruleObj.operations;

        const items = [];
        let hasBlockingError = false;

        if (!ruleObj.name) {
            markInvalid(document.getElementById('pro_rule_name'));
            hasBlockingError = true;
            items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: 'Rule name cannot be empty.' });
        }

        // Top-level rule condition completeness & custom expression formula validation
        const ruleCondErrs = validateRuleConditionsDom(ruleObj.conditions, document.getElementById('pro_conditions_list'));
        ruleCondErrs.forEach(function (msg) {
            hasBlockingError = true;
            items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: msg });
        });

        if (ruleObj.evaltype === 3) {
            if (!ruleObj.conditions || ruleObj.conditions.length === 0) {
                markInvalid(document.getElementById('pro_formula'));
                hasBlockingError = true;
                items.push({
                    level: 'error',
                    badge: 'ERROR',
                    badgeClass: 'status-critical',
                    message: 'Conditions custom expression requires at least one condition.'
                });
            } else {
                const ruleFormulaErr = validateCustomFormulaClient(ruleObj.formula, ruleObj.conditions, 'Conditions');
                if (ruleFormulaErr) {
                    markInvalid(document.getElementById('pro_formula'));
                    hasBlockingError = true;
                    items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: ruleFormulaErr });
                }
            }
        }

        // Window Duration & Capacity validation
        if (wm !== 0) {
            if (!durStr || (!durIsMacro && (Number.isNaN(durationSec) || durationSec < 1 || durationSec > 31536000))) {
                markInvalid(document.getElementById('pro_duration'));
                hasBlockingError = true;
                items.push({
                    level: 'error',
                    badge: 'ERROR',
                    badgeClass: 'status-critical',
                    message: 'Window duration must use s/m/h/d/w between 1s and 365d (31536000s), or a valid {$USER_MACRO}.'
                });
            }

            if (isProCapacityLimited()) {
                const capEl = document.getElementById('pro_capacity_val');
                const capStr = String((capEl || {}).value || '').trim();
                const capOk = capStr !== '' && (
                    isMacroValue(capStr)
                    || (/^\d+$/.test(capStr) && parseInt(capStr, 10) >= 1 && parseInt(capStr, 10) <= 2147483647)
                );
                if (!capOk) {
                    markInvalid(capEl);
                    hasBlockingError = true;
                    items.push({
                        level: 'error',
                        badge: 'ERROR',
                        badgeClass: 'status-critical',
                        message: 'Limited window capacity must be an integer between 1 and 2147483647, or a valid {$USER_MACRO} (choose Unlimited for no limit).'
                    });
                }
            }

            if (wm === 3) {
                const evCountModeEl = document.getElementById('pro_event_count_mode');
                const evCountTagEl = document.getElementById('pro_event_count_tag');
                if (evCountModeEl && evCountModeEl.value === 'yes' && (!evCountTagEl || !String(evCountTagEl.value || '').trim())) {
                    markInvalid(evCountTagEl);
                    hasBlockingError = true;
                    items.push({
                        level: 'error',
                        badge: 'ERROR',
                        badgeClass: 'status-critical',
                        message: 'Event count tag name cannot be empty when enabled.'
                    });
                }
            }

            const proTagChk = document.getElementById('pro_group_tag_chk');
            const gtagList = Array.isArray(ruleObj.group_by_tags) ? ruleObj.group_by_tags : [];
            if (gtagList.length > 0 && gtagList.join('\n').length > 255) {
                markInvalid(document.getElementById('pro_group_tags'));
                hasBlockingError = true;
                items.push({
                    level: 'error',
                    badge: 'ERROR',
                    badgeClass: 'status-critical',
                    message: 'Group by tags list exceeds the 255-character Zabbix storage limit.'
                });
            } else if (proTagChk && proTagChk.checked && gtagList.length === 0) {
                items.push({
                    level: 'warning',
                    badge: 'WARNING',
                    badgeClass: 'status-warning',
                    message: 'Group by Tag is checked, but no tag names are entered — events will not be grouped by tags unless tag names are specified.'
                });
            }
        }

        if (wm !== 3 && ops.length === 0) {
            hasBlockingError = true;
            items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: 'At least one operation is required for this time window mode.' });
        }

        if (wm === 4) {
            const scriptEl = document.getElementById('pro_script');
            const scriptItemsStart = items.length;
            if (!ruleObj.script) {
                markInvalid(scriptEl);
                hasBlockingError = true;
                items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: 'JavaScript pattern script cannot be empty.' });
            } else if (analyzePatternScriptClient(ruleObj.script, items)) {
                markInvalid(scriptEl);
                hasBlockingError = true;
            } else if (items.slice(scriptItemsStart).some(function (it) { return it.level === 'error'; })) {
                markInvalid(scriptEl);
            }

            const hasPatternOp = ops.some(function (op) {
                return parseInt(op.execute_when, 10) === EXEC_PATTERN_MATCHED;
            });
            if (ops.length > 0 && !hasPatternOp) {
                hasBlockingError = true;
                items.push({
                    level: 'error',
                    badge: 'ERROR',
                    badgeClass: 'status-critical',
                    message: 'Pattern match rules require at least one operation executing When Pattern Matches.'
                });
            }

            // Template #2B (oscillation_flapping) host-wide over-suppression warning
            const isOscScript = Boolean(ruleObj.script && (
                ruleObj.script.indexOf('resolvedByName') !== -1 ||
                ruleObj.script.indexOf('minResolvedCycles') !== -1
            ));
            if (isOscScript && ruleObj.group_by_host && (!ruleObj.group_by_tags || ruleObj.group_by_tags.length === 0)) {
                const hasNarrowCond = (ruleObj.conditions || []).some(function (c) {
                    const ct = parseInt(c && c.type, 10);
                    return ct === 2 || ct === 3 || ct === 4;
                });
                if (!hasNarrowCond) {
                    items.push({
                        level: 'warning',
                        badge: 'WARNING',
                        badgeClass: 'status-warning',
                        message: 'Pattern Matched (All events) will suppress all open problems on the same host when one trigger oscillates. Add an Event name or Tag condition (or Group by Tag) to prevent host-wide over-suppression.'
                    });
                }
            }
        }

        // Suppress ordered above Clone first/last when cloning requires unsuppressed state
        const firstSuppressByHook = {};
        let cloneAfterSuppress = false;
        ops.forEach(function (op, idx) {
            const ew = parseInt(op.execute_when, 10);
            const act = parseInt(op.action, 10);
            if (act === 3 && firstSuppressByHook[ew] === undefined) {
                firstSuppressByHook[ew] = idx;
            }
            if ((act === 11 || act === 12) && firstSuppressByHook[ew] !== undefined && idx > firstSuppressByHook[ew]) {
                const allC = (op.conditions || []).concat(op.scope_conditions || []);
                const reqUnsupp = (wm === 4) || allC.some(function (c) {
                    const nc = normalizeOpCondition(c);
                    return nc.type === OPCOND_EVENT_SUPPRESSED && nc.operator === OP_NO;
                });
                if (reqUnsupp) cloneAfterSuppress = true;
            }
        });
        if (cloneAfterSuppress) {
            hasBlockingError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'Clone operation must be ordered above Suppress when cloning requires unsuppressed state.'
            });
        }

        // Operation hook permissions, required params, op conditions, formulas & unfiltered scope check
        let invalidActionHook = false;
        let invalidHookForWindow = false;
        let invalidOpcondType = false;
        let invalidOpcondForHook = false;
        let dupBoolOpcond = false;
        let ignoredCtxFilterWarn = false;
        let unfilteredScopeWarn = false;
        const missingOpParamMsgs = [];
        const specificOpCondMsgs = [];
        const stageLabels = computeStageNumberMap(proOperations, wm);

        const stageNames = { 1: 'Before the Window', 2: 'Entering the Window', 3: 'Outside the Window' };
        proOperations.forEach(function (op, globalIdx) {
            const rawEw = parseInt(op.execute_when, 10);
            const ew = !Number.isNaN(rawEw) ? rawEw : EXEC_EVENT_OCCURRED;
            if (wm === 0 && ew !== EXEC_EVENT_OCCURRED) {
                return;
            }
            const opStage = getStageForHook(ew);
            const opLabel = (stageNames[opStage] || ('Stage ' + opStage)) + ' (' + (stageLabels[globalIdx] || '1.') + ')';
            const rawAct = parseInt(op.action, 10);
            const act = !Number.isNaN(rawAct) ? rawAct : -1;
            const scope = normalizeScopeForHook(ew, op.scope !== undefined ? op.scope : op.applies_to);
            const fc = Array.isArray(op.conditions) ? op.conditions : [];
            const sc = Array.isArray(op.scope_conditions) ? op.scope_conditions : [];

            const allowedActs = ALLOWED_ACTIONS_BY_EW[ew] || [];
            if (allowedActs.indexOf(act) === -1) {
                invalidActionHook = true;
            }
            if ((wm === 0 && ew !== EXEC_EVENT_OCCURRED) || (wm !== 4 && ew === EXEC_PATTERN_MATCHED)) {
                invalidHookForWindow = true;
            }

            const opVal = String(op.value !== undefined && op.value !== null ? op.value : (op.event_name || '')).trim();
            const opTag = String(op.tag || '').trim();
            const opNewTag = String(op.new_tag || '').trim();

            if (act === 10 && opVal === '') {
                markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-val[data-idx="' + globalIdx + '"]') : null);
                missingOpParamMsgs.push('Operation ' + opLabel + ': Problem name cannot be empty.');
            } else if ([5, 6, 13, 14, 15, 16].indexOf(act) !== -1 && opTag === '') {
                markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-tag[data-idx="' + globalIdx + '"]') : null);
                missingOpParamMsgs.push('Operation ' + opLabel + ': Tag name cannot be empty.');
            } else if (act === 17 && (opTag === '' || opNewTag === '')) {
                if (opTag === '') {
                    markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-tag[data-idx="' + globalIdx + '"]') : null);
                }
                if (opNewTag === '') {
                    markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-newtag[data-idx="' + globalIdx + '"]') : null);
                }
                missingOpParamMsgs.push('Operation ' + opLabel + ': Rename tag requires both current and new tag names.');
            } else if (act === 17 && opTag === opNewTag) {
                markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-newtag[data-idx="' + globalIdx + '"]') : null);
                missingOpParamMsgs.push('Operation ' + opLabel + ': New tag name must differ from current tag name.');
            } else if (act === 3 && opVal !== '' && opVal !== '0') {
                const supSec = durationToSeconds(opVal, true);
                if (isMacroValue(opVal) || Number.isNaN(supSec) || supSec < 1 || supSec > 157680000) {
                    markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-val[data-idx="' + globalIdx + '"]') : null);
                    missingOpParamMsgs.push('Operation ' + opLabel + ': Timed Suppress duration must use s/m/h/d/w/y between 1s and 5y, or 0 for indefinite.');
                }
            }

            [fc, sc].forEach(function (condList, groupIdx) {
                const kind = (groupIdx === 1) ? 'scope' : 'filter';
                const seenBool = {};
                condList.forEach(function (c, cIdx) {
                    const nc = normalizeOpCondition(c);
                    const fid = String((c && c.formulaid) || nc.formulaid || indexToFormulaId(cIdx)).trim().toUpperCase();
                    if (VALID_OPCOND_TYPES.indexOf(nc.type) === -1) {
                        invalidOpcondType = true;
                    } else if (ew === EXEC_EVENT_OCCURRED && (nc.type === OPCOND_EVENT_FIRST || nc.type === OPCOND_EVENT_LAST)) {
                        invalidOpcondForHook = true;
                    }
                    if (BOOL_OPCOND_TYPES.indexOf(nc.type) !== -1) {
                        if (seenBool[nc.type]) {
                            dupBoolOpcond = true;
                        }
                        seenBool[nc.type] = true;
                    }
                    if ((nc.type === OPCOND_TAG_NAME || nc.type === OPCOND_TAG_VALUE) && !String(nc.tag || '').trim()) {
                        markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-oc-tag[data-opidx="' + globalIdx + '"][data-kind="' + kind + '"][data-cidx="' + cIdx + '"]') : null);
                        specificOpCondMsgs.push('Operation ' + opLabel + ' condition ' + fid + ': Tag name cannot be empty.');
                    }
                    if (nc.type === OPCOND_TAG_VALUE
                            && [OP_CONTAINS, OP_NOT_CONTAINS, OP_GTE, OP_LTE].indexOf(nc.operator) !== -1
                            && !String(nc.value || '').trim()) {
                        markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-oc-val[data-opidx="' + globalIdx + '"][data-kind="' + kind + '"][data-cidx="' + cIdx + '"]') : null);
                        specificOpCondMsgs.push('Operation ' + opLabel + ' condition ' + fid + ': Tag value cannot be empty for the selected operator.');
                    }
                });

                const isScope = (groupIdx === 1);
                const fEval = isScope ? (parseInt(op.scope_evaltype, 10) || 0) : (parseInt(op.evaltype, 10) || 0);
                const fFormula = isScope ? String(op.scope_formula || '').trim() : String(op.formula || '').trim();
                if (fEval === 3 && (!isScope || scope !== SCOPE_CURRENT)) {
                    const ctxLabel = isScope ? 'Target events filter' : 'Operation conditions';
                    if (condList.length === 0) {
                        markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-formula[data-opidx="' + globalIdx + '"][data-kind="' + kind + '"]') : null);
                        hasBlockingError = true;
                        items.push({
                            level: 'error',
                            badge: 'ERROR',
                            badgeClass: 'status-critical',
                            message: ctxLabel + ' custom expression requires at least one condition.'
                        });
                    } else {
                        const opFormulaErr = validateCustomFormulaClient(fFormula, condList, ctxLabel);
                        if (opFormulaErr) {
                            markInvalid(proOverlay ? proOverlay.querySelector('.js-pro-op-formula[data-opidx="' + globalIdx + '"][data-kind="' + kind + '"]') : null);
                            hasBlockingError = true;
                            items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: opFormulaErr });
                        }
                    }
                }
            });

            if (!ignoredCtxFilterWarn && (ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED) && fc.length > 0) {
                ignoredCtxFilterWarn = true;
            }
            if (!unfilteredScopeWarn && scope !== SCOPE_CURRENT && (act === 1 || act === 3 || act === 4) && sc.length === 0) {
                unfilteredScopeWarn = true;
            }
        });

        if (invalidActionHook) {
            hasBlockingError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'One or more operations use an Action that is not permitted for the selected Execute When stage.'
            });
        }
        if (invalidHookForWindow) {
            hasBlockingError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'One or more operations use an Execute When stage that is not allowed for the selected Time Window Mode.'
            });
        }
        missingOpParamMsgs.filter(function (v, idx, arr) { return arr.indexOf(v) === idx; }).forEach(function (msg) {
            hasBlockingError = true;
            items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: msg });
        });
        specificOpCondMsgs.filter(function (v, idx, arr) { return arr.indexOf(v) === idx; }).forEach(function (msg) {
            hasBlockingError = true;
            items.push({ level: 'error', badge: 'ERROR', badgeClass: 'status-critical', message: msg });
        });
        if (invalidOpcondType) {
            hasBlockingError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'One or more operations contain an unsupported condition type.'
            });
        }
        if (invalidOpcondForHook) {
            hasBlockingError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'First/Last event in time window conditions are not allowed in Before the Window (On problem creation).'
            });
        }
        if (dupBoolOpcond) {
            hasBlockingError = true;
            items.push({
                level: 'error',
                badge: 'ERROR',
                badgeClass: 'status-critical',
                message: 'Each boolean state condition (Problem state, First/Last in window, Symptom rank, Cloned/Suppressed state) can only appear once per filter.'
            });
        }

        if (ignoredCtxFilterWarn) {
            items.push({
                level: 'warning',
                code: 'IGNORED_EXECUTE_FILTER_NO_CTX',
                badge: 'WARNING',
                badgeClass: 'status-warning',
                message: 'Zabbix Server ignores Operation Conditions on Window closed and Pattern matched hooks (no single triggering event). Move those conditions to Target Events Filter (Applies to -> Filter).'
            });
        }

        if (unfilteredScopeWarn) {
            items.push({
                level: 'warning',
                badge: 'WARNING',
                badgeClass: 'status-warning',
                message: 'An operation targeting window events has an empty Target events filter and will modify ALL events in the window unfiltered. Add a Target events filter condition if only specific events should be affected.'
            });
        }

        // Tip when Increase / Decrease / Set tag value targets a tag not initialized in the rule
        const initProTags = {};
        if (ruleObj.event_count_tag) {
            initProTags[ruleObj.event_count_tag] = true;
        }
        ops.forEach(function (op) {
            const act = parseInt(op.action, 10);
            const t = String(op.tag || '').trim();
            if (t && (act === 5 || act === 13)) {
                initProTags[t] = true;
            }
        });
        const uninitProTags = [];
        ops.forEach(function (op) {
            const act = parseInt(op.action, 10);
            const t = String(op.tag || '').trim();
            if (t && [14, 15, 16].indexOf(act) !== -1 && !initProTags[t] && uninitProTags.indexOf(t) === -1) {
                uninitProTags.push(t);
            }
        });
        if (uninitProTags.length > 0) {
            items.push({
                level: 'info',
                badge: 'TIP',
                badgeClass: 'status-info',
                message: 'Tip: Increase, Decrease, or Set tag value (' + uninitProTags.join(', ') + ') only updates an existing tag. Make sure matching problems already carry that tag (with a numeric value for Increase/Decrease), or initialize it first with Set tag.'
            });
        }

        if (wm === 3) {
            let hasWinClosedUnsuppress = false;
            let hasAnyUnsuppress = false;
            let unprotectedSuppress = false;
            ops.forEach(function (op) {
                const act = parseInt(op.action, 10);
                const ew = parseInt(op.execute_when, 10);
                if (act === 4) {
                    hasAnyUnsuppress = true;
                    if (ew === EXEC_WINDOW_CLOSED) hasWinClosedUnsuppress = true;
                }
                if (ew === EXEC_EVENT_ADDED && act === 3) {
                    const allC = (op.conditions || []).concat(op.scope_conditions || []);
                    const hasGuard = allC.some(function (c) {
                        const nc = normalizeOpCondition(c);
                        return (nc.type === OPCOND_EVENT_SYMPTOM && nc.operator === OP_YES)
                            || (nc.type === OPCOND_EVENT_FIRST && nc.operator === OP_NO);
                    });
                    if (!hasGuard) unprotectedSuppress = true;
                }
            });

            if (durationSec > 0 && durationSec < 3600 && hasWinClosedUnsuppress) {
                items.push({
                    level: 'warning',
                    badge: 'WARNING',
                    badgeClass: 'status-warning',
                    message: 'Cause and symptoms windows close automatically when Duration expires. A duration shorter than 1h will unsuppress symptoms while the Cause problem is still open.'
                });
            }
            if (hasAnyUnsuppress) {
                items.push({
                    level: 'info',
                    badge: 'INFO',
                    badgeClass: 'status-info',
                    message: "Unsuppressing a Symptom problem does not remove its Symptom rank. To release child problems as standalone problems on recovery, use 'Close' or switch to Pattern (JS)."
                });
            }
            if (unprotectedSuppress) {
                items.push({
                    level: 'info',
                    badge: 'TIP',
                    badgeClass: 'status-info',
                    message: "Tip: Add 'Symptom rank: is symptom' so a standalone child event arriving into an empty window does not suppress itself."
                });
            }
        }

        if (isEnabled && (wm === 2 || wm === 3)) {
            const existing = Array.isArray(CFG.all_rules) ? CFG.all_rules : [];
            let shadowRule = null;
            existing.some(function (other) {
                const oid = parseInt(other.cep_ruleid, 10);
                if (oid > 0 && oid === currentRuleId) return false;
                if (parseInt(other.status, 10) !== 0) return false;
                const owm = parseInt(other.window_mode, 10);
                if (owm !== wm) return false;
                if (jsConditionsOverlap(ruleObj, other)) {
                    shadowRule = other;
                    return true;
                }
                return false;
            });
            if (shadowRule) {
                const otherSort = parseInt(shadowRule.sortorder, 10);
                const oid = parseInt(shadowRule.cep_ruleid, 10) || 0;
                const currSort = (ruleObj.sortorder !== undefined && ruleObj.sortorder >= 0) ? ruleObj.sortorder : Number.MAX_SAFE_INTEGER;
                const otherRunsFirst = (!Number.isNaN(otherSort) && otherSort < currSort)
                    || (otherSort === currSort && oid > 0 && (currentRuleId === 0 || oid < currentRuleId));
                const otherLabel = '"' + (shadowRule.name || ('#' + oid)) + '"';
                items.push({
                    level: 'notice',
                    badge: 'NOTE',
                    badgeClass: 'status-info',
                    message: (wm === 3)
                        ? (otherRunsFirst
                            ? ('Note: Earlier Cause & Symptoms rule ' + otherLabel + ' overlaps these conditions and will claim matching problems first.')
                            : ('Note: Only the first matching Cause & Symptoms rule in Sort Order runs for each problem (overlaps ' + otherLabel + ').'))
                        : (otherRunsFirst
                            ? ('Note: Earlier Sliding (once) rule ' + otherLabel + ' overlaps these conditions and will claim matching problems first.')
                            : ('Note: Only the first matching Sliding (once) rule in Sort Order runs for each problem (overlaps ' + otherLabel + ').'))
                });
            }
        }

        const container = document.getElementById('pro_validation_container');
        const summaryPill = document.getElementById('pro_validation_summary_pill');
        const saveBtn = document.getElementById('cep-btn-pro-save');
        const warningCount = items.filter(function (it) { return it.level === 'warning'; }).length;

        if (container) {
            container.innerHTML = items.length === 0 ? '' : items.map(function (it) {
                return '<div class="cep-guardrail-alert is-' + esc(it.level) + '">' +
                    '<span class="status-badge ' + esc(it.badgeClass) + '">' + esc(it.badge) + '</span>' +
                    '<span>' + esc(it.message) + '</span>' +
                    '</div>';
            }).join('');
        }

        if (summaryPill) {
            if (hasBlockingError) {
                const firstErr = items.find(function (it) { return it.level === 'error'; });
                const firstErrText = firstErr && firstErr.message ? firstErr.message : '';
                summaryPill.innerHTML = '<span class="k8s-tag k8s-tag-danger">Validation error</span>' +
                    (firstErrText ? '<span class="cep-footer-validation-msg is-error">' + esc(firstErrText) + '</span>' : '');
            } else if (warningCount > 0) {
                summaryPill.innerHTML = '<span class="k8s-tag k8s-tag-warning">Validation: ' + warningCount + ' warning(s)</span>';
            } else {
                summaryPill.innerHTML = '<span class="k8s-tag k8s-tag-success">Validation passed</span>';
            }
        }

        if (saveBtn) {
            saveBtn.disabled = hasBlockingError;
            saveBtn.style.opacity = hasBlockingError ? '0.5' : '1';
        }

        const proFlowBadge = document.getElementById('pro_flow_mode_badge');
        const proWmLabels = CFG.pro_window_modes || CFG.window_modes || {};
        if (proFlowBadge) {
            proFlowBadge.textContent = proWmLabels[wm] || 'No Window';
        }
        const proVisualizerEl = document.getElementById('cep-pro-flow-visualizer');
        if (proVisualizerEl) {
            renderRuleFlowVisualizer(proVisualizerEl, ruleObj, {
                resolveNodeLink: function (meta, r, ctx) {
                    return {
                        ruleName: ruleObj.name || '',
                        sourceRef: resolveProFlowLabel(ruleObj, meta),
                        actionLabel: (ctx && ctx.isLightbox) ? 'Jump to rule card \u2197' : 'Highlight card'
                    };
                },
                onSelectNode: function (meta) {
                    highlightProFlowNode(meta);
                }
            });
        }
    }

    async function saveProRule() {
        if (CFG.can_manage === false) {
            showToast('Super Admin permissions are required to save rules.', true);
            return;
        }
        const capModeEl = document.querySelector('input[name="pro_capacity_mode"]:checked');
        const tagChk = document.getElementById('pro_group_tag_chk');
        const proResetWrap = document.getElementById('pro_reset_windows_wrap');
        const proResetChk = document.getElementById('pro_reset_active_windows');
        const evCountMode = document.getElementById('pro_event_count_mode');
        const evCountTag = document.getElementById('pro_event_count_tag');
        const rawWm = parseInt(document.getElementById('pro_window_mode').value, 10);
        const wm = !Number.isNaN(rawWm) ? rawWm : 0;
        const rawSort = parseInt(document.getElementById('pro_sortorder').value, 10);
        const rawEval = parseInt(document.getElementById('pro_evaltype').value, 10);
        const evaltype = !Number.isNaN(rawEval) ? rawEval : 0;
        const formula = evaltype === 3 ? String((document.getElementById('pro_formula') || {}).value || '').trim() : '';

        const capMode = capModeEl ? capModeEl.value : 'unlimited';
        const rawCapVal = String((document.getElementById('pro_capacity_val') || {}).value || '').trim();
        let capOut = 0;
        if (wm !== 0 && capMode === 'limited') {
            if (isMacroValue(rawCapVal)) {
                capOut = rawCapVal;
            } else if (/^\d+$/.test(rawCapVal)) {
                capOut = Math.min(2147483647, parseInt(rawCapVal, 10));
            } else {
                capOut = rawCapVal;
            }
        }

        const filteredOps = proOperations.filter(function (op) {
            const rawEw = parseInt(op.execute_when, 10);
            const ew = !Number.isNaN(rawEw) ? rawEw : EXEC_EVENT_OCCURRED;
            return wm !== 0 || ew === EXEC_EVENT_OCCURRED;
        });

        const payload = {
            mode: 'pro',
            cep_ruleid: parseInt(document.getElementById('pro_cep_ruleid').value, 10) || 0,
            name: document.getElementById('pro_rule_name').value,
            sortorder: (!Number.isNaN(rawSort) && rawSort >= 0) ? rawSort : -1,
            stop: document.getElementById('pro_stop_after').checked ? 1 : 0,
            status: document.getElementById('pro_status_enabled').checked ? 0 : 1,
            reset_active_windows: (proResetWrap && proResetWrap.style.display !== 'none' && proResetChk && proResetChk.checked) ? 1 : 0,
            evaltype: evaltype,
            formula: formula,
            window_mode: wm,
            duration: document.getElementById('pro_duration').value,
            capacity_mode: capMode,
            capacity: capOut,
            group_by_host: document.getElementById('pro_group_host').checked ? 1 : 0,
            group_by_group: document.getElementById('pro_group_hostgroup').checked ? 1 : 0,
            group_by_tags: (tagChk && tagChk.checked) ? document.getElementById('pro_group_tags').value : '',
            event_count_tag_enabled: (wm === 3 && evCountMode && evCountMode.value === 'yes') ? 1 : 0,
            event_count_tag: (wm === 3 && evCountMode && evCountMode.value === 'yes' && evCountTag) ? evCountTag.value : '',
            script: document.getElementById('pro_script').value,
            conditions: proConditions,
            operations: filteredOps
        };

        const res = await apiRequest('cep.rule.save', {
            payload: JSON.stringify(payload)
        });

        if (res && res.ok) {
            document.getElementById('cep-pro-modal-overlay').style.display = 'none';
            if (res.windows_reset_requested && !res.windows_reset) {
                showToast(res.message || res.warning || 'Pro rule saved, but active time windows could not be reset.', true);
            } else {
                showToast(res.message || 'Pro rule saved.');
            }
            refreshDashboard(false);
        } else {
            showToast((res && res.error) ? res.error : 'Validation failed.', true);
        }
    }

    /* ======================================================================
       SECTION 5: GRAPHICAL QUALITY STANDARDS (RuleFlowVisualizer)
       - Coherent stage-prefixed numbering (1.1, 2.1, 3.1), zero circle (1)(2)(3) headers
       - Mode-accurate Stage 2 headers (ON WINDOW ENTRY vs ON WINDOW ENTRY & PATTERN EVALUATION (1s Tick))
       - Forked Exit Topology (WINDOW EXIT & RECOVERY TRIGGERS -> ├─► / └─►)
       - Explicit filter vs scope_filter rendering + orange ALL WINDOW EVENTS (UNFILTERED)
       ====================================================================== */

    function svgDownArrow(extraClass) {
        const cls = extraClass ? ('cep-flow-connector ' + extraClass) : 'cep-flow-connector';
        return '<div class="' + cls + '" aria-hidden="true">' +
            '<svg width="20" height="22" viewBox="0 0 20 22" fill="none" xmlns="http://www.w3.org/2000/svg">' +
            '<line x1="10" y1="0" x2="10" y2="16" stroke="currentColor" stroke-width="2"/>' +
            '<path d="M5 13L10 20L15 13" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>' +
            '</div>';
    }

    function svgRightArrow() {
        return '<svg class="cep-flow-inline-arrow" width="18" height="12" viewBox="0 0 18 12" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
            '<line x1="0" y1="6" x2="13" y2="6" stroke="currentColor" stroke-width="1.8"/>' +
            '<path d="M10 2.5L15 6L10 9.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>';
    }

    function svgEyeSlashIcon() {
        return '<svg class="cep-flow-icon-eye" width="12" height="12" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
            '<path d="M2 2L14 14M6.6 6.7A2 2 0 0 0 9.3 9.4M4.2 4.3C2.7 5.3 1.6 6.8 1.2 8C2.1 10.8 4.8 12.8 8 12.8C9.3 12.8 10.6 12.4 11.7 11.7M6.3 3.4C6.8 3.3 7.4 3.2 8 3.2C11.2 3.2 13.9 5.2 14.8 8C14.5 8.9 13.9 9.8 13.2 10.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>';
    }

    function svgDashedCascadeArrow() {
        return '<span class="cep-flow-cascade-pill" title="Close (window) immediately executes When Window Closes operations">' +
            '<svg width="34" height="12" viewBox="0 0 34 12" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
            '<line x1="0" y1="6" x2="27" y2="6" stroke="currentColor" stroke-width="2" stroke-dasharray="4 3"/>' +
            '<path d="M24 2.5L31 6L24 9.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
            '</svg>' +
            '<span>Triggers Window Closure</span>' +
            '</span>';
    }

    function isRuleCondIncomplete(c) {
        if (!c || typeof c !== 'object') return false;
        const type = parseInt(c.type, 10) || 0;
        const op = !Number.isNaN(parseInt(c.operator, 10)) ? parseInt(c.operator, 10) : 0;
        const tag = String(c.tag || '').trim();
        const val = String(c.value !== undefined ? c.value : (c.tag_value || '')).trim();
        const hid = parseInt(c.hostid, 10) || 0;
        const gid = parseInt(c.groupid, 10) || 0;
        if (type === 0) return gid <= 0 && val === '';
        if (type === 1) return hid <= 0 && val === '';
        if (type === 2) return val === '';
        if (type === 3) return tag === '' && val === '';
        if (type === 4) {
            if (tag === '') return true;
            return [OP_CONTAINS, OP_NOT_CONTAINS, OP_GTE, OP_LTE].indexOf(op) !== -1 && val === '';
        }
        if (type === 6) return val === '' || !isValidTimePeriodClient(val);
        return false;
    }

    function isOpCondIncomplete(c) {
        const nc = normalizeOpCondition(c);
        const tag = String(nc.tag || '').trim();
        const val = String(nc.value !== undefined ? nc.value : '').trim();
        if (nc.type === OPCOND_TAG_NAME) return tag === '';
        if (nc.type === OPCOND_TAG_VALUE) {
            if (tag === '') return true;
            return [OP_CONTAINS, OP_NOT_CONTAINS, OP_GTE, OP_LTE].indexOf(nc.operator) !== -1 && val === '';
        }
        return false;
    }

    function formatTargetCondLabel(c) {
        if (isRuleCondIncomplete(c)) {
            return '[Incomplete condition]';
        }
        const type = parseInt(c.type, 10) || 0;
        const op = parseInt(c.operator, 10) || 0;
        const opMap = { 0: '=', 1: '!=', 2: 'contains', 3: 'not contains', 4: 'in', 5: '>=', 6: '<=', 7: 'not in' };
        const sym = opMap[op] || '=';
        const hosts = CFG.hosts || {};
        const groups = CFG.hostgroups || {};
        const sevs = severitiesOrDefault(CFG.severities);

        if (type === 0) {
            const gname = (c.groupid && groups[c.groupid]) ? groups[c.groupid] : c.value;
            return 'Host group ' + sym + ' ' + gname;
        }
        if (type === 1) {
            const hname = (c.hostid && hosts[c.hostid]) ? hosts[c.hostid] : c.value;
            return 'Host ' + sym + ' ' + hname;
        }
        if (type === 2) {
            return 'Problem ' + sym + ' "' + c.value + '"';
        }
        if (type === 3) {
            return 'Tag name ' + sym + ' ' + (c.tag || c.value);
        }
        if (type === 4) {
            const valLabel = (c.value !== undefined && String(c.value) !== '') ? c.value : '""';
            return 'Tag ' + c.tag + ' ' + sym + ' ' + valLabel;
        }
        if (type === 5) {
            return 'Severity ' + sym + ' ' + (sevs[c.value] || c.value || 'Average');
        }
        if (type === 6) {
            return 'Time period ' + sym + ' ' + c.value;
        }
        return 'Condition';
    }

    function formatSingleOpCondText(c) {
        if (isOpCondIncomplete(c)) {
            return '[Incomplete condition]';
        }
        const nc = normalizeOpCondition(c);
        const stateLabels = CFG.op_condition_state_labels || {};
        const opCondLabels = CFG.op_condition_labels || {};
        const opMap = { 0: '=', 1: '!=', 2: 'contains', 3: 'not contains', 5: '>=', 6: '<=' };

        if (nc.type === OPCOND_TAG_NAME) {
            return 'Tag name ' + (opMap[nc.operator] || '=') + ' ' + nc.tag;
        }
        if (nc.type === OPCOND_TAG_VALUE) {
            const valLabel = nc.value !== '' ? nc.value : '""';
            return 'Tag ' + nc.tag + ' ' + (opMap[nc.operator] || '=') + ' ' + valLabel;
        }
        const stGroup = stateLabels[nc.type];
        if (stGroup && stGroup[nc.operator]) {
            const cat = opCondLabels[nc.type] || 'Event';
            return cat + ': ' + stGroup[nc.operator];
        }
        return (opCondLabels[nc.type] || 'State') + (nc.operator === OP_NO ? ': false' : ': true');
    }

    function formatCondListPills(condList, evalType, isOpCard, formula) {
        if (!Array.isArray(condList) || condList.length === 0) {
            return '';
        }
        const isFormula = parseInt(evalType, 10) === 3;
        const cleanFormula = String(formula || '').trim();
        let out = '';
        if (isFormula && cleanFormula !== '') {
            out += '<span class="cep-flow-meta-chip"><strong>Expr:</strong> ' + esc(cleanFormula) + '</span>';
        }
        condList.forEach(function (c, idx) {
            if (idx > 0) {
                const word = computeDividerWord(evalType, condList[idx - 1], c, isOpCard);
                out += '<span class="cep-flow-join-op">' + esc(word) + '</span>';
            }
            const incomplete = isOpCard ? isOpCondIncomplete(c) : isRuleCondIncomplete(c);
            const label = isOpCard ? formatSingleOpCondText(c) : formatTargetCondLabel(c);
            const fid = isFormula ? (String((c && c.formulaid) || indexToFormulaId(idx)).trim().toUpperCase() + ': ') : '';
            out += '<span class="cep-flow-cond-pill' + (incomplete ? ' is-incomplete' : '') + '">' + esc(fid + label) + '</span>';
        });
        return out;
    }

    function renderVisualizerActionBadge(op) {
        const act = parseInt(op.action, 10);
        const actLabels = CFG.action_labels || {};
        const sevs = severitiesOrDefault(CFG.severities);
        let label = actLabels[act] || ('Action #' + act);
        let cls = 'cep-flow-act-open';
        let iconHtml = '';

        if (act === 0) {
            cls = 'cep-flow-act-discard';
            label = 'Discard (Drop)';
        } else if (act === 1) {
            cls = 'cep-flow-act-close';
            label = 'Close Problem';
        } else if (act === 2) {
            cls = 'cep-flow-act-cascade';
            label = 'Close (window)';
        } else if (act === 3) {
            cls = 'cep-flow-act-suppress';
            iconHtml = svgEyeSlashIcon();
            const dur = String(op.value || '').trim();
            label = 'Suppress (' + (!dur || dur === '0' ? 'Indefinitely' : dur) + ')';
        } else if (act === 4) {
            cls = 'cep-flow-act-open';
            label = 'Unsuppress';
        } else if (act === 5) {
            cls = 'cep-flow-act-open';
            label = 'Set tag: ' + (op.tag || '?') + ' = ' + (op.value !== undefined && op.value !== '' ? op.value : '""');
        } else if (act === 6) {
            cls = 'cep-flow-act-open';
            label = 'Remove tag: ' + (op.tag || '?');
        } else if (act === 7) {
            cls = 'cep-flow-act-open';
            const sevLabel = sevs[op.severity] !== undefined ? sevs[op.severity] : op.severity;
            label = 'Set severity: ' + sevLabel;
        } else if (act === 8) {
            cls = 'cep-flow-act-open';
            label = 'Increase severity';
        } else if (act === 9) {
            cls = 'cep-flow-act-open';
            label = 'Decrease severity';
        } else if (act === 10) {
            cls = 'cep-flow-act-open';
            const nm = String(op.value || '').trim();
            const shortNm = nm.length > 34 ? (nm.slice(0, 31) + '...') : nm;
            label = 'Set name: "' + (shortNm || '...') + '"';
        } else if (act === 11) {
            cls = 'cep-flow-act-open';
            label = 'Clone first event';
        } else if (act === 12) {
            cls = 'cep-flow-act-open';
            label = 'Clone last event';
        } else if (act === 13) {
            cls = 'cep-flow-act-open';
            label = 'Add tag: ' + (op.tag || '?') + (op.value !== undefined && op.value !== '' ? ' = ' + op.value : '');
        } else if (act === 14) {
            cls = 'cep-flow-act-open';
            label = 'Set tag value: ' + (op.tag || '?') + ' = ' + (op.value !== undefined && op.value !== '' ? op.value : '""');
        } else if (act === 15) {
            cls = 'cep-flow-act-open';
            label = 'Increase tag value: ' + (op.tag || '?');
        } else if (act === 16) {
            cls = 'cep-flow-act-open';
            label = 'Decrease tag value: ' + (op.tag || '?');
        } else if (act === 17) {
            cls = 'cep-flow-act-open';
            label = 'Rename tag: ' + (op.tag || '?') + ' \u2192 ' + (op.new_tag || '?');
        }

        return '<span class="cep-flow-action-badge ' + cls + '">' + iconHtml + '<span>' + esc(label) + '</span></span>';
    }

    /**
     * Render a single operation line inside LIVE RULE FLOW obeying Section 4.2 & Section 5.4.
     */
    function renderVisualizerOpLine(op, stageNumLabel) {
        const act = parseInt(op.action, 10);
        const ew = parseInt(op.execute_when, 10) || 0;
        const st = getStageForHook(ew);
        const scope = normalizeScopeForHook(ew, op.scope !== undefined ? op.scope : op.applies_to);

        let filterConds = Array.isArray(op.conditions) ? op.conditions : [];
        let scopeConds = Array.isArray(op.scope_conditions) ? op.scope_conditions : [];
        let filterEval = parseInt(op.evaltype, 10) || 0;
        let scopeEval = parseInt(op.scope_evaltype, 10) || 0;
        let filterFormula = String(op.formula || '');
        let scopeFormula = String(op.scope_formula || '');

        if ((ew === EXEC_WINDOW_CLOSED || ew === EXEC_PATTERN_MATCHED) && scopeConds.length === 0 && filterConds.length > 0) {
            scopeConds = filterConds;
            scopeEval = filterEval;
            scopeFormula = filterFormula;
            filterConds = [];
            filterFormula = '';
        }

        let html = '<div class="cep-flow-op-line' + (act === 2 ? ' has-cascade' : '') + '">';
        html += '<span class="cep-stage-op-badge is-stage-' + st + '">' + esc(stageNumLabel) + '</span>';

        if (ew === EXEC_PATTERN_MATCHED) {
            html += '<span class="cep-flow-hook-chip is-pattern">Pattern Match</span>';
        } else if (ew === EXEC_EVENT_ADDED) {
            html += '<span class="cep-flow-hook-chip is-entry">On Entry</span>';
        }

        if (scope === SCOPE_CURRENT) {
            if (filterConds.length > 0) {
                html += '<span class="cep-flow-if-kw">WHEN</span>';
                html += '<div class="cep-flow-op-conds">' + formatCondListPills(filterConds, filterEval, true, filterFormula) + '</div>';
            }
            html += svgRightArrow();
            html += renderVisualizerActionBadge(op);
            if (ew !== EXEC_EVENT_OCCURRED) {
                html += '<span class="cep-flow-scope-pill">Current event</span>';
            }
        } else {
            // Multi-event operation (Other events = 1 or All window events = 2) per Section 5.4
            const targetNoun = (scope === SCOPE_OTHER) ? 'OTHER EVENTS' : 'WINDOW EVENTS';
            const unfilteredNoun = (scope === SCOPE_OTHER) ? 'ALL OTHER EVENTS (UNFILTERED)' : 'ALL WINDOW EVENTS (UNFILTERED)';

            if (filterConds.length > 0) {
                html += '<span class="cep-flow-if-kw">WHEN</span>';
                html += '<div class="cep-flow-op-conds">' + formatCondListPills(filterConds, filterEval, true, filterFormula) + '</div>';
                html += svgRightArrow();
            }

            html += '<span class="cep-flow-if-kw">APPLY</span>';
            html += renderVisualizerActionBadge(op);

            if (scopeConds.length > 0) {
                html += '<span class="cep-flow-if-kw">TO ' + esc(targetNoun) + ' MATCHING</span>';
                html += '<div class="cep-flow-op-conds">' + formatCondListPills(scopeConds, scopeEval, true, scopeFormula) + '</div>';
            } else {
                html += '<span class="cep-flow-if-kw">TO</span>';
                html += '<span class="cep-flow-unfiltered-pill">' + esc(unfilteredNoun) + '</span>';
            }
        }

        if (act === 2) {
            html += svgDashedCascadeArrow();
        }
        html += '</div>';
        return html;
    }

    function flashFlowHighlight(el, clearSel) {
        if (!el) return;
        document.querySelectorAll(clearSel || '.is-flow-highlight').forEach(function (prev) {
            prev.classList.remove('is-flow-highlight');
        });
        el.classList.add('is-flow-highlight');
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(function () {
            el.classList.remove('is-flow-highlight');
        }, 1800);
    }

    function resolveWizardFlowTarget(scenId, rule, meta) {
        if (!meta || meta.section === 'entry') {
            return { selector: '#wiz_conditions_card', label: 'Step 2 \u00b7 Conditions' };
        }
        const sid = parseInt(scenId, 10) || 1;
        const ops = (rule && Array.isArray(rule.operations)) ? rule.operations : [];
        const op = (meta.opIndex !== undefined && ops[meta.opIndex]) ? ops[meta.opIndex] : null;
        const act = op ? parseInt(op.action, 10) : -1;
        const ew = op ? parseInt(op.execute_when, 10) : -1;
        const wm = rule ? parseInt(rule.window_mode, 10) : 0;

        switch (sid) {
            case 1:
                return { selector: '[data-scenario-panel="1"] .cep-form-section', label: 'Step 3 \u00b7 Choose Action' };
            case 2:
                if (meta.section === 'window') {
                    return { selector: '#s2_duration', label: 'Steps 4\u20135 \u00b7 Flapping Scope & Window' };
                }
                if (meta.section === 'script') {
                    return { selector: 'input[name="s2_method"]', label: 'Step 3 \u00b7 Flapping Detection Method' };
                }
                if (act === 15 || act === 16 || (act === 5 && op && op.value === '0')) {
                    return { selector: '#wiz_s2_count_box', fallbackSelector: '#wiz_s2_extra_action_box', label: 'Step 7 \u00b7 Repetition Counter Tag' };
                }
                if (act === 5 && op && op.tag !== 'cep_accepted') {
                    return { selector: '#wiz_s2_reason_tag_box', fallbackSelector: '#wiz_s2_extra_action_box', label: 'Suppressed Reason Tag' };
                }
                return { selector: '#wiz_s2_extra_action_box', fallbackSelector: 'input[name="s2_method"]', label: 'Step 6 \u00b7 Action on Extra Repeats' };
            case 3:
                if (meta.section === 'window') {
                    return { selector: '#s3_group_type', label: 'Steps 4\u20135 \u00b7 Topology Group & Duration' };
                }
                if (meta.section === 'script') {
                    return { selector: 'input[name="s3_option"]', label: 'Step 3 \u00b7 Correlation Strategy' };
                }
                if (act === 2) {
                    return { selector: '#s3_parent_tag', label: 'Step 6 \u00b7 Identify Upstream (Parent) Tag' };
                }
                if (act === 5 || act === 6) {
                    return { selector: '#wiz_s3_option_b_tag_box', fallbackSelector: '#s3_child_tag', label: 'Step 9 \u00b7 Suppressed Reason Tag' };
                }
                if (ew === 3 && wm === 4) {
                    return { selector: '#wiz_s3_option_b_recovery_box', fallbackSelector: '#s3_child_tag', label: 'Step 8 \u00b7 On Upstream Parent Recovery' };
                }
                return { selector: '#s3_child_tag', label: 'Step 7 \u00b7 Identify Downstream (Child) Tag' };
            case 4:
                if (op && [5, 13, 14].indexOf(act) !== -1) {
                    return { selector: '#s4_audit_tag_name', label: 'Step 4 \u00b7 Add Audit Tag Before Closing' };
                }
                return { selector: '#s4_duration', label: 'Step 3 \u00b7 Auto-Close After Duration' };
            case 5:
                if (meta.section === 'window') {
                    return { selector: '#s5_duration', label: 'Steps 3\u20134 \u00b7 Isolate Task Runs & Duration' };
                }
                return { selector: '#s5_success_tag', label: 'Step 5 \u00b7 Identify Success Event By Tag' };
            case 6:
                if (meta.section === 'window' || meta.section === 'script') {
                    return { selector: '#s6_threshold_n', label: 'Step 4 \u00b7 Event Count Threshold & Window' };
                }
                if (act === 3) {
                    return { selector: '#s6_hide_raw', label: 'Step 5 \u00b7 Hide Individual Raw Events' };
                }
                return { selector: '#s6_new_alert_name', label: 'Steps 6\u20137 \u00b7 Correlated Alert Name & Severity' };
            case 7:
                if (meta.section === 'window' || meta.section === 'script') {
                    return { selector: '#s7_entity_tag', label: 'Steps 4\u20135 \u00b7 Member Tag & Threshold' };
                }
                if (act === 3) {
                    return { selector: '#s7_suppress_members', label: 'Step 6 \u00b7 Member Problem Visibility' };
                }
                return { selector: '#s7_alert_name', label: 'Steps 7\u20138 \u00b7 Quorum Alert Name & Severity' };
            case 8:
                if (meta.section === 'window' || meta.section === 'script') {
                    return { selector: '#s8_min_signals', label: 'Step 4 \u00b7 Minimum Overlapping Problems' };
                }
                if ([5, 13, 14].indexOf(act) !== -1) {
                    return { selector: '#s8_tag_name', label: 'Step 6 \u00b7 Escalation Tag' };
                }
                return { selector: '#s8_target_severity', label: 'Step 5 \u00b7 Escalate Open Signals To' };
            case 9:
                if (meta.section === 'window') {
                    return { selector: '#s9_duration', label: 'Step 3 \u00b7 Hold Duration' };
                }
                return { selector: '#s9_tracking_tag', label: 'Step 4 \u00b7 Tracking Tag Name' };
            default:
                return { selector: '[data-scenario-panel="' + sid + '"]', label: 'Template #' + sid + ' Settings' };
        }
    }

    function highlightWizardFlowNode(scenId, rule, meta) {
        const target = resolveWizardFlowTarget(scenId, rule, meta);
        let el = target.selector ? document.querySelector(target.selector) : null;
        if ((!el || el.offsetParent === null) && target.fallbackSelector) {
            el = document.querySelector(target.fallbackSelector);
        }
        if (!el) {
            el = document.querySelector('[data-scenario-panel="' + scenId + '"]');
        }
        if (!el) return;
        const cardEl = el.id === 'wiz_conditions_card' ? el : (el.closest('.cep-form-section') || el);
        flashFlowHighlight(cardEl);
    }

    function resolveProFlowLabel(rule, meta) {
        if (!meta || meta.section === 'entry') {
            return 'Rule Conditions';
        }
        if (meta.section === 'window') {
            return 'Stage 2 \u00b7 Time Window Settings';
        }
        if (meta.section === 'script') {
            return 'Stage 2 \u00b7 Pattern (JS) Script';
        }
        const ops = (rule && Array.isArray(rule.operations)) ? rule.operations : [];
        const wm = rule ? (parseInt(rule.window_mode, 10) || 0) : 0;
        const idx = meta.opIndex !== undefined ? meta.opIndex : 0;
        const op = ops[idx];
        if (op) {
            const ew = !Number.isNaN(parseInt(op.execute_when, 10)) ? parseInt(op.execute_when, 10) : EXEC_EVENT_OCCURRED;
            const stg = getStageForHook(ew);
            const stageNames = { 1: 'Before the Window', 2: 'Entering the Window', 3: 'Outside the Window' };
            const stageLabels = computeStageNumberMap(ops, wm);
            const num = String(stageLabels[idx] || (idx + 1)).replace(/\.$/, '');
            return 'Stage ' + stg + ' \u00b7 Op #' + num + ' (' + (stageNames[stg] || ('Stage ' + stg)) + ')';
        }
        return 'Operation #' + (idx + 1);
    }

    function highlightProFlowNode(meta) {
        if (!meta) return;
        if (meta.opIndex !== undefined) {
            const card = document.querySelector('#cep-pro-form .cep-pro-op-card[data-op-index="' + meta.opIndex + '"]');
            if (card) {
                flashFlowHighlight(card, '#cep-pro-form .cep-pro-op-card.is-flow-highlight');
                return;
            }
        }
        let targetEl = null;
        if (meta.section === 'entry') {
            const condList = document.getElementById('pro_conditions_list');
            targetEl = condList ? condList.closest('.cep-logic-card') : null;
        } else if (meta.section === 'window') {
            targetEl = document.getElementById('pro_window_params_row');
        } else if (meta.section === 'script') {
            targetEl = document.getElementById('pro_pattern_script_box');
        }
        if (targetEl) {
            flashFlowHighlight(targetEl);
        }
    }

    function resolveFlowMatchFromWizardElement(el, scenId, rule) {
        if (!el || typeof el.closest !== 'function') {
            return null;
        }
        if (el.closest('#wiz_conditions_card') || el.id === 'wiz_s1_continue_box' || el.id === 's1_continue') {
            return { section: 'entry' };
        }
        const formSec = el.closest('.cep-form-section');
        if (el.id === 'wiz_rule_name' || (formSec && formSec.querySelector('#wiz_rule_name'))) {
            return null;
        }

        const hasMatch = function (selectors) {
            for (let i = 0; i < selectors.length; i++) {
                const sel = selectors[i];
                if (typeof el.matches === 'function' && el.matches(sel)) return true;
                if (el.closest(sel)) return true;
                if (formSec && formSec.querySelector(sel)) return true;
            }
            return false;
        };

        const sid = parseInt(scenId, 10) || 1;
        const ops = (rule && Array.isArray(rule.operations)) ? rule.operations : [];
        const wm = rule ? (parseInt(rule.window_mode, 10) || 0) : 0;
        const allOpIndices = ops.map(function (_, i) { return i; });
        const findOpIndices = function (pred) {
            const res = [];
            ops.forEach(function (op, i) {
                if (pred(op, i)) res.push(i);
            });
            return res;
        };

        switch (sid) {
            case 1:
                if (hasMatch(['#wiz_s1_continue_box', '#s1_continue'])) {
                    return { section: 'entry' };
                }
                if (hasMatch(['input[name="s1_action_choice"]', '#wiz_s1_modify_box'])) {
                    return { opIndices: allOpIndices };
                }
                return null;
            case 2:
                if (hasMatch(['input[name="s2_method"]'])) {
                    return { section: wm === 4 ? 'script' : 'window' };
                }
                if (hasMatch(['#s2_group_host', '#s2_group_hostgroup', '#s2_group_tags', '#s2_capacity', '#s2_oscillation_cycles', '#s2_duration'])) {
                    return { section: 'window' };
                }
                if (hasMatch(['#wiz_s2_count_box', 'input[name="s2_count_mode"]', '#s2_count_tag'])) {
                    return { opIndices: findOpIndices(function (op) {
                        const a = parseInt(op.action, 10);
                        return a === 15 || a === 16 || (a === 5 && op.value === '0');
                    }) };
                }
                if (hasMatch(['#wiz_s2_reason_tag_box', '#s2_reason_tag_enabled', '#s2_reason_tag_name', '#s2_reason_tag_value'])) {
                    return { opIndices: findOpIndices(function (op) {
                        return parseInt(op.action, 10) === 5 && op.tag !== 'cep_accepted' && op.value !== '0';
                    }) };
                }
                if (hasMatch(['#wiz_s2_extra_action_box', '#wiz_s2_suppress_dur_row'])) {
                    return { opIndices: allOpIndices };
                }
                return null;
            case 3:
                if (hasMatch(['input[name="s3_option"]'])) {
                    return { section: wm === 4 ? 'script' : 'window' };
                }
                if (hasMatch(['#s3_group_type', '#s3_group_tag', '#s3_duration', '#wiz_s3_option_a_count_box', '#s3_a_count_enabled', '#s3_a_count_tag'])) {
                    return { section: 'window' };
                }
                if (hasMatch(['#s3_parent_tag', '#s3_parent_val'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) === 2; }) };
                }
                if (hasMatch(['#wiz_s3_option_b_tag_box', '#s3_b_tag_enabled', '#s3_b_tag_name', '#s3_b_tag_value'])) {
                    return { opIndices: findOpIndices(function (op) { return [5, 6].indexOf(parseInt(op.action, 10)) !== -1; }) };
                }
                if (hasMatch(['#wiz_s3_option_b_recovery_box'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.execute_when, 10) === 3 && parseInt(op.action, 10) !== 6; }) };
                }
                if (hasMatch(['#s3_child_tag', '#s3_child_val'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) !== 2; }) };
                }
                return null;
            case 4:
                if (hasMatch(['#s4_audit_tag_enabled', '#s4_audit_tag_name', '#s4_audit_tag_value'])) {
                    return { opIndices: findOpIndices(function (op) { return [5, 13, 14].indexOf(parseInt(op.action, 10)) !== -1; }) };
                }
                if (hasMatch(['#s4_duration'])) {
                    return {
                        section: 'window',
                        opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) === 1; })
                    };
                }
                return null;
            case 5:
                if (hasMatch(['#s5_success_tag', '#s5_success_val'])) {
                    return { opIndices: allOpIndices };
                }
                if (hasMatch(['#s5_group_host', '#s5_group_tags', '#s5_duration'])) {
                    return { section: 'window' };
                }
                return null;
            case 6:
                if (hasMatch(['#s6_hide_raw'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) === 3; }) };
                }
                if (hasMatch(['#s6_count_enabled', '#s6_count_tag'])) {
                    return { opIndices: findOpIndices(function (op) {
                        const a = parseInt(op.action, 10);
                        return a === 15 || (a === 5 && parseInt(op.execute_when, 10) === 0);
                    }) };
                }
                if (hasMatch(['#s6_new_alert_name', '#s6_new_alert_severity'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) !== 3; }) };
                }
                if (hasMatch(['#s6_group_host', '#s6_group_hostgroup', '#s6_group_tags', '#s6_threshold_n', '#s6_duration'])) {
                    return { section: 'window' };
                }
                return null;
            case 7:
                if (hasMatch(['#s7_suppress_members'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) === 3; }) };
                }
                if (hasMatch(['#s7_alert_name', '#s7_alert_severity'])) {
                    return { opIndices: findOpIndices(function (op) { return parseInt(op.action, 10) !== 3; }) };
                }
                if (hasMatch(['#s7_group_host', '#s7_group_hostgroup', '#s7_group_tags', '#s7_entity_tag', '#s7_min_distinct', '#s7_duration'])) {
                    return { section: 'window' };
                }
                return null;
            case 8:
                if (hasMatch(['#s8_tag_enabled', '#s8_tag_name', '#s8_tag_value'])) {
                    return { opIndices: findOpIndices(function (op) { return [5, 13, 14].indexOf(parseInt(op.action, 10)) !== -1; }) };
                }
                if (hasMatch(['#s8_target_severity'])) {
                    return { opIndices: findOpIndices(function (op) { return [7, 8, 9].indexOf(parseInt(op.action, 10)) !== -1; }) };
                }
                if (hasMatch(['#s8_group_host', '#s8_group_hostgroup', '#s8_group_tags', '#s8_min_signals', '#s8_duration'])) {
                    return { section: 'window' };
                }
                return null;
            case 9:
                if (hasMatch(['#s9_tracking_tag'])) {
                    return { opIndices: findOpIndices(function (op) { return [5, 13, 14].indexOf(parseInt(op.action, 10)) !== -1; }) };
                }
                if (hasMatch(['#s9_duration'])) {
                    return { section: 'window' };
                }
                return null;
            default:
                return null;
        }
    }

    function resolveFlowMatchFromProElement(el) {
        if (!el || typeof el.closest !== 'function') {
            return null;
        }
        const opCard = el.closest('.cep-pro-op-card[data-op-index]');
        if (opCard) {
            const idx = parseInt(opCard.getAttribute('data-op-index'), 10);
            return !Number.isNaN(idx) ? { opIndices: [idx] } : null;
        }
        if (el.closest('#pro_pattern_script_box') || el.id === 'pro_js_preset_select' || el.closest('#pro_js_preset_bar')) {
            return { section: 'script' };
        }
        if (el.closest('#pro_window_params_row') || el.closest('.js-pro-wm-btn') || (el.name && el.name === 'pro_capacity_mode')) {
            return { section: 'window' };
        }
        const condCard = el.closest('.cep-logic-card');
        if ((condCard && condCard.querySelector('#pro_conditions_list')) ||
            el.id === 'pro_evaltype' || el.id === 'pro_formula' || (el.name && el.name === 'pro_stop')) {
            return { section: 'entry' };
        }
        return null;
    }

    function renderRuleFlowVisualizer(container, rule, options) {
        if (!container || !rule) return;
        if (window.QuadCepFlowchart && typeof window.QuadCepFlowchart.render === 'function') {
            window.QuadCepFlowchart.render(container, rule, options || {});
        }
    }

    /* ======================================================================
       UNIFIED DELEGATED LISTENERS & INITIALIZATION (Section 5.1)
       ====================================================================== */

    function initEventListeners() {
        const root = document.getElementById('quad-cep-root');
        if (!root) return;

        initTagAutocomplete(root);

        const btnOpenWizard = document.getElementById('cep-btn-open-wizard');
        if (btnOpenWizard) {
            btnOpenWizard.addEventListener('click', function () {
                openWizardModal(null);
            });
        }

        const btnOpenPro = document.getElementById('cep-btn-open-pro');
        if (btnOpenPro) {
            btnOpenPro.addEventListener('click', function () {
                openProModal(null);
            });
        }

        // Two-Tier Step 1 Collapsible 5 Advanced Templates button
        const advToggleBtn = document.getElementById('cep-btn-toggle-advanced-scenarios');
        const advSection = document.getElementById('cep-wizard-advanced-section');
        if (advToggleBtn && advSection) {
            advToggleBtn.addEventListener('click', function () {
                const expanded = advSection.style.display !== 'none';
                advSection.style.display = expanded ? 'none' : 'block';
                advToggleBtn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
                advToggleBtn.textContent = expanded
                    ? '+ Show 5 Advanced Templates'
                    : '- Hide 5 Advanced Templates';
            });
        }

        // Pro Editor Live Flow Diagram Split-Pane Toggle
        const proFlowToggleBtn = document.getElementById('cep-btn-toggle-pro-flow');
        const proWorkspace = document.getElementById('cep-pro-workspace');
        const proVisualizerPane = document.getElementById('cep-pro-visualizer-pane');
        if (proFlowToggleBtn && proWorkspace && proVisualizerPane) {
            proFlowToggleBtn.addEventListener('click', function () {
                const isHidden = proWorkspace.classList.toggle('is-flow-collapsed');
                proVisualizerPane.style.display = isHidden ? 'none' : '';
                proFlowToggleBtn.classList.toggle('is-active', !isHidden);
                proFlowToggleBtn.setAttribute('aria-expanded', isHidden ? 'false' : 'true');
                proFlowToggleBtn.textContent = isHidden ? 'Show Live Flow Diagram' : 'Hide Live Flow Diagram';
            });
        }

        // Wizard Scenario Selection (Step 1 -> Step 2)
        root.querySelectorAll('.js-cep-select-scenario').forEach(function (card) {
            card.addEventListener('click', function () {
                selectWizardScenario(parseInt(card.getAttribute('data-scenario-id'), 10), null);
            });
            card.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    selectWizardScenario(parseInt(card.getAttribute('data-scenario-id'), 10), null);
                }
            });
        });

        const backTopBtn = document.getElementById('cep-btn-wizard-back-top');
        if (backTopBtn) {
            backTopBtn.addEventListener('click', function () {
                showWizardStep(1);
            });
        }

        const wizAddCondBtn = document.getElementById('wiz_add_condition_btn');
        if (wizAddCondBtn) {
            wizAddCondBtn.addEventListener('click', function () {
                wizardConditions.push({ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 });
                renderRuleLogicCard('wiz_conditions_list', 'wiz_evaltype', wizardConditions, updateWizardPreview);
                updateWizardPreview();
            });
        }

        const wizEvalSelect = document.getElementById('wiz_evaltype');
        if (wizEvalSelect) {
            wizEvalSelect.addEventListener('change', function () {
                renderRuleLogicCard('wiz_conditions_list', 'wiz_evaltype', wizardConditions, updateWizardPreview);
                updateWizardPreview();
            });
        }

        // Unified delegated Wizard form listener (Section 5.1)
        const wizForm = document.getElementById('cep-wizard-form');
        if (wizForm) {
            wizForm.addEventListener('input', updateWizardPreview);
            wizForm.addEventListener('change', updateWizardPreview);
            const handleWizFocusOrClick = function (e) {
                const scenInput = document.getElementById('wiz_scenario_id');
                const sid = scenInput ? (parseInt(scenInput.value, 10) || 1) : 1;
                const match = resolveFlowMatchFromWizardElement(e.target, sid, lastWizardMappedRule);
                if (window.QuadCepFlowchart && typeof window.QuadCepFlowchart.highlight === 'function') {
                    window.QuadCepFlowchart.highlight(document.getElementById('cep-wizard-flow-visualizer'), match);
                }
            };
            wizForm.addEventListener('focusin', handleWizFocusOrClick);
            wizForm.addEventListener('click', handleWizFocusOrClick);
        }

        const wizSaveBtn = document.getElementById('cep-btn-wizard-save');
        if (wizSaveBtn) {
            wizSaveBtn.addEventListener('click', function () {
                if (CFG.can_manage === false) {
                    showToast('Super Admin permissions are required to save rules.', true);
                    return;
                }
                saveWizardRule();
            });
        }

        // One-way "Convert to Pro Rule" button (Section 1.4)
        const convertProBtn = document.getElementById('cep-btn-convert-to-pro');
        if (convertProBtn) {
            convertProBtn.addEventListener('click', function (e) {
                e.preventDefault();
                if (currentEditingRule && currentEditingRule.cep_ruleid) {
                    if (!window.confirm('Convert this rule to a Pro Rule? Once saved in Pro Editor, it will reopen in Pro mode.')) {
                        return;
                    }
                }
                const payload = collectWizardPayload();
                const converted = mapWizardPayloadClientSide(payload);
                converted.cep_ruleid = payload.cep_ruleid;
                converted.sortorder = (currentEditingRule && currentEditingRule.sortorder !== undefined)
                    ? currentEditingRule.sortorder
                    : payload.sortorder;
                converted.status = (currentEditingRule && currentEditingRule.status !== undefined)
                    ? currentEditingRule.status
                    : payload.status;
                if (currentEditingRule && currentEditingRule.counts) {
                    converted.counts = currentEditingRule.counts;
                }
                converted.scenario_type = 'pro';
                converted.wizard_meta = '';
                document.getElementById('cep-wizard-modal-overlay').style.display = 'none';
                openProModal(converted);
            });
        }

        // Pro Editor Window Mode tabs
        root.querySelectorAll('.js-pro-wm-btn').forEach(function (btn) {
            btn.addEventListener('click', function () {
                setProWindowMode(parseInt(btn.getAttribute('data-wm'), 10));
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        root.querySelectorAll('input[name="pro_capacity_mode"]').forEach(function (radioEl) {
            radioEl.addEventListener('change', function () {
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        const proGroupTagChk = document.getElementById('pro_group_tag_chk');
        if (proGroupTagChk) {
            proGroupTagChk.addEventListener('change', function () {
                syncProWindowControls();
                evaluateProGuardrails();
            });
        }

        const proEvCountMode = document.getElementById('pro_event_count_mode');
        if (proEvCountMode) {
            proEvCountMode.addEventListener('change', function () {
                const tagInput = document.getElementById('pro_event_count_tag');
                if (proEvCountMode.value === 'yes' && tagInput && !tagInput.value.trim()) {
                    tagInput.value = 'symptoms';
                }
                syncProWindowControls();
                evaluateProGuardrails();
            });
        }

        const proAddCondBtn = document.getElementById('pro_add_condition_btn');
        if (proAddCondBtn) {
            proAddCondBtn.addEventListener('click', function () {
                proConditions.push({ type: 4, operator: 0, tag: '', value: '', groupid: 0, hostid: 0 });
                renderRuleLogicCard('pro_conditions_list', 'pro_evaltype', proConditions, evaluateProGuardrails);
                evaluateProGuardrails();
            });
        }

        const proEvalSelect = document.getElementById('pro_evaltype');
        if (proEvalSelect) {
            proEvalSelect.addEventListener('change', function () {
                renderRuleLogicCard('pro_conditions_list', 'pro_evaltype', proConditions, evaluateProGuardrails);
                evaluateProGuardrails();
            });
        }

        // Pro [Load JS Preset v] selector & Apply button (Section 3.2 & 4.1)
        const proPresetSelect = document.getElementById('pro_js_preset_select');
        if (proPresetSelect) {
            proPresetSelect.addEventListener('change', function () {
                renderProJsPresetBar(proPresetSelect.value);
            });
        }
        const proApplyPresetBtn = document.getElementById('pro_apply_js_preset_btn');
        if (proApplyPresetBtn) {
            proApplyPresetBtn.addEventListener('click', applyProJsPreset);
        }

        // Pro Editor Add Stage 1 / 2 / 3 Operation buttons
        root.querySelectorAll('.js-pro-add-op').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const stage = parseInt(btn.getAttribute('data-stage'), 10) || 1;
                const wm = parseInt((document.getElementById('pro_window_mode') || {}).value, 10) || 0;
                const isLim = isProCapacityLimited();
                let defaultEw = EXEC_EVENT_OCCURRED;
                if (stage === 2) {
                    defaultEw = (wm === 4) ? EXEC_PATTERN_MATCHED : EXEC_EVENT_ADDED;
                } else if (stage === 3) {
                    defaultEw = (wm === 3 && !isLim) ? EXEC_WINDOW_CLOSED : EXEC_EVENT_EVICTED;
                }
                const defaultAct = (stage === 1) ? 5 : ((stage === 2) ? 3 : 1);
                const defaultScope = normalizeScopeForHook(defaultEw, SCOPE_CURRENT);

                proOperations.push({
                    execute_when: defaultEw,
                    action: defaultAct,
                    scope: defaultScope,
                    applies_to: defaultScope,
                    evaltype: 0,
                    formula: '',
                    scope_evaltype: 0,
                    scope_formula: '',
                    tag: stage === 1 ? 'environment' : '',
                    new_tag: '',
                    value: stage === 1 ? 'production' : '0',
                    severity: 4,
                    conditions: [],
                    scope_conditions: []
                });
                renderProTimelineOperations();
                evaluateProGuardrails();
            });
        });

        // Unified delegated Pro Editor form listener (Section 5.1)
        const proForm = document.getElementById('cep-pro-form');
        if (proForm) {
            proForm.addEventListener('input', evaluateProGuardrails);
            proForm.addEventListener('change', evaluateProGuardrails);
            const handleProFocusOrClick = function (e) {
                const match = resolveFlowMatchFromProElement(e.target);
                if (window.QuadCepFlowchart && typeof window.QuadCepFlowchart.highlight === 'function') {
                    window.QuadCepFlowchart.highlight(document.getElementById('cep-pro-flow-visualizer'), match);
                }
            };
            proForm.addEventListener('focusin', handleProFocusOrClick);
            proForm.addEventListener('click', handleProFocusOrClick);
        }

        const proSaveBtn = document.getElementById('cep-btn-pro-save');
        if (proSaveBtn) {
            proSaveBtn.addEventListener('click', function () {
                if (CFG.can_manage === false) {
                    showToast('Super Admin permissions are required to save rules.', true);
                    return;
                }
                saveProRule();
            });
        }

        const resetWinBtn = document.getElementById('cep-btn-reset-windows');
        if (resetWinBtn) {
            resetWinBtn.addEventListener('click', async function () {
                if (CFG.can_manage === false) {
                    showToast('Super Admin permissions are required to reset windows.', true);
                    return;
                }
                const rid = parseInt(resetWinBtn.getAttribute('data-ruleid'), 10) || 0;
                if (rid <= 0 || resetWinBtn.disabled) return;

                const rawRuleName = (lastInspectorData && lastInspectorData.rule_name)
                    ? lastInspectorData.rule_name
                    : ('Rule #' + rid);
                const cleanRuleName = String(rawRuleName).replace(/\s*\u00b7\s*NONE$/i, '').trim() || ('Rule #' + rid);
                const activeWindows = (lastInspectorData && Array.isArray(lastInspectorData.windows))
                    ? lastInspectorData.windows
                    : [];
                const windowCount = activeWindows.length;
                const eventCount = activeWindows.reduce(function (sum, w) {
                    const mc = parseInt(w && w.member_count, 10);
                    if (!Number.isNaN(mc) && mc >= 0) return sum + mc;
                    return sum + (Array.isArray(w && w.members) ? w.members.length : 0);
                }, 0);

                const confirmed = await confirmResetWindows({
                    ruleId: rid,
                    ruleName: cleanRuleName,
                    windowCount: windowCount,
                    eventCount: eventCount
                });
                if (!confirmed) return;

                resetWinBtn.disabled = true;
                try {
                    const res = await apiRequest('cep.rule.manage', {
                        subaction: 'reset_windows',
                        cep_ruleid: rid
                    });
                    if (res && res.ok) {
                        showToast(res.message || 'Time windows cleared.');
                        await openInspectorModal(rid, 'windows');
                        refreshDashboard(true);
                    } else {
                        showToast((res && res.error) ? res.error : 'Failed to reset time windows.', true);
                    }
                } finally {
                    resetWinBtn.disabled = false;
                }
            });
        }

        // Top view switcher & breadcrumb
        const backBtn = document.getElementById('cep-btn-back-dashboard');
        if (backBtn) {
            backBtn.addEventListener('click', function () {
                topView = 'rules';
                inspectorState.ruleId = 0;
                syncTopChrome();
            });
        }

        const kpiWinCard = document.getElementById('cep-kpi-active-windows-card');
        if (kpiWinCard) {
            kpiWinCard.addEventListener('click', function () {
                topView = 'windows';
                syncTopChrome();
            });
            kpiWinCard.addEventListener('keydown', function (e) {
                if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    topView = 'windows';
                    syncTopChrome();
                }
            });
        }

        async function openInspectorRuleEditor(btnEl) {
            if (CFG.can_manage === false) return;
            const rid = parseInt(btnEl.getAttribute('data-ruleid'), 10) || inspectorState.ruleId;
            if (rid <= 0) return;
            const res = await apiRequest('cep.rule.manage', { subaction: 'get_rule', cep_ruleid: rid }, 'GET');
            if (res && res.ok && res.rule) {
                if (res.rule.scenario_type && res.rule.scenario_type.indexOf('scenario_') === 0) {
                    openWizardModal(res.rule);
                } else {
                    openProModal(res.rule);
                }
            }
        }

        const inspTitleEditBtn = document.getElementById('cep-inspector-title-edit');
        if (inspTitleEditBtn) {
            inspTitleEditBtn.addEventListener('click', function () {
                openInspectorRuleEditor(inspTitleEditBtn);
            });
        }

        const inspEditBtn = document.getElementById('cep-btn-edit-inspector-rule');
        if (inspEditBtn) {
            inspEditBtn.addEventListener('click', function () {
                openInspectorRuleEditor(inspEditBtn);
            });
        }

        // Wizard & Pro modal footer Clone / Delete buttons
        async function cloneRuleById(rid, overlayId) {
            if (CFG.can_manage === false || rid <= 0) return;
            const res = await apiRequest('cep.rule.manage', { subaction: 'clone', cep_ruleid: rid });
            if (res && res.ok) {
                const ov = document.getElementById(overlayId);
                if (ov) ov.style.display = 'none';
                showToast(res.message || 'Rule cloned successfully.');
                refreshDashboard(false);
            } else {
                showToast((res && res.error) ? res.error : 'Failed to clone rule.', true);
            }
        }

        async function deleteRuleById(rid, rname, overlayId) {
            if (CFG.can_manage === false || rid <= 0) return;
            if (!window.confirm('Delete event processing rule "' + (rname || ('#' + rid)) + '"?')) return;
            const res = await apiRequest('cep.rule.manage', { subaction: 'delete', cep_ruleid: rid });
            if (res && res.ok) {
                const ov = document.getElementById(overlayId);
                if (ov) ov.style.display = 'none';
                if (topView === 'inspector' && inspectorState.ruleId === rid) {
                    topView = 'rules';
                    inspectorState.ruleId = 0;
                    syncTopChrome();
                }
                showToast(res.message || 'Rule deleted.');
                refreshDashboard(false);
            } else {
                showToast((res && res.error) ? res.error : 'Failed to delete rule.', true);
            }
        }

        const wizCloneBtn = document.getElementById('cep-btn-wizard-clone');
        if (wizCloneBtn) {
            wizCloneBtn.addEventListener('click', function () {
                const rid = parseInt((document.getElementById('wiz_cep_ruleid') || {}).value, 10) || 0;
                cloneRuleById(rid, 'cep-wizard-modal-overlay');
            });
        }
        const wizDelBtn = document.getElementById('cep-btn-wizard-delete');
        if (wizDelBtn) {
            wizDelBtn.addEventListener('click', function () {
                const rid = parseInt((document.getElementById('wiz_cep_ruleid') || {}).value, 10) || 0;
                const rname = (document.getElementById('wiz_rule_name') || {}).value || ('#' + rid);
                deleteRuleById(rid, rname, 'cep-wizard-modal-overlay');
            });
        }
        const proCloneBtn = document.getElementById('cep-btn-pro-clone');
        if (proCloneBtn) {
            proCloneBtn.addEventListener('click', function () {
                const rid = parseInt((document.getElementById('pro_cep_ruleid') || {}).value, 10) || 0;
                cloneRuleById(rid, 'cep-pro-modal-overlay');
            });
        }
        const proDelBtn = document.getElementById('cep-btn-pro-delete');
        if (proDelBtn) {
            proDelBtn.addEventListener('click', function () {
                const rid = parseInt((document.getElementById('pro_cep_ruleid') || {}).value, 10) || 0;
                const rname = (document.getElementById('pro_rule_name') || {}).value || ('#' + rid);
                deleteRuleById(rid, rname, 'cep-pro-modal-overlay');
            });
        }

        // Bulk selection checkboxes & History time range select (delegated change)
        root.addEventListener('change', function (e) {
            if (e.target.id === 'cep-select-all-rules') {
                const checked = Boolean(e.target.checked);
                root.querySelectorAll('#cep-pipeline-tbody .js-cep-row-select').forEach(function (chk) {
                    const rid = parseInt(chk.value, 10);
                    chk.checked = checked;
                    if (rid > 0) {
                        if (checked) selectedRuleIds.add(rid);
                        else selectedRuleIds.delete(rid);
                    }
                });
                syncBulkSelectionState();
                return;
            }
            if (e.target.classList && e.target.classList.contains('js-cep-row-select')) {
                const rid = parseInt(e.target.value, 10);
                if (rid > 0) {
                    if (e.target.checked) selectedRuleIds.add(rid);
                    else selectedRuleIds.delete(rid);
                }
                syncBulkSelectionState();
                return;
            }
            if (e.target.id === 'cep-inspector-window-select') {
                inspectorState.selectedWindowId = parseInt(e.target.value, 10) || 0;
                inspectorState.selectedEventId = 0;
                inspectorState.userPickedRange = false;
                renderInspectorSelectedWindow();
                return;
            }
            if (e.target.id === 'cep-history-range-select') {
                const nextRange = e.target.value || '24h';
                openInspectorModal(inspectorState.ruleId, 'history', false, {
                    range: nextRange,
                    historyFilter: inspectorState.historyFilter
                });
            }
        });

        root.addEventListener('click', async function (e) {
            if (e.target.closest('.js-cep-close-wizard')) {
                document.getElementById('cep-wizard-modal-overlay').style.display = 'none';
                return;
            }
            if (e.target.closest('.js-cep-close-pro')) {
                document.getElementById('cep-pro-modal-overlay').style.display = 'none';
                return;
            }

            const topViewBtn = e.target.closest('.js-cep-top-view');
            if (topViewBtn) {
                topView = topViewBtn.getAttribute('data-top-view') || 'rules';
                syncTopChrome();
                return;
            }

            const openWinTlBtn = e.target.closest('.js-cep-open-window-timeline');
            if (openWinTlBtn) {
                e.preventDefault();
                const rid = parseInt(openWinTlBtn.getAttribute('data-ruleid'), 10) || 0;
                const wid = parseInt(openWinTlBtn.getAttribute('data-windowid'), 10) || 0;
                inspectorState.submode = 'timeline';
                openInspectorModal(rid, 'windows', false, { selectedWindowId: wid });
                return;
            }

            const resetWinRowBtn = e.target.closest('.js-cep-reset-rule-windows');
            if (resetWinRowBtn) {
                e.preventDefault();
                if (CFG.can_manage === false) return;
                const rid = parseInt(resetWinRowBtn.getAttribute('data-ruleid'), 10) || 0;
                if (rid <= 0 || resetWinRowBtn.disabled) return;
                const rname = resetWinRowBtn.getAttribute('data-rulename') || ('Rule #' + rid);
                const confirmed = await confirmResetWindows({
                    ruleId: rid,
                    ruleName: rname
                });
                if (!confirmed) return;
                resetWinRowBtn.disabled = true;
                try {
                    const res = await apiRequest('cep.rule.manage', { subaction: 'reset_windows', cep_ruleid: rid });
                    if (res && res.ok) {
                        showToast(res.message || 'Active time windows cleared.');
                        refreshDashboard(false);
                    } else {
                        showToast((res && res.error) ? res.error : 'Failed to reset time windows.', true);
                    }
                } finally {
                    resetWinRowBtn.disabled = false;
                }
                return;
            }

            const bulkBtn = e.target.closest('.js-cep-bulk-action');
            if (bulkBtn) {
                e.preventDefault();
                if (CFG.can_manage === false) {
                    showToast('Super Admin permissions are required.', true);
                    return;
                }
                const subaction = bulkBtn.getAttribute('data-bulk-action');
                const ids = Array.from(selectedRuleIds);
                if (!subaction || ids.length === 0) return;
                if (subaction === 'bulk_delete' && !window.confirm('Delete ' + ids.length + ' selected rule(s)?')) {
                    return;
                }
                if (subaction === 'bulk_reset_windows') {
                    const confirmed = await confirmResetWindows({ bulkCount: ids.length });
                    if (!confirmed) return;
                }
                const res = await apiRequest('cep.rule.manage', {
                    subaction: subaction,
                    cep_ruleids: JSON.stringify(ids)
                });
                if (res && res.ok) {
                    if (subaction === 'bulk_delete') {
                        selectedRuleIds.clear();
                    }
                    showToast(res.message || 'Bulk action completed.');
                    refreshDashboard(false);
                } else {
                    showToast((res && res.error) ? res.error : 'Bulk action failed.', true);
                }
                return;
            }

            const inspTrigger = e.target.closest('.js-cep-open-inspector');
            if (inspTrigger) {
                e.preventDefault();
                openInspectorModal(
                    parseInt(inspTrigger.getAttribute('data-ruleid'), 10),
                    inspTrigger.getAttribute('data-tab') || 'windows',
                    false,
                    { historyFilter: inspTrigger.getAttribute('data-history-filter') || 'all' }
                );
                return;
            }

            const inspTab = e.target.closest('.js-cep-inspector-tab');
            if (inspTab) {
                e.preventDefault();
                const tabName = inspTab.getAttribute('data-tab') || 'windows';
                inspectorState.tab = tabName;
                const bodyEl = document.getElementById('cep-inspector-view-body');
                if (bodyEl) {
                    bodyEl.querySelectorAll('.k8s-tab-item, .quad-tab-item').forEach(function (li) {
                        li.classList.toggle('active', li.getAttribute('data-inspector-tab') === tabName);
                    });
                    bodyEl.querySelectorAll('.cep-inspector-pane').forEach(function (pane) {
                        pane.classList.toggle('is-active', pane.getAttribute('data-pane') === tabName);
                    });
                }
                return;
            }

            const submodeBtn = e.target.closest('.js-cep-win-submode');
            if (submodeBtn) {
                e.preventDefault();
                inspectorState.submode = submodeBtn.getAttribute('data-submode') || 'timeline';
                renderInspectorSelectedWindow();
                return;
            }

            const winOrderBtn = e.target.closest('.js-cep-win-order');
            if (winOrderBtn) {
                e.preventDefault();
                inspectorState.orderMode = winOrderBtn.getAttribute('data-win-order') === 'arrival' ? 'arrival' : 'grouped';
                renderInspectorSelectedWindow();
                return;
            }

            const grpToggleBtn = e.target.closest('.js-cep-toggle-win-group');
            if (grpToggleBtn) {
                e.preventDefault();
                const pid = parseInt(grpToggleBtn.getAttribute('data-target-parent') || '0', 10);
                if (pid > 0) {
                    if (!inspectorState.collapsedParents) {
                        inspectorState.collapsedParents = {};
                    }
                    inspectorState.collapsedParents[pid] = !inspectorState.collapsedParents[pid];
                    renderInspectorSelectedWindow();
                }
                return;
            }

            const histFilterBtn = e.target.closest('.js-cep-history-filter');
            if (histFilterBtn) {
                e.preventDefault();
                applyHistoryClientFilter(histFilterBtn.getAttribute('data-history-filter') || 'all');
                return;
            }

            const histModeBtn = e.target.closest('.js-cep-history-viewmode');
            if (histModeBtn) {
                e.preventDefault();
                inspectorState.historyViewMode = histModeBtn.getAttribute('data-hist-view') === 'raw' ? 'raw' : 'grouped';
                applyHistoryClientFilter(inspectorState.historyFilter);
                return;
            }

            const histGrpBtn = e.target.closest('.js-cep-toggle-hist-group');
            if (histGrpBtn) {
                e.preventDefault();
                const gKey = histGrpBtn.getAttribute('data-hist-target') || '';
                if (gKey) {
                    if (!inspectorState.collapsedHistGroups) {
                        inspectorState.collapsedHistGroups = {};
                    }
                    inspectorState.collapsedHistGroups[gKey] = !inspectorState.collapsedHistGroups[gKey];
                    applyHistoryClientFilter(inspectorState.historyFilter);
                }
                return;
            }

            const editBtn = e.target.closest('.js-cep-edit-rule');
            if (editBtn) {
                e.preventDefault();
                if (CFG.can_manage === false) {
                    showToast('Super Admin permissions are required to edit rules.', true);
                    return;
                }
                const rid = parseInt(editBtn.getAttribute('data-ruleid'), 10);
                const mode = editBtn.getAttribute('data-mode') || 'pro';
                const res = await apiRequest('cep.rule.manage', {
                    subaction: 'get_rule',
                    cep_ruleid: rid
                }, 'GET');
                if (res && res.ok && res.rule) {
                    if (mode === 'wizard' || (res.rule.scenario_type && res.rule.scenario_type.indexOf('scenario_') === 0)) {
                        openWizardModal(res.rule);
                    } else {
                        openProModal(res.rule);
                    }
                } else {
                    showToast((res && res.error) ? res.error : 'Unable to load rule.', true);
                }
                return;
            }

            const toggleBtn = e.target.closest('.js-cep-toggle-rule');
            if (toggleBtn) {
                e.preventDefault();
                if (CFG.can_manage === false) {
                    showToast('Super Admin permissions are required to update rules.', true);
                    return;
                }
                const rid = parseInt(toggleBtn.getAttribute('data-ruleid'), 10);
                const nextStatus = parseInt(toggleBtn.getAttribute('data-next-status'), 10);
                const res = await apiRequest('cep.rule.manage', {
                    subaction: 'toggle',
                    cep_ruleid: rid,
                    status: nextStatus
                });
                if (res && res.ok) {
                    showToast(res.message || 'Rule status updated.');
                    refreshDashboard(true);
                } else {
                    showToast((res && res.error) ? res.error : 'Failed to toggle rule.', true);
                }
                return;
            }
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', function () {
            initAutoRefresh();
            initPipelineDragAndDrop();
            initEventListeners();
            syncTopChrome();
            syncBulkSelectionState();
        });
    } else {
        initAutoRefresh();
        initPipelineDragAndDrop();
        initEventListeners();
        syncTopChrome();
        syncBulkSelectionState();
    }
})();
