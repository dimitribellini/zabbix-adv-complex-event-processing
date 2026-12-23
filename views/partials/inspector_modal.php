<?php declare(strict_types = 1);

use Modules\CepCorrelation\Includes\Constants;

/**
 * Partial view for Full-Page Rule Inspector (3 Tabs: Active Windows, History, Rule Flow).
 *
 * @var array $inspector_data
 */
$rule = $inspector_data['rule'] ?? null;
$win_mode = (int) ($rule['window_mode'] ?? Constants::WINDOW_NONE);
$is_stateless = ($win_mode === Constants::WINDOW_NONE);
$windows = $inspector_data['windows'] ?? [];
$history = $inspector_data['history'] ?? [];
$history_items = $inspector_data['history_items'] ?? [];
$history_groups = $inspector_data['history_groups'] ?? [];
$has_history_groups = !empty($inspector_data['has_history_groups']);
$history_counts = $inspector_data['history_counts'] ?? [
    'all' => 0,
    'suppressed' => 0,
    'closed' => 0,
    'modified' => 0,
    'suppressed_has_more' => false,
    'closed_has_more' => false,
    'modified_has_more' => false,
    'all_display' => '0',
    'suppressed_display' => '0',
    'closed_display' => '0',
    'modified_display' => '0'
];
$range = (string) ($inspector_data['range'] ?? '24h');
$history_filter = (string) ($inspector_data['history_filter'] ?? 'all');
$active_tab = (string) ($inspector_data['active_tab'] ?? ($is_stateless ? 'history' : 'windows'));
if ($is_stateless && $active_tab === 'windows') {
    $active_tab = 'history';
}
$severities = Constants::getSeverityLabels();

$sev_bg_map = [
    0 => 'na-bg',
    1 => 'info-bg',
    2 => 'warning-bg',
    3 => 'average-bg',
    4 => 'high-bg',
    5 => 'disaster-bg'
];
?>

