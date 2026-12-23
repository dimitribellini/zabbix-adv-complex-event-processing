/**
 * Visual Window Timeline Renderer for QUAD - Event Processing (CEP).
 * Renders collision-free per-event lifecycle lanes inside the Rule Inspector Active Windows tab.
 */
(function () {
    'use strict';

    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

    function pad2(n) {
        return n < 10 ? ('0' + n) : String(n);
    }

    function fmtTs(ts) {
        if (!ts || !Number.isFinite(ts) || ts <= 0) {
            return '\u2014';
        }
        const d = new Date(ts * 1000);
        return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) +
            ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
    }

    function fmtTick(ts, spanSec, forceDate) {
        const d = new Date(ts * 1000);
        const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
        if (spanSec <= 300) {
            return hm + ':' + pad2(d.getSeconds());
        }
        const dateStr = MONTHS[d.getMonth()] + ' ' + pad2(d.getDate());
        if (spanSec > 5 * 86400) {
            return dateStr;
        }
        if (spanSec > 86400 || forceDate) {
            return dateStr + ' ' + hm;
        }
        return hm;
    }

    function fmtRemaining(targetTs, nowTs, isMacro, durLabel) {
        if (isMacro) {
            return 'Dynamic (' + (durLabel || '{$MACRO}') + ')';
        }
        if (!targetTs || targetTs <= 0) {
            return 'Indefinite';
        }
        const diff = Math.round(targetTs - nowTs);
        const abs = Math.abs(diff);
        const d = Math.floor(abs / 86400);
        const h = Math.floor((abs % 86400) / 3600);
        const m = Math.floor((abs % 3600) / 60);
        const s = abs % 60;
        const parts = [];
        if (d > 0) parts.push(d + 'd');
        if (h > 0) parts.push(h + 'h');
        if (m > 0 || h > 0 || d > 0) parts.push(m + 'm');
        if (d === 0) parts.push(s + 's');
        const txt = parts.slice(0, 3).join(' ');
        return diff < 0 ? ('Overdue ' + txt) : txt;
    }

    function isMacroValue(val) {
        const s = String(val === undefined || val === null ? '' : val).trim();
        return /^\{\$[A-Za-z0-9_.]+(?::(?:"(?:\\.|[^"])*"|[^}]+))?\}$/.test(s);
    }

    function computeRange(winObj, nowTs, zoomFactor, showUpdates, isMacro, isTumbling, rangeMode) {
        const periodStart = (winObj.period_start && winObj.period_start > 0)
            ? winObj.period_start
            : (winObj.created_at || 0);
        const focusEvents = (rangeMode === 'events');
        const times = [nowTs];

        if (!focusEvents && periodStart > 0) {
            times.push(periodStart);
        }
        if (!focusEvents && !isMacro && winObj.expires_at > 0) {
            times.push(winObj.expires_at);
        }
        (winObj.members || []).forEach(function (m) {
            if (m.clock > 0) times.push(m.clock);
            if (m.r_clock > 0) times.push(Math.max(m.clock || 0, m.r_clock));
            if (!focusEvents && !isTumbling && !isMacro && m.evict_at > 0) {
                times.push(m.evict_at);
            }
            if (showUpdates && Array.isArray(m.updates)) {
                m.updates.forEach(function (u) {
                    if (u.clock > 0) times.push(u.clock);
                });
            }
        });

        const valid = times.filter(function (t) {
            return typeof t === 'number' && Number.isFinite(t) && t > 0;
        });
        if (valid.length === 0) {
            return [nowTs - 300, nowTs + 300];
        }
        let minT = Math.min.apply(null, valid);
        let maxT = Math.max.apply(null, valid);
        const minSpan = focusEvents ? 20 : 60;
        const rawSpan = Math.max(minSpan, maxT - minT);
        const padFrac = focusEvents ? 0.08 : 0.025;
        const pad = Math.max(focusEvents ? 4 : 8, rawSpan * padFrac);
        minT -= pad;
        maxT += pad;
        const baseSpan = Math.max(minSpan, maxT - minT);
        const span = Math.max(15, baseSpan * zoomFactor);
        const center = (minT + maxT) / 2;
        return [center - span / 2, center + span / 2];
    }

    function getRoleBadgeInfo(member) {
        const kind = String(member.role_kind || '');
        const shortLbl = String(member.role_short || '');
        if (kind === 'cloned' || member.is_copied) {
            return { short: shortLbl || 'Cloned', cls: 'is-cloned' };
        }
        if (kind === 'cause') {
            return { short: shortLbl || '[C] Cause', cls: 'is-cause' };
        }
        if (kind === 'symptom') {
            return { short: shortLbl || '[S] Symptom', cls: 'is-symptom' };
        }
        if (kind === 'suppressed') {
            return { short: shortLbl || 'Suppressed', cls: 'is-suppressed' };
        }
        const role = String(member.role || '');
        if (member.cause_eventid > 0 || role.toLowerCase().indexOf('symptom') !== -1) {
            return { short: '[S] Symptom', cls: 'is-symptom' };
        }
        if (role.toLowerCase().indexOf('cause') !== -1) {
            return { short: '[C] Cause', cls: 'is-cause' };
        }
        return { short: shortLbl || 'Member', cls: 'is-member' };
    }

    function buildAxisMarkers(range, nowTs, expiryTs, periodStart, isTumbling, isMacro) {
        const span = Math.max(1, range[1] - range[0]);
        const pctOf = function (t) {
            return ((t - range[0]) / span) * 100;
        };
        const inRange = function (t) {
            return t >= range[0] - span * 0.01 && t <= range[1] + span * 0.01;
        };

        const raw = [];
        const hasPeriod = isTumbling && periodStart > 0 && inRange(periodStart);
        const hasNow = inRange(nowTs);
        const hasExpiry = !isMacro && expiryTs > 0 && inRange(expiryTs);

        if (hasPeriod && hasNow && Math.abs(pctOf(periodStart) - pctOf(nowTs)) < 13) {
            raw.push({
                key: 'period-now',
                pct: Math.max(0, Math.min(100, (pctOf(periodStart) + pctOf(nowTs)) / 2)),
                label: 'Start \u00b7 Now',
                cls: 'is-period-now',
                title: 'Period start: ' + fmtTs(periodStart) + ' | Snapshot (Now): ' + fmtTs(nowTs)
            });
        } else {
            if (hasPeriod) {
                raw.push({
                    key: 'period',
                    pct: Math.max(0, Math.min(100, pctOf(periodStart))),
                    label: 'Period start',
                    cls: 'is-period',
                    title: 'Period start: ' + fmtTs(periodStart)
                });
            }
            if (hasNow) {
                raw.push({
                    key: 'now',
                    pct: Math.max(0, Math.min(100, pctOf(nowTs))),
                    label: 'Now',
                    cls: 'is-now',
                    title: 'Snapshot (Now): ' + fmtTs(nowTs)
                });
            }
        }

        if (hasExpiry) {
            const expPct = Math.max(0, Math.min(100, pctOf(expiryTs)));
            const expLbl = isTumbling ? 'Period end' : 'Expiry (est.)';
            const last = raw[raw.length - 1];
            if (last && Math.abs(expPct - last.pct) < 13) {
                // Skip colliding end label if compressed to the same spot; vertical hairline still renders
            } else {
                raw.push({
                    key: 'expiry',
                    pct: expPct,
                    label: expLbl,
                    cls: 'is-expiry',
                    title: expLbl + ': ' + fmtTs(expiryTs)
                });
            }
        }

        // Clamp horizontal label positions so pills stay inside the track and never touch
        raw.forEach(function (mk) {
            mk.labelPct = Math.max(7, Math.min(93, mk.pct));
        });
        for (let i = 1; i < raw.length; i++) {
            if (raw[i].labelPct - raw[i - 1].labelPct < 14) {
                raw[i].labelPct = Math.min(93, raw[i - 1].labelPct + 14);
            }
        }
        return raw;
    }

    function render(container, winObj, windowContext, uiState, callbacks) {
        if (!container) {
            return;
        }
        if (!winObj) {
            container.innerHTML = '<div class="cep-tl-empty">No active time windows for this rule.</div>';
            return;
        }

        const ctx = windowContext || {};
        const state = uiState || {};
        const cb = callbacks || {};
        const rawMembers = Array.isArray(winObj.members) ? winObj.members.slice() : [];
        const orderMode = state.orderMode === 'arrival' ? 'arrival' : 'grouped';
        const isGroupedMode = Boolean(winObj.has_groups) && orderMode === 'grouped';
        const collapsedParents = (state.collapsedParents && typeof state.collapsedParents === 'object')
            ? state.collapsedParents
            : {};

        rawMembers.sort(function (a, b) {
            const ka = orderMode === 'arrival'
                ? (parseInt(a.arrival_rank || a.event_index, 10) || 0)
                : (parseInt(a.grouped_rank || a.event_index, 10) || 0);
            const kb = orderMode === 'arrival'
                ? (parseInt(b.arrival_rank || b.event_index, 10) || 0)
                : (parseInt(b.grouped_rank || b.event_index, 10) || 0);
            return ka - kb;
        });

        const members = rawMembers;
        const visibleMembers = isGroupedMode
            ? members.filter(function (m) {
                const pid = parseInt(m.group_parent_id || 0, 10);
                return !(pid > 0 && collapsedParents[pid]);
            })
            : members;
        const zoomFactor = (typeof state.zoomFactor === 'number' && state.zoomFactor > 0) ? state.zoomFactor : 1;
        const showUpdates = Boolean(state.showUpdates);
        const rangeMode = state.rangeMode === 'events' ? 'events' : 'full';

        const nowTs = parseInt(ctx.server_now || 0, 10) || Math.floor(Date.now() / 1000);
        const durLabel = String(winObj.duration_label || ctx.duration || '');
        const isMacro = Boolean(winObj.is_macro_duration || ctx.is_macro_duration || isMacroValue(durLabel));
        const isTumbling = Boolean(winObj.is_tumbling || parseInt(ctx.window_mode, 10) === 3);
        const periodStart = (winObj.period_start && winObj.period_start > 0)
            ? parseInt(winObj.period_start, 10)
            : (parseInt(winObj.created_at, 10) || 0);

        const capRaw = String(winObj.capacity !== undefined ? winObj.capacity : (ctx.capacity || '0')).trim();
        const capIsMacro = isMacroValue(capRaw);
        const capNum = capIsMacro ? 0 : (parseInt(capRaw, 10) || 0);

        let capHtml = '';
        if (capIsMacro) {
            capHtml = '<span class="cep-tl-cap-pill">Capacity: <strong>' + esc(capRaw) + '</strong></span>';
        } else if (capNum > 0) {
            const used = members.length;
            const pct = Math.min(100, Math.round((used / capNum) * 100));
            capHtml = '<div class="cep-tl-cap-wrap" title="Window capacity usage">' +
                '<span>Capacity: <strong>' + used + ' / ' + capNum + '</strong></span>' +
                '<div class="cep-tl-cap-track"><div class="cep-tl-cap-fill' + (pct >= 100 ? ' is-full' : '') + '" style="width: ' + pct + '%;"></div></div>' +
                '</div>';
        }

        if (members.length === 0) {
            container.innerHTML = '<div class="cep-tl-toolbar">' +
                '<div class="cep-tl-toolbar-left">' + capHtml + '</div>' +
                '<div class="cep-tl-toolbar-right"><span class="cep-mono">Snapshot: ' + esc(fmtTs(nowTs)) + '</span></div>' +
                '</div>' +
                '<div class="cep-tl-empty">No permitted problem events visible in this window.</div>';
            return;
        }

        let selectedId = state.selectedEventId ? parseInt(state.selectedEventId, 10) : 0;
        if (!selectedId || !members.some(function (m) { return parseInt(m.eventid, 10) === selectedId; })) {
            selectedId = parseInt(members[0].eventid, 10);
        }

        const range = computeRange(winObj, nowTs, zoomFactor, showUpdates, isMacro, isTumbling, rangeMode);
        const span = Math.max(1, range[1] - range[0]);
        const pctOf = function (t) {
            return Math.max(0, Math.min(100, ((t - range[0]) / span) * 100));
        };

        const ticks = [];
        const tickCount = 5;
        let prevDay = '';
        for (let i = 1; i <= tickCount; i++) {
            const t = range[0] + (span * i) / (tickCount + 1);
            const dObj = new Date(t * 1000);
            const dayKey = dObj.getFullYear() + '-' + dObj.getMonth() + '-' + dObj.getDate();
            const dayChanged = (prevDay !== '' && dayKey !== prevDay) || (i === 1 && span > 21600);
            prevDay = dayKey;
            ticks.push({
                pct: pctOf(t),
                label: fmtTick(t, span, dayChanged),
                full: fmtTs(Math.round(t))
            });
        }

        const snapshotPct = (nowTs >= range[0] && nowTs <= range[1]) ? pctOf(nowTs) : null;
        const expiryTs = (!isMacro && winObj.expires_at > 0) ? parseInt(winObj.expires_at, 10) : 0;
        const expiryPct = (expiryTs > 0 && expiryTs >= range[0] && expiryTs <= range[1]) ? pctOf(expiryTs) : null;
        const periodPct = (isTumbling && periodStart > 0 && periodStart >= range[0] && periodStart <= range[1]) ? pctOf(periodStart) : null;
        const axisMarkers = buildAxisMarkers(range, nowTs, expiryTs, periodStart, isTumbling, isMacro);
        const showRangeToggle = Boolean(expiryTs > 0 && !isMacro);

        let html = '';

        // Toolbar
        html += '<div class="cep-tl-toolbar">';
        html += '<div class="cep-tl-toolbar-left">';
        if (showRangeToggle) {
            html += '<div class="cep-tl-range-group" role="group" aria-label="Timeline window view">';
            html += '<button type="button" class="cep-submode-btn js-tl-range-mode' + (rangeMode === 'full' ? ' is-active' : '') + '" data-tl-range="full">Full Window</button>';
            html += '<button type="button" class="cep-submode-btn js-tl-range-mode' + (rangeMode === 'events' ? ' is-active' : '') + '" data-tl-range="events">Focus Events</button>';
            html += '</div>';
        }
        html += '<div class="cep-tl-zoom-group">';
        html += '<button type="button" class="btn-alt cep-btn-xs js-tl-zoom" data-tl-zoom="out" title="Zoom out">&minus;</button>';
        html += '<button type="button" class="btn-alt cep-btn-xs js-tl-zoom" data-tl-zoom="in" title="Zoom in">+</button>';
        html += '<button type="button" class="btn-alt cep-btn-xs js-tl-zoom" data-tl-zoom="fit">Fit</button>';
        html += '</div>';
        html += '<label class="cep-check-label cep-tl-updates-chk">';
        html += '<input type="checkbox" class="js-tl-show-updates" ' + (showUpdates ? 'checked' : '') + '>';
        html += '<span>Show CEP updates</span>';
        html += '</label>';
        html += capHtml;
        html += '</div>';
        html += '<div class="cep-tl-toolbar-right">';
        html += '<span class="cep-mono">' + esc(fmtTs(Math.round(range[0]))) + ' &mdash; ' + esc(fmtTs(Math.round(range[1]))) + '</span>';
        html += '</div>';
        html += '</div>';

        // Header Axis (Pure HTML percentage positioning, zero SVG distortion)
        let axisHtml = '<div class="cep-tl-axis">';
        axisHtml += '<div class="cep-tl-marker-strip">';
        axisMarkers.forEach(function (mk) {
            axisHtml += '<span class="cep-tl-marker-pill ' + mk.cls + '" style="left: ' + mk.labelPct.toFixed(2) + '%;" title="' + esc(mk.title) + '">' + esc(mk.label) + '</span>';
        });
        axisHtml += '</div>';
        axisHtml += '<div class="cep-tl-ticks-strip">';
        ticks.forEach(function (tk) {
            axisHtml += '<span class="cep-tl-tick-line" style="left: ' + tk.pct.toFixed(2) + '%;"></span>';
            axisHtml += '<span class="cep-tl-tick-lbl" style="left: ' + tk.pct.toFixed(2) + '%;" title="' + esc(tk.full) + '">' + esc(tk.label) + '</span>';
        });
        axisHtml += '</div>';
        axisHtml += '</div>';

        // 4-Column Grid Table
        html += '<div class="cep-tl-grid-wrap' + (isGroupedMode ? ' is-grouped' : '') + '">';
        html += '<div class="cep-tl-header-row">';
        html += '<div class="cep-tl-col-role">Role</div>';
        html += '<div class="cep-tl-col-event">Host &amp; Event</div>';
        html += '<div class="cep-tl-col-track">' + axisHtml + '</div>';
        html += '<div class="cep-tl-col-left">Time Left</div>';
        html += '</div>';

        visibleMembers.forEach(function (m) {
            const evId = parseInt(m.eventid, 10);
            const clock = parseInt(m.clock, 10) || nowTs;
            const rClock = (m.r_clock && m.r_clock > 0) ? Math.max(clock, parseInt(m.r_clock, 10)) : 0;
            const evictAt = (!isMacro && m.evict_at > 0) ? parseInt(m.evict_at, 10) : 0;
            const supAt = parseInt(m.suppress_at || 0, 10) || 0;
            const parentClock = isGroupedMode ? (parseInt(m.parent_clock || 0, 10) || 0) : 0;
            const gParent = isGroupedMode ? (parseInt(m.group_parent_id || 0, 10) || 0) : 0;
            const gCount = isGroupedMode ? (parseInt(m.group_child_count || 0, 10) || 0) : 0;
            const stateStr = String(m.state || 'PROBLEM');
            const isSuppressed = (stateStr === 'SUPPRESSED');

            const startPct = pctOf(clock);
            const solidEndTs = (rClock > 0 && rClock <= nowTs)
                ? rClock
                : (evictAt > 0 ? Math.min(nowTs, evictAt) : nowTs);
            const solidEndPct = pctOf(Math.max(clock, solidEndTs));
            const snapTrackPct = pctOf(nowTs);
            const recInView = (rClock > 0 && rClock >= range[0] && rClock <= range[1]);
            const recPct = recInView ? pctOf(rClock) : null;
            const expPct = (evictAt > 0 && evictAt <= range[1]) ? pctOf(evictAt) : (evictAt > range[1] ? 100 : null);

            let trackInner = '';
            ticks.forEach(function (tk) {
                trackInner += '<span class="cep-tl-grid-vline" style="left: ' + tk.pct.toFixed(2) + '%;"></span>';
            });
            if (periodPct !== null) {
                trackInner += '<span class="cep-tl-vline-period" style="left: ' + periodPct.toFixed(2) + '%;" title="Period start: ' + esc(fmtTs(periodStart)) + '"></span>';
            }
            if (expiryPct !== null) {
                trackInner += '<span class="cep-tl-vline-expiry" style="left: ' + expiryPct.toFixed(2) + '%;" title="Window expiry (est.): ' + esc(fmtTs(expiryTs)) + '"></span>';
            }

            // Vertical causal trigger line connecting Parent source onset down through its correlated child lanes
            if (gCount > 0 && clock >= range[0] && clock <= range[1]) {
                trackInner += '<span class="cep-tl-vline-cause is-origin" style="left: ' + pctOf(clock).toFixed(2) + '%;" title="Source problem triggered at ' + esc(fmtTs(clock)) + '"></span>';
            } else if (gParent > 0 && parentClock > 0 && parentClock >= range[0] && parentClock <= range[1]) {
                trackInner += '<span class="cep-tl-vline-cause" style="left: ' + pctOf(parentClock).toFixed(2) + '%;" title="Parent source problem triggered at ' + esc(fmtTs(parentClock)) + '"></span>';
            }

            const renderActiveSegment = function (segEndTs) {
                const endP = pctOf(Math.max(clock, segEndTs));
                if (isSuppressed && supAt > clock + 1 && supAt < segEndTs) {
                    const supPct = pctOf(supAt);
                    const openW = Math.max(0.4, supPct - startPct);
                    const supW = Math.max(0.6, endP - supPct);
                    return '<div class="cep-tl-bar cep-tl-bar-elapsed" style="left: ' + startPct.toFixed(2) + '%; width: ' + openW.toFixed(2) + '%;" title="Open before suppression: ' + esc(fmtTs(clock)) + ' \u2192 ' + esc(fmtTs(supAt)) + '"></div>' +
                        '<div class="cep-tl-bar cep-tl-bar-suppressed" style="left: ' + supPct.toFixed(2) + '%; width: ' + supW.toFixed(2) + '%;" title="Suppressed at ' + esc(fmtTs(supAt)) + '"></div>';
                }
                const w = Math.max(0.6, endP - startPct);
                const cls = isSuppressed ? 'cep-tl-bar-suppressed' : 'cep-tl-bar-elapsed';
                const ttl = (isSuppressed ? 'Suppressed' : 'Open') + ' since ' + fmtTs(clock) + (segEndTs < nowTs && rClock > 0 ? (' \u2192 ' + fmtTs(segEndTs)) : '');
                return '<div class="cep-tl-bar ' + cls + '" style="left: ' + startPct.toFixed(2) + '%; width: ' + w.toFixed(2) + '%;" title="' + esc(ttl) + '"></div>';
            };

            if (rClock > 0 && rClock <= nowTs && (evictAt === 0 || rClock <= evictAt)) {
                const postEndPct = expPct !== null ? Math.min(snapTrackPct, expPct) : snapTrackPct;
                const postWidth = Math.max(0, postEndPct - pctOf(rClock));
                const estLeft = Math.max(snapTrackPct, pctOf(rClock));
                const estWidth = expPct !== null ? Math.max(0, expPct - estLeft) : 0;

                trackInner += renderActiveSegment(rClock);
                if (postWidth > 0) {
                    trackInner += '<div class="cep-tl-bar cep-tl-bar-recovered" style="left: ' + pctOf(rClock).toFixed(2) + '%; width: ' + postWidth.toFixed(2) + '%;" title="Recovered in window since ' + esc(fmtTs(rClock)) + '"></div>';
                }
                if (estWidth > 0) {
                    trackInner += '<div class="cep-tl-bar cep-tl-bar-est-recovered" style="left: ' + estLeft.toFixed(2) + '%; width: ' + estWidth.toFixed(2) + '%;" title="Remaining window retention until ' + esc(fmtTs(evictAt)) + '"></div>';
                }
            } else {
                const estLeft = Math.max(startPct, snapTrackPct);
                const estWidth = (expPct !== null && rangeMode === 'full') ? Math.max(0, expPct - estLeft) : 0;

                trackInner += renderActiveSegment(Math.max(clock, solidEndTs));
                if (estWidth > 0) {
                    trackInner += '<div class="cep-tl-bar cep-tl-bar-est" style="left: ' + estLeft.toFixed(2) + '%; width: ' + estWidth.toFixed(2) + '%;" title="Estimated remaining in window until ' + esc(fmtTs(evictAt)) + '"></div>';
                }
            }

            if (!isTumbling && evictAt > 0 && evictAt >= range[0] && evictAt <= range[1]) {
                trackInner += '<span class="cep-tl-vline-evict" style="left: ' + pctOf(evictAt).toFixed(2) + '%;" title="Per-event eviction: ' + esc(fmtTs(evictAt)) + '"></span>';
            }
            if (snapshotPct !== null) {
                trackInner += '<span class="cep-tl-vline-snapshot" style="left: ' + snapshotPct.toFixed(2) + '%;" title="Snapshot (Now): ' + esc(fmtTs(nowTs)) + '"></span>';
            }
            if (recPct !== null) {
                trackInner += '<span class="cep-tl-diamond" style="left: ' + recPct.toFixed(2) + '%;" title="Recovered at ' + esc(fmtTs(rClock)) + '"></span>';
            }
            if (showUpdates && Array.isArray(m.updates)) {
                m.updates.forEach(function (u) {
                    const uClock = parseInt(u.clock, 10) || clock;
                    if (uClock >= range[0] && uClock <= range[1]) {
                        trackInner += '<span class="cep-tl-update-dot" style="left: ' + pctOf(uClock).toFixed(2) + '%;" title="' + esc(fmtTs(uClock) + ' \u2014 ' + u.text) + '"></span>';
                    }
                });
            }

            const roleInfo = getRoleBadgeInfo(m);
            const isSelected = (evId === selectedId);
            const stateCls = stateStr === 'RESOLVED'
                ? 'is-resolved'
                : (isSuppressed ? 'is-suppressed' : 'is-problem');
            const gLabel = String(m.group_child_label || (gCount + ' correlated'));
            const isCollapsed = Boolean(gCount > 0 && collapsedParents[evId]);
            const isChildRow = (gParent > 0);
            const isLastChild = Boolean(isChildRow && m.is_last_child);
            const isIndented = isChildRow || (!isGroupedMode && roleInfo.cls === 'is-symptom' && parseInt(m.cause_eventid || 0, 10) > 0);
            const leftText = fmtRemaining(evictAt || expiryTs, nowTs, isMacro, durLabel);
            const orderTag = String(m.order || ('#' + (m.arrival_rank || m.event_index || 1)));

            let laneCls = 'cep-tl-lane-row';
            if (isSelected) laneCls += ' is-selected';
            if (gCount > 0) laneCls += ' is-group-parent';
            if (isChildRow) laneCls += ' is-group-child';
            if (isLastChild) laneCls += ' is-last-child';

            html += '<div class="' + laneCls + '" data-tl-eventid="' + evId + '">';
            html += '<div class="cep-tl-col-role">';
            html += '<div class="cep-tl-role-slot">';
            if (gCount > 0) {
                html += '<button type="button" class="cep-disclosure-btn js-tl-toggle-group" data-parent-id="' + evId + '" aria-expanded="' + (isCollapsed ? 'false' : 'true') + '" title="' + (isCollapsed ? 'Expand ' : 'Collapse ') + esc(gLabel) + '">';
                html += '<span class="cep-group-caret">' + (isCollapsed ? '&#9656;' : '&#9662;') + '</span><span>' + gCount + '</span>';
                html += '</button>';
            } else if (isChildRow) {
                html += '<span class="cep-tree-gutter" aria-hidden="true"><span class="cep-tree-line"></span></span>';
            }
            html += '<span class="cep-tl-role-badge ' + roleInfo.cls + '">' + esc(roleInfo.short) + '</span>';
            html += '</div>';
            html += '</div>';
            html += '<div class="cep-tl-col-event' + (isIndented ? ' is-indented' : '') + '">';
            html += '<div class="cep-tl-event-name' + (gCount > 0 ? ' is-parent-title' : '') + '" title="' + esc(m.name) + '">' + esc(m.name) + '</div>';
            html += '<div class="cep-tl-event-sub">';
            if (isChildRow) {
                html += '<span class="cep-child-arrow" aria-hidden="true">&#8627; </span>';
            }
            html += '<span class="cep-mono">' + esc(m.host) + '</span>';
            html += '<span> &middot; #' + evId + ' (' + esc(orderTag) + ') &middot; </span>';
            html += '<span class="cep-tl-state-txt ' + stateCls + '">' + esc(stateStr) + '</span>';
            html += '</div>';
            html += '</div>';
            html += '<div class="cep-tl-col-track"><div class="cep-tl-track-inner">' + trackInner + '</div></div>';
            html += '<div class="cep-tl-col-left cep-mono">' + esc(leftText) + '</div>';
            html += '</div>';
        });
        html += '</div>';

        // Legend
        html += '<div class="cep-tl-legend">';
        html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-elapsed"></span>Open</span>';
        html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-suppressed"></span>Suppressed in window</span>';
        if (isGroupedMode) {
            html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-cause-line"></span>Source trigger</span>';
        }
        html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-recovered"></span>After recovery</span>';
        html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-diamond"></span>Recorded recovery</span>';
        if (!isMacro) {
            html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-est"></span>Estimated remaining</span>';
        }
        if (isTumbling) {
            html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-period"></span>Period start</span>';
        }
        if (showUpdates) {
            html += '<span class="cep-tl-leg-item"><span class="cep-tl-swatch is-update"></span>CEP update</span>';
        }
        html += '<span class="cep-tl-leg-snap cep-mono">Snapshot: ' + esc(fmtTs(nowTs)) + '</span>';
        html += '</div>';

        // Selected event detail drawer
        const sel = members.find(function (m) {
            return parseInt(m.eventid, 10) === selectedId;
        }) || members[0];
        if (sel) {
            const selEvict = (!isMacro && sel.evict_at > 0) ? fmtTs(sel.evict_at) : (isMacro ? ('Dynamic (' + durLabel + ')') : 'Indefinite');
            const selState = String(sel.state || 'PROBLEM');
            const selBadgeCls = selState === 'RESOLVED' ? 'status-healthy' : (selState === 'SUPPRESSED' ? 'status-warning' : 'status-critical');
            const supInfo = (selState === 'SUPPRESSED')
                ? (sel.suppress_until > 0 ? ('Until ' + fmtTs(sel.suppress_until)) : 'Indefinite')
                : '';

            const corrNote = String(sel.correlation_note || '');
            const relEid = parseInt(sel.related_eventid || 0, 10);
            const hasRelInWin = relEid > 0 && members.some(function (m) {
                return parseInt(m.eventid, 10) === relEid;
            });

            html += '<div class="cep-tl-detail-drawer">';
            html += '<div class="cep-tl-detail-head">';
            html += '<div class="cep-tl-detail-title-wrap">';
            html += '<strong>' + esc(sel.name) + ' (#' + parseInt(sel.eventid, 10) + ')</strong>';
            html += ' <span class="status-badge ' + selBadgeCls + '">' + esc(selState) + (supInfo ? (' \u00b7 ' + esc(supInfo)) : '') + '</span>';
            html += '</div>';
            html += '<div class="cep-tl-detail-head-right">';
            html += '<span class="cep-mono">Host: ' + esc(sel.host) + '</span>';
            if (sel.problem_url) {
                html += '<a href="' + esc(sel.problem_url) + '" class="k8s-action-btn" target="_blank">Problems</a>';
            }
            html += '</div>';
            html += '</div>';
            if (corrNote !== '') {
                const isCauseNote = String(sel.role_kind || '') === 'cause';
                html += '<div class="cep-tl-detail-reason' + (isCauseNote ? ' is-cause' : '') + '">';
                html += '<span>' + esc(corrNote) + '</span>';
                if (hasRelInWin) {
                    html += '<button type="button" class="btn-alt cep-btn-xs js-tl-jump-event" data-target-eventid="' + relEid + '">Select #' + relEid + ' &rarr;</button>';
                }
                html += '</div>';
            }
            html += '<div class="cep-tl-detail-grid">';
            html += '<div><span class="cep-tl-detail-lbl">Event Time</span><div class="cep-mono">' + esc(fmtTs(sel.clock)) + '</div></div>';
            html += '<div><span class="cep-tl-detail-lbl">Recovery Time</span><div class="cep-mono">' + (sel.r_clock > 0 ? esc(fmtTs(sel.r_clock)) : 'Still open') + '</div></div>';
            html += '<div><span class="cep-tl-detail-lbl">' + (isTumbling ? 'Shared Period Expiry' : 'Event Eviction (est.)') + '</span><div class="cep-mono">' + esc(selEvict) + '</div></div>';
            html += '<div><span class="cep-tl-detail-lbl">Role</span><div>' + esc(sel.role || 'Member') + '</div></div>';
            html += '</div>';

            if (Array.isArray(sel.tags) && sel.tags.length > 0) {
                html += '<div class="cep-tl-detail-tags">';
                html += '<div class="cep-tl-detail-lbl">Event Tags (' + sel.tags.length + ')</div>';
                html += '<div class="cep-tl-tags-list">';
                sel.tags.forEach(function (tg) {
                    const txt = tg.value !== '' ? (tg.tag + ' = ' + tg.value) : tg.tag;
                    html += '<span class="k8s-tag k8s-tag-secondary">' + esc(txt) + '</span>';
                });
                html += '</div></div>';
            }

            if (Array.isArray(sel.updates) && sel.updates.length > 0) {
                html += '<div class="cep-tl-detail-updates">';
                html += '<div class="cep-tl-detail-lbl">CEP Updates (' + sel.updates.length + ')</div>';
                html += '<ul>';
                sel.updates.forEach(function (u) {
                    html += '<li class="cep-mono">' + esc(fmtTs(u.clock)) + ' &mdash; ' + esc(u.text) + '</li>';
                });
                html += '</ul></div>';
            }
            html += '</div>';
        }

        container.innerHTML = html;

        // Bind interactions cleanly inside container
        container.querySelectorAll('.js-tl-range-mode').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const nextMode = btn.getAttribute('data-tl-range') === 'events' ? 'events' : 'full';
                if (cb.onRangeModeChange) {
                    cb.onRangeModeChange(nextMode);
                } else {
                    render(container, winObj, windowContext, Object.assign({}, state, { rangeMode: nextMode, zoomFactor: 1 }), callbacks);
                }
            });
        });

        container.querySelectorAll('.js-tl-zoom').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const mode = btn.getAttribute('data-tl-zoom');
                let nextZ = zoomFactor;
                if (mode === 'in') nextZ = Math.max(0.05, +(zoomFactor * 0.55).toFixed(2));
                else if (mode === 'out') nextZ = Math.min(4, +(zoomFactor * 1.45).toFixed(2));
                else if (mode === 'fit') nextZ = 1;
                if (cb.onZoomChange) {
                    cb.onZoomChange(nextZ);
                } else {
                    render(container, winObj, windowContext, Object.assign({}, state, { zoomFactor: nextZ }), callbacks);
                }
            });
        });

        const updChk = container.querySelector('.js-tl-show-updates');
        if (updChk) {
            updChk.addEventListener('change', function () {
                const nextUpd = Boolean(updChk.checked);
                if (cb.onToggleUpdates) {
                    cb.onToggleUpdates(nextUpd);
                } else {
                    render(container, winObj, windowContext, Object.assign({}, state, { showUpdates: nextUpd }), callbacks);
                }
            });
        }

        container.querySelectorAll('.js-tl-toggle-group').forEach(function (btn) {
            btn.addEventListener('click', function (ev) {
                ev.stopPropagation();
                const pid = parseInt(btn.getAttribute('data-parent-id'), 10);
                if (!pid) return;
                if (cb.onToggleGroup) {
                    cb.onToggleGroup(pid);
                } else {
                    const nextMap = Object.assign({}, collapsedParents);
                    nextMap[pid] = !nextMap[pid];
                    render(container, winObj, windowContext, Object.assign({}, state, { collapsedParents: nextMap }), callbacks);
                }
            });
        });

        container.querySelectorAll('.cep-tl-lane-row').forEach(function (row) {
            row.addEventListener('click', function (ev) {
                if (ev.target && ev.target.closest('.js-tl-toggle-group')) {
                    return;
                }
                const eid = parseInt(row.getAttribute('data-tl-eventid'), 10);
                if (cb.onSelectEvent) {
                    cb.onSelectEvent(eid);
                } else {
                    render(container, winObj, windowContext, Object.assign({}, state, { selectedEventId: eid }), callbacks);
                }
            });
        });

        container.querySelectorAll('.js-tl-jump-event').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const eid = parseInt(btn.getAttribute('data-target-eventid'), 10);
                if (!eid) return;
                const targetMem = members.find(function (m) { return parseInt(m.eventid, 10) === eid; });
                const tPid = targetMem ? parseInt(targetMem.group_parent_id || 0, 10) : 0;
                if (tPid > 0 && collapsedParents[tPid] && cb.onToggleGroup) {
                    cb.onToggleGroup(tPid, false);
                }
                if (cb.onSelectEvent) {
                    cb.onSelectEvent(eid);
                } else {
                    const nextMap = Object.assign({}, collapsedParents);
                    if (tPid > 0) nextMap[tPid] = false;
                    render(container, winObj, windowContext, Object.assign({}, state, { selectedEventId: eid, collapsedParents: nextMap }), callbacks);
                }
            });
        });
    }

    window.QuadCepWindowTimeline = {
        render: render
    };
})();
