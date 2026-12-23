<?php declare(strict_types = 1);

use Modules\CepCorrelation\Includes\Constants;

/**
 * Partial view for View 4: Pro Event Processing Editor Modal (Sections 3, 4 & 5).
 * Features Dynamic Visibility & Scope Matrix, 4 Generic JS Presets, Stage-Prefixed Numbering (1.1, 2.1, 3.1),
 * Dual Structured Logical Condition Cards (filter vs scope_filter), and Live RuleFlowVisualizer.
 */
$pro_window_modes = Constants::getProWindowModeLabels();
$wm_help = Constants::getWindowModeHelp();
$js_presets = Constants::getJsPresets();
?>

<div id="cep-pro-modal-overlay" class="quad-modal-overlay" style="display: none;">
    <div class="quad-modal-dialog cep-modal-xxl">
        <div class="quad-modal-header">
            <div class="cep-modal-title-group">
                <h3 id="cep-pro-modal-title" class="quad-modal-title">
                    <?= _('Pro rule editor') ?>
                </h3>
            </div>
            <div class="cep-modal-header-actions">
                <button type="button"
                        id="cep-btn-toggle-pro-flow"
                        class="btn-alt is-active"
                        aria-expanded="true"
                        title="<?= _('Toggle live graphical rule flow diagram') ?>">
                    <?= _('Hide Live Flow Diagram') ?>
                </button>
                <button type="button" tabindex="-1" class="quad-modal-close js-cep-close-pro" title="<?= _('Close') ?>">&times;</button>
            </div>
        </div>

        <div class="quad-modal-body cep-pro-body">
            <form id="cep-pro-form" onsubmit="return false;">
                <input type="hidden" id="pro_cep_ruleid" value="0">
                <input type="hidden" id="pro_window_mode" value="1">
                <input type="hidden" id="pro_sortorder" value="-1">

                <div class="cep-pro-workspace" id="cep-pro-workspace">
                    <!-- Left Column: Rule Header, Dynamic Window Matrix & 3-Stage Operations -->
                    <div class="cep-pro-editor-col">
                        <!-- 1. Top Rule Header & Structured Target Conditions Card -->
                        <div class="cep-pro-block">
                            <div class="cep-pro-top-row">
                                <div class="cep-pro-field-grow">
                                    <label class="cep-field-label" for="pro_rule_name">
                                        <?= _('Rule Name:') ?> <span class="cep-req">*</span>
                                    </label>
                                    <input type="text"
                                           id="pro_rule_name"
                                           class="quad-input cep-input-full"
                                           placeholder="<?= _('Custom Multi-Stage Rule') ?>"
                                           required>
                                </div>
                            </div>

                            <div class="cep-pro-flags-row">
                                <label class="cep-check-label" title="<?= _('Stop evaluating subsequent rules when this rule matches') ?>">
                                    <input type="checkbox" id="pro_stop_after" checked>
                                    <span><?= _('Stop after this rule') ?></span>
                                </label>
                                <label class="cep-check-label">
                                    <input type="checkbox" id="pro_status_enabled" checked>
                                    <span><?= _('Enabled') ?></span>
                                </label>
                            </div>

                            <div class="cep-pro-conditions-bar">
                                <div class="cep-logic-card" id="pro_conditions_card">
                                    <div class="cep-logic-hdr">
                                        <div class="cep-logic-hdr-left">
                                            <span class="cep-logic-title"><?= _('Conditions') ?></span>
                                            <label class="cep-logic-match-wrap" for="pro_evaltype">
                                                <span><?= _('Type of calculation:') ?></span>
                                                <select id="pro_evaltype" class="quad-select cep-logic-eval-select">
                                                    <option value="0"><?= _('And/Or') ?></option>
                                                    <option value="1"><?= _('And') ?></option>
                                                    <option value="2"><?= _('Or') ?></option>
                                                    <option value="3"><?= _('Custom expression') ?></option>
                                                </select>
                                            </label>
                                        </div>
                                        <button type="button" class="btn-alt cep-btn-xs" id="pro_add_condition_btn">
                                            + <?= _('Add Condition') ?>
                                        </button>
                                    </div>
                                    <div id="pro_conditions_list" class="cep-logic-rows"></div>
                                    <div id="pro_formula_wrap" class="cep-formula-bar" style="display: none;">
                                        <label class="cep-formula-label" for="pro_formula"><?= _('Formula:') ?></label>
                                        <input type="text" id="pro_formula" class="quad-input cep-formula-input" placeholder="<?= _('e.g. A and (B or C)') ?>" autocomplete="off">
                                        <span class="k8s-subtext cep-formula-hint"><?= _('Use condition IDs (A, B, ...) with and / or / not') ?></span>
                                    </div>
                                </div>
                            </div>
                        </div>

                        <!-- 2. Time Window & Context-Aware Parameters -->
                        <div class="cep-pro-block">
                            <div class="cep-window-mode-sticky-bar">
                                <div class="cep-pro-block-title"><?= _('Time window') ?></div>
                                <div class="cep-window-mode-selector" id="pro_window_mode_tabs">
                                    <?php foreach ($pro_window_modes as $wm_code => $wm_label): ?>
                                        <?php
                                            $wm_meta = $wm_help[(int) $wm_code] ?? [];
                                            $wm_tip = trim(($wm_meta['lead'] ?? '') . ' ' . ($wm_meta['detail'] ?? ''));
                                        ?>
                                        <button type="button"
                                                class="cep-wm-btn <?= (int) $wm_code === 1 ? 'is-active' : '' ?> js-pro-wm-btn"
                                                data-wm="<?= (int) $wm_code ?>"
                                                title="<?= htmlspecialchars($wm_tip) ?>">
                                            <?= htmlspecialchars($wm_label) ?>
                                        </button>
                                    <?php endforeach; ?>
                                </div>
                                <?php $initial_wm_help = $wm_help[Constants::WINDOW_SIMPLE_MULTI] ?? []; ?>
                                <div id="pro_window_mode_help_strip" class="cep-pro-wm-help-strip" aria-live="polite">
                                    <div class="cep-pro-wm-help-lead" id="pro_wm_help_lead"><?= $initial_wm_help['lead_html'] ?? '' ?></div>
                                    <div class="cep-pro-wm-help-detail" id="pro_wm_help_detail"><?= $initial_wm_help['detail_html'] ?? '' ?></div>
                                </div>
                            </div>

                            <div id="pro_window_params_row" class="cep-pro-window-params">
                                <div class="cep-pro-param-item">
                                    <label class="cep-field-label" for="pro_duration"><?= _('Duration:') ?></label>
                                    <input type="text" id="pro_duration" class="quad-input cep-input-xs" value="10m" placeholder="10m">
                                </div>

                                <div class="cep-pro-param-item">
                                    <label class="cep-field-label"><?= _('Capacity:') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-radio-inline">
                                            <input type="radio" name="pro_capacity_mode" value="unlimited" checked>
                                            <span><?= _('Unlimited') ?></span>
                                        </label>
                                        <label class="cep-radio-inline">
                                            <input type="radio" name="pro_capacity_mode" value="limited">
                                            <span><?= _('Limited') ?></span>
                                        </label>
                                        <input type="text"
                                               id="pro_capacity_val"
                                               class="quad-input cep-input-xs"
                                               value="5"
                                               placeholder="5 or {$MACRO}"
                                               autocomplete="off"
                                               title="<?= _('Integer 0..2147483647 or user macro (e.g. {$MAX_CAP})') ?>"
                                               style="width: 112px; display: none;">
                                    </div>
                                </div>

                                <div class="cep-pro-param-item" style="flex: 1; min-width: 250px;">
                                    <label class="cep-field-label"><?= _('Group by:') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="pro_group_host" checked>
                                            <span><?= _('Host') ?></span>
                                        </label>
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="pro_group_hostgroup">
                                            <span><?= _('Host group') ?></span>
                                        </label>
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="pro_group_tag_chk">
                                            <span><?= _('Tag') ?></span>
                                        </label>
                                        <input type="text" id="pro_group_tags" class="quad-input cep-input-sm" data-cep-tag-ac="csv" autocomplete="off" value="site" placeholder="<?= _('Comma-separated tags') ?>" style="display: none;">
                                    </div>
                                </div>

                                <!-- Native Event Count Tag Control (Cause & Symptoms only) -->
                                <div class="cep-pro-param-item" id="pro_event_count_wrap" style="display: none;">
                                    <label class="cep-field-label" for="pro_event_count_mode"><?= _('Event count tag:') ?></label>
                                    <div class="cep-check-row">
                                        <select id="pro_event_count_mode" class="quad-select cep-input-xs">
                                            <option value="no" selected><?= _('No') ?></option>
                                            <option value="yes"><?= _('Yes') ?></option>
                                        </select>
                                        <input type="text"
                                               id="pro_event_count_tag"
                                               class="quad-input cep-input-sm"
                                               data-cep-tag-ac="name"
                                               autocomplete="off"
                                               value=""
                                               placeholder="<?= _('Tag name (e.g., symptoms)') ?>"
                                               style="display: none;">
                                    </div>
                                </div>
                            </div>

                            <!-- Pattern Match (JS) Script Editor + [Load JS Preset v] (Section 3.1 & 3.2) -->
                            <div id="pro_pattern_script_box" class="cep-pro-script-box" style="display: none;">
                                <div class="cep-section-header-row cep-js-script-hdr">
                                    <label class="cep-field-label" for="pro_script" style="margin: 0;">
                                        <?= _('Pattern Evaluation Script (ES5 JavaScript — cep_get_events(), 1s tick):') ?>
                                    </label>
                                    <div class="cep-js-preset-controls">
                                        <select id="pro_js_preset_select" class="quad-select cep-js-preset-select" title="<?= _('Load a C-engine-compliant idempotent JS preset') ?>">
                                            <option value=""><?= _('Load JS Preset...') ?></option>
                                            <?php foreach ($js_presets as $preset_key => $preset_meta): ?>
                                                <option value="<?= htmlspecialchars($preset_key) ?>">
                                                    <?= htmlspecialchars($preset_meta['title']) ?>
                                                </option>
                                            <?php endforeach; ?>
                                        </select>
                                    </div>
                                </div>

                                <div id="pro_js_preset_params_bar" class="cep-js-preset-bar" style="display: none;">
                                    <div id="pro_js_preset_fields" class="cep-js-preset-fields"></div>
                                    <div class="cep-js-preset-actions">
                                        <label class="cep-check-label" title="<?= _('Also add or update matching Entering the Window (When Pattern Matches) operations') ?>">
                                            <input type="checkbox" id="pro_js_preset_sync_ops" checked>
                                            <span><?= _('Include matching Entering the Window operation(s)') ?></span>
                                        </label>
                                        <button type="button" class="btn cep-btn-xs" id="pro_apply_js_preset_btn">
                                            <?= _('Apply Preset') ?>
                                        </button>
                                    </div>
                                </div>

                                <textarea id="pro_script" class="quad-input cep-code-textarea" rows="7" placeholder="var events = cep_get_events(); ... return &quot;false&quot;;"></textarea>
                                <span class="cep-field-hint">
                                    <?= _('Valid event proxy fields: eventid, name, severity, clock, ns, tags, is_open, is_suppressed, is_symptom, is_copied. Must return "true" only while unprocessed target events remain.') ?>
                                </span>
                            </div>
                        </div>

                        <!-- 3. Operations Timeline (Grouped by 3 Chronological Execution Stages, Section 4.2) -->
                        <div class="cep-pro-block">
                            <div class="cep-pro-block-title"><?= _('Operations') ?></div>

                            <!-- STAGE 1: BEFORE THE WINDOW (On problem creation) -->
                            <div class="cep-stage-box" data-stage="1" id="pro_stage_1_box">
                                <div class="cep-stage-header">
                                    <div class="cep-stage-title">
                                        <span class="status-badge status-info"><?= _('Before the Window') ?></span>
                                        <strong id="pro_stage_1_title"><?= _('On problem creation') ?></strong>
                                    </div>
                                    <button type="button" class="btn-alt cep-btn-xs js-pro-add-op" data-stage="1">
                                        + <?= _('Add Operation') ?>
                                    </button>
                                </div>
                                <div id="pro_stage_1_ops" class="cep-stage-ops-list"></div>
                            </div>

                            <!-- STAGE 2: ENTERING THE WINDOW (Inside time window) -->
                            <div class="cep-stage-box" data-stage="2" id="pro_stage_2_box">
                                <div class="cep-stage-header">
                                    <div class="cep-stage-title">
                                        <span class="status-badge status-healthy"><?= _('Entering the Window') ?></span>
                                        <strong id="pro_stage_2_title"><?= _('Inside time window') ?></strong>
                                    </div>
                                    <button type="button" class="btn-alt cep-btn-xs js-pro-add-op" data-stage="2">
                                        + <?= _('Add Operation') ?>
                                    </button>
                                </div>
                                <div id="pro_stage_2_ops" class="cep-stage-ops-list"></div>
                            </div>

                            <!-- STAGE 3: OUTSIDE THE WINDOW (On recovery or window exit) -->
                            <div class="cep-stage-box" data-stage="3" id="pro_stage_3_box">
                                <div class="cep-stage-header">
                                    <div class="cep-stage-title">
                                        <span class="status-badge status-warning"><?= _('Outside the Window') ?></span>
                                        <strong id="pro_stage_3_title"><?= _('On recovery or window exit') ?></strong>
                                    </div>
                                    <button type="button" class="btn-alt cep-btn-xs js-pro-add-op" data-stage="3">
                                        + <?= _('Add Operation') ?>
                                    </button>
                                </div>
                                <div id="pro_stage_3_ops" class="cep-stage-ops-list"></div>
                            </div>
                        </div>

                        <!-- 4. Clean Pre-Save Validation Banner -->
                        <div id="pro_validation_container" class="cep-validation-container"></div>
                    </div>

                    <!-- Right Split Pane: Live Graphical RuleFlowVisualizer -->
                    <div class="cep-pro-visualizer-col" id="cep-pro-visualizer-pane">
                        <div class="cep-visualizer-card">
                            <div class="cep-visualizer-card-header">
                                <div class="cep-visualizer-card-title">
                                    <strong><?= _('LIVE RULE FLOW') ?></strong>
                                </div>
                                <div class="cep-visualizer-hdr-right">
                                    <span class="k8s-tag k8s-tag-info" id="pro_flow_mode_badge"><?= _('Sliding (Multiple)') ?></span>
                                </div>
                            </div>
                            <div id="cep-pro-flow-visualizer" class="cep-flow-visualizer-root"></div>
                        </div>
                    </div>
                </div>
            </form>
        </div>

        <div class="quad-modal-footer cep-modal-footer">
            <div class="cep-footer-left">
                <div id="pro_validation_summary_pill" class="cep-validation-summary-wrap">
                    <span class="k8s-tag k8s-tag-success"><?= _('Validation passed') ?></span>
                </div>
            </div>
            <div class="cep-footer-right">
                <label class="cep-check-label cep-reset-win-check" id="pro_reset_windows_wrap" style="display: none;">
                    <input type="checkbox" id="pro_reset_active_windows" checked>
                    <span><?= _('Reset active time windows upon saving') ?></span>
                </label>
                <?php if (!empty($can_manage)): ?>
                    <button type="button" class="btn-alt" id="cep-btn-pro-clone" style="display: none;">
                        <?= _('Clone') ?>
                    </button>
                    <button type="button" class="btn-alt cep-btn-danger" id="cep-btn-pro-delete" style="display: none;">
                        <?= _('Delete') ?>
                    </button>
                <?php endif; ?>
                <button type="button" class="btn" id="cep-btn-pro-save">
                    <?= _('Add') ?>
                </button>
                <button type="button" class="btn-alt js-cep-close-pro">
                    <?= _('Cancel') ?>
                </button>
            </div>
        </div>
    </div>
</div>
