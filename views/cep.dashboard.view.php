<?php declare(strict_types = 1);

use Modules\CepCorrelation\Includes\Constants;

/**
 * Main View 1: Event Processing (CEP) Pipeline, Active Windows & Full-Page Rule Inspector.
 *
 * @var CView $this
 * @var array $data
 */
$stats = $data['stats'] ?? [];
$rules = $data['rules'] ?? [];
$all_rules = $data['all_rules'] ?? [];
$active_windows = $data['active_windows'] ?? [];
$filters = $data['filters'] ?? ['search' => '', 'scenario' => 'all', 'window_mode' => 'all', 'status' => 'all'];
$health_banner = $data['health_banner'] ?? [
    'state' => 'healthy',
    'badge_class' => 'status-healthy',
    'badge_label' => _('Healthy'),
    'reason_text' => _('CEP correlation pipeline is operating normally.')
];
$hosts = $data['hosts'] ?? [];
$hostgroups = $data['hostgroups'] ?? [];
$scenarios = $data['scenarios'] ?? Constants::getWizardScenarios();
$window_modes = Constants::getWindowModeLabels();
$can_manage = !empty($data['can_manage']);
$csrf_tokens = $data['csrf_tokens'] ?? ['cep.rule.save' => '', 'cep.rule.manage' => ''];

$css_file = __DIR__ . '/../assets/css/cep.correlation.css';
$tl_file = __DIR__ . '/../assets/js/cep.window.timeline.js';
$fc_file = __DIR__ . '/../assets/js/cep.rule.flowchart.js';
$js_file = __DIR__ . '/../assets/js/cep.correlation.js';

$css_v = '8.0.4.' . (file_exists($css_file) ? filemtime($css_file) : time());
$tl_v = '8.0.4.' . (file_exists($tl_file) ? filemtime($tl_file) : time());
$fc_v = '8.0.4.' . (file_exists($fc_file) ? filemtime($fc_file) : time());
$js_v = '8.0.4.' . (file_exists($js_file) ? filemtime($js_file) : time());

$module_dir = basename(dirname(__DIR__));
$encoded_dir = str_replace('+', '%20', rawurlencode($module_dir));

if (!class_exists('CRawHtml')) {
    class CRawHtml extends CTag {
        private string $html;

        public function __construct(string $html) {
            $this->html = $html;
            parent::__construct('div', true);
        }

        public function toString($destroy = true) {
            return $this->html;
        }
    }
}

$html_page = (new CHtmlPage())
    ->setWebLayoutMode(CViewHelper::loadLayoutMode());

$open_cache_num = (int) ($stats['open_problems_cache'] ?? 0);
$active_win_num = (int) ($stats['active_windows'] ?? 0);
$prob_in_win_num = (int) ($stats['problems_in_windows'] ?? 0);
$suppressed_num = (int) ($stats['suppressed_problems'] ?? 0);
$discarded_num = (int) ($stats['discarded_events'] ?? 0);
$errors_num = (int) ($stats['rules_with_errors'] ?? 0);

ob_start();
?>

<button type="button" id="sidebar-button-toggle" class="btn-icon zi-menu" style="display: none;" aria-label="<?= _('Show sidebar') ?>" aria-controls="sidebar"></button>
<link rel="stylesheet" type="text/css" href="modules/<?= $encoded_dir ?>/assets/css/cep.correlation.css?v=<?= htmlspecialchars($css_v) ?>">

