<?php declare(strict_types = 1);

use Modules\CepCorrelation\Includes\Constants;

/**
 * Partial view for View 3: Guided 9-Template Wizard Modal (Sections 2.1, 2.2, 4.3 & 5).
 * Implements Clean Two-Tier Step 1 (4 Everyday Primary + 5 Advanced & Pattern Templates)
 * and 60%/40% Step 2 Split with Structured Logical Condition Cards and Live RuleFlowVisualizer.
 *
 * @var array $scenarios
 * @var array $hosts
 * @var array $hostgroups
 */
$severities = Constants::getSeverityLabels();
$primary_ids = [1, 2, 3, 4];
$advanced_ids = [5, 6, 7, 8, 9];
?>

<div id="cep-wizard-modal-overlay" class="quad-modal-overlay" style="display: none;">
    <div class="quad-modal-dialog cep-modal-xxl">
        <div class="quad-modal-header">
            <div class="cep-modal-title-group">
                <h3 id="cep-wizard-modal-title" class="quad-modal-title">
                    <?= _('Rule wizard') ?>
                </h3>
                <span class="cep-modal-step-muted" id="cep-wizard-step-badge">
                    <?= _('Step 1 of 2') ?>
                </span>
            </div>
            <button type="button" tabindex="-1" class="quad-modal-close js-cep-close-wizard" title="<?= _('Close') ?>">&times;</button>
        </div>

        <div class="quad-modal-body cep-wizard-body">
            <!-- STEP 1: Clean Two-Tier Template Picker (4 Everyday Templates + 5 Collapsible Advanced Templates) -->
            <div id="cep-wizard-step-1" class="cep-wizard-step is-active">
                <div class="cep-step-section-label">
                    <?= _('Everyday Templates') ?>
                </div>
                <div class="cep-scenario-grid cep-scenario-grid-primary" id="cep-wizard-primary-grid">
                    <?php foreach ($primary_ids as $scen_id): ?>
                        <?php if (!isset($scenarios[$scen_id])) { continue; } ?>
                        <?php $scen = $scenarios[$scen_id]; ?>
                        <div class="cep-scenario-card cep-scenario-card-primary js-cep-select-scenario"
                             data-scenario-id="<?= (int) $scen_id ?>"
                             tabindex="0">
                            <div>
                                <div class="cep-scenario-card-top">
                                    <h4 class="cep-scenario-title"><?= htmlspecialchars($scen['title']) ?></h4>
                                    <span class="cep-scenario-num-hint">#<?= (int) $scen_id ?></span>
                                </div>
                                <p class="cep-scenario-desc"><?= htmlspecialchars($scen['description']) ?></p>
                            </div>
                            <div class="cep-scenario-card-footer">
                                <span class="k8s-cluster-link"><?= _('Configure Template') ?> &rarr;</span>
                            </div>
                        </div>
                    <?php endforeach; ?>
                </div>

                <div class="cep-adv-scenarios-bar">
                    <button type="button"
                            class="btn-alt cep-adv-toggle-btn"
                            id="cep-btn-toggle-advanced-scenarios"
                            aria-expanded="false">
                        + <?= _('Show 5 Advanced Templates') ?>
                    </button>
                </div>

                <div id="cep-wizard-advanced-section" class="cep-wizard-advanced-section" style="display: none;">
                    <div class="cep-step-section-label" style="margin-top: 4px;">
                        <?= _('Advanced Templates') ?>
                    </div>
                    <div class="cep-scenario-grid">
                        <?php foreach ($advanced_ids as $scen_id): ?>
                            <?php if (!isset($scenarios[$scen_id])) { continue; } ?>
                            <?php $scen = $scenarios[$scen_id]; ?>
                            <div class="cep-scenario-card js-cep-select-scenario"
                                 data-scenario-id="<?= (int) $scen_id ?>"
                                 tabindex="0">
                                <div>
                                    <div class="cep-scenario-card-top">
                                        <h4 class="cep-scenario-title"><?= htmlspecialchars($scen['title']) ?></h4>
                                        <span class="cep-scenario-num-hint">#<?= (int) $scen_id ?></span>
                                    </div>
                                    <p class="cep-scenario-desc"><?= htmlspecialchars($scen['description']) ?></p>
                                </div>
                                <div class="cep-scenario-card-footer">
                                    <span class="k8s-cluster-link"><?= _('Configure Template') ?> &rarr;</span>
                                </div>
                            </div>
                        <?php endforeach; ?>
                    </div>
                </div>
            </div>

            <!-- STEP 2: 60% Guided Inputs + 40% Live Graphical Rule Flow Visualizer -->
            <div id="cep-wizard-step-2" class="cep-wizard-step" style="display: none;">
                <form id="cep-wizard-form" onsubmit="return false;">
                    <input type="hidden" id="wiz_cep_ruleid" value="0">
                    <input type="hidden" id="wiz_scenario_id" value="1">
                    <input type="hidden" id="wiz_sortorder" value="-1">
                    <input type="hidden" id="wiz_status" value="0">

                    <div class="cep-wizard-selected-banner">
                        <div class="cep-wizard-selected-info">
                            <div class="cep-wizard-selected-heading">
                                <span class="status-badge status-info" id="wiz_selected_num_badge"><?= _('Template #1') ?></span>
                                <strong id="wiz_selected_title"><?= _('Modify or Drop Problems') ?></strong>
                            </div>
                            <div class="cep-wizard-selected-subtitle" id="wiz_selected_subtitle">
                                <?= htmlspecialchars($scenarios[1]['subtitle'] ?? '') ?>
                            </div>
                        </div>
                        <div class="cep-wizard-banner-actions">
                            <button type="button" class="btn-alt cep-btn-xs" id="cep-btn-wizard-back-top">
                                &larr; <?= _('Change Template') ?>
                            </button>
                            <button type="button" class="btn-alt cep-btn-xs" id="cep-btn-convert-to-pro">
                                <?= _('Convert to Pro Rule') ?> &rarr;
                            </button>
                        </div>
                    </div>

                    <div class="cep-wizard-split">
                        <!-- Left 60% Column: Scenario User Inputs -->
                        <div class="cep-wizard-inputs-col">
                            <!-- 1. Rule Name -->
                            <div class="cep-form-section">
                                <label class="cep-field-label" for="wiz_rule_name">
                                    <?= _('1. Rule Name') ?> <span class="cep-req">*</span>
                                </label>
                                <input type="text"
                                       id="wiz_rule_name"
                                       class="quad-input cep-input-full"
                                       placeholder="<?= _('Enter descriptive rule name') ?>"
                                       required>
                            </div>

                            <!-- 2. Structured Logical Condition Card (Target Filter, Section 4.3) -->
                            <div class="cep-form-section">
                                <div class="cep-logic-card" id="wiz_conditions_card">
                                    <div class="cep-logic-hdr">
                                        <div class="cep-logic-hdr-left">
                                            <span class="cep-logic-title" id="wiz_cond_section_label">
                                                <?= _('2. Conditions') ?>
                                            </span>
                                            <label class="cep-logic-match-wrap" for="wiz_evaltype">
                                                <span><?= _('Type of calculation:') ?></span>
                                                <select id="wiz_evaltype" class="quad-select cep-logic-eval-select" title="<?= _('Condition evaluation logic') ?>">
                                                    <option value="0"><?= _('And/Or') ?></option>
                                                    <option value="1"><?= _('And') ?></option>
                                                    <option value="2"><?= _('Or') ?></option>
                                                    <option value="3"><?= _('Custom expression') ?></option>
                                                </select>
                                            </label>
                                        </div>
                                        <button type="button" class="btn-alt cep-btn-xs" id="wiz_add_condition_btn">
                                            + <?= _('Add Condition') ?>
                                        </button>
                                    </div>
                                    <div id="wiz_conditions_list" class="cep-logic-rows"></div>
                                    <div id="wiz_formula_wrap" class="cep-formula-bar" style="display: none;">
                                        <label class="cep-formula-label" for="wiz_formula"><?= _('Formula:') ?></label>
                                        <input type="text" id="wiz_formula" class="quad-input cep-formula-input" placeholder="<?= _('e.g. A and (B or C)') ?>" autocomplete="off">
                                        <span class="k8s-subtext cep-formula-hint"><?= _('Use condition IDs (A, B, ...) with and / or / not') ?></span>
                                    </div>
                                </div>
                            </div>

                            <!-- Template #1: Modify or Drop Problems -->
                            <div class="cep-scenario-panel" data-scenario-panel="1">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Choose Action') ?></label>
                                    <div class="cep-radio-stack">
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s1_action_choice" value="ignore">
                                            <span><strong><?= _('Option A:') ?></strong> <?= _('Drop problem completely before saving to database') ?></span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s1_action_choice" value="modify" checked>
                                            <span><strong><?= _('Option B:') ?></strong> <?= _('Modify problem attributes (tags, severity, or name)') ?></span>
                                        </label>
                                    </div>

                                    <div id="wiz_s1_modify_box" class="cep-sub-panel">
                                        <div class="cep-check-row">
                                            <label class="cep-check-label">
                                                <input type="checkbox" id="s1_mod_tag_enabled" checked>
                                                <span><?= _('Set Tag:') ?></span>
                                            </label>
                                            <input type="text" id="s1_tag_name" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="environment" placeholder="<?= _('Tag name') ?>">
                                            <span>=</span>
                                            <input type="text" id="s1_tag_value" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s1_tag_name" autocomplete="off" value="production" placeholder="<?= _('Tag value') ?>">
                                        </div>

                                        <div class="cep-check-row">
                                            <label class="cep-check-label">
                                                <input type="checkbox" id="s1_mod_severity_enabled">
                                                <span><?= _('Change Severity:') ?></span>
                                            </label>
                                            <select id="s1_severity_mode" class="quad-select cep-input-sm">
                                                <option value="set"><?= _('Set severity to') ?></option>
                                                <option value="increase"><?= _('Increase severity') ?></option>
                                                <option value="decrease"><?= _('Decrease severity') ?></option>
                                            </select>
                                            <select id="s1_severity_value" class="quad-select cep-input-sm">
                                                <?php foreach ($severities as $k => $v): ?>
                                                    <option value="<?= (int) $k ?>" <?= (int) $k === 4 ? 'selected' : '' ?>><?= htmlspecialchars($v) ?></option>
                                                <?php endforeach; ?>
                                            </select>
                                        </div>

                                        <div class="cep-check-row">
                                            <label class="cep-check-label">
                                                <input type="checkbox" id="s1_mod_name_enabled">
                                                <span><?= _('Rename Problem:') ?></span>
                                            </label>
                                            <input type="text" id="s1_new_name" class="quad-input cep-input-md" placeholder="<?= _('New problem name') ?>">
                                        </div>
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s1_continue_box">
                                    <label class="cep-field-label" for="s1_continue"><?= _('4. Pipeline Evaluation Flow') ?></label>
                                    <select id="s1_continue" class="quad-select cep-input-full">
                                        <option value="1" selected><?= _('Continue — Pass enriched problem to subsequent correlation rules (Recommended for enrichment)') ?></option>
                                        <option value="0"><?= _('Stop — Do not evaluate subsequent rules after this match') ?></option>
                                    </select>
                                </div>
                            </div>

                            <!-- Template #2: Suppress Flapping Problems -->
                            <div class="cep-scenario-panel" data-scenario-panel="2" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Flapping Detection Method') ?></label>
                                    <div class="cep-radio-stack">
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s2_method" value="sliding" checked>
                                            <span><strong><?= _('Method A (Repeat Count):') ?></strong> <?= _('Keep the first few open occurrences visible and suppress or close extra repeats') ?></span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s2_method" value="oscillation">
                                            <span><strong><?= _('Method B (Open <-> Resolved Oscillation):') ?></strong> <?= _('Suppress an open problem after it has resolved multiple times within the window') ?></span>
                                        </label>
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('4. Isolate Flapping Scope Per (Group By)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s2_group_host" checked>
                                            <span><?= _('Host') ?></span>
                                        </label>
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s2_group_hostgroup">
                                            <span><?= _('Host group') ?></span>
                                        </label>
                                        <span><?= _('Tag name:') ?></span>
                                        <input type="text" id="s2_group_tags" class="quad-input cep-input-sm" data-cep-tag-ac="csv" autocomplete="off" value="" placeholder="<?= _('Optional tag (e.g., interface)') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div id="wiz_s2_capacity_wrap">
                                        <label class="cep-field-label" for="s2_capacity"><?= _('5. Keep Visible First Problems') ?></label>
                                        <input type="number" id="s2_capacity" class="quad-input cep-input-xs" value="1" min="1" max="1000">
                                        <span class="cep-field-hint"><?= _('visible problem(s)') ?></span>
                                    </div>
                                    <div id="wiz_s2_cycles_wrap" style="display: none;">
                                        <label class="cep-field-label" for="s2_oscillation_cycles"><?= _('5. Minimum Resolved Cycles') ?></label>
                                        <input type="number" id="s2_oscillation_cycles" class="quad-input cep-input-xs" value="2" min="1" max="500">
                                        <span class="cep-field-hint"><?= _('prior resolutions') ?></span>
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s2_duration"><?= _('Time Window Duration') ?></label>
                                        <input type="text" id="s2_duration" class="quad-input cep-input-xs" value="1h" placeholder="1h">
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s2_extra_action_box">
                                    <label class="cep-field-label"><?= _('6. Action on Extra Repeats') ?></label>
                                    <div class="cep-radio-stack">
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s2_extra_action" value="suppress" checked>
                                            <span><strong><?= _('Suppress:') ?></strong> <?= _('Hide extra repeats while keeping the first problem visible') ?></span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s2_extra_action" value="close">
                                            <span><strong><?= _('Close:') ?></strong> <?= _('Close extra repeats immediately') ?></span>
                                        </label>
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s2_count_box">
                                    <label class="cep-field-label"><?= _('7. Repetition Counter Tag on Visible Problem') ?></label>
                                    <div class="cep-radio-stack">
                                        <label class="cep-radio-option" id="wiz_s2_count_active_opt">
                                            <input type="radio" name="s2_count_mode" value="active" checked>
                                            <span><strong><?= _('Active repeats:') ?></strong> <?= _('Increases tag when a repeat occurs and decreases it when a repeat closes (Increase / Decrease tag value)') ?></span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s2_count_mode" value="total">
                                            <span><strong><?= _('Total repeats:') ?></strong> <?= _('Counts every repeat seen while the first problem stays open (Increase tag value only)') ?></span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s2_count_mode" value="off">
                                            <span><strong><?= _('Off:') ?></strong> <?= _('Do not add a counter tag') ?></span>
                                        </label>
                                    </div>
                                    <div class="cep-check-row" id="wiz_s2_count_tag_row" style="margin-top: 8px;">
                                        <span><?= _('Counter tag name:') ?></span>
                                        <input type="text" id="s2_count_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="repetition" placeholder="<?= _('repetition') ?>">
                                        <span class="k8s-subtext"><?= _('Added automatically once the first repeat arrives (e.g., repetition: 2).') ?></span>
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s2_suppress_dur_row">
                                    <label class="cep-field-label" for="s2_suppress_mode"><?= _('Suppression Duration') ?></label>
                                    <div class="cep-check-row">
                                        <select id="s2_suppress_mode" class="quad-select cep-input-sm">
                                            <option value="indefinite" selected><?= _('Indefinitely') ?></option>
                                            <option value="duration"><?= _('For duration') ?></option>
                                        </select>
                                        <input type="text" id="s2_suppress_duration" class="quad-input cep-input-xs" value="30m" placeholder="30m" style="display: none;">
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s2_reason_tag_box">
                                    <label class="cep-field-label"><?= _('Mark Suppressed Problems With Tag? (Optional)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s2_reason_tag_enabled" checked>
                                            <span><?= _('Set tag:') ?></span>
                                        </label>
                                        <input type="text" id="s2_reason_tag_name" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="suppressed_by" placeholder="<?= _('Tag name') ?>">
                                        <span>=</span>
                                        <input type="text" id="s2_reason_tag_value" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s2_reason_tag_name" autocomplete="off" value="flapping" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                </div>

                                <div id="wiz_s2_osc_scope_notice" class="cep-guardrail-alert is-warning" style="display: none; margin-top: 8px;">
                                    <span class="status-badge status-warning"><?= _('WARNING') ?></span>
                                    <span><?= _('Method B suppresses all open problems in the same Group By window once one problem oscillates. Add a Problem name or Tag condition (or Group by Tag) to prevent host-wide over-suppression.') ?></span>
                                </div>
                            </div>

                            <!-- Template #3: Upstream / Downstream Outage Grouping (Section 2.2) -->
                            <div class="cep-scenario-panel" data-scenario-panel="3" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Upstream / Downstream Correlation Strategy') ?></label>
                                    <div class="cep-radio-stack">
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s3_option" value="cause_symptoms" checked>
                                            <span>
                                                <strong><?= _('Option A:') ?></strong>
                                                <?= _('Rank as Cause & Symptoms — Fixed tumbling period: allows only the upstream parent to hold Cause #1, suppresses downstream Symptoms, and closes symptoms on recovery.') ?>
                                            </span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s3_option" value="order_independent_js">
                                            <span>
                                                <strong><?= _('Option B:') ?></strong>
                                                <?= _('Order-Independent Suppression — Hides downstream problems whenever an upstream problem is open, even if downstream alerts arrive first.') ?>
                                            </span>
                                        </label>
                                    </div>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div>
                                        <label class="cep-field-label" for="s3_group_type"><?= _('4. Isolate Topology Groups By') ?></label>
                                        <div class="cep-check-row">
                                            <select id="s3_group_type" class="quad-select cep-input-md">
                                                <option value="tag" selected><?= _('Tag value (Site / Topology ID)') ?></option>
                                                <option value="hostgroup"><?= _('Host group') ?></option>
                                            </select>
                                            <input type="text" id="s3_group_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="site" placeholder="<?= _('Tag name') ?>">
                                        </div>
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s3_duration"><?= _('5. Max Outage Duration') ?></label>
                                        <input type="text" id="s3_duration" class="quad-input cep-input-xs" value="7d" placeholder="7d">
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('6. Identify Upstream (Parent) Problem By Tag') ?></label>
                                    <div class="cep-check-row">
                                        <input type="text" id="s3_parent_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="role" placeholder="<?= _('Tag name') ?>">
                                        <span><?= _('equals') ?></span>
                                        <input type="text" id="s3_parent_val" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s3_parent_tag" autocomplete="off" value="upstream" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('7. Identify Downstream (Child) Problems By Tag') ?></label>
                                    <div class="cep-check-row">
                                        <input type="text" id="s3_child_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="role" placeholder="<?= _('Tag name') ?>">
                                        <span><?= _('equals') ?></span>
                                        <input type="text" id="s3_child_val" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s3_child_tag" autocomplete="off" value="downstream" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s3_option_a_count_box">
                                    <label class="cep-field-label"><?= _('8. Count Symptoms on Upstream Cause? (Optional)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s3_a_count_enabled" checked>
                                            <span><?= _('Count tag:') ?></span>
                                        </label>
                                        <input type="text" id="s3_a_count_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="symptoms" placeholder="<?= _('symptoms') ?>">
                                    </div>
                                    <div class="k8s-subtext" style="margin-top: 3px;">
                                        <?= _('Updates the symptom count tag automatically on the visible cause problem (e.g., symptoms: 3).') ?>
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s3_option_b_recovery_box" style="display: none;">
                                    <label class="cep-field-label"><?= _('8. On Upstream Parent Recovery (Option B)') ?></label>
                                    <div class="cep-radio-stack">
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s3_b_recovery_action" value="unsuppress" checked>
                                            <span><strong><?= _('Unsuppress:') ?></strong> <?= _('Make still-open downstream problems visible immediately') ?></span>
                                        </label>
                                        <label class="cep-radio-option">
                                            <input type="radio" name="s3_b_recovery_action" value="close">
                                            <span><strong><?= _('Close:') ?></strong> <?= _('Resolve still-open downstream problems when the upstream outage clears') ?></span>
                                        </label>
                                    </div>
                                </div>

                                <div class="cep-form-section" id="wiz_s3_option_b_tag_box" style="display: none;">
                                    <label class="cep-field-label"><?= _('9. Mark Suppressed Downstream Problems With Tag? (Optional)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s3_b_tag_enabled" checked>
                                            <span><?= _('Set tag:') ?></span>
                                        </label>
                                        <input type="text" id="s3_b_tag_name" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="suppressed_by" placeholder="<?= _('Tag name') ?>">
                                        <span>=</span>
                                        <input type="text" id="s3_b_tag_value" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s3_b_tag_name" autocomplete="off" value="upstream_outage" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                    <div class="k8s-subtext" style="margin-top: 3px;">
                                        <?= _('Displays why child problems are suppressed in Monitoring -> Problems, and removes the tag automatically on Unsuppress recovery.') ?>
                                    </div>
                                </div>
                            </div>

                            <!-- Template #4: Auto-Close Old Problems -->
                            <div class="cep-scenario-panel" data-scenario-panel="4" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label" for="s4_duration">
                                        <?= _('3. Auto-Close Problem If Still Open After (Duration)') ?>
                                    </label>
                                    <input type="text" id="s4_duration" class="quad-input cep-input-sm" value="14d" placeholder="14d, 24h, etc.">
                                    <span class="cep-field-hint"><?= _('Supports Zabbix time suffixes: s, m, h, d, w (e.g., 14d, 24h).') ?></span>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('4. Add Audit Tag Before Closing? (Optional)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s4_audit_tag_enabled" checked>
                                            <span><?= _('Set audit tag:') ?></span>
                                        </label>
                                        <input type="text" id="s4_audit_tag_name" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="closed_by" placeholder="<?= _('Tag name') ?>">
                                        <span>=</span>
                                        <input type="text" id="s4_audit_tag_value" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s4_audit_tag_name" autocomplete="off" value="expired" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                </div>
                            </div>

                            <!-- Template #5: Clear Failures on Success (Job Retries) -->
                            <div class="cep-scenario-panel" data-scenario-panel="5" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Isolate Task Runs By') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s5_group_host" checked>
                                            <span><?= _('Host') ?></span>
                                        </label>
                                        <span><?= _('Tag name:') ?></span>
                                        <input type="text" id="s5_group_tags" class="quad-input cep-input-sm" data-cep-tag-ac="csv" autocomplete="off" value="job_id" placeholder="<?= _('Tag name') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label" for="s5_duration">
                                        <?= _('4. Maximum Time Between First Failure and Success (Duration)') ?>
                                    </label>
                                    <input type="text" id="s5_duration" class="quad-input cep-input-xs" value="2h" placeholder="2h">
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('5. Identify Success Event By Tag') ?></label>
                                    <div class="cep-check-row">
                                        <input type="text" id="s5_success_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="status" placeholder="<?= _('Tag name') ?>">
                                        <span><?= _('equals') ?></span>
                                        <input type="text" id="s5_success_val" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s5_success_tag" autocomplete="off" value="success" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                </div>
                            </div>

                            <!-- Template #6: Alert After Repeated Events (Threshold) -->
                            <div class="cep-scenario-panel" data-scenario-panel="6" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Group Events By') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s6_group_host" checked>
                                            <span><?= _('Host') ?></span>
                                        </label>
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s6_group_hostgroup">
                                            <span><?= _('Host group') ?></span>
                                        </label>
                                        <span><?= _('Tag:') ?></span>
                                        <input type="text" id="s6_group_tags" class="quad-input cep-input-sm" data-cep-tag-ac="csv" autocomplete="off" value="service" placeholder="<?= _('Optional tag') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div>
                                        <label class="cep-field-label" for="s6_threshold_n"><?= _('4. Event Count Threshold') ?></label>
                                        <input type="number" id="s6_threshold_n" class="quad-input cep-input-xs" value="3" min="2" max="500">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s6_duration"><?= _('Within Time Window') ?></label>
                                        <input type="text" id="s6_duration" class="quad-input cep-input-xs" value="5m" placeholder="5m">
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label" for="s6_hide_raw"><?= _('5. Hide Individual Raw Events?') ?></label>
                                    <select id="s6_hide_raw" class="quad-select cep-input-full">
                                        <option value="no_threshold_only" selected><?= _('No, only suppress once threshold is reached') ?></option>
                                        <option value="yes_continuous"><?= _('Yes, suppress raw events continuously upon arrival') ?></option>
                                    </select>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div style="flex: 1;">
                                        <label class="cep-field-label" for="s6_new_alert_name"><?= _('6. Correlated Alert Name') ?></label>
                                        <input type="text" id="s6_new_alert_name" class="quad-input cep-input-full" value="Repeated event threshold exceeded">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s6_new_alert_severity"><?= _('7. Correlated Severity') ?></label>
                                        <select id="s6_new_alert_severity" class="quad-select cep-input-sm">
                                            <?php foreach ($severities as $k => $v): ?>
                                                <option value="<?= (int) $k ?>" <?= (int) $k === 4 ? 'selected' : '' ?>><?= htmlspecialchars($v) ?></option>
                                            <?php endforeach; ?>
                                        </select>
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('8. Count Events on Summary Problem? (Optional)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s6_count_enabled" checked>
                                            <span><?= _('Counter tag:') ?></span>
                                        </label>
                                        <input type="text" id="s6_count_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="repetition" placeholder="<?= _('repetition') ?>">
                                    </div>
                                    <div class="k8s-subtext" style="margin-top: 3px;">
                                        <?= _('Sets the threshold count on creation and increments it as new matching events arrive.') ?>
                                    </div>
                                </div>
                            </div>

                            <!-- Template #7: Cluster / Redundancy Quorum Loss -->
                            <div class="cep-scenario-panel" data-scenario-panel="7" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Isolate Redundancy Pool / Cluster By') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s7_group_host">
                                            <span><?= _('Host') ?></span>
                                        </label>
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s7_group_hostgroup">
                                            <span><?= _('Host group') ?></span>
                                        </label>
                                        <span><?= _('Pool / Cluster tag:') ?></span>
                                        <input type="text" id="s7_group_tags" class="quad-input cep-input-sm" data-cep-tag-ac="csv" autocomplete="off" value="cluster" placeholder="<?= _('Tag name (e.g., cluster)') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div>
                                        <label class="cep-field-label" for="s7_entity_tag"><?= _('4. Distinct Member Tag Key') ?></label>
                                        <input type="text" id="s7_entity_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="node" placeholder="<?= _('node, link, instance') ?>">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s7_min_distinct"><?= _('5. Minimum Failing Members') ?></label>
                                        <input type="number" id="s7_min_distinct" class="quad-input cep-input-xs" value="2" min="2" max="500">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s7_duration"><?= _('Within Window') ?></label>
                                        <input type="text" id="s7_duration" class="quad-input cep-input-xs" value="10m" placeholder="10m">
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label" for="s7_suppress_members"><?= _('6. Member Problem Visibility on Quorum Loss') ?></label>
                                    <select id="s7_suppress_members" class="quad-select cep-input-full">
                                        <option value="no" selected><?= _('Keep individual member problems visible alongside quorum alert') ?></option>
                                        <option value="yes"><?= _('Suppress individual member problems once quorum alert fires') ?></option>
                                    </select>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div style="flex: 1;">
                                        <label class="cep-field-label" for="s7_alert_name"><?= _('7. Quorum Loss Alert Name') ?></label>
                                        <input type="text" id="s7_alert_name" class="quad-input cep-input-full" value="Quorum loss: Multiple distinct entities failing">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s7_alert_severity"><?= _('8. Quorum Severity') ?></label>
                                        <select id="s7_alert_severity" class="quad-select cep-input-sm">
                                            <?php foreach ($severities as $k => $v): ?>
                                                <option value="<?= (int) $k ?>" <?= (int) $k === 5 ? 'selected' : '' ?>><?= htmlspecialchars($v) ?></option>
                                            <?php endforeach; ?>
                                        </select>
                                    </div>
                                </div>
                            </div>

                            <!-- Template #8: Multi-Problem Severity Escalation -->
                            <div class="cep-scenario-panel" data-scenario-panel="8" style="display: none;">
                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('3. Isolate Resource Scope By') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s8_group_host" checked>
                                            <span><?= _('Host') ?></span>
                                        </label>
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s8_group_hostgroup">
                                            <span><?= _('Host group') ?></span>
                                        </label>
                                        <span><?= _('Tag:') ?></span>
                                        <input type="text" id="s8_group_tags" class="quad-input cep-input-sm" data-cep-tag-ac="csv" autocomplete="off" value="" placeholder="<?= _('Optional service tag') ?>">
                                    </div>
                                </div>

                                <div class="cep-form-section cep-inline-fields">
                                    <div>
                                        <label class="cep-field-label" for="s8_min_signals"><?= _('4. Minimum Overlapping Problems') ?></label>
                                        <input type="number" id="s8_min_signals" class="quad-input cep-input-xs" value="2" min="2" max="100">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s8_duration"><?= _('Co-occurrence Window') ?></label>
                                        <input type="text" id="s8_duration" class="quad-input cep-input-xs" value="10m" placeholder="10m">
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s8_target_severity"><?= _('5. Escalate Open Signals To') ?></label>
                                        <select id="s8_target_severity" class="quad-select cep-input-sm">
                                            <?php foreach ($severities as $k => $v): ?>
                                                <?php if ((int) $k === 0) { continue; } ?>
                                                <option value="<?= (int) $k ?>" <?= (int) $k === 4 ? 'selected' : '' ?>><?= htmlspecialchars($v) ?></option>
                                            <?php endforeach; ?>
                                        </select>
                                        <div class="k8s-subtext" style="margin-top: 3px;">
                                            <?= _('Only escalates events whose current severity is lower than this level (never downgrades higher severities).') ?>
                                        </div>
                                    </div>
                                </div>

                                <div class="cep-form-section">
                                    <label class="cep-field-label"><?= _('6. Mark Escalated Signals With Tag? (Optional)') ?></label>
                                    <div class="cep-check-row">
                                        <label class="cep-check-label">
                                            <input type="checkbox" id="s8_tag_enabled" checked>
                                            <span><?= _('Set tag:') ?></span>
                                        </label>
                                        <input type="text" id="s8_tag_name" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="escalation" placeholder="<?= _('Tag name') ?>">
                                        <span>=</span>
                                        <input type="text" id="s8_tag_value" class="quad-input cep-input-sm" data-cep-tag-ac="value" data-cep-tag-pair="#s8_tag_name" autocomplete="off" value="multiple" placeholder="<?= _('Tag value') ?>">
                                    </div>
                                </div>
                            </div>

                            <!-- Template #9: Hold Problems for External Correlation -->
                            <div class="cep-scenario-panel" data-scenario-panel="9" style="display: none;">
                                <div class="cep-form-section cep-inline-fields">
                                    <div>
                                        <label class="cep-field-label" for="s9_duration"><?= _('3. Hold Duration') ?></label>
                                        <input type="text" id="s9_duration" class="quad-input cep-input-xs" value="30s" placeholder="30s">
                                        <span class="cep-field-hint"><?= _('Hold suppressed briefly while an external tool links root causes via API.') ?></span>
                                    </div>
                                    <div>
                                        <label class="cep-field-label" for="s9_tracking_tag"><?= _('4. Tracking Tag Name') ?></label>
                                        <input type="text" id="s9_tracking_tag" class="quad-input cep-input-sm" data-cep-tag-ac="name" autocomplete="off" value="correlation" placeholder="correlation">
                                        <span class="cep-field-hint"><?= _('Sets pending on entry, standalone on unlinked release.') ?></span>
                                    </div>
                                </div>
                            </div>

                            <div id="wiz_validation_container" class="cep-validation-container"></div>
                        </div>

                        <!-- Right 40% Sticky Column: Unified DB-Driven Graphical RuleFlowVisualizer -->
                        <div class="cep-wizard-visualizer-col" id="cep-wizard-visualizer-col">
                            <div class="cep-visualizer-card">
                                <div class="cep-visualizer-card-header">
                                    <div class="cep-visualizer-card-title">
                                        <strong><?= _('LIVE RULE FLOW') ?></strong>
                                    </div>
                                    <div class="cep-visualizer-hdr-right">
                                        <span class="k8s-tag k8s-tag-info" id="wiz_flow_mode_badge"><?= _('No Window') ?></span>
                                    </div>
                                </div>
                                <div id="cep-wizard-flow-visualizer" class="cep-flow-visualizer-root"></div>
                            </div>
                        </div>
                    </div>
                </form>
            </div>
        </div>

        <div class="quad-modal-footer cep-modal-footer">
            <div class="cep-footer-left">
                <div id="wiz_validation_summary_pill" class="cep-validation-summary-wrap" style="display: none;"></div>
            </div>
            <div class="cep-footer-right">
                <label class="cep-check-label cep-reset-win-check" id="wiz_reset_windows_wrap" style="display: none;">
                    <input type="checkbox" id="wiz_reset_active_windows" checked>
                    <span><?= _('Reset active time windows upon saving') ?></span>
                </label>
                <?php if (!empty($can_manage)): ?>
                    <button type="button" class="btn-alt" id="cep-btn-wizard-clone" style="display: none;">
                        <?= _('Clone') ?>
                    </button>
                    <button type="button" class="btn-alt cep-btn-danger" id="cep-btn-wizard-delete" style="display: none;">
                        <?= _('Delete') ?>
                    </button>
                <?php endif; ?>
                <button type="button" class="btn" id="cep-btn-wizard-save" style="display: none;">
                    <?= _('Add') ?>
                </button>
                <button type="button" class="btn-alt js-cep-close-wizard">
                    <?= _('Cancel') ?>
                </button>
            </div>
        </div>
    </div>
</div>
