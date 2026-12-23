<?php declare(strict_types = 1);

use Modules\CepCorrelation\Includes\CepRepository;
use Modules\CepCorrelation\Includes\Constants;
use Modules\CepCorrelation\Includes\DurationParser;

/**
 * Partial view for the Execution Pipeline Table.
 *
 * @var array $pipeline_data
 */
$rules = $pipeline_data['rules'] ?? [];
$filters = $pipeline_data['filters'] ?? ['search' => '', 'scenario' => 'all', 'window_mode' => 'all', 'status' => 'all'];
$is_filtered = (trim((string) ($filters['search'] ?? '')) !== '')
    || (($filters['scenario'] ?? 'all') !== 'all')
    || (($filters['window_mode'] ?? 'all') !== 'all')
    || (($filters['status'] ?? 'all') !== 'all');
$scenarios = $pipeline_data['scenarios'] ?? Constants::getWizardScenarios();
$window_labels = Constants::getWindowModeLabels();
$can_manage = !empty($pipeline_data['can_manage']);
$colspan = $can_manage ? 9 : 8;
?>

<table class="list-table k8s-table cep-pipeline-table" id="cep-pipeline-table">
    <thead>
        <tr>
            <?php if ($can_manage): ?>
                <th class="cep-col-check">
                    <input type="checkbox"
                           id="cep-select-all-rules"
                           aria-label="<?= _('Select all rules') ?>"
                           title="<?= _('Select all visible rules') ?>">
                </th>
            <?php endif; ?>
            <th class="cep-col-order"><?= _('Order') ?></th>
            <th class="cep-col-rule"><?= _('Rule') ?></th>
            <th class="cep-col-window"><?= _('Time Window') ?></th>
            <th class="cep-col-filter"><?= _('Target Filter') ?></th>
            <th class="cep-col-affected"><?= _('Affected Problems') ?></th>
            <th class="cep-col-flow" title="<?= _('Pipeline execution flow after rule match') ?>"><?= _('Flow') ?></th>
            <th class="cep-col-status"><?= _('Status') ?></th>
            <th class="cep-col-actions"><?= _('Actions') ?></th>
        </tr>
    </thead>
    <tbody id="cep-pipeline-tbody">
        <?php if (empty($rules)): ?>
            <tr>
                <td colspan="<?= $colspan ?>" class="nothing-to-show"><?= _('No matching event processing rules found.') ?></td>
            </tr>
        <?php else: ?>
            <?php foreach ($rules as $rule): ?>
                <?php
                    $rule_id = (int) $rule['cep_ruleid'];
                    $sort_order = (int) $rule['sortorder'];
                    $is_enabled = ((int) $rule['status'] === Constants::RULE_STATUS_ENABLED);
                    $has_error = ($rule['error'] !== '');
                    $is_stop = ((int) $rule['stop'] === Constants::FLOW_STOP);
                    $win_mode = (int) $rule['window_mode'];
                    $win_label = $window_labels[$win_mode] ?? _('No Window');
                    $dur_label = ($win_mode !== Constants::WINDOW_NONE && $rule['duration'] !== '0')
                        ? ' · ' . htmlspecialchars($rule['duration'])
                        : '';
                    $cap_raw = trim((string) ($rule['capacity'] ?? '0'));
                    if ($win_mode !== Constants::WINDOW_NONE && DurationParser::isMacro($cap_raw)) {
                        $cap_label = ' · ' . sprintf(_('Cap: %s'), htmlspecialchars($cap_raw));
                    }
                    elseif ($win_mode !== Constants::WINDOW_NONE && (int) $cap_raw > 0) {
                        $cap_label = ' · ' . sprintf(_('Cap: %d'), (int) $cap_raw);
                    }
                    else {
                        $cap_label = '';
                    }

                    $scen_code = (string) ($rule['scenario_type'] ?? 'pro');
                    $scen_num = 0;
                    if (preg_match('/^scenario_(\d+)$/', $scen_code, $m)) {
                        $scen_num = (int) $m[1];
                    }
                    $scen_subtitle = ($scen_num > 0 && isset($scenarios[$scen_num]))
                        ? sprintf(_('Template %d: %s'), $scen_num, $scenarios[$scen_num]['short'])
                        : _('Pro Rule');
                    $edit_mode = ($scen_num > 0) ? 'wizard' : 'pro';

                    $cond_summary = CepRepository::formatRuleConditionsSummary($rule);
                    $group_summary = CepRepository::formatGroupBySummary($rule);
                    $counts = $rule['counts'] ?? ['windows' => 0, 'in_window' => 0, 'suppressed' => 0, 'closed' => 0, 'modified' => 0];

                    $row_class = '';
                    if ($has_error) {
                        $row_class = 'k8s-row-critical';
                    }
                    elseif (!$is_enabled) {
                        $row_class = 'cep-row-disabled';
                    }
                ?>
                <tr class="cep-pipeline-row <?= $row_class ?>"
                    data-ruleid="<?= $rule_id ?>"
                    data-sortorder="<?= $sort_order ?>"
                    draggable="<?= ($can_manage && !$is_filtered) ? 'true' : 'false' ?>">
                    <?php if ($can_manage): ?>
                        <td class="cep-col-check">
                            <input type="checkbox"
                                   class="js-cep-row-select"
                                   value="<?= $rule_id ?>"
                                   aria-label="<?= htmlspecialchars(sprintf(_('Select rule %s'), $rule['name'])) ?>">
                        </td>
                    <?php endif; ?>

                    <!-- 1. Order & Drag Handle -->
                    <td class="cep-col-order">
                        <div class="cep-order-cell">
                            <span class="cep-drag-handle <?= ($is_filtered || !$can_manage) ? 'is-disabled' : '' ?>"
                                  title="<?= !$can_manage ? _('Super Admin role required to reorder pipeline rules') : ($is_filtered ? _('Clear active filters to reorder the execution pipeline') : _('Drag row to reorder execution pipeline')) ?>">::</span>
                            <span class="k8s-tag k8s-tag-secondary cep-seq-badge" title="<?= htmlspecialchars(sprintf(_('Execution order #%d'), $sort_order + 1)) ?>">
                                #<?= $sort_order + 1 ?>
                            </span>
                        </div>
                    </td>

                    <!-- 2. Rule Name & Scenario Type -->
                    <td class="cep-col-rule">
                        <strong>
                            <?php if ($can_manage): ?>
                                <a href="javascript:void(0);"
                                   class="k8s-cluster-link js-cep-edit-rule"
                                   data-ruleid="<?= $rule_id ?>"
                                   data-mode="<?= $edit_mode ?>"
                                   title="<?= _('Click to edit rule configuration') ?>">
                                    <?= htmlspecialchars($rule['name']) ?>
                                </a>
                            <?php else: ?>
                                <a href="javascript:void(0);"
                                   class="k8s-cluster-link js-cep-open-inspector"
                                   data-ruleid="<?= $rule_id ?>"
                                   data-tab="flow"
                                   title="<?= _('Click to inspect rule flow (read-only)') ?>">
                                    <?= htmlspecialchars($rule['name']) ?>
                                </a>
                            <?php endif; ?>
                        </strong>
                        <div class="k8s-subtext"><?= htmlspecialchars($scen_subtitle) ?></div>
                    </td>

                    <!-- 3. Time Window -->
                    <td class="cep-col-window">
                        <span class="k8s-tag <?= $win_mode !== Constants::WINDOW_NONE ? 'k8s-tag-info' : 'k8s-tag-secondary' ?> cep-window-badge"
                              <?php if ($win_mode !== Constants::WINDOW_NONE && $group_summary !== ''): ?>
                                  title="<?= htmlspecialchars($group_summary) ?>"
                              <?php endif; ?>>
                            <?= htmlspecialchars($win_label) ?><?= $dur_label ?><?= $cap_label ?>
                        </span>
                        <?php if ($win_mode !== Constants::WINDOW_NONE && $group_summary !== ''): ?>
                            <div class="k8s-subtext cep-window-subtext"><?= htmlspecialchars($group_summary) ?></div>
                        <?php endif; ?>
                    </td>

                    <!-- 4. Target Filter -->
                    <td class="cep-col-filter">
                        <div class="cep-target-filter-text" title="<?= htmlspecialchars($cond_summary) ?>"><?= htmlspecialchars($cond_summary) ?></div>
                    </td>

                    <!-- 5. Affected Problems (Context-Aware Active & 24h Counters) -->
                    <td class="cep-col-affected">
                        <?php
                            $active_badges = [];
                            if ($win_mode !== Constants::WINDOW_NONE && (int) ($counts['windows'] ?? 0) > 0) {
                                $active_badges[] = [
                                    'cls' => 'k8s-tag-info',
                                    'tab' => 'windows',
                                    'filter' => '',
                                    'title' => _('Inspect active time windows for this rule'),
                                    'text' => sprintf(_('Windows: %d'), (int) $counts['windows'])
                                ];
                            }
                            if ($win_mode !== Constants::WINDOW_NONE && (int) ($counts['in_window'] ?? 0) > 0) {
                                $active_badges[] = [
                                    'cls' => 'k8s-tag-info',
                                    'tab' => 'windows',
                                    'filter' => '',
                                    'title' => _('Inspect problems currently held inside time windows'),
                                    'text' => sprintf(_('In Window: %d'), (int) $counts['in_window'])
                                ];
                            }
                            if ((int) ($counts['suppressed'] ?? 0) > 0) {
                                $active_badges[] = [
                                    'cls' => 'k8s-tag-warning',
                                    'tab' => 'history',
                                    'filter' => 'suppressed',
                                    'title' => _('Inspect open problems currently suppressed by this rule'),
                                    'text' => sprintf(_('Suppressed: %d'), (int) $counts['suppressed'])
                                ];
                            }
                            if ((int) ($counts['closed'] ?? 0) > 0) {
                                $active_badges[] = [
                                    'cls' => 'k8s-tag-success',
                                    'tab' => 'history',
                                    'filter' => 'closed',
                                    'title' => _('Inspect problems closed by this rule (last 24h)'),
                                    'text' => sprintf(_('Closed: %d'), (int) $counts['closed'])
                                ];
                            }
                            if ((int) ($counts['modified'] ?? 0) > 0) {
                                $active_badges[] = [
                                    'cls' => 'k8s-tag-info',
                                    'tab' => 'history',
                                    'filter' => 'modified',
                                    'title' => _('Inspect problem modifications by this rule (last 24h)'),
                                    'text' => sprintf(_('Modified: %d'), (int) $counts['modified'])
                                ];
                            }
                        ?>
                        <?php if (empty($active_badges)): ?>
                            <span class="cep-no-events-text"><?= _('No active events') ?></span>
                        <?php else: ?>
                            <div class="cep-affected-badges">
                                <?php foreach ($active_badges as $ab): ?>
                                    <button type="button"
                                            class="k8s-tag <?= $ab['cls'] ?> cep-tag-btn js-cep-open-inspector"
                                            data-ruleid="<?= $rule_id ?>"
                                            data-tab="<?= $ab['tab'] ?>"
                                            <?php if ($ab['filter'] !== ''): ?>
                                                data-history-filter="<?= $ab['filter'] ?>"
                                            <?php endif; ?>
                                            title="<?= htmlspecialchars($ab['title']) ?>">
                                        <?= htmlspecialchars($ab['text']) ?>
                                    </button>
                                <?php endforeach; ?>
                            </div>
                        <?php endif; ?>
                    </td>

                    <!-- 6. Pipeline Flow -->
                    <td class="cep-col-flow">
                        <?php if ($is_stop): ?>
                            <span class="status-badge status-critical"
                                  title="<?= _('Event processing stops after this rule matches') ?>">
                                <?= _('Stop') ?>
                            </span>
                        <?php else: ?>
                            <span class="status-badge status-secondary"
                                  title="<?= _('Evaluation continues to the next rule in pipeline') ?>">
                                <?= _('Continue') ?> &darr;
                            </span>
                        <?php endif; ?>
                    </td>

                    <!-- 7. Status -->
                    <td class="cep-col-status">
                        <div class="cep-status-cell">
                            <?php if ($can_manage): ?>
                                <button type="button"
                                        class="status-badge <?= $is_enabled ? 'status-healthy' : 'status-secondary' ?> cep-badge-btn js-cep-toggle-rule"
                                        data-ruleid="<?= $rule_id ?>"
                                        data-next-status="<?= $is_enabled ? Constants::RULE_STATUS_DISABLED : Constants::RULE_STATUS_ENABLED ?>"
                                        title="<?= $is_enabled ? _('Rule is Enabled. Click to Disable.') : _('Rule is Disabled. Click to Enable.') ?>">
                                    <?= $is_enabled ? _('Enabled') : _('Disabled') ?>
                                </button>
                            <?php else: ?>
                                <span class="status-badge <?= $is_enabled ? 'status-healthy' : 'status-secondary' ?>"
                                      title="<?= $is_enabled ? _('Rule is Enabled') : _('Rule is Disabled') ?>">
                                    <?= $is_enabled ? _('Enabled') : _('Disabled') ?>
                                </span>
                            <?php endif; ?>
                            <?php if ($has_error): ?>
                                <button type="button"
                                        class="status-badge status-critical cep-badge-btn js-cep-open-inspector"
                                        data-ruleid="<?= $rule_id ?>"
                                        data-tab="flow"
                                        title="<?= htmlspecialchars(sprintf(_('Runtime Error: %s'), $rule['error'])) ?>">
                                    <?= _('Error') ?>
                                </button>
                            <?php endif; ?>
                        </div>
                    </td>

                    <!-- 8. Actions -->
                    <td class="cep-col-actions cep-td-actions">
                        <div class="cep-actions-cell">
                            <a href="javascript:void(0);"
                               class="k8s-action-btn js-cep-open-inspector"
                               data-ruleid="<?= $rule_id ?>"
                               data-tab="<?= $win_mode === Constants::WINDOW_NONE ? 'history' : 'windows' ?>"
                               title="<?= _('Inspect windows, history, and rule flow') ?>">
                                <?= _('Inspect') ?>
                            </a>
                        </div>
                    </td>
                </tr>
            <?php endforeach; ?>
        <?php endif; ?>
    </tbody>
</table>

<?php if ($can_manage): ?>
    <div id="cep-mass-action-bar" class="cep-mass-action-bar" style="display: none;">
        <span id="cep-selected-count-label" class="cep-selected-count-label"><?= _('0 selected') ?></span>
        <div class="cep-mass-action-buttons">
            <button type="button" class="btn-alt js-cep-bulk-action" data-bulk-action="bulk_enable">
                <?= _('Enable') ?>
            </button>
            <button type="button" class="btn-alt js-cep-bulk-action" data-bulk-action="bulk_disable">
                <?= _('Disable') ?>
            </button>
            <button type="button" class="btn-alt js-cep-bulk-action" data-bulk-action="bulk_reset_windows">
                <?= _('Reset windows') ?>
            </button>
            <button type="button" class="btn-alt cep-btn-danger js-cep-bulk-action" data-bulk-action="bulk_delete">
                <?= _('Delete') ?>
            </button>
        </div>
    </div>
<?php endif; ?>