<div class="k8s-container quad-container quad-cep-container" id="quad-cep-root">
    <!-- Toast Notification Banner -->
    <div id="cep-toast-banner" class="cep-toast-banner" style="display: none;"></div>

    <!-- Breadcrumb Row (Shown only in Rule Inspector View) -->
    <div id="cep-breadcrumb-row" class="cep-breadcrumb-row" style="display: none;">
        <button type="button" id="cep-btn-back-dashboard" class="cep-breadcrumb-back">
            &larr; <?= _('Event Processing') ?>
        </button>
        <span class="cep-breadcrumb-sep">/</span>
        <span id="cep-breadcrumb-title" class="cep-breadcrumb-current"></span>
    </div>

    <!-- Header -->
    <div class="k8s-header-top">
        <div class="cep-header-title-wrap">
            <div class="header-title" style="margin-bottom: 0;">
                <h1 id="page-title-general"><?= _('Event Processing') ?></h1>
            </div>
            <div id="cep-top-view-switcher" class="cep-top-view-switcher" role="tablist" aria-label="<?= _('View switcher') ?>">
                <button type="button"
                        class="cep-top-view-btn is-active js-cep-top-view"
                        data-top-view="rules">
                    <span><?= _('Pipeline Rules') ?></span><span>(<span id="cep-top-rules-count"><?= count($all_rules) ?></span>)</span>
                </button>
                <button type="button"
                        class="cep-top-view-btn js-cep-top-view"
                        data-top-view="windows">
                    <span><?= _('Active Windows') ?></span><span>(<span id="cep-top-windows-count"><?= count($active_windows) ?></span>)</span>
                </button>
            </div>
        </div>
        <div class="k8s-header-actions">
            <?php if ($can_manage): ?>
                <button type="button" id="cep-btn-open-wizard" class="btn" title="<?= _('Open guided 9-template correlation wizard') ?>">
                    <?= _('Create rule (wizard)') ?>
                </button>
                <button type="button" id="cep-btn-open-pro" class="btn" title="<?= _('Open pro multi-stage rule editor') ?>">
                    <?= _('Create rule (pro)') ?>
                </button>
            <?php else: ?>
                <span class="status-badge status-secondary" title="<?= _('Modifying CEP rules requires Super Admin permissions') ?>">
                    <?= _('Read-Only View') ?>
                </span>
            <?php endif; ?>

            <a href="zabbix.php?action=problem.view&amp;filter_set=1&amp;show_suppressed=1&amp;show_symptoms=1" class="btn-alt" target="_blank">
                <?= _('Problems') ?>
            </a>

            <div class="k8s-refresh-rate-control" title="<?= _('Select auto-refresh interval') ?>">
                <span class="k8s-refresh-pulse-dot pulse" id="cep-refresh-dot"></span>
                <label for="cep-select-refresh-rate" class="k8s-refresh-rate-label"><?= _('Auto-refresh:') ?></label>
                <select id="cep-select-refresh-rate" class="k8s-select-refresh">
                    <option value="0"><?= _('Off') ?></option>
                    <option value="10"><?= _('10s') ?></option>
                    <option value="30" selected><?= _('30s') ?></option>
                    <option value="60"><?= _('1m') ?></option>
                    <option value="300"><?= _('5m') ?></option>
                </select>
            </div>

            <button type="button" id="cep-btn-refresh" class="btn-alt icon-refresh" title="<?= _('Refresh pipeline and live counters') ?>">
                <?= _('Refresh') ?>
            </button>
        </div>
    </div>

    <!-- Top Summary Bar: 6 Global CEP Engine Health Counters (Hidden in Inspector View) -->
    <div id="cep-kpi-strip" class="k8s-kpi-grid">
        <div class="k8s-kpi-card"
             title="<?= htmlspecialchars(_('Total active problems currently tracked in Zabbix memory.')) ?>">
            <div class="k8s-kpi-label"><?= _('Open Problems in Cache') ?></div>
            <div class="k8s-kpi-value" id="cep-kpi-open-problems"><?= $open_cache_num ?></div>
        </div>

        <div role="button"
             tabindex="0"
             id="cep-kpi-active-windows-card"
             class="k8s-kpi-card cep-kpi-card-link"
             title="<?= htmlspecialchars(_('Open Active Windows view across all rules.')) ?>">
            <div class="k8s-kpi-label cep-kpi-label-link">
                <span><?= _('Active Time Windows') ?></span>
                <span>&rarr;</span>
            </div>
            <div class="k8s-kpi-value" id="cep-kpi-active-windows"><?= $active_win_num ?></div>
        </div>

        <div class="k8s-kpi-card"
             title="<?= htmlspecialchars(_('Number of problems currently held inside active time windows.')) ?>">
            <div class="k8s-kpi-label"><?= _('Problems in Windows') ?></div>
            <div class="k8s-kpi-value" id="cep-kpi-problems-in-windows"><?= $prob_in_win_num ?></div>
        </div>

        <div class="k8s-kpi-card"
             title="<?= htmlspecialchars(_('Open problems currently hidden by Event Processing rules.')) ?>">
            <div class="k8s-kpi-label"><?= _('Suppressed Problems') ?></div>
            <div class="k8s-kpi-value" id="cep-kpi-suppressed-problems"><?= $suppressed_num ?></div>
        </div>

        <div class="k8s-kpi-card"
             title="<?= htmlspecialchars(_('Total events dropped before creation since server start.')) ?>">
            <div class="k8s-kpi-label"><?= _('Discarded Events') ?></div>
            <div class="k8s-kpi-value" id="cep-kpi-discarded-events"><?= $discarded_num ?></div>
        </div>

        <div class="k8s-kpi-card"
             title="<?= htmlspecialchars(_('Rules failing due to invalid macros or JavaScript errors.')) ?>">
            <div class="k8s-kpi-label"><?= _('Rules with Errors') ?></div>
            <div class="k8s-kpi-value <?= $errors_num > 0 ? 'cep-kpi-value-critical' : '' ?>" id="cep-kpi-rules-errors"><?= $errors_num ?></div>
        </div>
    </div>

    <!-- Status Summary Banner (Hidden when healthy) -->
    <div class="k8s-status-reason status-reason-<?= htmlspecialchars($health_banner['state']) ?>"
         id="cep-status-reason-banner"
         <?= ($health_banner['state'] ?? 'healthy') === 'healthy' ? 'style="display: none;"' : '' ?>>
        <span class="status-badge <?= htmlspecialchars($health_banner['badge_class']) ?>" id="cep-status-reason-badge">
            <?= htmlspecialchars($health_banner['badge_label']) ?>
        </span>
        <div class="k8s-status-reason-text" id="cep-status-reason-text">
            <strong><?= _('Status Summary:') ?></strong>
            <span><?= htmlspecialchars($health_banner['reason_text']) ?></span>
        </div>
    </div>

    <!-- TOP VIEW 1: PIPELINE RULES -->
    <div id="cep-view-rules">
        <div class="k8s-filter-container">
            <form method="get" action="zabbix.php" class="k8s-filter-form" id="cep-filter-form">
                <input type="hidden" name="action" value="cep.dashboard.view">

                <div class="k8s-filter-field">
                    <label for="filter_search"><?= _('Search rule') ?></label>
                    <input type="text"
                           id="filter_search"
                           name="search"
                           value="<?= htmlspecialchars($filters['search']) ?>"
                           placeholder="<?= _('Rule name, tag, host...') ?>"
                           class="k8s-input">
                </div>

                <div class="k8s-filter-field">
                    <label for="filter_scenario"><?= _('Template') ?></label>
                    <select id="filter_scenario" name="scenario" class="k8s-select">
                        <option value="all" <?= $filters['scenario'] === 'all' ? 'selected' : '' ?>><?= _('All Templates & Pro') ?></option>
                        <?php foreach ($scenarios as $sid => $sc): ?>
                            <?php $scode = 'scenario_' . $sid; ?>
                            <option value="<?= $scode ?>" <?= $filters['scenario'] === $scode ? 'selected' : '' ?>>
                                <?= htmlspecialchars(sprintf(_('Template %d: %s'), (int) $sid, $sc['short'])) ?>
                            </option>
                        <?php endforeach; ?>
                        <option value="pro" <?= $filters['scenario'] === 'pro' ? 'selected' : '' ?>><?= _('Pro Custom Rules') ?></option>
                    </select>
                </div>

                <div class="k8s-filter-field">
                    <label for="filter_window_mode"><?= _('Time window') ?></label>
                    <select id="filter_window_mode" name="window_mode" class="k8s-select">
                        <option value="all" <?= $filters['window_mode'] === 'all' ? 'selected' : '' ?>><?= _('All Window Modes') ?></option>
                        <?php foreach ($window_modes as $wcode => $wlabel): ?>
                            <option value="<?= (int) $wcode ?>" <?= $filters['window_mode'] === (string) $wcode ? 'selected' : '' ?>>
                                <?= htmlspecialchars($wlabel) ?>
                            </option>
                        <?php endforeach; ?>
                    </select>
                </div>

                <div class="k8s-filter-field">
                    <label for="filter_status"><?= _('Status') ?></label>
                    <select id="filter_status" name="status" class="k8s-select">
                        <option value="all" <?= $filters['status'] === 'all' ? 'selected' : '' ?>><?= _('All') ?></option>
                        <option value="enabled" <?= $filters['status'] === 'enabled' ? 'selected' : '' ?>><?= _('Enabled') ?></option>
                        <option value="disabled" <?= $filters['status'] === 'disabled' ? 'selected' : '' ?>><?= _('Disabled') ?></option>
                        <option value="error" <?= $filters['status'] === 'error' ? 'selected' : '' ?>><?= _('With Errors') ?></option>
                    </select>
                </div>

                <div class="k8s-filter-actions">
                    <button type="submit" class="btn"><?= _('Apply') ?></button>
                    <a href="zabbix.php?action=cep.dashboard.view" class="btn-alt" id="cep-btn-filter-reset"><?= _('Reset') ?></a>
                </div>
            </form>
        </div>

        <div class="table-forms-container">
            <div class="k8s-tab-content-wrapper">
                <div id="cep-tab-loading" class="k8s-tab-loading-overlay" style="display: none;">
                    <div class="k8s-spinner-card">
                        <div class="k8s-spinner"></div>
                        <span><?= _('Synchronizing CEP pipeline state...') ?></span>
                    </div>
                </div>

                <div id="cep-pipeline-table-container">
                    <?php
                        $pipeline_data = $data;
                        include __DIR__ . '/partials/pipeline_table.php';
                    ?>
                </div>
            </div>
        </div>
    </div>

    <!-- TOP VIEW 2: ACTIVE WINDOWS SUMMARY -->
    <div id="cep-view-windows" style="display: none;">
        <div class="table-forms-container">
            <table class="list-table k8s-table cep-all-windows-table">
                <thead>
                    <tr>
                        <th style="width: 90px;"><?= _('Window') ?></th>
                        <th><?= _('CEP Rule') ?></th>
                        <th style="width: 210px;"><?= _('Time Window') ?></th>
                        <th><?= _('Group Key') ?></th>
                        <th style="width: 130px;"><?= _('Members / Cap') ?></th>
                        <th style="width: 150px;"><?= _('Estimated Expiry') ?></th>
                        <th style="width: 185px; text-align: right;"><?= _('Actions') ?></th>
                    </tr>
                </thead>
                <tbody id="cep-all-windows-tbody">
                    <?php if (empty($active_windows)): ?>
                        <tr>
                            <td colspan="7" class="nothing-to-show"><?= _('No active CEP windows open.') ?></td>
                        </tr>
                    <?php else: ?>
                        <?php foreach ($active_windows as $aw): ?>
                            <?php
                                $aw_cap = trim((string) ($aw['capacity'] ?? '0'));
                                $aw_cap_text = ($aw_cap !== '' && $aw_cap !== '0') ? $aw_cap : _('Unlimited');
                                $aw_exp = (int) ($aw['expires_at'] ?? 0);
                                $aw_now = (int) ($aw['server_now'] ?? time());
                                if (!empty($aw['is_macro_duration'])) {
                                    $aw_exp_text = sprintf(_('Dynamic (%s)'), (string) ($aw['duration'] ?? ''));
                                }
                                elseif ($aw_exp > 0) {
                                    $diff = $aw_exp - $aw_now;
                                    $aw_exp_text = ($diff < 0)
                                        ? sprintf(_('Overdue %s'), \Modules\CepCorrelation\Includes\DurationParser::formatSeconds(abs($diff)))
                                        : \Modules\CepCorrelation\Includes\DurationParser::formatSeconds($diff);
                                }
                                else {
                                    $aw_exp_text = _('Indefinite');
                                }
                            ?>
                            <tr>
                                <td><span class="cep-mono"><strong>#<?= (int) $aw['cep_windowid'] ?></strong></span></td>
                                <td>
                                    <a href="javascript:void(0);"
                                       class="k8s-cluster-link js-cep-open-window-timeline"
                                       data-ruleid="<?= (int) $aw['cep_ruleid'] ?>"
                                       data-windowid="<?= (int) $aw['cep_windowid'] ?>">
                                        <?= htmlspecialchars((string) $aw['rule_name']) ?>
                                    </a>
                                </td>
                                <td>
                                    <span class="k8s-tag k8s-tag-info">
                                        <?= htmlspecialchars((string) $aw['window_label']) ?><?= !empty($aw['duration']) ? (' · ' . htmlspecialchars((string) $aw['duration'])) : '' ?>
                                    </span>
                                </td>
                                <td><span class="cep-mono"><?= htmlspecialchars((string) $aw['group_by_summary']) ?></span></td>
                                <td class="cep-mono"><?= (int) $aw['member_count'] ?> / <?= htmlspecialchars($aw_cap_text) ?></td>
                                <td class="cep-mono"><?= htmlspecialchars($aw_exp_text) ?></td>
                                <td style="text-align: right;">
                                    <div class="cep-actions-cell" style="justify-content: flex-end;">
                                        <button type="button"
                                                class="btn cep-btn-xs js-cep-open-window-timeline"
                                                data-ruleid="<?= (int) $aw['cep_ruleid'] ?>"
                                                data-windowid="<?= (int) $aw['cep_windowid'] ?>">
                                            <?= _('Open Timeline') ?>
                                        </button>
                                        <?php if ($can_manage): ?>
                                            <button type="button"
                                                    class="btn-alt cep-btn-xs js-cep-reset-rule-windows"
                                                    data-ruleid="<?= (int) $aw['cep_ruleid'] ?>"
                                                    data-rulename="<?= htmlspecialchars((string) ($aw['rule_name'] ?? '')) ?>">
                                                <?= _('Reset') ?>
                                            </button>
                                        <?php endif; ?>
                                    </div>
                                </td>
                            </tr>
                        <?php endforeach; ?>
                    <?php endif; ?>
                </tbody>
            </table>
        </div>
    </div>

    <!-- TOP VIEW 3: FULL-PAGE RULE INSPECTOR -->
    <div id="cep-view-inspector" class="cep-view-inspector" style="display: none;">
        <div class="cep-inspector-summary-card">
            <div class="cep-inspector-summary-left">
                <div class="cep-inspector-title-row">
                    <?php if ($can_manage): ?>
                        <button type="button"
                                id="cep-inspector-title-edit"
                                class="cep-inspector-title-btn"
                                data-ruleid="0"
                                title="<?= _('Edit rule configuration') ?>">
                            <?= _('Rule Inspector') ?>
                        </button>
                    <?php else: ?>
                        <span id="cep-inspector-title-text" class="cep-inspector-title-static">
                            <?= _('Rule Inspector') ?>
                        </span>
                    <?php endif; ?>
                    <span id="cep-inspector-window-badge" class="k8s-tag k8s-tag-info"></span>
                    <span id="cep-inspector-status-badge" class="status-badge status-healthy"></span>
                </div>
                <div id="cep-inspector-rule-meta" class="cep-inspector-rule-meta"></div>
            </div>
            <div class="cep-inspector-summary-actions">
                <?php if ($can_manage): ?>
                    <button type="button"
                            id="cep-btn-edit-inspector-rule"
                            class="btn-alt"
                            data-ruleid="0"
                            title="<?= _('Edit rule configuration') ?>">
                        <?= _('Edit rule') ?>
                    </button>
                    <button type="button"
                            id="cep-btn-reset-windows"
                            class="btn-alt cep-btn-warn"
                            data-ruleid="0"
                            style="display: none;"
                            title="<?= _('Clear active time windows for this rule') ?>">
                        <?= _('Reset windows') ?>
                    </button>
                <?php endif; ?>
            </div>
        </div>

        <div class="table-forms-container cep-inspector-panel-card">
            <div id="cep-inspector-view-body" class="cep-inspector-view-body">
                <!-- Populated dynamically via cep.inspector.view AJAX -->
            </div>
        </div>
    </div>

    <!-- VIEW 3: WIZARD MODAL -->
    <?php include __DIR__ . '/partials/wizard_modal.php'; ?>

    <!-- VIEW 4: PRO EDITOR MODAL -->
    <?php include __DIR__ . '/partials/pro_editor_modal.php'; ?>
