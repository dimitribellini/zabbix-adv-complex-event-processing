/**
 * Clean-room Deterministic Rule-Driven SVG Flowchart Renderer for QUAD - Event Processing (CEP).
 * Dynamically adapts node heights, multi-condition gates, target scope filters, and stage routing
 * to represent any Wizard or Pro rule accurately without hardcoded scenario copy.
 */
(function () {
    'use strict';

    let instanceSeq = 0;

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

    function trunc(str, maxLen) {
        const s = String(str || '').trim();
        if (s.length <= maxLen) {
            return s;
        }
        return s.slice(0, Math.max(1, maxLen - 3)) + '...';
    }

    function wrapText(text, maxChars) {
        const s = String(text || '').trim();
        if (!s) {
            return [];
        }
        if (s.length <= maxChars) {
            return [s];
        }
        const words = s.split(/\s+/);
        const lines = [];
        let cur = '';
        words.forEach(function (w) {
            if (!cur) {
                if (w.length > maxChars) {
                    for (let i = 0; i < w.length; i += maxChars) {
                        lines.push(w.slice(i, i + maxChars));
                    }
                    cur = '';
                } else {
                    cur = w;
                }
            } else if ((cur.length + 1 + w.length) <= maxChars) {
                cur += ' ' + w;
            } else {
                lines.push(cur);
                if (w.length > maxChars) {
                    for (let i = 0; i < w.length; i += maxChars) {
                        const chunk = w.slice(i, i + maxChars);
                        if (i + maxChars >= w.length) {
                            cur = chunk;
                        } else {
                            lines.push(chunk);
                        }
                    }
                } else {
                    cur = w;
                }
            }
        });
        if (cur) {
            lines.push(cur);
        }
        return lines;
    }

    function isMacroValue(val) {
        const s = String(val === undefined || val === null ? '' : val).trim();
        return /^\{\$[A-Za-z0-9_.]+(?::(?:"(?:\\.|[^"])*"|[^}]+))?\}$/.test(s);
    }

    function getCfg() {
        return window.QUAD_CEP_CONFIG || {};
    }

    function getEvalModeLabel(evaltype, formula) {
        const ev = parseInt(evaltype, 10) || 0;
        const f = String(formula || '').trim();
        if (ev === 1) return 'AND';
        if (ev === 2) return 'OR';
        if (ev === 3) return f ? ('Formula: ' + f) : 'Custom';
        return 'And/Or';
    }

    function formatCondShort(c, isOp) {
        if (!c || typeof c !== 'object') {
            return 'Condition';
        }
        const cfg = getCfg();
        const type = parseInt(c.type, 10);
        const op = parseInt(c.operator, 10);
        const opMap = { 0: '=', 1: '!=', 2: 'contains', 3: 'not contains', 4: 'in', 5: '>=', 6: '<=', 7: 'not in' };
        const sym = opMap[op] || '=';
        const tag = String(c.tag || '').trim();
        const val = String(c.value !== undefined ? c.value : (c.tag_value || '')).trim();

        if (isOp) {
            if (type === 25) return 'Tag ' + sym + ' ' + (tag || '?');
            if (type === 26) return 'Tag ' + (tag || '?') + ' ' + sym + ' ' + (val || '""');
            const zbxStateText = {
                30: { 10: 'Problem is opened', 11: 'Problem is not opened' },
                31: { 10: 'First in window: Yes', 11: 'First in window: No' },
                32: { 10: 'Last in window: Yes', 11: 'Last in window: No' },
                33: { 10: 'Problem is symptom', 11: 'Problem is not symptom' },
                34: { 10: 'Event is cloned', 11: 'Event is not cloned' },
                35: { 10: 'Problem is suppressed', 11: 'Problem is not suppressed' }
            };
            if (zbxStateText[type] && zbxStateText[type][op]) {
                return zbxStateText[type][op];
            }
            const lbl = (cfg.op_condition_labels && cfg.op_condition_labels[type]) || 'State';
            const stText = (cfg.op_condition_state_labels && cfg.op_condition_state_labels[type] && cfg.op_condition_state_labels[type][op])
                ? cfg.op_condition_state_labels[type][op]
                : (op === 11 ? 'No' : 'Yes');
            return lbl + ': ' + stText;
        }

        const hosts = cfg.hosts || {};
        const groups = cfg.hostgroups || {};
        const sevs = cfg.severities || { 0: 'Not classified', 1: 'Info', 2: 'Warning', 3: 'Average', 4: 'High', 5: 'Disaster' };
        if (type === 0) return 'Host group ' + sym + ' ' + ((c.groupid && groups[c.groupid]) ? groups[c.groupid] : (val || '?'));
        if (type === 1) return 'Host ' + sym + ' ' + ((c.hostid && hosts[c.hostid]) ? hosts[c.hostid] : (val || '?'));
        if (type === 2) return 'Problem ' + sym + ' "' + (val || '?') + '"';
        if (type === 3) return 'Tag ' + sym + ' ' + (tag || val || '?');
        if (type === 4) return 'Tag ' + (tag || '?') + ' ' + sym + ' ' + (val || '""');
        if (type === 5) return 'Severity ' + sym + ' ' + (sevs[val] || val || 'Average');
        if (type === 6) return 'Time ' + sym + ' ' + (val || '?');
        return 'Condition';
    }

    function buildConditionLines(conds, evaltype, formula, isOp, excludeType) {
        if (!Array.isArray(conds) || conds.length === 0) {
            return { rawList: [], logicLabel: '', fullText: '' };
        }
        const ev = parseInt(evaltype, 10) || 0;
        const indexed = conds.map(function (c, i) {
            const letter = String.fromCharCode(65 + (i % 26));
            return { c: c, letter: letter, type: parseInt(c.type, 10) };
        }).filter(function (entry) {
            return excludeType === undefined || entry.type !== excludeType;
        });

        if (indexed.length === 0) {
            return { rawList: [], logicLabel: '', fullText: '' };
        }

        const rawList = indexed.map(function (entry) {
            const text = formatCondShort(entry.c, isOp);
            return (ev === 3) ? (entry.letter + ': ' + text) : text;
        });

        const showLogic = rawList.length > 1 || (ev === 3 && String(formula || '').trim() !== '');
        const logicLabel = showLogic ? getEvalModeLabel(ev, formula) : '';
        const joinWord = (ev === 2) ? ' OR ' : ' AND ';
        let fullText = rawList.join(joinWord);
        if (ev === 3 && String(formula || '').trim() !== '') {
            fullText = 'Expr(' + String(formula).trim() + '): ' + rawList.join(', ');
        }

        return {
            rawList: rawList,
            logicLabel: logicLabel,
            fullText: fullText
        };
    }

    function classifySymptomBranch(op) {
        if (!op || !Array.isArray(op.conditions) || (parseInt(op.evaltype, 10) || 0) === 2) {
            return 'shared';
        }
        for (let i = 0; i < op.conditions.length; i++) {
            const c = op.conditions[i];
            if (parseInt(c.type, 10) === 33) {
                const cop = parseInt(c.operator, 10);
                if (cop === 11) return 'cause';
                if (cop === 10) return 'symptom';
            }
        }
        return 'shared';
    }

    function formatActionText(op) {
        const cfg = getCfg();
        const act = parseInt(op.action, 10);
        const sevs = cfg.severities || { 0: 'Not classified', 1: 'Information', 2: 'Warning', 3: 'Average', 4: 'High', 5: 'Disaster' };
        switch (act) {
            case 0: return 'Discard (Drop)';
            case 1: return 'Close Problem';
            case 2: return 'Close (window)';
            case 3: {
                const dur = String(op.value || '').trim();
                return 'Suppress (' + (!dur || dur === '0' ? 'Indefinitely' : dur) + ')';
            }
            case 4: return 'Unsuppress';
            case 5: return 'Set tag: ' + (op.tag || '?') + '=' + (op.value !== undefined && op.value !== '' ? op.value : '""');
            case 6: return 'Remove tag: ' + (op.tag || '?');
            case 7: return 'Set severity: ' + (sevs[op.severity] !== undefined ? sevs[op.severity] : op.severity);
            case 8: return 'Increase severity';
            case 9: return 'Decrease severity';
            case 10: return 'Set name: "' + trunc(op.value || '...', 28) + '"';
            case 11: return 'Clone first event';
            case 12: return 'Clone last event';
            case 13: return 'Add tag: ' + (op.tag || '?') + (op.value ? '=' + op.value : '');
            case 14: return 'Set tag value: ' + (op.tag || '?') + '=' + (op.value || '""');
            case 15: return 'Increase tag: ' + (op.tag || '?');
            case 16: return 'Decrease tag: ' + (op.tag || '?');
            case 17: return 'Rename tag: ' + (op.tag || '?') + ' -> ' + (op.new_tag || '?');
            default: return 'Operation #' + act;
        }
    }

    function getScopeLabel(op) {
        const ew = parseInt(op.execute_when, 10) || 0;
        if (ew === 3 || ew === 4) {
            return 'All window events';
        }
        const sc = parseInt(op.scope !== undefined ? op.scope : op.applies_to, 10);
        if (sc === 1) return 'Other window events';
        if (sc === 2) return 'All window events';
        return 'Current event';
    }

    function getExecuteWhenLabel(ew) {
        switch (parseInt(ew, 10) || 0) {
            case 0: return 'Before the window (on creation)';
            case 1: return 'Entering the window';
            case 2: return 'Evicted (capacity or expiry)';
            case 3: return 'When window closes';
            case 4: return 'Pattern (JS) match';
            case 5: return 'On problem recovery';
            default: return 'Hook #' + ew;
        }
    }

    function buildScopeInfo(op) {
        const scopeLabel = getScopeLabel(op);
        const condInfo = buildConditionLines(op.scope_conditions, op.scope_evaltype, op.scope_formula, true);
        return {
            scopeLabel: scopeLabel,
            rawList: condInfo.rawList,
            logicLabel: condInfo.logicLabel,
            fullText: condInfo.fullText
        };
    }

    function deriveInverseTagLabel(op, excludeType) {
        if (!op || !Array.isArray(op.conditions) || (parseInt(op.evaltype, 10) || 0) === 2) {
            return 'No';
        }
        const rem = op.conditions.filter(function (c) {
            return excludeType === undefined || parseInt(c.type, 10) !== excludeType;
        });
        if (rem.length === 1 && parseInt(rem[0].operator, 10) === 1) {
            const invCond = Object.assign({}, rem[0], { operator: 0 });
            const invText = formatCondShort(invCond, true);
            if (invText && invText.length <= 20) {
                return 'No (' + invText + ')';
            }
        }
        return 'No';
    }

    function buildOpDetail(op, opIndex, titleOverride) {
        const ew = parseInt(op.execute_when, 10) || 0;
        const trig = buildConditionLines(op.conditions, op.evaltype, op.formula, true);
        const scope = buildScopeInfo(op);
        const ctxIgnored = (ew === 3 || ew === 4) && trig.rawList.length > 0;
        return {
            title: titleOverride || formatActionText(op),
            hook: getExecuteWhenLabel(ew),
            action: formatActionText(op),
            logicLabel: ctxIgnored ? 'Ignored by Zabbix Server (ctx = NULL on this hook)' : (trig.logicLabel || 'Single / Always'),
            conditions: trig.rawList,
            ctxIgnored: ctxIgnored,
            scopeLabel: scope.scopeLabel,
            scopeLogic: scope.logicLabel,
            scopeConditions: scope.rawList,
            section: 'op',
            opIndex: opIndex
        };
    }

    function buildRuleSvg(rule, uid) {
        const wm = !Number.isNaN(parseInt(rule.window_mode, 10)) ? parseInt(rule.window_mode, 10) : 0;
        const conds = Array.isArray(rule.conditions) ? rule.conditions : [];
        const ops = Array.isArray(rule.operations) ? rule.operations : [];
        const isStop = parseInt(rule.stop, 10) === 1;
        const dur = (rule.duration && rule.duration !== '0') ? String(rule.duration) : '10m';
        const rawCapStr = String(rule.capacity !== undefined && rule.capacity !== null ? rule.capacity : '0').trim();
        const capIsMacro = isMacroValue(rawCapStr);
        const capNum = capIsMacro ? 0 : Math.max(0, parseInt(rawCapStr, 10) || 0);
        const hasCap = capIsMacro || capNum > 0;

        const isoParts = [];
        if (rule.group_by_host) isoParts.push('Host');
        if (rule.group_by_group) isoParts.push('Host group');
        if (Array.isArray(rule.group_by_tags) && rule.group_by_tags.length > 0) {
            isoParts.push('Tag: ' + rule.group_by_tags.join(', '));
        }
        const grpLabel = isoParts.length > 0 ? isoParts.join(' + ') : 'Global';

        const stage1Ops = [];
        const stage2Ops = [];
        const closedOps = [];
        const evictedOps = [];
        const windowClosedOps = [];
        let hasCloseWindowOp = false;

        ops.forEach(function (op, idx) {
            const opIndex = (op._opIndex !== undefined) ? op._opIndex : idx;
            const ew = parseInt(op.execute_when, 10) || 0;
            const act = parseInt(op.action, 10);
            const item = { op: op, opIndex: opIndex };
            if (act === 2 && wm !== 0) {
                hasCloseWindowOp = true;
            }
            if (ew === 0) {
                stage1Ops.push(item);
            } else if (wm !== 0) {
                if (ew === 1 || ew === 4) stage2Ops.push(item);
                else if (ew === 5) closedOps.push(item);
                else if (ew === 2) evictedOps.push(item);
                else if (ew === 3) windowClosedOps.push(item);
            }
        });

        const causeOps = [];
        const symptomOps = [];
        const sharedStage2Ops = [];
        if (wm === 3 && !hasCap) {
            stage2Ops.forEach(function (item) {
                const branch = classifySymptomBranch(item.op);
                if (branch === 'cause') causeOps.push(item);
                else if (branch === 'symptom') symptomOps.push(item);
                else sharedStage2Ops.push(item);
            });
        } else {
            stage2Ops.forEach(function (item) {
                sharedStage2Ops.push(item);
            });
        }

        const useParallelCauseLayout = (wm === 3 && !hasCap && (causeOps.length > 0 || symptomOps.length > 0));
        const W = useParallelCauseLayout ? 780 : 840;
        const cx = useParallelCauseLayout ? 380 : 320;
        const frameX = useParallelCauseLayout ? 28 : 32;
        const frameW = useParallelCauseLayout ? 704 : (W - 94);
        const rightGutterX = useParallelCauseLayout ? 756 : 816;
        const overflowGutterX = 794;
        let y = 18;
        let entryBadgeSeq = 0;
        let nodeSeq = 0;
        const nodeRegistry = {};
        const parts = [];
        const closeWindowSources = [];

        function regNode(meta) {
            const id = 'n' + (++nodeSeq);
            meta.id = id;
            nodeRegistry[id] = meta;
            return id;
        }

        function markerUrl(name) {
            return 'url(#' + uid + name + ')';
        }

        function drawEdge(d, opts) {
            const o = opts || {};
            const stroke = o.stroke || 'var(--cep-fc-muted)';
            const mk = o.marker || 'muted';
            const dashed = o.dashed ? 'stroke-dasharray="5 3"' : '';
            const markerAttr = (mk === 'none') ? '' : (' marker-end="' + markerUrl(mk) + '"');
            let s = '<path d="' + d + '" fill="none" stroke="' + stroke + '" stroke-width="1.7" ' + dashed + markerAttr + '/>';
            if (o.label) {
                const lw = Math.max(28, o.label.length * 6.5 + 14);
                const lx = o.lx || 0;
                const ly = o.ly || 0;
                s += '<rect x="' + (lx - lw / 2) + '" y="' + (ly - 9) + '" width="' + lw + '" height="18" rx="4" class="cep-fc-edge-lbl-bg"/>';
                s += '<text x="' + lx + '" y="' + (ly + 3.5) + '" text-anchor="middle" class="cep-fc-edge-lbl-txt">' + esc(o.label) + '</text>';
            }
            return s;
        }

        function drawEntryCard(cfg) {
            const x = cfg.x;
            const ry = cfg.y;
            const w = cfg.w;
            const midX = x + w / 2;
            const condInfo = cfg.condInfo;
            const maxChars = Math.max(28, Math.floor((w - 36) / 6.1));

            const wrappedCondLines = [];
            if (condInfo.rawList.length === 0) {
                wrappedCondLines.push('Matches all incoming problems');
            } else {
                condInfo.rawList.forEach(function (item) {
                    wrapText(item, maxChars).forEach(function (wl) {
                        wrappedCondLines.push(wl);
                    });
                });
            }
            const logicLines = condInfo.logicLabel ? wrapText('Logic: ' + condInfo.logicLabel, maxChars) : [];

            const h = Math.max(54, 42 + (logicLines.length * 14) + (wrappedCondLines.length * 15) + 10);
            const nodeId = cfg.nodeId || regNode({
                title: 'Incoming Problem (Entry Filter)',
                hook: 'Rule Entry',
                action: cfg.flowLabel,
                logicLabel: condInfo.logicLabel || (condInfo.rawList.length <= 1 ? 'Single / All' : 'And/Or'),
                conditions: condInfo.rawList.length > 0 ? condInfo.rawList : ['All incoming problems'],
                section: 'entry'
            });

            let s = '<g class="cep-fc-node is-entry" data-fc-node-id="' + nodeId + '" data-section="entry">';
            s += '<title>' + esc('Incoming Problem — ' + (condInfo.fullText || 'All incoming problems')) + '</title>';
            s += '<rect x="' + x + '" y="' + ry + '" width="' + w + '" height="' + h + '" rx="18" class="cep-fc-shape"/>';
            s += '<text x="' + midX + '" y="' + (ry + 18) + '" text-anchor="middle" class="cep-fc-title">Incoming Problem</text>';
            s += '<text x="' + midX + '" y="' + (ry + 33) + '" text-anchor="middle" class="cep-fc-sub">' + esc(cfg.flowLabel) + '</text>';
            s += '<line x1="' + (x + 18) + '" y1="' + (ry + 40) + '" x2="' + (x + w - 18) + '" y2="' + (ry + 40) + '" class="cep-fc-divider"/>';

            let ty = ry + 54;
            logicLines.forEach(function (ll) {
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-target-lbl">' + esc(ll) + '</text>';
                ty += 14;
            });
            wrappedCondLines.forEach(function (cl) {
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-cond-line">' + esc(cl) + '</text>';
                ty += 15;
            });

            s += '</g>';
            return { svg: s, h: h };
        }

        function drawDecisionGate(cfg) {
            const gcx = cfg.cx;
            const gy = cfg.y;
            const maxW = cfg.maxW || 260;
            const condInfo = cfg.condInfo;
            const isSingleShort = condInfo.rawList.length === 1 && !condInfo.logicLabel && condInfo.rawList[0].length <= 26;
            const opAttr = cfg.opIndex !== undefined ? (' data-op-index="' + cfg.opIndex + '"') : '';
            const secAttr = cfg.section ? (' data-section="' + esc(cfg.section) + '"') : '';
            const nodeId = cfg.nodeId || '';
            const nodeAttr = nodeId ? (' data-fc-node-id="' + nodeId + '"') : '';

            if (isSingleShort) {
                const label = condInfo.rawList[0] + '?';
                const w = Math.min(maxW, Math.max(204, Math.round(label.length * 6.9 + 76)));
                const h = 66;
                const dcy = gy + h / 2;
                const hw = w / 2;
                const hh = h / 2;
                const pts = gcx + ',' + (dcy - hh) + ' ' + (gcx + hw) + ',' + dcy + ' ' + gcx + ',' + (dcy + hh) + ' ' + (gcx - hw) + ',' + dcy;

                let s = '<g class="cep-fc-node is-diamond"' + opAttr + secAttr + nodeAttr + '>';
                s += '<title>' + esc(cfg.title || label) + '</title>';
                s += '<polygon points="' + pts + '" class="cep-fc-shape"/>';
                s += '<text x="' + gcx + '" y="' + (cfg.subNote ? dcy - 4 : dcy + 4) + '" text-anchor="middle" class="cep-fc-diamond-title">' + esc(label) + '</text>';
                if (cfg.subNote) {
                    s += '<text x="' + gcx + '" y="' + (dcy + 11) + '" text-anchor="middle" class="cep-fc-diamond-sub">' + esc(cfg.subNote) + '</text>';
                }
                s += '</g>';
                return { svg: s, w: w, h: h, cy: dcy, leftX: gcx - hw, rightX: gcx + hw, bottomY: gy + h };
            }

            // Hexagonal multi-condition / long-condition auto-sizing decision gate
            const w = Math.min(maxW, 256);
            const innerChars = Math.max(22, Math.floor((w - 40) / 6.0));
            const hdrText = condInfo.logicLabel ? ('IF (' + condInfo.logicLabel + ')') : 'IF CONDITION MATCHES';
            const hdrLines = wrapText(hdrText, innerChars);
            const bodyLines = [];
            if (condInfo.rawList.length === 0 && cfg.fallbackText) {
                wrapText(cfg.fallbackText, innerChars).forEach(function (wl) { bodyLines.push(wl); });
            } else {
                condInfo.rawList.forEach(function (item) {
                    wrapText(item, innerChars).forEach(function (wl) { bodyLines.push(wl); });
                });
            }

            const h = Math.max(66, 22 + (hdrLines.length * 13) + (bodyLines.length * 14.5) + 10);
            const dcy = gy + h / 2;
            const x = gcx - w / 2;
            const ch = 15;
            const pts = [
                (x + ch) + ',' + gy,
                (x + w - ch) + ',' + gy,
                (x + w) + ',' + dcy,
                (x + w - ch) + ',' + (gy + h),
                (x + ch) + ',' + (gy + h),
                x + ',' + dcy
            ].join(' ');

            let s = '<g class="cep-fc-node is-diamond"' + opAttr + secAttr + nodeAttr + '>';
            s += '<title>' + esc(cfg.title || condInfo.fullText || hdrText) + '</title>';
            s += '<polygon points="' + pts + '" class="cep-fc-shape"/>';
            let ty = gy + 17;
            hdrLines.forEach(function (hl) {
                s += '<text x="' + gcx + '" y="' + ty + '" text-anchor="middle" class="cep-fc-target-lbl">' + esc(hl) + '</text>';
                ty += 13;
            });
            bodyLines.forEach(function (bl) {
                s += '<text x="' + gcx + '" y="' + ty + '" text-anchor="middle" class="cep-fc-cond-line">' + esc(bl) + '</text>';
                ty += 14.5;
            });
            s += '</g>';

            return { svg: s, w: w, h: h, cy: dcy, leftX: x, rightX: x + w, bottomY: gy + h };
        }

        function drawActionCard(cfg) {
            const x = cfg.x;
            const ry = cfg.y;
            const w = cfg.w;
            const midX = x + w / 2;
            const cls = cfg.cls || 'is-default';
            const opAttr = cfg.opIndex !== undefined ? (' data-op-index="' + cfg.opIndex + '"') : '';
            const secAttr = cfg.section ? (' data-section="' + esc(cfg.section) + '"') : '';
            const nodeAttr = cfg.nodeId ? (' data-fc-node-id="' + cfg.nodeId + '"') : '';
            const isSolidBadge = cfg.badgeCls === 'is-primary' || cfg.badgeCls === 'is-success' || cfg.badgeCls === 'is-warn';

            const titleChars = Math.max(24, Math.floor((w - 24) / 6.7));
            const subChars = Math.max(26, Math.floor((w - 24) / 5.9));
            const titleLines = wrapText(cfg.title || '', titleChars);
            const subLines = cfg.sub ? wrapText(cfg.sub, subChars) : [];
            const condLines = [];
            if (Array.isArray(cfg.conditionLines) && cfg.conditionLines.length > 0) {
                cfg.conditionLines.forEach(function (cl) {
                    wrapText(cl, subChars).forEach(function (wl) { condLines.push(wl); });
                });
            }

            const scopeInfo = cfg.scopeInfo || null;
            const scopeHeader = scopeInfo
                ? ('Target: ' + scopeInfo.scopeLabel + (scopeInfo.logicLabel ? (' \u00b7 ' + scopeInfo.logicLabel) : ''))
                : '';
            const scopeFilterLines = [];
            if (scopeInfo && scopeInfo.rawList.length > 0) {
                scopeInfo.rawList.forEach(function (sl) {
                    wrapText(sl, subChars).forEach(function (wl) { scopeFilterLines.push(wl); });
                });
            }

            const hasScopeBand = Boolean(scopeInfo && (scopeInfo.rawList.length > 0 || cfg.alwaysShowTarget));
            const topPad = cfg.badge ? 21 : 17;
            let h = topPad + (titleLines.length * 15.5) + (subLines.length * 14);
            if (condLines.length > 0) {
                h += 8 + (condLines.length * 14);
            }
            if (hasScopeBand) {
                h += 8 + 14 + (scopeFilterLines.length * 14);
            }
            h = Math.max(cfg.minH || 46, Math.round(h + 8));

            const tipParts = [cfg.title || ''];
            if (cfg.sub) tipParts.push(cfg.sub);
            if (scopeInfo && scopeInfo.fullText) tipParts.push('Target (' + scopeInfo.scopeLabel + '): ' + scopeInfo.fullText);

            let s = '<g class="cep-fc-node ' + cls + '"' + opAttr + secAttr + nodeAttr + '>';
            s += '<title>' + esc(tipParts.join(' \u2014 ')) + '</title>';
            s += '<rect x="' + x + '" y="' + ry + '" width="' + w + '" height="' + h + '" rx="' + (cfg.rx !== undefined ? cfg.rx : 8) + '" class="cep-fc-shape"/>';
            if (cfg.badge) {
                const bw = Math.max(58, cfg.badge.length * 6.5 + 16);
                s += '<rect x="' + (x + 12) + '" y="' + (ry - 9) + '" width="' + bw + '" height="18" rx="4" class="cep-fc-badge-bg ' + (cfg.badgeCls || '') + '"/>';
                s += '<text x="' + (x + 12 + bw / 2) + '" y="' + (ry + 3.5) + '" text-anchor="middle" class="cep-fc-badge-txt' + (isSolidBadge ? ' is-solid' : '') + '">' + esc(cfg.badge) + '</text>';
            }

            let ty = ry + (cfg.badge ? 23 : 19);
            titleLines.forEach(function (tl) {
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-title">' + esc(tl) + '</text>';
                ty += 15.5;
            });
            subLines.forEach(function (sl) {
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-sub">' + esc(sl) + '</text>';
                ty += 14;
            });

            if (condLines.length > 0) {
                s += '<line x1="' + (x + 12) + '" y1="' + (ty - 4) + '" x2="' + (x + w - 12) + '" y2="' + (ty - 4) + '" class="cep-fc-divider"/>';
                ty += 10;
                condLines.forEach(function (cl) {
                    s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-cond-line">' + esc(cl) + '</text>';
                    ty += 14;
                });
            }

            if (hasScopeBand) {
                s += '<line x1="' + (x + 12) + '" y1="' + (ty - 4) + '" x2="' + (x + w - 12) + '" y2="' + (ty - 4) + '" class="cep-fc-divider"/>';
                ty += 10;
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-target-lbl">' + esc(scopeHeader) + '</text>';
                ty += 14;
                scopeFilterLines.forEach(function (fl) {
                    s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-target-line">' + esc(fl) + '</text>';
                    ty += 14;
                });
            }

            s += '</g>';
            return { svg: s, h: h };
        }

        function drawPatternScriptCard(cfg) {
            const x = cfg.x;
            const ry = cfg.y;
            const w = cfg.w;
            const midX = x + w / 2;
            const rawLines = String(cfg.script || '').split(/\r?\n/).map(function (l) {
                return l.trim();
            }).filter(Boolean);
            const previewLines = rawLines.slice(0, 3).map(function (l) {
                return trunc(l, 58);
            });
            const hasMore = rawLines.length > 3;
            const lineCount = previewLines.length > 0 ? previewLines.length : 1;
            const h = 44 + (lineCount * 14) + (hasMore ? 14 : 0);
            const nodeId = cfg.nodeId || regNode({
                title: 'Pattern (JS) Evaluation Script',
                hook: 'Evaluated every 1s while window is open',
                action: 'Evaluates events[] in window',
                script: String(cfg.script || '').trim() || '(Empty script)',
                section: 'script'
            });

            let s = '<g class="cep-fc-node is-default" data-fc-node-id="' + nodeId + '" data-section="script">';
            s += '<title>Click to view complete Pattern (JS) script</title>';
            s += '<rect x="' + x + '" y="' + ry + '" width="' + w + '" height="' + h + '" rx="8" class="cep-fc-shape"/>';
            s += '<text x="' + midX + '" y="' + (ry + 18) + '" text-anchor="middle" class="cep-fc-title">Pattern Script (1s evaluation loop)</text>';
            s += '<line x1="' + (x + 14) + '" y1="' + (ry + 25) + '" x2="' + (x + w - 14) + '" y2="' + (ry + 25) + '" class="cep-fc-divider"/>';

            let ty = ry + 40;
            if (previewLines.length === 0) {
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-code-line">(Empty script)</text>';
                ty += 14;
            } else {
                previewLines.forEach(function (pl) {
                    s += '<text x="' + (x + 16) + '" y="' + ty + '" text-anchor="start" class="cep-fc-code-line">' + esc(pl) + '</text>';
                    ty += 14;
                });
            }
            if (hasMore) {
                s += '<text x="' + midX + '" y="' + ty + '" text-anchor="middle" class="cep-fc-sub">+ ' + (rawLines.length - 3) + ' more lines \u00b7 Click card to inspect</text>';
            }
            s += '</g>';
            return { svg: s, h: h };
        }

        function drawSimpleDiamond(cfg) {
            const gcx = cfg.cx;
            const dcy = cfg.cy;
            const hw = cfg.w / 2;
            const hh = cfg.h / 2;
            const pts = gcx + ',' + (dcy - hh) + ' ' + (gcx + hw) + ',' + dcy + ' ' + gcx + ',' + (dcy + hh) + ' ' + (gcx - hw) + ',' + dcy;
            let s = '<g class="cep-fc-node is-diamond"' + (cfg.nodeId ? (' data-fc-node-id="' + cfg.nodeId + '"') : '') + (cfg.section ? (' data-section="' + esc(cfg.section) + '"') : '') + '>';
            s += '<title>' + esc(cfg.line1 + (cfg.line2 ? (' \u2014 ' + cfg.line2) : '')) + '</title>';
            s += '<polygon points="' + pts + '" class="cep-fc-shape"/>';
            s += '<text x="' + gcx + '" y="' + (cfg.line2 ? dcy - 4 : dcy + 4) + '" text-anchor="middle" class="cep-fc-diamond-title">' + esc(cfg.line1) + '</text>';
            if (cfg.line2) {
                s += '<text x="' + gcx + '" y="' + (dcy + 11) + '" text-anchor="middle" class="cep-fc-diamond-sub">' + esc(cfg.line2) + '</text>';
            }
            s += '</g>';
            return s;
        }

        // Stage 0: Entry Filter (lists ALL rule conditions & logic unabridged)
        const entryCondInfo = buildConditionLines(conds, rule.evaltype, rule.formula, false);
        const flowSummary = isStop ? 'Stop after this rule' : 'Continue to next rule';
        const entryCard = drawEntryCard({
            x: cx - 210,
            y: y,
            w: 420,
            condInfo: entryCondInfo,
            flowLabel: flowSummary
        });
        parts.push(entryCard.svg);
        y += entryCard.h;

        // Stage 1: Before the Window (WHEN_EVENT_OCCURRED)
        let unconditionalDiscard = false;
        if (stage1Ops.length > 0) {
            parts.push(drawEdge('M ' + cx + ' ' + y + ' L ' + cx + ' ' + (y + 28), { stroke: 'var(--cep-fc-primary)', marker: 'primary' }));
            y += 30;

            const s1StartY = y;
            const s1InnerParts = [];
            let s1FallthroughX = cx;
            let s1FallthroughY = y;
            y += 24;

            stage1Ops.forEach(function (item, idx) {
                const op = item.op;
                const act = parseInt(op.action, 10);
                const condInfo = buildConditionLines(op.conditions, op.evaltype, op.formula, true);
                const scopeInfo = buildScopeInfo(op);
                const isDiscard = (act === 0);
                const nodeId = regNode(buildOpDetail(op, item.opIndex));

                if (condInfo.rawList.length > 0) {
                    const dcx = cx - 70;
                    const gate = drawDecisionGate({
                        cx: dcx,
                        y: y,
                        maxW: 264,
                        condInfo: condInfo,
                        title: condInfo.fullText,
                        opIndex: item.opIndex,
                        nodeId: nodeId
                    });
                    s1InnerParts.push(gate.svg);

                    const actW = 248;
                    const actCard = drawActionCard({
                        x: gate.rightX + 68,
                        y: y + 4,
                        w: actW,
                        title: formatActionText(op),
                        sub: isDiscard ? 'Not saved to database' : '',
                        scopeInfo: isDiscard ? null : scopeInfo,
                        alwaysShowTarget: !isDiscard,
                        cls: isDiscard ? 'is-danger' : 'is-action',
                        badge: 'Event occurred',
                        badgeCls: 'is-primary',
                        opIndex: item.opIndex,
                        nodeId: nodeId
                    });
                    const arrowY = Math.min(gate.cy, y + 4 + actCard.h / 2);
                    s1InnerParts.push(drawEdge('M ' + gate.rightX + ' ' + gate.cy + ' L ' + (gate.rightX + 66) + ' ' + arrowY, {
                        stroke: isDiscard ? 'var(--cep-fc-danger)' : 'var(--cep-fc-success)',
                        marker: isDiscard ? 'danger' : 'success',
                        label: 'Yes',
                        lx: gate.rightX + 33,
                        ly: (gate.cy + arrowY) / 2
                    }));
                    s1InnerParts.push(actCard.svg);

                    const blockBottom = Math.max(gate.bottomY, y + 4 + actCard.h);
                    s1InnerParts.push(drawEdge('M ' + dcx + ' ' + gate.bottomY + ' L ' + dcx + ' ' + (blockBottom + 26), {
                        stroke: 'var(--cep-fc-muted)',
                        marker: 'muted',
                        label: 'No',
                        lx: dcx,
                        ly: gate.bottomY + 14
                    }));
                    s1FallthroughX = dcx;
                    s1FallthroughY = blockBottom + 28;
                    y = blockBottom + 28;
                } else {
                    if (idx > 0 && s1FallthroughX !== cx) {
                        s1InnerParts.push(drawEdge('M ' + s1FallthroughX + ' ' + y + ' L ' + cx + ' ' + y, {
                            stroke: 'var(--cep-fc-muted)', marker: 'none'
                        }));
                    }
                    if (isDiscard) {
                        unconditionalDiscard = true;
                    }
                    const actCard = drawActionCard({
                        x: cx - 165,
                        y: y + 6,
                        w: 330,
                        title: formatActionText(op),
                        sub: isDiscard ? 'Dropped before database persistence' : '',
                        scopeInfo: isDiscard ? null : scopeInfo,
                        alwaysShowTarget: !isDiscard,
                        cls: isDiscard ? 'is-danger' : 'is-action',
                        badge: 'Event occurred',
                        badgeCls: 'is-primary',
                        opIndex: item.opIndex,
                        nodeId: nodeId
                    });
                    s1InnerParts.push(actCard.svg);
                    s1FallthroughX = cx;
                    s1FallthroughY = y + 6 + actCard.h;
                    if (!isDiscard && idx < stage1Ops.length - 1) {
                        s1InnerParts.push(drawEdge('M ' + cx + ' ' + s1FallthroughY + ' L ' + cx + ' ' + (s1FallthroughY + 20), {
                            stroke: 'var(--cep-fc-muted)', marker: 'muted'
                        }));
                        y = s1FallthroughY + 22;
                    } else {
                        y = s1FallthroughY + 10;
                    }
                }
            });

            const s1H = Math.max(66, y - s1StartY + 8);
            parts.push('<g class="cep-fc-stage-group"><rect x="' + frameX + '" y="' + s1StartY + '" width="' + frameW + '" height="' + s1H + '" rx="10" class="cep-fc-frame is-stage1"/>' +
                '<rect x="' + (frameX + 14) + '" y="' + (s1StartY - 10) + '" width="180" height="20" rx="5" class="cep-fc-badge-bg is-primary"/>' +
                '<text x="' + (frameX + 104) + '" y="' + (s1StartY + 4) + '" text-anchor="middle" class="cep-fc-badge-txt is-solid">BEFORE THE WINDOW</text></g>');
            parts.push(s1InnerParts.join(''));
            y = s1StartY + s1H;

            if (unconditionalDiscard) {
                parts.push(drawEdge('M ' + s1FallthroughX + ' ' + y + ' L ' + cx + ' ' + (y + 24), {
                    stroke: 'var(--cep-fc-danger)', marker: 'danger'
                }));
                const termCard = drawActionCard({
                    x: cx - 155,
                    y: y + 26,
                    w: 310,
                    rx: 20,
                    title: 'Event Dropped (Not Saved)',
                    sub: 'Rule stopped processing at Before Window stage',
                    cls: 'is-danger'
                });
                parts.push(termCard.svg);
                return { W: W, H: y + 26 + termCard.h + 18, svg: buildSvgShell(W, y + 26 + termCard.h + 18, uid, parts.join('')), nodes: nodeRegistry };
            }

            if (s1FallthroughX !== cx) {
                parts.push(drawEdge('M ' + s1FallthroughX + ' ' + y + ' L ' + cx + ' ' + (y + 14) + ' L ' + cx + ' ' + (y + 30), {
                    stroke: 'var(--cep-fc-primary)', marker: 'primary'
                }));
                y += 32;
            } else {
                parts.push(drawEdge('M ' + cx + ' ' + y + ' L ' + cx + ' ' + (y + 28), { stroke: 'var(--cep-fc-primary)', marker: 'primary' }));
                y += 30;
            }
        } else {
            parts.push(drawEdge('M ' + cx + ' ' + y + ' L ' + cx + ' ' + (y + 28), { stroke: 'var(--cep-fc-primary)', marker: 'primary' }));
            y += 30;
        }

        if (wm === 0) {
            const termCard = drawActionCard({
                x: cx - 155,
                y: y,
                w: 310,
                rx: 20,
                title: 'Saved Directly to Problems',
                sub: 'No active correlation time window',
                cls: 'is-terminal'
            });
            parts.push(termCard.svg);
            y += termCard.h + 18;
            return { W: W, H: y, svg: buildSvgShell(W, y, uid, parts.join('')), nodes: nodeRegistry };
        }

        // Stage 2: Time Window Dashed Frame
        const winStartY = y;
        const winParts = [];

        let modeBanner = 'Sliding';
        if (wm === 1) modeBanner = 'Sliding (Multiple)';
        else if (wm === 2) modeBanner = 'Sliding (Once)';
        else if (wm === 3) modeBanner = 'Cause & symptoms';
        else if (wm === 4) modeBanner = 'Pattern (JS) \u00b7 1s tick';

        const capBadge = capIsMacro ? rawCapStr : (capNum > 0 ? ('Cap ' + capNum) : '');
        const durBadge = wm === 3 ? (dur + ' fixed period') : dur;
        const metaParts = ['ENTERING WINDOW', modeBanner, durBadge];
        if (capBadge) metaParts.push(capBadge);
        metaParts.push('Group: ' + grpLabel);
        const metaLine = metaParts.join(' \u00b7 ');
        const winConfigNodeId = regNode({
            title: 'Time Window Settings',
            hook: modeBanner,
            action: 'Duration: ' + durBadge + (capBadge ? (' · Capacity: ' + capBadge) : ' · Unlimited capacity'),
            logicLabel: 'Grouping: ' + grpLabel,
            conditions: rule.event_count_tag ? ['Event count tag: ' + rule.event_count_tag] : [],
            section: 'window'
        });

        let overflowOrigin = null;

        if (useParallelCauseLayout) {
            const colLCx = 195;
            const colRCx = 565;
            const rankCy = winStartY + 56;

            winParts.push(drawSimpleDiamond({
                cx: cx, cy: rankCy, w: 244, h: 68,
                line1: '1st event in window?',
                line2: '(Cause / Symptom Ranker)',
                section: 'window',
                nodeId: winConfigNodeId
            }));

            winParts.push(drawEdge('M ' + (cx - 122) + ' ' + rankCy + ' L ' + colLCx + ' ' + rankCy + ' L ' + colLCx + ' ' + (winStartY + 100), {
                stroke: 'var(--cep-fc-primary)', marker: 'primary', label: 'Yes (#1 \u00b7 Cause)', lx: colLCx + 15, ly: rankCy - 17
            }));
            const rankCauseCard = drawActionCard({
                x: colLCx - 122,
                y: winStartY + 102,
                w: 244,
                minH: 44,
                title: '[C] Ranked Cause',
                sub: rule.event_count_tag ? ('Count tag: ' + rule.event_count_tag) : 'Symptom rank = No (Visible)',
                cls: 'is-entry',
                section: 'window',
                nodeId: winConfigNodeId
            });
            winParts.push(rankCauseCard.svg);

            winParts.push(drawEdge('M ' + (cx + 122) + ' ' + rankCy + ' L ' + colRCx + ' ' + rankCy + ' L ' + colRCx + ' ' + (winStartY + 100), {
                stroke: 'var(--cep-fc-success)', marker: 'success', label: 'No (#2+ \u00b7 Symptom)', lx: colRCx - 15, ly: rankCy - 17
            }));
            const rankSymCard = drawActionCard({
                x: colRCx - 122,
                y: winStartY + 102,
                w: 244,
                minH: 44,
                title: '[S] Ranked Symptom of #1',
                sub: 'Symptom rank = Yes (Linked)',
                cls: 'is-action',
                section: 'window',
                nodeId: winConfigNodeId
            });
            winParts.push(rankSymCard.svg);

            let curLY = winStartY + 102 + rankCauseCard.h;
            let curRY = winStartY + 102 + rankSymCard.h;
            const deferredNoL = [];
            const deferredNoR = [];

            if (causeOps.length === 0) {
                deferredNoL.push({ straightX: colLCx, fromY: curLY });
            } else {
                causeOps.forEach(function (item, idx) {
                    const op = item.op;
                    const act = parseInt(op.action, 10);
                    const condExcl = buildConditionLines(op.conditions, op.evaltype, op.formula, true, 33);
                    const scopeInfo = buildScopeInfo(op);
                    const badgeLbl = 'Event added #' + (++entryBadgeSeq);
                    const nodeId = regNode(buildOpDetail(op, item.opIndex));

                    winParts.push(drawEdge('M ' + colLCx + ' ' + curLY + ' L ' + colLCx + ' ' + (curLY + 26), {
                        stroke: 'var(--cep-fc-muted)', marker: 'muted'
                    }));
                    curLY += 28;

                    if (condExcl.rawList.length > 0) {
                        const gate = drawDecisionGate({
                            cx: colLCx,
                            y: curLY,
                            maxW: 232,
                            condInfo: condExcl,
                            title: condExcl.fullText,
                            opIndex: item.opIndex,
                            nodeId: nodeId
                        });
                        winParts.push(gate.svg);

                        winParts.push(drawEdge('M ' + colLCx + ' ' + gate.bottomY + ' L ' + colLCx + ' ' + (gate.bottomY + 34), {
                            stroke: act === 2 ? 'var(--cep-fc-warn)' : (act === 0 ? 'var(--cep-fc-danger)' : 'var(--cep-fc-success)'),
                            marker: act === 2 ? 'warn' : (act === 0 ? 'danger' : 'success'),
                            label: 'Yes',
                            lx: colLCx,
                            ly: gate.bottomY + 17
                        }));

                        const actCard = drawActionCard({
                            x: colLCx - 125,
                            y: gate.bottomY + 36,
                            w: 250,
                            title: formatActionText(op),
                            scopeInfo: scopeInfo,
                            alwaysShowTarget: true,
                            cls: act === 0 ? 'is-danger' : (act === 2 ? 'is-warn' : 'is-action'),
                            badge: badgeLbl,
                            badgeCls: 'is-primary',
                            opIndex: item.opIndex,
                            nodeId: nodeId
                        });
                        winParts.push(actCard.svg);
                        curLY = gate.bottomY + 36 + actCard.h;
                        if (act === 2) {
                            closeWindowSources.push({ x: colLCx - 75, y: curLY, side: 'left' });
                        } else if (act !== 0 && act !== 1) {
                            deferredNoL.push({ straightX: 220, fromY: curLY });
                        }
                        deferredNoL.push({
                            fromX: gate.rightX,
                            fromY: gate.cy,
                            turnX: 332,
                            labelY: gate.cy + 36,
                            invLabel: idx === 0 ? deriveInverseTagLabel(op, 33) : 'No'
                        });
                    } else {
                        const actCard = drawActionCard({
                            x: colLCx - 125,
                            y: curLY,
                            w: 250,
                            title: formatActionText(op),
                            scopeInfo: scopeInfo,
                            alwaysShowTarget: true,
                            cls: act === 0 ? 'is-danger' : (act === 2 ? 'is-warn' : 'is-action'),
                            badge: badgeLbl,
                            badgeCls: 'is-primary',
                            opIndex: item.opIndex,
                            nodeId: nodeId
                        });
                        winParts.push(actCard.svg);
                        curLY += actCard.h;
                        if (act === 2) {
                            closeWindowSources.push({ x: colLCx - 75, y: curLY, side: 'left' });
                        } else if (act !== 0 && act !== 1) {
                            deferredNoL.push({ straightX: 220, fromY: curLY });
                        }
                    }
                });
            }

            if (symptomOps.length === 0) {
                deferredNoR.push({ straightX: colRCx, fromY: curRY });
            } else {
                symptomOps.forEach(function (item) {
                    const op = item.op;
                    const act = parseInt(op.action, 10);
                    const condExcl = buildConditionLines(op.conditions, op.evaltype, op.formula, true, 33);
                    const scopeInfo = buildScopeInfo(op);
                    const badgeLbl = 'Event added #' + (++entryBadgeSeq);
                    const nodeId = regNode(buildOpDetail(op, item.opIndex));

                    winParts.push(drawEdge('M ' + colRCx + ' ' + curRY + ' L ' + colRCx + ' ' + (curRY + 26), {
                        stroke: 'var(--cep-fc-muted)', marker: 'muted'
                    }));
                    curRY += 28;

                    if (condExcl.rawList.length > 0) {
                        const gate = drawDecisionGate({
                            cx: colRCx,
                            y: curRY,
                            maxW: 232,
                            condInfo: condExcl,
                            title: condExcl.fullText,
                            opIndex: item.opIndex,
                            nodeId: nodeId
                        });
                        winParts.push(gate.svg);

                        winParts.push(drawEdge('M ' + colRCx + ' ' + gate.bottomY + ' L ' + colRCx + ' ' + (gate.bottomY + 34), {
                            stroke: act === 2 ? 'var(--cep-fc-warn)' : (act === 0 ? 'var(--cep-fc-danger)' : 'var(--cep-fc-success)'),
                            marker: act === 2 ? 'warn' : (act === 0 ? 'danger' : 'success'),
                            label: 'Yes',
                            lx: colRCx,
                            ly: gate.bottomY + 17
                        }));

                        const actCard = drawActionCard({
                            x: colRCx - 125,
                            y: gate.bottomY + 36,
                            w: 250,
                            title: formatActionText(op),
                            scopeInfo: scopeInfo,
                            alwaysShowTarget: true,
                            cls: act === 0 ? 'is-danger' : (act === 2 ? 'is-warn' : 'is-action'),
                            badge: badgeLbl,
                            badgeCls: 'is-primary',
                            opIndex: item.opIndex,
                            nodeId: nodeId
                        });
                        winParts.push(actCard.svg);
                        curRY = gate.bottomY + 36 + actCard.h;
                        if (act === 2) {
                            closeWindowSources.push({ x: colRCx + 125, y: gate.bottomY + 36 + actCard.h / 2, side: 'right', isRightEdge: true });
                        } else if (act !== 0 && act !== 1) {
                            deferredNoR.push({ straightX: 548, fromY: curRY, isRetainedAction: true });
                        }
                        deferredNoR.push({
                            fromX: gate.leftX,
                            fromY: gate.cy,
                            turnX: 436,
                            labelY: gate.cy + 36
                        });
                    } else {
                        const actCard = drawActionCard({
                            x: colRCx - 125,
                            y: curRY,
                            w: 250,
                            title: formatActionText(op),
                            scopeInfo: scopeInfo,
                            alwaysShowTarget: true,
                            cls: act === 0 ? 'is-danger' : (act === 2 ? 'is-warn' : 'is-action'),
                            badge: badgeLbl,
                            badgeCls: 'is-primary',
                            opIndex: item.opIndex,
                            nodeId: nodeId
                        });
                        winParts.push(actCard.svg);
                        curRY += actCard.h;
                        if (act === 2) {
                            closeWindowSources.push({ x: colRCx + 125, y: curRY - actCard.h / 2, side: 'right', isRightEdge: true });
                        } else if (act !== 0 && act !== 1) {
                            deferredNoR.push({ straightX: 548, fromY: curRY, isRetainedAction: true });
                        }
                    }
                });
            }

            const heldY = Math.max(curLY, curRY) + 54;
            const heldCauseCard = drawActionCard({
                x: 176, y: heldY, w: 192, minH: 44,
                title: 'Held as Cause #1', sub: 'Visible in window', cls: 'is-entry',
                section: 'window', nodeId: winConfigNodeId
            });
            const heldSymCard = drawActionCard({
                x: 400, y: heldY, w: 192, minH: 44,
                title: 'Held as Symptom', sub: 'Tracked until window closes', cls: 'is-default',
                section: 'window', nodeId: winConfigNodeId
            });
            winParts.push(heldCauseCard.svg);
            winParts.push(heldSymCard.svg);

            let noLDrawn = false;
            deferredNoL.forEach(function (b) {
                if (b.straightX !== undefined) {
                    winParts.push(drawEdge('M ' + b.straightX + ' ' + b.fromY + ' L ' + b.straightX + ' ' + (heldY - 2), {
                        stroke: 'var(--cep-fc-primary)', marker: 'primary'
                    }));
                } else {
                    const edgeLbl = !noLDrawn ? (b.invLabel || 'No') : '';
                    noLDrawn = true;
                    winParts.push(drawEdge('M ' + b.fromX + ' ' + b.fromY + ' L ' + b.turnX + ' ' + b.fromY + ' L ' + b.turnX + ' ' + (heldY - 2), {
                        stroke: 'var(--cep-fc-primary)', marker: 'primary',
                        label: edgeLbl,
                        lx: b.turnX,
                        ly: (edgeLbl && edgeLbl.length > 4) ? (heldY - 26) : b.labelY
                    }));
                }
            });

            let noRDrawn = false;
            deferredNoR.forEach(function (b) {
                if (b.straightX !== undefined) {
                    winParts.push(drawEdge('M ' + b.straightX + ' ' + b.fromY + ' L ' + b.straightX + ' ' + (heldY - 2), {
                        stroke: b.isRetainedAction ? 'var(--cep-fc-success)' : 'var(--cep-fc-muted)',
                        marker: b.isRetainedAction ? 'success' : 'muted'
                    }));
                } else {
                    const edgeLbl = !noRDrawn ? 'No' : '';
                    noRDrawn = true;
                    winParts.push(drawEdge('M ' + b.fromX + ' ' + b.fromY + ' L ' + b.turnX + ' ' + b.fromY + ' L ' + b.turnX + ' ' + (heldY - 2), {
                        stroke: 'var(--cep-fc-muted)', marker: 'muted',
                        label: edgeLbl, lx: b.turnX, ly: b.labelY
                    }));
                }
            });

            y = heldY + Math.max(heldCauseCard.h, heldSymCard.h) + 14;
        } else {
            y = winStartY + 26;

            if (hasCap) {
                const dcy = y + 34;
                const capExpr = capIsMacro ? rawCapStr : String(capNum);
                winParts.push(drawSimpleDiamond({
                    cx: cx, cy: dcy, w: 260, h: 68,
                    line1: 'Capacity full (> ' + capExpr + ')?',
                    line2: 'Admission check',
                    section: 'window',
                    nodeId: winConfigNodeId
                }));
                overflowOrigin = { x: cx + 130, y: dcy };
                winParts.push(drawEdge('M ' + cx + ' ' + (dcy + 34) + ' L ' + cx + ' ' + (dcy + 68), {
                    stroke: 'var(--cep-fc-success)', marker: 'success', label: 'No (\u2264 Cap)', lx: cx, ly: dcy + 50
                }));
                y = dcy + 70;
            }

            if (wm === 3) {
                const dcy = y + 34;
                winParts.push(drawSimpleDiamond({
                    cx: cx, cy: dcy, w: 244, h: 68,
                    line1: '1st event in window?',
                    line2: '(Cause / Symptom Ranker)',
                    section: 'window',
                    nodeId: winConfigNodeId
                }));
                winParts.push(drawEdge('M ' + (cx - 122) + ' ' + dcy + ' L ' + (cx - 158) + ' ' + dcy + ' L ' + (cx - 158) + ' ' + (dcy + 46), {
                    stroke: 'var(--cep-fc-primary)', marker: 'primary', label: 'Yes (#1)', lx: cx - 158, ly: dcy - 12
                }));
                const cBox = drawActionCard({
                    x: cx - 258, y: dcy + 48, w: 200, minH: 46,
                    title: '[C] Ranked Cause',
                    sub: rule.event_count_tag ? ('Count tag: ' + rule.event_count_tag) : 'Symptom rank = No (Visible)',
                    cls: 'is-entry'
                });
                winParts.push(cBox.svg);

                winParts.push(drawEdge('M ' + (cx + 122) + ' ' + dcy + ' L ' + (cx + 158) + ' ' + dcy + ' L ' + (cx + 158) + ' ' + (dcy + 46), {
                    stroke: 'var(--cep-fc-success)', marker: 'success', label: 'No (#2+)', lx: cx + 158, ly: dcy - 12
                }));
                const sBox = drawActionCard({
                    x: cx + 58, y: dcy + 48, w: 200, minH: 46,
                    title: '[S] Ranked Symptom of #1',
                    sub: 'Symptom rank = Yes (Linked)',
                    cls: 'is-action'
                });
                winParts.push(sBox.svg);

                const rankBottom = dcy + 48 + Math.max(cBox.h, sBox.h);
                const firstSharedOp = sharedStage2Ops.length > 0 ? sharedStage2Ops[0].op : null;
                const firstSharedEw = firstSharedOp ? (parseInt(firstSharedOp.execute_when, 10) || 1) : 1;
                const firstSharedCond = firstSharedOp && firstSharedEw !== 4 && firstSharedEw !== 3 &&
                    buildConditionLines(firstSharedOp.conditions, firstSharedOp.evaltype, firstSharedOp.formula, true).rawList.length > 0;
                const mergeTargetX = (wm !== 4 && firstSharedCond) ? (cx - 70) : cx;
                const mergeY = rankBottom + 18;
                winParts.push(drawEdge('M ' + (cx - 158) + ' ' + (dcy + 48 + cBox.h) + ' L ' + (cx - 158) + ' ' + mergeY + ' L ' + (cx + 158) + ' ' + mergeY, {
                    stroke: 'var(--cep-fc-muted)', marker: 'none'
                }));
                winParts.push(drawEdge('M ' + (cx + 158) + ' ' + (dcy + 48 + sBox.h) + ' L ' + (cx + 158) + ' ' + mergeY, {
                    stroke: 'var(--cep-fc-muted)', marker: 'none'
                }));
                winParts.push(drawEdge('M ' + mergeTargetX + ' ' + mergeY + ' L ' + mergeTargetX + ' ' + (mergeY + 18), {
                    stroke: 'var(--cep-fc-muted)', marker: 'muted'
                }));
                y = mergeY + 20;
            }

            if (wm === 4) {
                const jsCard = drawPatternScriptCard({
                    x: cx - 220,
                    y: y,
                    w: 440,
                    script: rule.script
                });
                winParts.push(jsCard.svg);
                y += jsCard.h;
                if (sharedStage2Ops.length > 0) {
                    winParts.push(drawEdge('M ' + cx + ' ' + y + ' L ' + cx + ' ' + (y + 22), {
                        stroke: 'var(--cep-fc-muted)', marker: 'muted'
                    }));
                    y += 24;
                } else {
                    y += 12;
                }
            }

            if (sharedStage2Ops.length === 0) {
                const heldCard = drawActionCard({
                    x: cx - 170, y: y, w: 340, minH: 46,
                    title: 'Held in Window',
                    sub: 'No Entering the Window operation configured',
                    cls: 'is-default'
                });
                winParts.push(heldCard.svg);
                y += heldCard.h + 12;
            }
        }

        let openFallthroughX = null;
        sharedStage2Ops.forEach(function (item, sIdx) {
            const op = item.op;
            const ew = parseInt(op.execute_when, 10) || 1;
            const act = parseInt(op.action, 10);
            const condInfo = buildConditionLines(op.conditions, op.evaltype, op.formula, true);
            const scopeInfo = buildScopeInfo(op);
            const badgeText = (ew === 4) ? 'Pattern matched' : (ew === 3 ? 'Window closed' : ('Event added #' + (++entryBadgeSeq)));
            const badgeCls = (ew === 4) ? 'is-success' : 'is-primary';
            const isDiscard = (act === 0);
            const execFilterIgnored = (ew === 4 || ew === 3) && condInfo.rawList.length > 0;
            const nodeId = regNode(buildOpDetail(op, item.opIndex));

            if (sIdx > 0) {
                winParts.push(drawEdge('M ' + (openFallthroughX || cx) + ' ' + y + ' L ' + (openFallthroughX || cx) + ' ' + (y + 22), {
                    stroke: 'var(--cep-fc-muted)', marker: 'muted'
                }));
                y += 24;
            }

            if (condInfo.rawList.length > 0 && !execFilterIgnored) {
                const dcx = cx - 70;
                const gate = drawDecisionGate({
                    cx: dcx,
                    y: y,
                    maxW: 264,
                    condInfo: condInfo,
                    title: condInfo.fullText,
                    opIndex: item.opIndex,
                    nodeId: nodeId
                });
                winParts.push(gate.svg);

                const boxX = gate.rightX + 68;
                const boxW = 248;
                const actCard = drawActionCard({
                    x: boxX,
                    y: y + 4,
                    w: boxW,
                    title: formatActionText(op),
                    sub: isDiscard ? 'Discarded inside window' : '',
                    scopeInfo: scopeInfo,
                    alwaysShowTarget: !isDiscard,
                    cls: isDiscard ? 'is-danger' : (act === 2 ? 'is-warn' : 'is-action'),
                    badge: badgeText,
                    badgeCls: badgeCls,
                    opIndex: item.opIndex,
                    nodeId: nodeId
                });
                const arrowY = Math.min(gate.cy, y + 4 + actCard.h / 2);
                winParts.push(drawEdge('M ' + gate.rightX + ' ' + gate.cy + ' L ' + (boxX - 2) + ' ' + arrowY, {
                    stroke: isDiscard ? 'var(--cep-fc-danger)' : (act === 2 ? 'var(--cep-fc-warn)' : 'var(--cep-fc-success)'),
                    marker: isDiscard ? 'danger' : (act === 2 ? 'warn' : 'success'),
                    label: 'Yes',
                    lx: (gate.rightX + boxX) / 2,
                    ly: (gate.cy + arrowY) / 2
                }));
                winParts.push(actCard.svg);

                if (act === 2) {
                    closeWindowSources.push({ x: boxX + boxW, y: y + 4 + actCard.h / 2, side: 'right', isRightEdge: true });
                }

                const blockBottom = Math.max(gate.bottomY, y + 4 + actCard.h);
                winParts.push(drawEdge('M ' + dcx + ' ' + gate.bottomY + ' L ' + dcx + ' ' + (blockBottom + 24), {
                    stroke: 'var(--cep-fc-muted)', marker: 'muted',
                    label: 'No', lx: dcx, ly: gate.bottomY + 13
                }));
                openFallthroughX = dcx;
                y = blockBottom + 26;
            } else {
                const boxW = 356;
                const boxX = cx - boxW / 2;
                const hookName = (ew === 4) ? 'Pattern matched' : 'Window closed';
                const cardSub = execFilterIgnored
                    ? ('Note: Execute filter ignored on ' + hookName + ' (use Target)')
                    : (isDiscard ? 'Discarded inside window' : '');
                const actCard = drawActionCard({
                    x: boxX,
                    y: y + 4,
                    w: boxW,
                    title: formatActionText(op),
                    sub: cardSub,
                    scopeInfo: scopeInfo,
                    alwaysShowTarget: !isDiscard,
                    cls: isDiscard ? 'is-danger' : (act === 2 ? 'is-warn' : 'is-action'),
                    badge: badgeText,
                    badgeCls: badgeCls,
                    opIndex: item.opIndex,
                    nodeId: nodeId
                });
                winParts.push(actCard.svg);
                y = y + 4 + actCard.h + 10;
                if (act === 2) {
                    closeWindowSources.push({ x: boxX + boxW, y: y - 10 - actCard.h / 2, side: 'right', isRightEdge: true });
                }
                openFallthroughX = null;
            }
        });

        // Connect any open conditional fallthrough into a clean Held in Window resting node
        if (openFallthroughX !== null) {
            const heldRest = drawActionCard({
                x: openFallthroughX - 110,
                y: y,
                w: 220,
                minH: 42,
                title: 'Held in Window',
                sub: 'Remains open until exit condition',
                cls: 'is-default'
            });
            winParts.push(heldRest.svg);
            y += heldRest.h + 12;
        }

        const winH = Math.max(96, y - winStartY + 10);
        const hdrText = trunc(metaLine, 94);
        const hdrWidth = Math.min(frameW - 28, Math.max(360, hdrText.length * 6.0 + 30));
        parts.push('<g class="cep-fc-stage-group" data-fc-node-id="' + winConfigNodeId + '" data-section="window">' +
            '<title>' + esc(metaLine) + '</title>' +
            '<rect x="' + frameX + '" y="' + winStartY + '" width="' + frameW + '" height="' + winH + '" rx="10" class="cep-fc-frame is-stage2"/>' +
            '<rect x="' + (frameX + 14) + '" y="' + (winStartY - 10) + '" width="' + hdrWidth + '" height="20" rx="5" class="cep-fc-badge-bg is-primary"/>' +
            '<text x="' + (frameX + 14 + hdrWidth / 2) + '" y="' + (winStartY + 4) + '" text-anchor="middle" class="cep-fc-badge-txt is-solid">' + esc(hdrText) + '</text></g>');
        parts.push(winParts.join(''));
        const winBottomY = winStartY + winH;
        y = winBottomY;

        // Stage 3: Vertical Converging Pipeline OR Parallel Exit Lanes
        const hasRecoveryCloseWindow = closedOps.some(function (it) {
            return parseInt(it.op.action, 10) === 2;
        }) && (windowClosedOps.length > 0 || hasCloseWindowOp || wm === 3) && evictedOps.length === 0 && !hasCap;

        if (hasRecoveryCloseWindow) {
            const recCx = (wm === 3) ? 278 : 316;
            parts.push(drawEdge('M ' + recCx + ' ' + winBottomY + ' L ' + recCx + ' ' + (winBottomY + 42), {
                stroke: 'var(--cep-fc-success)', marker: 'success', label: 'Event closed (Recovery)', lx: recCx, ly: winBottomY + 21
            }));

            let recY = winBottomY + 44;
            const recCloseCenters = [];
            closedOps.forEach(function (item) {
                const op = item.op;
                const act = parseInt(op.action, 10);
                const condInfo = buildConditionLines(op.conditions, op.evaltype, op.formula, true);
                const scopeInfo = buildScopeInfo(op);
                const nodeId = regNode(buildOpDetail(op, item.opIndex));

                if (condInfo.rawList.length > 0) {
                    const gate = drawDecisionGate({
                        cx: recCx,
                        y: recY,
                        maxW: 236,
                        condInfo: condInfo,
                        title: condInfo.fullText,
                        opIndex: item.opIndex,
                        nodeId: nodeId
                    });
                    parts.push(gate.svg);

                    const boxX = gate.rightX + 58;
                    const boxW = 216;
                    const actCard = drawActionCard({
                        x: boxX,
                        y: recY + 4,
                        w: boxW,
                        minH: 48,
                        title: formatActionText(op),
                        scopeInfo: scopeInfo,
                        alwaysShowTarget: true,
                        cls: act === 2 ? 'is-warn' : 'is-action',
                        badge: 'Event closed',
                        badgeCls: 'is-success',
                        opIndex: item.opIndex,
                        nodeId: nodeId
                    });
                    const arrowY = Math.min(gate.cy, recY + 4 + actCard.h / 2);
                    parts.push(drawEdge('M ' + gate.rightX + ' ' + gate.cy + ' L ' + (boxX - 2) + ' ' + arrowY, {
                        stroke: act === 2 ? 'var(--cep-fc-warn)' : 'var(--cep-fc-success)',
                        marker: act === 2 ? 'warn' : 'success',
                        label: 'Yes',
                        lx: (gate.rightX + boxX) / 2,
                        ly: (gate.cy + arrowY) / 2
                    }));
                    parts.push(actCard.svg);
                    if (act === 2) {
                        recCloseCenters.push({ x: boxX + boxW / 2, y: recY + 4 + actCard.h });
                    }
                    recY = Math.max(gate.bottomY, recY + 4 + actCard.h) + 22;
                } else {
                    const boxW = 260;
                    const actCard = drawActionCard({
                        x: recCx - boxW / 2,
                        y: recY,
                        w: boxW,
                        minH: 48,
                        title: formatActionText(op),
                        scopeInfo: scopeInfo,
                        alwaysShowTarget: true,
                        cls: act === 2 ? 'is-warn' : 'is-action',
                        badge: 'Event closed',
                        badgeCls: 'is-success',
                        opIndex: item.opIndex,
                        nodeId: nodeId
                    });
                    parts.push(actCard.svg);
                    if (act === 2) {
                        recCloseCenters.push({ x: recCx, y: recY + actCard.h });
                    }
                    recY += actCard.h + 22;
                }
            });

            const closeCardX = (wm === 3) ? 214 : 228;
            const closeCardW = 420;
            const closeCardY = recY + 18;

            recCloseCenters.forEach(function (src) {
                parts.push(drawEdge('M ' + src.x + ' ' + src.y + ' L ' + src.x + ' ' + (closeCardY - 2), {
                    stroke: 'var(--cep-fc-warn)', marker: 'warn', dashed: true
                }));
            });

            if (windowClosedOps.length === 0) {
                const emptyWc = drawActionCard({
                    x: closeCardX, y: closeCardY, w: closeCardW, minH: 64,
                    title: 'Window closed \u2192 Leaves window cleanly',
                    sub: wm === 3 ? ('Fixed tumbling period (' + dur + ')') : 'Triggered only on manual Close (window)',
                    cls: 'is-default',
                    badge: 'Window closed',
                    badgeCls: 'is-warn'
                });
                parts.push(emptyWc.svg);
                y = closeCardY + emptyWc.h + 14;
            } else {
                const firstWc = windowClosedOps[0];
                const wcCond = buildConditionLines(firstWc.op.conditions, firstWc.op.evaltype, firstWc.op.formula, true);
                const wcScope = buildScopeInfo(firstWc.op);
                const firstAct = parseInt(firstWc.op.action, 10);
                const wcIgnoredSub = wcCond.rawList.length > 0
                    ? 'Note: Execute filter ignored on Window closed (use Target)'
                    : '';
                const wcNodeId = regNode(buildOpDetail(firstWc.op, firstWc.opIndex, 'Window closed -> ' + formatActionText(firstWc.op)));
                const wcCard = drawActionCard({
                    x: closeCardX,
                    y: closeCardY,
                    w: closeCardW,
                    minH: 66,
                    title: 'Window closed \u2192 ' + formatActionText(firstWc.op),
                    sub: wcIgnoredSub,
                    scopeInfo: wcScope,
                    alwaysShowTarget: true,
                    cls: firstAct === 2 ? 'is-warn' : 'is-action',
                    badge: 'Window closed',
                    badgeCls: 'is-warn',
                    opIndex: firstWc.opIndex,
                    nodeId: wcNodeId
                });
                parts.push(wcCard.svg);

                let tailY = closeCardY + wcCard.h;
                windowClosedOps.slice(1).forEach(function (extraItem) {
                    const eAct = parseInt(extraItem.op.action, 10);
                    const eCond = buildConditionLines(extraItem.op.conditions, extraItem.op.evaltype, extraItem.op.formula, true);
                    const eScope = buildScopeInfo(extraItem.op);
                    const eNodeId = regNode(buildOpDetail(extraItem.op, extraItem.opIndex));
                    const extraCard = drawActionCard({
                        x: closeCardX + 14,
                        y: tailY + 18,
                        w: closeCardW - 28,
                        minH: 54,
                        title: formatActionText(extraItem.op),
                        sub: eCond.rawList.length > 0 ? 'Note: Execute filter ignored on Window closed (use Target)' : '',
                        scopeInfo: eScope,
                        alwaysShowTarget: true,
                        cls: eAct === 2 ? 'is-warn' : 'is-action',
                        opIndex: extraItem.opIndex,
                        nodeId: eNodeId
                    });
                    parts.push(drawEdge('M ' + (closeCardX + closeCardW / 2) + ' ' + tailY + ' L ' + (closeCardX + closeCardW / 2) + ' ' + (tailY + 16), {
                        stroke: 'var(--cep-fc-muted)', marker: 'muted'
                    }));
                    parts.push(extraCard.svg);
                    tailY = tailY + 18 + extraCard.h;
                });
                y = tailY + 16;
            }

            closeWindowSources.forEach(function (src, sIdx) {
                if (src.side === 'left') {
                    const targetY = closeCardY + 24 + (sIdx * 8);
                    parts.push(drawEdge('M ' + src.x + ' ' + src.y + ' L ' + src.x + ' ' + targetY + ' L ' + (closeCardX - 2) + ' ' + targetY, {
                        stroke: 'var(--cep-fc-warn)', marker: 'warn', dashed: true, label: sIdx === 0 ? 'Flush' : '', lx: src.x, ly: winBottomY + 56
                    }));
                } else {
                    const gx = rightGutterX - (sIdx * 6);
                    const targetY = closeCardY + 34 + (sIdx * 8);
                    parts.push(drawEdge(
                        'M ' + src.x + ' ' + src.y + ' L ' + gx + ' ' + src.y + ' L ' + gx + ' ' + targetY + ' L ' + (closeCardX + closeCardW + 2) + ' ' + targetY,
                        { stroke: 'var(--cep-fc-warn)', marker: 'warn', dashed: true }
                    ));
                }
            });

            if (wm === 3) {
                const periodX = useParallelCauseLayout ? 54 : 52;
                const periodEndY = closeCardY + 48;
                parts.push(drawEdge('M ' + periodX + ' ' + winBottomY + ' L ' + periodX + ' ' + periodEndY + ' L ' + (closeCardX - 2) + ' ' + periodEndY, {
                    stroke: 'var(--cep-fc-muted)', marker: 'muted', dashed: true,
                    label: dur + ' Period End', lx: periodX + 76, ly: periodEndY
                }));
            } else {
                const expCard = drawActionCard({
                    x: 28,
                    y: closeCardY + 4,
                    w: 174,
                    minH: 56,
                    title: 'Event evicted',
                    sub: 'Per-event expiry (' + dur + ')',
                    cls: 'is-default',
                    badge: 'Event evicted',
                    badgeCls: 'is-warn'
                });
                parts.push(drawEdge('M 76 ' + winBottomY + ' L 76 ' + (closeCardY + 2), {
                    stroke: 'var(--cep-fc-muted)', marker: 'muted', dashed: true,
                    label: dur + ' Expiry', lx: 76, ly: winBottomY + 34
                }));
                parts.push(expCard.svg);
                y = Math.max(y, closeCardY + 4 + expCard.h + 14);
            }
        } else {
            // Parallel Exit & Recovery Lanes (all lane operations display full conditions & scope filters)
            const lanes = [];
            if (closedOps.length > 0) {
                lanes.push({
                    key: 'recovery',
                    title: 'Event closed',
                    sub: 'On problem recovery',
                    badge: 'Event closed',
                    cls: 'is-action',
                    badgeCls: 'is-success',
                    ops: closedOps
                });
            }
            if (evictedOps.length > 0 || hasCap || wm !== 3) {
                let evSub = 'Per-event expiry (' + dur + ')';
                if (wm === 3 && hasCap) evSub = 'Capacity full (> ' + (capIsMacro ? rawCapStr : capNum) + ')';
                else if (hasCap) evSub = 'Full (> ' + (capIsMacro ? rawCapStr : capNum) + ') or ' + dur + ' expiry';
                lanes.push({
                    key: 'evicted',
                    title: 'Event evicted',
                    sub: evSub,
                    badge: 'Event evicted',
                    cls: 'is-warn',
                    badgeCls: 'is-warn',
                    ops: evictedOps
                });
            }
            if (windowClosedOps.length > 0 || hasCloseWindowOp || wm === 3) {
                lanes.push({
                    key: 'winclosed',
                    title: 'Window closed',
                    sub: wm === 3 ? ('Fixed tumbling period (' + dur + ')') : 'Triggered on Close (window)',
                    badge: 'Window closed',
                    cls: 'is-warn',
                    badgeCls: 'is-warn',
                    ops: windowClosedOps
                });
            }

            if (lanes.length > 0) {
                y += 42;
                const laneCount = lanes.length;
                const gap = 14;
                const usableW = frameW;
                const laneW = Math.floor((usableW - gap * (laneCount - 1)) / laneCount);
                const laneTopY = y;
                const lanePositions = {};
                const stage3CloseSources = [];
                let maxLaneBottom = laneTopY + 74;

                lanes.forEach(function (lane, lIdx) {
                    const lx = frameX + lIdx * (laneW + gap);
                    const lcx = lx + laneW / 2;

                    if (lane.key === 'evicted') {
                        if (overflowOrigin) {
                            const routeY = laneTopY - 24;
                            parts.push(drawEdge(
                                'M ' + overflowOrigin.x + ' ' + overflowOrigin.y + ' L ' + overflowGutterX + ' ' + overflowOrigin.y + ' L ' + overflowGutterX + ' ' + routeY + ' L ' + lcx + ' ' + routeY + ' L ' + lcx + ' ' + laneTopY,
                                { stroke: 'var(--cep-fc-warn)', marker: 'warn', dashed: true, label: 'Overflow', lx: Math.min(732, overflowOrigin.x + 54), ly: overflowOrigin.y - 12 }
                            ));
                        } else {
                            parts.push(drawEdge('M ' + lcx + ' ' + winBottomY + ' L ' + lcx + ' ' + laneTopY, {
                                stroke: 'var(--cep-fc-muted)', marker: 'muted', dashed: true, label: dur + ' expiry', lx: lcx, ly: (winBottomY + laneTopY) / 2
                            }));
                        }
                    } else if (lane.key === 'recovery') {
                        parts.push(drawEdge('M ' + lcx + ' ' + winBottomY + ' L ' + lcx + ' ' + laneTopY, {
                            stroke: 'var(--cep-fc-success)', marker: 'success', label: 'Recovery', lx: lcx, ly: (winBottomY + laneTopY) / 2
                        }));
                    } else if (lane.key === 'winclosed' && !hasCloseWindowOp && wm === 3) {
                        parts.push(drawEdge('M ' + lcx + ' ' + winBottomY + ' L ' + lcx + ' ' + laneTopY, {
                            stroke: 'var(--cep-fc-muted)', marker: 'muted', dashed: true, label: dur + ' Period End', lx: lcx, ly: (winBottomY + laneTopY) / 2
                        }));
                    }

                    const hdrCard = drawActionCard({
                        x: lx, y: laneTopY, w: laneW, minH: 48,
                        title: lane.title, sub: lane.sub, cls: lane.cls,
                        badge: lane.badge || 'Outside Window', badgeCls: lane.badgeCls
                    });
                    parts.push(hdrCard.svg);
                    lanePositions[lane.key] = { x: lx, cx: lcx, top: laneTopY, w: laneW, bottom: laneTopY + hdrCard.h };

                    let opY = laneTopY + hdrCard.h + 12;
                    if (lane.ops.length === 0) {
                        const emptyCard = drawActionCard({
                            x: lx + 6, y: opY, w: laneW - 12, minH: 38,
                            title: 'Leaves window cleanly', cls: 'is-default'
                        });
                        parts.push(drawEdge('M ' + lcx + ' ' + (opY - 12) + ' L ' + lcx + ' ' + opY, {
                            stroke: 'var(--cep-fc-muted)', marker: 'muted'
                        }));
                        parts.push(emptyCard.svg);
                        opY += emptyCard.h;
                    } else {
                        lane.ops.forEach(function (item) {
                            const op = item.op;
                            const act = parseInt(op.action, 10);
                            const opCond = buildConditionLines(op.conditions, op.evaltype, op.formula, true);
                            const opScope = buildScopeInfo(op);
                            const winClosedIgnored = (lane.key === 'winclosed') && opCond.rawList.length > 0;
                            const nodeId = regNode(buildOpDetail(op, item.opIndex));

                            parts.push(drawEdge('M ' + lcx + ' ' + (opY - 12) + ' L ' + lcx + ' ' + opY, {
                                stroke: 'var(--cep-fc-muted)', marker: 'muted'
                            }));
                            const opCard = drawActionCard({
                                x: lx + 4,
                                y: opY,
                                w: laneW - 8,
                                minH: 48,
                                title: formatActionText(op),
                                sub: winClosedIgnored ? 'Note: Execute filter ignored (use Target)' : '',
                                conditionLines: winClosedIgnored ? [] : opCond.rawList.map(function (cl, ci) {
                                    return (ci === 0 ? 'IF: ' : (opCond.logicLabel ? opCond.logicLabel + ' ' : '')) + cl;
                                }),
                                scopeInfo: opScope,
                                alwaysShowTarget: true,
                                cls: act === 2 ? 'is-warn' : 'is-action',
                                opIndex: item.opIndex,
                                nodeId: nodeId
                            });
                            parts.push(opCard.svg);
                            opY += opCard.h;
                            if (act === 2) {
                                stage3CloseSources.push({ x: lcx, y: opY });
                            }
                            opY += 12;
                        });
                    }
                    lanePositions[lane.key].bottom = opY;
                    if (opY > maxLaneBottom) {
                        maxLaneBottom = opY;
                    }
                });

                if (lanePositions.winclosed) {
                    const target = lanePositions.winclosed;
                    closeWindowSources.forEach(function (src, sIdx) {
                        const tx = target.cx;
                        const ty = target.top;
                        const gx = rightGutterX - (sIdx * 6);
                        const entryY = ty - 18 - (sIdx * 4);
                        parts.push(drawEdge(
                            'M ' + src.x + ' ' + src.y + ' L ' + gx + ' ' + src.y + ' L ' + gx + ' ' + entryY + ' L ' + tx + ' ' + entryY + ' L ' + tx + ' ' + ty,
                            { stroke: 'var(--cep-fc-warn)', marker: 'warn', dashed: true }
                        ));
                    });
                    if (stage3CloseSources.length > 0) {
                        const bottomRouteY = maxLaneBottom + 12;
                        stage3CloseSources.forEach(function (src, sIdx) {
                            const rY = bottomRouteY + (sIdx * 8);
                            parts.push(drawEdge(
                                'M ' + src.x + ' ' + src.y + ' L ' + src.x + ' ' + rY + ' L ' + target.cx + ' ' + rY + ' L ' + target.cx + ' ' + target.bottom,
                                { stroke: 'var(--cep-fc-warn)', marker: 'warn', dashed: true }
                            ));
                        });
                        maxLaneBottom += 24 + (stage3CloseSources.length * 8);
                    }
                }

                y = maxLaneBottom + 12;
            }
        }

        return { W: W, H: y + 12, svg: buildSvgShell(W, y + 12, uid, parts.join('')), nodes: nodeRegistry };
    }

    function buildSvgShell(W, H, uid, inner) {
        return '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" class="cep-fc-svg">' +
            '<defs>' +
            '<marker id="' + uid + 'muted" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
            '<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cep-fc-muted)"/></marker>' +
            '<marker id="' + uid + 'primary" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
            '<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cep-fc-primary)"/></marker>' +
            '<marker id="' + uid + 'success" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
            '<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cep-fc-success)"/></marker>' +
            '<marker id="' + uid + 'warn" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
            '<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cep-fc-warn)"/></marker>' +
            '<marker id="' + uid + 'danger" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">' +
            '<path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--cep-fc-danger)"/></marker>' +
            '</defs>' +
            inner +
            '</svg>';
    }

    function defaultResolveNodeLink(meta, rule, ctx) {
        if (!meta) return null;
        const isLb = Boolean(ctx && ctx.isLightbox);
        const rName = rule && rule.name ? String(rule.name).trim() : '';
        let ref = '';
        if (meta.section === 'entry') {
            ref = 'Rule Conditions';
        } else if (meta.section === 'window') {
            ref = 'Time Window Settings';
        } else if (meta.section === 'script') {
            ref = 'Pattern (JS) Script';
        } else if (meta.opIndex !== undefined) {
            ref = 'Operation #' + (meta.opIndex + 1) + (meta.hook ? (' \u00b7 ' + meta.hook) : '');
        }
        return {
            ruleName: rName,
            sourceRef: ref,
            actionLabel: isLb ? 'Jump to rule section \u2197' : 'Highlight in form'
        };
    }

    function triggerNodeCallback(opts, meta) {
        if (!opts || !meta) return false;
        if (typeof opts.onSelectNode === 'function') {
            opts.onSelectNode(meta);
            return true;
        }
        if (meta.opIndex !== undefined && typeof opts.onSelectOp === 'function') {
            opts.onSelectOp(meta.opIndex, meta);
            return true;
        }
        if (meta.section && typeof opts.onSelectSection === 'function') {
            opts.onSelectSection(meta.section, meta);
            return true;
        }
        return false;
    }

    function renderNodeDetailHtml(meta, linkInfo) {
        if (!meta) return '';
        let html = '<div class="cep-fc-detail-head">';
        html += '<div class="cep-fc-detail-title-wrap"><strong>' + esc(meta.title || 'Node Details') + '</strong>';
        if (meta.hook) {
            html += ' <span class="k8s-tag k8s-tag-secondary" style="margin-left: 6px;">' + esc(meta.hook) + '</span>';
        }
        html += '</div>';
        html += '<div class="cep-fc-detail-actions">';
        if (linkInfo && linkInfo.canJump && linkInfo.actionLabel) {
            html += '<button type="button" class="btn-alt cep-btn-xs js-fc-detail-jump">' + esc(linkInfo.actionLabel) + '</button>';
        }
        html += '<button type="button" class="btn-alt cep-btn-xs js-fc-detail-close" title="Close node details">\u00d7</button>';
        html += '</div></div>';

        html += '<div class="cep-fc-detail-grid">';
        if (linkInfo && (linkInfo.sourceRef || linkInfo.ruleName)) {
            html += '<div class="cep-fc-detail-cell cep-fc-detail-wide cep-fc-detail-link-row"><span class="cep-fc-detail-lbl">Linked Rule Section</span><div class="cep-fc-detail-link-val">';
            if (linkInfo.sourceRef) {
                html += '<span class="k8s-tag k8s-tag-info">' + esc(linkInfo.sourceRef) + '</span>';
            }
            if (linkInfo.ruleName) {
                html += '<span class="cep-fc-detail-rulename">Rule: ' + esc(linkInfo.ruleName) + '</span>';
            }
            html += '</div></div>';
        }
        if (meta.action) {
            html += '<div class="cep-fc-detail-cell"><span class="cep-fc-detail-lbl">Action / Behavior</span><div>' + esc(meta.action) + '</div></div>';
        }
        if (meta.logicLabel) {
            html += '<div class="cep-fc-detail-cell"><span class="cep-fc-detail-lbl">Logic</span><div>' + esc(meta.logicLabel) + '</div></div>';
        }
        if (Array.isArray(meta.conditions) && meta.conditions.length > 0) {
            html += '<div class="cep-fc-detail-cell cep-fc-detail-wide"><span class="cep-fc-detail-lbl">' +
                esc(meta.ctxIgnored ? 'Conditions (Ignored by Server)' : 'Conditions') + '</span>';
            html += '<div class="cep-fc-detail-list">' + meta.conditions.map(function (c) {
                return '<span class="k8s-tag k8s-tag-info">' + esc(c) + '</span>';
            }).join(' ') + '</div>';
            if (meta.ctxIgnored) {
                html += '<div style="margin-top: 4px;"><span class="k8s-tag k8s-tag-warning">ctx = NULL on this hook \u2014 Zabbix ignores execute conditions; move to Target Scope</span></div>';
            }
            html += '</div>';
        }
        if (meta.scopeLabel) {
            let scopeVal = meta.scopeLabel;
            if (meta.scopeLogic) scopeVal += ' (' + meta.scopeLogic + ')';
            html += '<div class="cep-fc-detail-cell cep-fc-detail-wide"><span class="cep-fc-detail-lbl">Target Scope</span>';
            html += '<div>' + esc(scopeVal) + '</div>';
            if (Array.isArray(meta.scopeConditions) && meta.scopeConditions.length > 0) {
                html += '<div class="cep-fc-detail-list" style="margin-top: 4px;">' + meta.scopeConditions.map(function (sc) {
                    return '<span class="k8s-tag k8s-tag-secondary">' + esc(sc) + '</span>';
                }).join(' ') + '</div>';
            }
            html += '</div>';
        }
        if (meta.script) {
            html += '<div class="cep-fc-detail-cell cep-fc-detail-wide"><span class="cep-fc-detail-lbl">Full Pattern (JS) Script</span>';
            html += '<pre class="cep-fc-detail-pre">' + esc(meta.script) + '</pre></div>';
        }
        html += '</div>';
        return html;
    }

    function computeFitZoom(viewportEl, svgW) {
        if (!viewportEl || !viewportEl.clientWidth || viewportEl.clientWidth <= 60) {
            return null;
        }
        return Math.min(1, Math.max(0.42, +((viewportEl.clientWidth - 34) / svgW).toFixed(3)));
    }

    function applyScale(container, built, zoom) {
        const canvas = container.querySelector('.cep-fc-canvas');
        const scaler = container.querySelector('.cep-fc-scaler');
        if (!canvas || !scaler) {
            return;
        }
        const z = Math.min(1.8, Math.max(0.4, Number(zoom) || 1));
        canvas.style.width = Math.round(built.W * z) + 'px';
        canvas.style.height = Math.round(built.H * z) + 'px';
        scaler.style.transform = 'scale(' + z + ')';
        container._cepFcZoom = z;
    }

    let activeLightboxCleanup = null;

    function closeLightbox() {
        if (typeof activeLightboxCleanup === 'function') {
            activeLightboxCleanup();
            activeLightboxCleanup = null;
        }
        const existing = document.getElementById('cep-fc-lightbox-overlay');
        if (existing && existing.parentNode) {
            existing.parentNode.removeChild(existing);
        }
    }

    function openLightbox(sourceContainer, rule, opts) {
        closeLightbox();
        const root = document.getElementById('quad-cep-root') || document.body;
        const overlay = document.createElement('div');
        overlay.id = 'cep-fc-lightbox-overlay';
        overlay.className = 'cep-fc-lightbox-overlay';
        overlay.setAttribute('role', 'dialog');
        overlay.setAttribute('aria-modal', 'true');

        const host = document.createElement('div');
        host.className = 'cep-fc-lightbox-host';
        overlay.appendChild(host);
        root.appendChild(overlay);

        function onKeyDown(e) {
            if (e.key === 'Escape') {
                e.stopPropagation();
                closeLightbox();
            }
        }
        overlay.addEventListener('click', function (e) {
            if (e.target === overlay || e.target === host) {
                closeLightbox();
            }
        });
        document.addEventListener('keydown', onKeyDown, true);

        activeLightboxCleanup = function () {
            document.removeEventListener('keydown', onKeyDown, true);
            if (overlay.parentNode) {
                overlay.parentNode.removeChild(overlay);
            }
        };

        const hasParentTarget = Boolean(opts && (opts.onJumpToNode || opts.onSelectNode || opts.onSelectOp || opts.onSelectSection));
        render(host, rule, {
            _isLightbox: true,
            autoHighlightOnClick: false,
            resolveNodeLink: opts.resolveNodeLink,
            onJumpToNode: hasParentTarget ? function (meta) {
                closeLightbox();
                if (typeof opts.onJumpToNode === 'function') {
                    opts.onJumpToNode(meta);
                } else {
                    triggerNodeCallback(opts, meta);
                }
            } : undefined,
            onZoomChange: opts.onZoomChange
        });
    }

    function applyLinkedHighlight(container, match, allowScroll) {
        if (!container) return;
        const svgEl = container.querySelector('.cep-fc-svg');
        if (svgEl) {
            svgEl.classList.remove('has-linked-focus');
        }
        container.querySelectorAll('.cep-fc-node.is-linked-active, .cep-fc-stage-group.is-linked-active').forEach(function (el) {
            el.classList.remove('is-linked-active');
        });
        const hasMatch = Boolean(match && (match.section || match.opIndex !== undefined || (Array.isArray(match.opIndices) && match.opIndices.length > 0)));
        container._cepFcActiveMatch = hasMatch ? match : null;
        if (!hasMatch) return;

        const targets = [];
        if (match.section) {
            container.querySelectorAll(
                '.cep-fc-node[data-section="' + match.section + '"], .cep-fc-stage-group[data-section="' + match.section + '"]'
            ).forEach(function (el) {
                if (targets.indexOf(el) === -1) targets.push(el);
            });
        }

        const indices = [];
        if (Array.isArray(match.opIndices)) {
            match.opIndices.forEach(function (idx) {
                const n = parseInt(idx, 10);
                if (!Number.isNaN(n) && indices.indexOf(n) === -1) indices.push(n);
            });
        }
        if (match.opIndex !== undefined) {
            const n = parseInt(match.opIndex, 10);
            if (!Number.isNaN(n) && indices.indexOf(n) === -1) indices.push(n);
        }
        indices.forEach(function (idx) {
            container.querySelectorAll('.cep-fc-node[data-op-index="' + idx + '"]').forEach(function (el) {
                if (targets.indexOf(el) === -1) targets.push(el);
            });
        });

        targets.forEach(function (el) {
            el.classList.add('is-linked-active');
        });
        if (targets.length > 0 && svgEl) {
            svgEl.classList.add('has-linked-focus');
        }

        if (allowScroll !== false && targets.length > 0) {
            const vp = container.querySelector('.cep-fc-viewport');
            const first = targets[0];
            if (vp && typeof vp.getBoundingClientRect === 'function' && typeof first.getBoundingClientRect === 'function') {
                const vpRect = vp.getBoundingClientRect();
                const elRect = first.getBoundingClientRect();
                if (elRect.bottom < vpRect.top + 8 || elRect.top > vpRect.bottom - 8) {
                    if (typeof first.scrollIntoView === 'function') {
                        first.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
                    }
                }
            }
        }
    }

    function render(container, rule, options) {
        if (!container || !rule) {
            return;
        }
        const opts = options || {};
        const isLightbox = Boolean(opts._isLightbox);
        const uid = 'cepfc' + (++instanceSeq) + '_';
        if (container._cepFcAutoFit === undefined) {
            container._cepFcAutoFit = (opts.initialZoom === undefined);
        }
        let zoom = container._cepFcZoom || opts.initialZoom || 1;

        const built = buildRuleSvg(rule, uid);
        const scaledW = Math.round(built.W * zoom);
        const scaledH = Math.round(built.H * zoom);

        let html = '<div class="cep-fc-shell">';
        html += '<div class="cep-fc-toolbar">';
        html += '<div class="cep-fc-legend-inline">';
        html += '<span class="cep-fc-leg-chip"><span class="cep-fc-leg-box is-stage"></span>Stage / Window</span>';
        html += '<span class="cep-fc-leg-chip"><span class="cep-fc-leg-box is-diamond"></span>Condition / Rank</span>';
        html += '<span class="cep-fc-leg-chip"><span class="cep-fc-leg-box is-act"></span>Action</span>';
        html += '<span class="cep-fc-leg-chip"><span class="cep-fc-leg-dash"></span>Window close / expiry</span>';
        html += '</div>';
        html += '<div class="cep-fc-zoom-bar">';
        html += '<button type="button" class="btn-alt cep-btn-xs js-fc-zoom" data-fc-zoom="out" title="Zoom out">&minus;</button>';
        html += '<button type="button" class="btn-alt cep-btn-xs js-fc-zoom" data-fc-zoom="in" title="Zoom in">+</button>';
        html += '<button type="button" class="btn-alt cep-btn-xs js-fc-zoom" data-fc-zoom="fit">Fit</button>';
        html += '<button type="button" class="btn-alt cep-btn-xs js-fc-expand">' + (isLightbox ? 'Collapse' : 'Expand') + '</button>';
        html += '</div>';
        html += '</div>';

        html += '<div class="cep-fc-viewport">';
        html += '<div class="cep-fc-canvas" style="width: ' + scaledW + 'px; height: ' + scaledH + 'px;">';
        html += '<div class="cep-fc-scaler" style="transform: scale(' + zoom + '); transform-origin: top left; width: ' + built.W + 'px; height: ' + built.H + 'px;">';
        html += built.svg;
        html += '</div></div></div>';
        html += '<div class="cep-fc-detail-bar" style="display: none;"></div>';
        html += '</div>';

        container.innerHTML = html;

        const viewportEl = container.querySelector('.cep-fc-viewport');
        const detailBar = container.querySelector('.cep-fc-detail-bar');

        if (container._cepFcAutoFit !== false) {
            const fitZ = computeFitZoom(viewportEl, built.W);
            if (fitZ !== null) {
                zoom = fitZ;
                applyScale(container, built, fitZ);
            } else if (typeof window.requestAnimationFrame === 'function') {
                window.requestAnimationFrame(function () {
                    const vp = container.querySelector('.cep-fc-viewport');
                    const delayedFit = computeFitZoom(vp, built.W);
                    if (delayedFit !== null && container._cepFcAutoFit !== false) {
                        applyScale(container, built, delayedFit);
                    }
                });
            }
        }

        container.querySelectorAll('.js-fc-zoom').forEach(function (btn) {
            btn.addEventListener('click', function () {
                const mode = btn.getAttribute('data-fc-zoom');
                const curZ = container._cepFcZoom || zoom;
                const vp = container.querySelector('.cep-fc-viewport');
                let nextZ = curZ;
                if (mode === 'in') {
                    container._cepFcAutoFit = false;
                    nextZ = Math.min(1.8, +(curZ + 0.15).toFixed(2));
                } else if (mode === 'out') {
                    container._cepFcAutoFit = false;
                    nextZ = Math.max(0.4, +(curZ - 0.15).toFixed(2));
                } else if (mode === 'fit') {
                    container._cepFcAutoFit = true;
                    nextZ = computeFitZoom(vp, built.W) || 1;
                }
                applyScale(container, built, nextZ);
                if (opts.onZoomChange) opts.onZoomChange(nextZ);
            });
        });

        const expBtn = container.querySelector('.js-fc-expand');
        if (expBtn) {
            expBtn.addEventListener('click', function () {
                if (isLightbox) {
                    closeLightbox();
                } else {
                    openLightbox(container, rule, opts);
                }
            });
        }

        if (container._cepFcActiveMatch) {
            applyLinkedHighlight(container, container._cepFcActiveMatch, false);
        }

        container.querySelectorAll('.cep-fc-node[data-fc-node-id], .cep-fc-stage-group[data-fc-node-id]').forEach(function (node) {
            node.addEventListener('click', function () {
                const nid = node.getAttribute('data-fc-node-id');
                const meta = (nid && built.nodes[nid]) ? built.nodes[nid] : null;

                container._cepFcActiveMatch = null;
                const svgEl = container.querySelector('.cep-fc-svg');
                if (svgEl) {
                    svgEl.classList.remove('has-linked-focus');
                }
                container.querySelectorAll('.cep-fc-node.is-linked-active, .cep-fc-stage-group.is-linked-active').forEach(function (el) {
                    el.classList.remove('is-linked-active');
                });
                container.querySelectorAll('.cep-fc-node.is-selected, .cep-fc-stage-group.is-selected').forEach(function (el) {
                    el.classList.remove('is-selected');
                });
                node.classList.add('is-selected');

                const canJump = Boolean(meta && (
                    typeof opts.onJumpToNode === 'function' ||
                    typeof opts.onSelectNode === 'function' ||
                    (meta.opIndex !== undefined && typeof opts.onSelectOp === 'function') ||
                    (meta.section && typeof opts.onSelectSection === 'function')
                ));
                const resolvedLink = meta
                    ? ((typeof opts.resolveNodeLink === 'function'
                        ? opts.resolveNodeLink(meta, rule, { isLightbox: isLightbox })
                        : null) || defaultResolveNodeLink(meta, rule, { isLightbox: isLightbox }))
                    : null;
                if (resolvedLink) {
                    resolvedLink.canJump = canJump && resolvedLink.canJump !== false;
                }

                if (detailBar && meta) {
                    detailBar.innerHTML = renderNodeDetailHtml(meta, resolvedLink);
                    detailBar.style.display = 'block';
                    const closeBtn = detailBar.querySelector('.js-fc-detail-close');
                    if (closeBtn) {
                        closeBtn.addEventListener('click', function () {
                            detailBar.style.display = 'none';
                            node.classList.remove('is-selected');
                        });
                    }
                    const jumpBtn = detailBar.querySelector('.js-fc-detail-jump');
                    if (jumpBtn) {
                        jumpBtn.addEventListener('click', function () {
                            if (typeof opts.onJumpToNode === 'function') {
                                opts.onJumpToNode(meta);
                            } else {
                                triggerNodeCallback(opts, meta);
                            }
                        });
                    }
                }

                if (!isLightbox && opts.autoHighlightOnClick !== false && meta) {
                    triggerNodeCallback(opts, meta);
                }
            });
        });
    }

    window.QuadCepFlowchart = {
        render: render,
        highlight: applyLinkedHighlight,
        closeLightbox: closeLightbox,
        _computeFitZoom: computeFitZoom
    };
})();