<div class="cep-inspector-content" data-ruleid="<?= (int) ($rule['cep_ruleid'] ?? 0) ?>">
    <?php if (!empty($rule['error'])): ?>
        <div class="cep-guardrail-alert is-error" style="margin-bottom: 12px;">
            <span class="status-badge status-critical"><?= _('Runtime Error') ?></span>
            <span><?= htmlspecialchars((string) $rule['error']) ?></span>
        </div>
    <?php endif; ?>

    <!-- 3-Tab Inspector Navigation -->
    <div class="k8s-tabs-nav">
        <ul class="k8s-tabs-list">
            <?php if (!$is_stateless): ?>
                <li class="k8s-tab-item <?= $active_tab === 'windows' ? 'active' : '' ?>" data-inspector-tab="windows">
                    <a href="javascript:void(0);" class="k8s-tab-link js-cep-inspector-tab" data-tab="windows">
                        <span class="k8s-tab-status-dot <?= count($windows) > 0 ? 'k8s-status-dot-healthy' : '' ?>"></span>
                        <span><?= sprintf(_('Active Windows (%d)'), count($windows)) ?></span>
                    </a>
                </li>
            <?php endif; ?>
            <li class="k8s-tab-item <?= $active_tab === 'history' ? 'active' : '' ?>" data-inspector-tab="history">
                <a href="javascript:void(0);" class="k8s-tab-link js-cep-inspector-tab" data-tab="history">
                    <span class="k8s-tab-status-dot <?= ((int) ($history_counts['all'] ?? 0)) > 0 ? 'k8s-status-dot-healthy' : '' ?>"></span>
                    <span><?= sprintf(_('History (%s)'), (string) ($history_counts['all_display'] ?? '0')) ?></span>
                </a>
            </li>
            <li class="k8s-tab-item <?= $active_tab === 'flow' ? 'active' : '' ?>" data-inspector-tab="flow">
                <a href="javascript:void(0);" class="k8s-tab-link js-cep-inspector-tab" data-tab="flow">
                    <span class="k8s-tab-status-dot <?= !empty($rule['error']) ? 'k8s-status-dot-critical' : '' ?>"></span>
                    <span><?= _('Rule Flow') ?></span>
                </a>
            </li>
        </ul>
    </div>

    <?php if (!$is_stateless): ?>
    <!-- Tab 1: Active Windows (Timeline / Table Toggle) -->
    <div class="cep-inspector-pane <?= $active_tab === 'windows' ? 'is-active' : '' ?>" data-pane="windows">
        <?php if (empty($windows)): ?>
            <div class="cep-empty-window-box">
                <div class="cep-empty-title"><?= _('No active time windows for this rule.') ?></div>
                <p class="cep-empty-desc"><?= _('There are currently no open correlation windows for this rule.') ?></p>
                <?php if (((int) ($history_counts['all'] ?? 0)) > 0): ?>
                    <button type="button" class="btn js-cep-inspector-tab" data-tab="history">
                        <?= sprintf(_('View History (%s)'), (string) ($history_counts['all_display'] ?? '0')) ?>
                    </button>
                <?php endif; ?>
            </div>
        <?php else: ?>
            <?php if (count($windows) > 1): ?>
                <div class="cep-win-selector-bar">
                    <label for="cep-inspector-window-select" class="cep-field-label" style="margin: 0;">
                        <?= _('Selected Window:') ?>
                    </label>
                    <select id="cep-inspector-window-select" class="quad-select cep-input-md">
                        <?php foreach ($windows as $w_idx => $win): ?>
                            <option value="<?= (int) $win['cep_windowid'] ?>" <?= $w_idx === 0 ? 'selected' : '' ?>>
                                <?= htmlspecialchars(sprintf(_('Window #%d — %s (%d members)'), (int) $win['cep_windowid'], (string) $win['group_by_summary'], count($win['members'] ?? []))) ?>
                            </option>
                        <?php endforeach; ?>
                    </select>
                </div>
            <?php endif; ?>

            <?php foreach ($windows as $w_idx => $win): ?>
                <?php
                    $win_id = (int) $win['cep_windowid'];
                    $is_tumbling = !empty($win['is_tumbling']) || ($win_mode === Constants::WINDOW_CAUSE_SYMPTOMS);
                    $win_dur_label = !empty($win['duration_label'])
                        ? (string) $win['duration_label']
                        : (string) ($rule['duration'] ?? '');
                    $cap_raw = trim((string) ($win['capacity'] ?? ($rule['capacity'] ?? '0')));
                    $cap_disp = ($cap_raw !== '' && $cap_raw !== '0')
                        ? (count($win['members'] ?? []) . ' / ' . $cap_raw)
                        : _('Unlimited');
                    $exp_tooltip = $is_tumbling
                        ? sprintf(_('Fixed tumbling period: closes %s after period start'), $win_dur_label !== '' ? $win_dur_label : _('Duration'))
                        : sprintf(_('Sliding: each event expires %s after its timestamp'), $win_dur_label !== '' ? $win_dur_label : _('Duration'));
                ?>
                <div class="cep-window-panel" data-window-id="<?= $win_id ?>" <?= $w_idx > 0 ? 'style="display: none;"' : '' ?>>
                    <div class="cep-window-card">
                        <div class="cep-window-card-header cep-window-header-flex">
                            <div class="cep-window-meta">
                                <span class="status-badge status-info"><?= sprintf(_('Window #%d'), $win_id) ?></span>
                                <span class="k8s-tag <?= $is_tumbling ? 'k8s-tag-secondary' : 'k8s-tag-info' ?>" title="<?= htmlspecialchars($exp_tooltip) ?>">
                                    <?= $is_tumbling ? _('Fixed tumbling period') : _('Sliding') ?>
                                </span>
                                <span class="cep-window-meta-sep">|</span>
                                <span><strong><?= _('Duration:') ?></strong> <?= htmlspecialchars($win_dur_label !== '' ? $win_dur_label : _('N/A')) ?></span>
                                <span class="cep-window-meta-sep">|</span>
                                <span><strong><?= _('Capacity:') ?></strong> <?= htmlspecialchars($cap_disp) ?></span>
                                <span class="cep-window-meta-sep">|</span>
                                <span><strong><?= _('Group:') ?></strong> <span class="cep-window-group-val"><?= htmlspecialchars((string) $win['group_by_summary']) ?></span></span>
                            </div>
                            <div class="cep-win-header-controls">
                                <?php if (!empty($win['has_groups'])): ?>
                                    <div class="cep-win-submode-toggle" role="group" aria-label="<?= _('Event grouping mode') ?>">
                                        <button type="button"
                                                class="cep-submode-btn is-active js-cep-win-order"
                                                data-win-order="grouped"
                                                title="<?= _('Group correlated child problems under their parent event') ?>">
                                            <?= _('Grouped') ?>
                                        </button>
                                        <button type="button"
                                                class="cep-submode-btn js-cep-win-order"
                                                data-win-order="arrival"
                                                title="<?= _('Sort strictly by chronological arrival order (#1..#N)') ?>">
                                            <?= _('Arrival') ?>
                                        </button>
                                    </div>
                                <?php endif; ?>
                                <div class="cep-win-submode-toggle" role="group" aria-label="<?= _('Window view mode') ?>">
                                    <button type="button" class="cep-submode-btn js-cep-win-submode" data-submode="table">
                                        <?= _('Table') ?>
                                    </button>
                                    <button type="button" class="cep-submode-btn is-active js-cep-win-submode" data-submode="timeline">
                                        <?= _('Timeline') ?>
                                    </button>
                                </div>
                            </div>
                        </div>

                        <!-- Timeline View (Default, mounted by QuadCepWindowTimeline) -->
                        <div class="cep-window-timeline-wrap" data-win-subpane="timeline">
                            <div id="cep-window-timeline-root-<?= $win_id ?>" class="cep-window-timeline-root" data-window-id="<?= $win_id ?>"></div>
                        </div>

                        <!-- Table View -->
                        <div class="cep-window-table-wrap" data-win-subpane="table" style="display: none;">
                            <table class="list-table k8s-table cep-win-members-table">
                                <thead>
                                    <tr>
                                        <th style="width: 118px;"><?= _('Order') ?></th>
                                        <th style="width: 92px;"><?= _('Time') ?></th>
                                        <th style="width: 185px;"><?= _('Host') ?></th>
                                        <th><?= _('Problem Name') ?></th>
                                        <th style="width: 105px;"><?= _('Severity') ?></th>
                                        <th style="width: 120px;"><?= _('Problem State') ?></th>
                                        <th style="width: 215px;"><?= _('Role in Window') ?></th>
                                        <th style="width: 105px;"><?= _('Time Left') ?></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <?php if (empty($win['members'])): ?>
                                        <tr>
                                            <td colspan="8" class="nothing-to-show"><?= _('No permitted problem events visible in this window.') ?></td>
                                        </tr>
                                    <?php else: ?>
                                        <?php foreach ($win['members'] as $mem): ?>
                                            <?php
                                                $ev_id = (int) ($mem['eventid'] ?? 0);
                                                $sev_id = (int) ($mem['severity'] ?? 3);
                                                $sev_label = $severities[$sev_id] ?? _('Average');
                                                $sev_bg = $sev_bg_map[$sev_id] ?? 'average-bg';
                                                $state_str = (string) ($mem['state'] ?? 'PROBLEM');
                                                $state_cls = 'status-critical';
                                                if ($state_str === 'SUPPRESSED') {
                                                    $state_cls = 'status-warning';
                                                }
                                                elseif ($state_str === 'RESOLVED') {
                                                    $state_cls = 'status-healthy';
                                                }
                                                $role_str = (string) ($mem['role'] ?? '');
                                                $role_kind = (string) ($mem['role_kind'] ?? '');
                                                $corr_note = (string) ($mem['correlation_note'] ?? '');
                                                $role_tag_cls = 'k8s-tag-info';
                                                if ($role_kind === 'cause' || stripos($role_str, 'Cause') !== false) {
                                                    $role_tag_cls = 'k8s-tag-danger';
                                                }
                                                elseif ($role_kind === 'symptom' || $role_kind === 'suppressed' || stripos($role_str, 'Symptom') !== false) {
                                                    $role_tag_cls = 'k8s-tag-warning';
                                                }
                                                $g_parent = (int) ($mem['group_parent_id'] ?? 0);
                                                $g_children = (int) ($mem['group_child_count'] ?? 0);
                                                $g_label = (string) ($mem['group_child_label'] ?? '');
                                                $is_last_child = !empty($mem['is_last_child']);
                                                $arr_rank = (int) ($mem['arrival_rank'] ?? 0);
                                                $grp_rank = (int) ($mem['grouped_rank'] ?? 0);
                                                $tr_classes = ['cep-win-member-row'];
                                                if ($g_children > 0) {
                                                    $tr_classes[] = 'is-group-parent';
                                                }
                                                if ($g_parent > 0) {
                                                    $tr_classes[] = 'is-group-child';
                                                    if ($is_last_child) {
                                                        $tr_classes[] = 'is-last-child';
                                                    }
                                                }
                                            ?>
                                            <tr class="<?= implode(' ', $tr_classes) ?>"
                                                data-eventid="<?= $ev_id ?>"
                                                data-parent-eventid="<?= $g_parent ?>"
                                                data-arrival-rank="<?= $arr_rank ?>"
                                                data-grouped-rank="<?= $grp_rank ?>">
                                                <td class="cep-win-order-cell">
                                                    <div class="cep-win-order-slot">
                                                        <?php if ($g_children > 0): ?>
                                                            <button type="button"
                                                                    class="cep-disclosure-btn js-cep-toggle-win-group"
                                                                    data-target-parent="<?= $ev_id ?>"
                                                                    aria-expanded="true"
                                                                    title="<?= htmlspecialchars($corr_note !== '' ? $corr_note : _('Collapse or expand correlated child events')) ?>">
                                                                <span class="cep-group-caret">&#9662;</span>
                                                                <span><?= $g_children ?></span>
                                                            </button>
                                                        <?php elseif ($g_parent > 0): ?>
                                                            <span class="cep-tree-gutter" aria-hidden="true">
                                                                <span class="cep-tree-line"></span>
                                                            </span>
                                                        <?php elseif (!empty($win['has_groups'])): ?>
                                                            <span class="cep-order-spacer" aria-hidden="true"></span>
                                                        <?php endif; ?>
                                                        <span class="k8s-tag k8s-tag-secondary" title="<?= htmlspecialchars(sprintf(_('Chronological arrival %s in window'), (string) $mem['order'])) ?>">
                                                            <?= htmlspecialchars((string) $mem['order']) ?>
                                                        </span>
                                                    </div>
                                                </td>
                                                <td><span class="cep-mono"><?= htmlspecialchars((string) $mem['time_formatted']) ?></span></td>
                                                <td class="cep-win-host-cell">
                                                    <?php if ($g_parent > 0): ?>
                                                        <span class="cep-child-host-wrap">
                                                            <span class="cep-child-arrow" aria-hidden="true">&#8627;</span>
                                                            <span class="cep-child-host-name"><?= htmlspecialchars((string) $mem['host']) ?></span>
                                                        </span>
                                                    <?php else: ?>
                                                        <strong><?= htmlspecialchars((string) $mem['host']) ?></strong>
                                                    <?php endif; ?>
                                                </td>
                                                <td class="cep-win-problem-td">
                                                    <?php if (!empty($mem['problem_url'])): ?>
                                                        <a href="<?= htmlspecialchars((string) $mem['problem_url']) ?>"
                                                           class="k8s-cluster-link <?= $g_children > 0 ? 'cep-parent-prob-link' : '' ?>"
                                                           target="_blank">
                                                            <?= htmlspecialchars((string) $mem['name']) ?>
                                                        </a>
                                                    <?php else: ?>
                                                        <span class="<?= $g_children > 0 ? 'cep-parent-prob-link' : '' ?>"><?= htmlspecialchars((string) $mem['name']) ?></span>
                                                    <?php endif; ?>
                                                </td>
                                                <td><span class="<?= $sev_bg ?> k8s-sev-pill-full"><?= htmlspecialchars($sev_label) ?></span></td>
                                                <td>
                                                    <span class="status-badge <?= $state_cls ?>" <?= $corr_note !== '' ? 'title="' . htmlspecialchars($corr_note) . '"' : '' ?>>
                                                        <?= htmlspecialchars($state_str) ?>
                                                    </span>
                                                </td>
                                                <td>
                                                    <div class="cep-win-role-cell">
                                                        <span class="k8s-tag <?= $role_tag_cls ?>" <?= $corr_note !== '' ? 'title="' . htmlspecialchars($corr_note) . '"' : '' ?>>
                                                            <?= htmlspecialchars($role_str) ?>
                                                        </span>
                                                        <?php if ($g_children > 0 && $g_label !== ''): ?>
                                                            <span class="cep-role-child-pill"><?= htmlspecialchars($g_label) ?></span>
                                                        <?php endif; ?>
                                                    </div>
                                                </td>
                                                <td><span class="cep-mono"><?= htmlspecialchars((string) ($mem['time_left_formatted'] ?? _('Indefinite'))) ?></span></td>
                                            </tr>
                                        <?php endforeach; ?>
                                    <?php endif; ?>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>
            <?php endforeach; ?>
        <?php endif; ?>
    </div>
    <?php endif; ?>

    <!-- Tab 2: Unified History (Consolidated Problem Lifecycle + Incident Grouping, plus Raw Audit Log toggle) -->
    <div class="cep-inspector-pane <?= $active_tab === 'history' ? 'is-active' : '' ?>" data-pane="history">
        <div class="cep-history-toolbar">
            <div class="cep-history-chips" role="group" aria-label="<?= _('History type filter') ?>">
                <?php
                    $chips = [
                        'all' => sprintf(_('All (%s)'), (string) ($history_counts['all_display'] ?? '0')),
                        'suppressed' => sprintf(_('Suppressed (%s)'), (string) ($history_counts['suppressed_display'] ?? '0')),
                        'closed' => sprintf(_('Closed (%s)'), (string) ($history_counts['closed_display'] ?? '0')),
                        'modified' => sprintf(_('Modified (%s)'), (string) ($history_counts['modified_display'] ?? '0'))
                    ];
                ?>
                <?php foreach ($chips as $c_key => $c_label): ?>
                    <button type="button"
                            class="cep-history-chip <?= $history_filter === $c_key ? 'is-active' : '' ?> js-cep-history-filter"
                            data-history-filter="<?= $c_key ?>">
                        <?= htmlspecialchars($c_label) ?>
                    </button>
                <?php endforeach; ?>
            </div>
            <div class="cep-history-range-wrap">
                <?php if (!empty($history_items)): ?>
                    <div class="cep-win-submode-toggle" role="group" aria-label="<?= _('History view mode') ?>">
                        <button type="button"
                                class="cep-submode-btn is-active js-cep-history-viewmode"
                                data-hist-view="grouped"
                                title="<?= _('Show 1 consolidated lifecycle row per problem, grouped by incident cause') ?>">
                            <?= $has_history_groups ? _('By Incident') : _('By Problem') ?>
                        </button>
                        <button type="button"
                                class="cep-submode-btn js-cep-history-viewmode"
                                data-hist-view="raw"
                                title="<?= _('Show individual raw chronological CEP audit entries') ?>">
                            <?= _('Raw Log') ?>
                        </button>
                    </div>
                <?php endif; ?>
                <label for="cep-history-range-select" class="cep-field-label" style="margin: 0;"><?= _('Time range:') ?></label>
                <select id="cep-history-range-select" class="quad-select cep-input-xs">
                    <option value="24h" <?= $range === '24h' ? 'selected' : '' ?>><?= _('24h') ?></option>
                    <option value="7d" <?= $range === '7d' ? 'selected' : '' ?>><?= _('7d') ?></option>
                    <option value="30d" <?= $range === '30d' ? 'selected' : '' ?>><?= _('30d') ?></option>
                </select>
                <span id="cep-history-showing-count" class="k8s-subtext"></span>
            </div>
        </div>

        <div id="cep-history-empty-box" class="cep-empty-window-box cep-history-empty-box" style="display: <?= empty($history_items) ? 'block' : 'none' ?>;">
            <div class="cep-empty-title"><?= _('No recorded history entries in this time range') ?></div>
            <p class="cep-empty-desc"><?= _('Suppressed, closed, and modified problem events for this rule will appear here.') ?></p>
        </div>

        <?php if (!empty($history_items)): ?>
            <?php
                $render_lifecycle_rows = static function (array $items_list, bool $is_nested) use ($severities, $sev_bg_map, $history_filter): void {
                    foreach ($items_list as $p_item) {
                        $p_cats = is_array($p_item['categories'] ?? null) ? $p_item['categories'] : [];
                        $row_hidden = ($history_filter !== 'all' && !in_array($history_filter, $p_cats, true));
                        $sev_id = (int) ($p_item['severity'] ?? 3);
                        $sev_label = $severities[$sev_id] ?? _('Average');
                        $sev_bg = $sev_bg_map[$sev_id] ?? 'average-bg';
                        $step_groups = is_array($p_item['step_groups'] ?? null) ? $p_item['step_groups'] : [];
                        $multi_ts = count($step_groups) > 1;
                        $show_opened_sub = ((int) ($p_item['open_clock'] ?? 0) > 0 && abs((int) ($p_item['last_clock'] ?? 0) - (int) $p_item['open_clock']) >= 2);
                        ?>
                        <tr class="cep-history-lifecycle-row"
                            data-categories="<?= htmlspecialchars(implode(',', $p_cats)) ?>"
                            <?= $row_hidden ? 'style="display: none;"' : '' ?>>
                            <td>
                                <div class="cep-mono"><?= htmlspecialchars((string) ($p_item['last_full'] ?? '')) ?></div>
                                <?php if ($show_opened_sub): ?>
                                    <div class="k8s-subtext cep-mono"><?= htmlspecialchars(sprintf(_('Opened %s'), (string) ($p_item['open_short'] ?? ''))) ?></div>
                                <?php endif; ?>
                            </td>
                            <td>
                                <span class="status-badge <?= htmlspecialchars((string) ($p_item['state_cls'] ?? 'status-info')) ?>">
                                    <?= htmlspecialchars((string) ($p_item['state_label'] ?? _('Modified'))) ?>
                                </span>
                            </td>
                            <td>
                                <?php if ($is_nested): ?>
                                    <span class="cep-child-host-wrap">
                                        <span class="cep-child-arrow" aria-hidden="true">&#8627;</span>
                                        <span class="cep-child-host-name"><?= htmlspecialchars((string) $p_item['host']) ?></span>
                                    </span>
                                <?php else: ?>
                                    <strong><?= htmlspecialchars((string) $p_item['host']) ?></strong>
                                <?php endif; ?>
                            </td>
                            <td>
                                <?php if (!empty($p_item['problem_url'])): ?>
                                    <a href="<?= htmlspecialchars((string) $p_item['problem_url']) ?>" class="k8s-cluster-link" target="_blank">
                                        <?= htmlspecialchars((string) $p_item['name']) ?>
                                    </a>
                                <?php else: ?>
                                    <span><?= htmlspecialchars((string) $p_item['name']) ?></span>
                                <?php endif; ?>
                                <span class="cep-mono k8s-subtext"> #<?= (int) $p_item['eventid'] ?></span>
                            </td>
                            <td><span class="<?= $sev_bg ?> k8s-sev-pill-full"><?= htmlspecialchars($sev_label) ?></span></td>
                            <td>
                                <div class="cep-hist-steps-flow">
                                    <?php foreach ($step_groups as $sg_idx => $sg): ?>
                                        <?php if ($sg_idx > 0): ?>
                                            <span class="cep-hist-step-arrow" aria-hidden="true">&rarr;</span>
                                        <?php endif; ?>
                                        <span class="cep-hist-step-unit">
                                            <?php if ($multi_ts && !empty($sg['time_short'])): ?>
                                                <span class="cep-hist-step-time cep-mono"><?= htmlspecialchars((string) $sg['time_short']) ?></span>
                                            <?php endif; ?>
                                            <?php foreach (($sg['pills'] ?? []) as $pl): ?>
                                                <span class="k8s-tag <?= htmlspecialchars((string) ($pl['cls'] ?? 'k8s-tag-info')) ?>">
                                                    <?= htmlspecialchars((string) ($pl['text'] ?? '')) ?>
                                                </span>
                                            <?php endforeach; ?>
                                        </span>
                                    <?php endforeach; ?>
                                </div>
                            </td>
                        </tr>
                        <?php
                    }
                };
            ?>

            <div id="cep-history-table-wrap">
                <!-- Primary Consolidated / Incident-Grouped History View -->
                <div id="cep-history-grouped-pane">
                    <?php if ($has_history_groups): ?>
                        <div class="cep-hist-incidents-stack">
                            <?php foreach ($history_groups as $grp): ?>
                                <?php
                                    $g_key = (string) ($grp['group_key'] ?? '');
                                    $is_inc = !empty($grp['is_incident']);
                                    $g_items = is_array($grp['items'] ?? null) ? $grp['items'] : [];
                                    $g_sev_id = (int) ($grp['severity'] ?? 4);
                                    $g_sev_lbl = $severities[$g_sev_id] ?? '';
                                    $g_sev_bg = $sev_bg_map[$g_sev_id] ?? 'high-bg';
                                ?>
                                <div class="cep-hist-incident-card <?= $is_inc ? 'is-incident' : 'is-standalone' ?>"
                                     data-hist-group="<?= htmlspecialchars($g_key) ?>">
                                    <div class="cep-hist-incident-hdr">
                                        <div class="cep-hist-incident-left">
                                            <button type="button"
                                                    class="cep-disclosure-btn js-cep-toggle-hist-group"
                                                    data-hist-target="<?= htmlspecialchars($g_key) ?>"
                                                    aria-expanded="true"
                                                    title="<?= _('Collapse or expand incident group') ?>">
                                                <span class="cep-group-caret">&#9662;</span>
                                                <span class="js-hist-group-count"><?= count($g_items) ?></span>
                                            </button>
                                            <span class="cep-tl-role-badge <?= $is_inc ? 'is-cause' : 'is-member' ?>">
                                                <?= htmlspecialchars((string) ($grp['role_badge'] ?? _('Source'))) ?>
                                            </span>
                                            <?php if ($is_inc): ?>
                                                <strong><?= htmlspecialchars((string) $grp['host']) ?></strong>
                                                <span class="cep-window-meta-sep">&mdash;</span>
                                                <?php if (!empty($grp['problem_url'])): ?>
                                                    <a href="<?= htmlspecialchars((string) $grp['problem_url']) ?>" class="k8s-cluster-link cep-parent-prob-link" target="_blank">
                                                        <?= htmlspecialchars((string) $grp['name']) ?>
                                                    </a>
                                                <?php else: ?>
                                                    <strong class="cep-parent-prob-link"><?= htmlspecialchars((string) $grp['name']) ?></strong>
                                                <?php endif; ?>
                                                <span class="cep-mono k8s-subtext">(#<?= (int) $grp['parent_eventid'] ?>)</span>
                                                <span class="<?= $g_sev_bg ?> k8s-sev-pill-full"><?= htmlspecialchars($g_sev_lbl) ?></span>
                                                <span class="status-badge <?= htmlspecialchars((string) $grp['state_cls']) ?>">
                                                    <?= htmlspecialchars((string) $grp['state_label']) ?>
                                                </span>
                                            <?php else: ?>
                                                <strong><?= htmlspecialchars((string) $grp['name']) ?></strong>
                                            <?php endif; ?>
                                        </div>
                                        <div class="cep-hist-incident-right">
                                            <?php if (!empty($grp['scope_label'])): ?>
                                                <span class="k8s-tag k8s-tag-secondary"><?= htmlspecialchars((string) $grp['scope_label']) ?></span>
                                            <?php endif; ?>
                                            <span class="k8s-subtext js-hist-group-summary">
                                                <?= htmlspecialchars(sprintf(_('%d correlated problem(s)'), count($g_items))) ?>
                                            </span>
                                        </div>
                                    </div>
                                    <div class="cep-hist-incident-body" data-hist-body="<?= htmlspecialchars($g_key) ?>">
                                        <table class="list-table k8s-table cep-hist-lifecycle-table">
                                            <thead>
                                                <tr>
                                                    <th style="width: 155px;"><?= _('Last Action') ?></th>
                                                    <th style="width: 120px;"><?= _('Outcome') ?></th>
                                                    <th style="width: 185px;"><?= _('Host') ?></th>
                                                    <th><?= _('Problem Name') ?></th>
                                                    <th style="width: 105px;"><?= _('Severity') ?></th>
                                                    <th><?= _('CEP Action Trail') ?></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                <?php $render_lifecycle_rows($g_items, $is_inc); ?>
                                            </tbody>
                                        </table>
                                    </div>
                                </div>
                            <?php endforeach; ?>
                        </div>
                    <?php else: ?>
                        <table class="list-table k8s-table cep-hist-lifecycle-table">
                            <thead>
                                <tr>
                                    <th style="width: 155px;"><?= _('Last Action') ?></th>
                                    <th style="width: 120px;"><?= _('Outcome') ?></th>
                                    <th style="width: 185px;"><?= _('Host') ?></th>
                                    <th><?= _('Problem Name') ?></th>
                                    <th style="width: 105px;"><?= _('Severity') ?></th>
                                    <th><?= _('CEP Action Trail') ?></th>
                                </tr>
                            </thead>
                            <tbody>
                                <?php $render_lifecycle_rows($history_items, false); ?>
                            </tbody>
                        </table>
                    <?php endif; ?>
                </div>

                <!-- Secondary Raw Chronological Audit Log View -->
                <div id="cep-history-raw-pane" style="display: none;">
                    <table class="list-table k8s-table" id="cep-history-table">
                        <thead>
                            <tr>
                                <th style="width: 155px;"><?= _('Time') ?></th>
                                <th style="width: 115px;"><?= _('Type') ?></th>
                                <th style="width: 155px;"><?= _('Host') ?></th>
                                <th><?= _('Problem Name') ?></th>
                                <th style="width: 110px;"><?= _('Severity') ?></th>
                                <th><?= _('Details') ?></th>
                            </tr>
                        </thead>
                        <tbody>
                            <?php foreach ($history as $item): ?>
                                <?php
                                    $etype = (string) ($item['entry_type'] ?? 'modified');
                                    $type_cls = 'status-info';
                                    if ($etype === 'suppressed') {
                                        $type_cls = 'status-warning';
                                    }
                                    elseif ($etype === 'closed') {
                                        $type_cls = 'status-healthy';
                                    }
                                    $sev_id = (int) ($item['severity'] ?? 3);
                                    $sev_label = $severities[$sev_id] ?? _('Average');
                                    $sev_bg = $sev_bg_map[$sev_id] ?? 'average-bg';
                                    $row_hidden = ($history_filter !== 'all' && $history_filter !== $etype);
                                ?>
                                <tr class="cep-history-row" data-entry-type="<?= htmlspecialchars($etype) ?>" <?= $row_hidden ? 'style="display: none;"' : '' ?>>
                                    <td><span class="cep-mono"><?= htmlspecialchars((string) $item['time_formatted']) ?></span></td>
                                    <td><span class="status-badge <?= $type_cls ?>"><?= htmlspecialchars((string) $item['action_label']) ?></span></td>
                                    <td><strong><?= htmlspecialchars((string) $item['host']) ?></strong></td>
                                    <td>
                                        <?php if (!empty($item['problem_url'])): ?>
                                            <a href="<?= htmlspecialchars((string) $item['problem_url']) ?>" class="k8s-cluster-link" target="_blank">
                                                <?= htmlspecialchars((string) $item['name']) ?>
                                            </a>
                                        <?php else: ?>
                                            <?= htmlspecialchars((string) $item['name']) ?>
                                        <?php endif; ?>
                                    </td>
                                    <td><span class="<?= $sev_bg ?> k8s-sev-pill-full"><?= htmlspecialchars($sev_label) ?></span></td>
                                    <td>
                                        <?php if ($etype === 'modified' && !empty($item['parsed_changes'])): ?>
                                            <div class="cep-audit-changes-list">
                                                <?php foreach ($item['parsed_changes'] as $change_text): ?>
                                                    <span class="k8s-tag k8s-tag-info"><?= htmlspecialchars((string) $change_text) ?></span>
                                                <?php endforeach; ?>
                                            </div>
                                        <?php else: ?>
                                            <span><?= htmlspecialchars((string) ($item['details'] ?? '')) ?></span>
                                        <?php endif; ?>
                                    </td>
                                </tr>
                            <?php endforeach; ?>
                        </tbody>
                    </table>
                </div>
                <?php if (!empty($history_counts['suppressed_has_more']) || !empty($history_counts['closed_has_more']) || !empty($history_counts['modified_has_more'])): ?>
                    <div class="cep-truncation-notice">
                        <span class="status-badge status-info"><?= _('100+ Cap') ?></span>
                        <span><?= _('Showing up to the latest 100 entries per category within the selected time range.') ?></span>
                    </div>
                <?php endif; ?>
            </div>
        <?php endif; ?>
    </div>

    <!-- Tab 3: Saved Database Rule Flow Visualizer -->
    <div class="cep-inspector-pane <?= $active_tab === 'flow' ? 'is-active' : '' ?>" data-pane="flow">
        <?php if ($rule): ?>
            <div id="cep-inspector-flow-visualizer" class="cep-flow-visualizer-root"></div>
        <?php else: ?>
            <div class="k8s-notice-box msg-details">
                <strong><?= _('Rule configuration unavailable.') ?></strong>
            </div>
        <?php endif; ?>
    </div>
</div>