</div>

<script>
window.QUAD_CEP_CONFIG = <?= json_encode([
    'hosts' => $hosts,
    'hostgroups' => $hostgroups,
    'tag_catalog' => $data['tag_catalog'] ?? ['tags' => [], 'values_by_tag' => []],
    'scenarios' => $scenarios,
    'js_presets' => Constants::getJsPresets(),
    'all_rules' => $all_rules,
    'active_windows' => $active_windows,
    'severities' => Constants::getSeverityLabels(),
    'window_modes' => Constants::getWindowModeLabels(),
    'pro_window_modes' => Constants::getProWindowModeLabels(),
    'window_mode_help' => Constants::getWindowModeHelp(),
    'execute_when_labels' => Constants::getExecuteWhenLabels(),
    'pro_execute_when_labels' => Constants::getProExecuteWhenLabels(),
    'action_labels' => Constants::getActionLabels(),
    'applies_to_labels' => Constants::getAppliesToLabels(),
    'op_condition_labels' => Constants::getOpConditionLabels(),
    'op_condition_state_labels' => Constants::getOpConditionStateLabels(),
    'can_manage' => $can_manage,
    'csrf_tokens' => $csrf_tokens
], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?>;
</script>
<script src="modules/<?= $encoded_dir ?>/assets/js/cep.window.timeline.js?v=<?= htmlspecialchars($tl_v) ?>"></script>
<script src="modules/<?= $encoded_dir ?>/assets/js/cep.rule.flowchart.js?v=<?= htmlspecialchars($fc_v) ?>"></script>
<script src="modules/<?= $encoded_dir ?>/assets/js/cep.correlation.js?v=<?= htmlspecialchars($js_v) ?>"></script>
<?php
$html_page->addItem(new CRawHtml((string) ob_get_clean()))->show();
