<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

/**
 * Automated Pre-Save Validation & C-Engine Guardrails for Zabbix 8.0 Event Processing rules.
 */
class CepValidator {

    /**
     * Validate a CEP rule payload and return structured errors, warnings, info, and notices.
     *
     * @param array $rule           Normalized rule payload.
     * @param array $existing_rules All existing rules in pipeline (for shadowing check).
     * @return array {
     *     valid: bool,
     *     blocking_errors: array<string>,
     *     warnings: array<string>,
     *     infos: array<string>,
     *     notices: array<string>,
     *     items: array<array{level: string, code: string, message: string}>
     * }
     */
    public static function validateRule(array $rule, array $existing_rules = []): array {
        $blocking_errors = [];
        $warnings = [];
        $infos = [];
        $notices = [];
        $items = [];

        $window_mode = (int) ($rule['window_mode'] ?? Constants::WINDOW_NONE);
        $duration_str = trim((string) ($rule['duration'] ?? '0'));
        $duration_is_macro = DurationParser::isMacro($duration_str);
        $duration_sec = DurationParser::toSeconds($duration_str, false);
        $raw_capacity = trim((string) ($rule['capacity'] ?? '0'));
        $conditions = is_array($rule['conditions'] ?? null) ? array_values($rule['conditions']) : [];
        $operations = is_array($rule['operations'] ?? null) ? array_values($rule['operations']) : [];

        // Basic required field check
        if (trim((string) ($rule['name'] ?? '')) === '') {
            $msg = _('Rule name cannot be empty.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'EMPTY_NAME',
                'message' => $msg
            ];
        }

        // Top-level rule condition completeness & custom expression formula validation
        self::validateRuleConditions($rule, $conditions, $blocking_errors, $items);

        // Window Duration & Capacity validation (CCepRule API: s/m/h/d/w up to 365d/SEC_PER_YEAR or {$USER_MACRO}; capacity 0..ZBX_MAX_INT32 or {$USER_MACRO})
        if ($window_mode !== Constants::WINDOW_NONE) {
            if (!$duration_is_macro && ($duration_sec < 1 || $duration_sec > 31536000)) {
                $msg = _('Window duration must use s/m/h/d/w between 1s and 365d (31536000s), or a valid {$USER_MACRO}.');
                $blocking_errors[] = $msg;
                $items[] = [
                    'level' => 'error',
                    'code' => 'INVALID_DURATION',
                    'message' => $msg
                ];
            }

            if ($raw_capacity !== '' && !DurationParser::isMacro($raw_capacity)) {
                if (!ctype_digit($raw_capacity) || (int) $raw_capacity < 0 || (int) $raw_capacity > 2147483647) {
                    $msg = _('Window capacity must be 0 (unlimited), an integer up to 2147483647, or a valid {$USER_MACRO}.');
                    $blocking_errors[] = $msg;
                    $items[] = [
                        'level' => 'error',
                        'code' => 'INVALID_CAPACITY',
                        'message' => $msg
                    ];
                }
                elseif (($rule['capacity_mode'] ?? '') === 'limited' && (int) $raw_capacity < 1) {
                    $msg = _('Limited window capacity must be an integer between 1 and 2147483647, or a valid {$USER_MACRO} (choose Unlimited for no limit).');
                    $blocking_errors[] = $msg;
                    $items[] = [
                        'level' => 'error',
                        'code' => 'INVALID_CAPACITY',
                        'message' => $msg
                    ];
                }
            }

            $raw_gtags = is_array($rule['group_by_tags'] ?? null) ? $rule['group_by_tags'] : [];
            $clean_gtags = [];
            foreach ($raw_gtags as $gt) {
                $gts = trim((string) $gt);
                if ($gts !== '' && !in_array($gts, $clean_gtags, true)) {
                    $clean_gtags[] = $gts;
                }
            }
            $joined_gtags = implode("\n", $clean_gtags);
            $gtags_len = function_exists('mb_strlen') ? mb_strlen($joined_gtags, 'UTF-8') : strlen($joined_gtags);
            if (!empty($clean_gtags) && $gtags_len > 255) {
                $msg = _('Group by tags list exceeds the 255-character Zabbix storage limit.');
                $blocking_errors[] = $msg;
                $items[] = [
                    'level' => 'error',
                    'code' => 'GROUP_BY_TAGS_TOO_LONG',
                    'message' => $msg
                ];
            }
        }

        if ($window_mode !== Constants::WINDOW_CAUSE_SYMPTOMS && empty($operations)) {
            $msg = _('At least one operation is required for this time window mode.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'EMPTY_OPERATIONS',
                'message' => $msg
            ];
        }

        // Guardrail 1: Pattern (JS) Requirements & C-Engine Constraints (Section 3.1)
        if ($window_mode === Constants::WINDOW_PATTERN) {
            $raw_script = trim((string) ($rule['script'] ?? ''));
            if ($raw_script === '') {
                $msg = _('JavaScript pattern script cannot be empty.');
                $blocking_errors[] = $msg;
                $items[] = [
                    'level' => 'error',
                    'code' => 'EMPTY_PATTERN_SCRIPT',
                    'message' => $msg
                ];
            }
            else {
                self::validatePatternScript($raw_script, $blocking_errors, $items);
            }

            $has_pattern_op = false;
            foreach ($operations as $op) {
                if ((int) ($op['execute_when'] ?? -1) === Constants::EXEC_PATTERN_MATCHED) {
                    $has_pattern_op = true;
                    break;
                }
            }

            if (!$has_pattern_op && !empty($operations)) {
                $msg = _('Pattern match rules require at least one operation executing When Pattern Matches.');
                $blocking_errors[] = $msg;
                $items[] = [
                    'level' => 'error',
                    'code' => 'MISSING_PATTERN_OP',
                    'message' => $msg
                ];
            }

            // Guardrail 1b: Template #2B (oscillation_flapping) host-wide over-suppression check
            $is_oscillation_rule = ($raw_script !== '' && (
                strpos($raw_script, 'resolvedByName') !== false
                || strpos($raw_script, 'minResolvedCycles') !== false
            ));
            if ($is_oscillation_rule
                    && !empty($rule['group_by_host'])
                    && empty($clean_gtags)) {
                $has_narrow_filter = false;
                foreach ($conditions as $cond) {
                    $ctype = (int) ($cond['type'] ?? -1);
                    if (in_array($ctype, [Constants::COND_EVENT_NAME, Constants::COND_TAG_NAME, Constants::COND_TAG_VALUE], true)) {
                        $has_narrow_filter = true;
                        break;
                    }
                }
                if (!$has_narrow_filter) {
                    $msg = _('Pattern Matched (All events) will suppress all open problems on the same host when one trigger oscillates. Add an Event name or Tag condition (or Group by Tag) to prevent host-wide over-suppression.');
                    $warnings[] = $msg;
                    $items[] = [
                        'level' => 'warning',
                        'code' => 'OSCILLATION_HOST_WIDE_SUPPRESSION',
                        'message' => $msg
                    ];
                }
            }
        }

        // Guardrail 2: Suppress ordered above Clone first/last when cloning requires unsuppressed state
        $first_suppress_by_hook = [];
        $clone_after_suppress = false;
        foreach ($operations as $idx => $op) {
            $action = (int) ($op['action'] ?? -1);
            $exec_when = (int) ($op['execute_when'] ?? -1);

            if ($action === Constants::ACTION_SUPPRESS && !isset($first_suppress_by_hook[$exec_when])) {
                $first_suppress_by_hook[$exec_when] = $idx;
            }

            if ($action === Constants::ACTION_CLONE_FIRST || $action === Constants::ACTION_CLONE_LAST) {
                if (isset($first_suppress_by_hook[$exec_when]) && $idx > $first_suppress_by_hook[$exec_when]) {
                    $requires_unsuppressed = ($window_mode === Constants::WINDOW_PATTERN);
                    $all_op_conds = array_merge(
                        is_array($op['conditions'] ?? null) ? $op['conditions'] : [],
                        is_array($op['scope_conditions'] ?? null) ? $op['scope_conditions'] : []
                    );
                    foreach ($all_op_conds as $oc) {
                        $norm_oc = Constants::normalizeOpCondition(is_array($oc) ? $oc : []);
                        if ($norm_oc['type'] === Constants::OPCOND_EVENT_SUPPRESSED && $norm_oc['operator'] === Constants::OP_NO) {
                            $requires_unsuppressed = true;
                            break;
                        }
                    }
                    if ($requires_unsuppressed) {
                        $clone_after_suppress = true;
                    }
                }
            }
        }

        if ($clone_after_suppress) {
            $msg = _('Clone operation must be ordered above Suppress when cloning requires unsuppressed state.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'CLONE_SUPPRESS_ORDER',
                'message' => $msg
            ];
        }

        // Guardrail 3: Operation actions, parameters, condition validity, formulas & unfiltered scope check
        $has_ignored_ctx_filter_warn = false;
        $has_unfiltered_scope_warn = false;
        $empty_tag_error = false;
        $empty_tag_val_error = false;
        $invalid_opcond_type_error = false;
        $invalid_opcond_for_hook_error = false;
        $dup_bool_opcond_error = false;
        $invalid_action_hook_error = false;
        $invalid_hook_for_window_error = false;
        $missing_op_param_msgs = [];
        $allowed_by_ew = Constants::getAllowedActionsByExecuteWhen();
        $bool_opcond_types = [
            Constants::OPCOND_PROBLEM_OPEN,
            Constants::OPCOND_EVENT_FIRST,
            Constants::OPCOND_EVENT_LAST,
            Constants::OPCOND_EVENT_SYMPTOM,
            Constants::OPCOND_EVENT_CLONED,
            Constants::OPCOND_EVENT_SUPPRESSED
        ];

        foreach ($operations as $op) {
            $exec_when = (int) ($op['execute_when'] ?? Constants::EXEC_EVENT_OCCURRED);
            $action = (int) ($op['action'] ?? -1);
            $raw_scope = isset($op['scope']) ? (int) $op['scope'] : (int) ($op['applies_to'] ?? Constants::SCOPE_CURRENT);
            $scope = Constants::normalizeScopeForHook($exec_when, $raw_scope);

            if (!isset($allowed_by_ew[$exec_when]) || !in_array($action, $allowed_by_ew[$exec_when], true)) {
                $invalid_action_hook_error = true;
            }
            if (($window_mode === Constants::WINDOW_NONE && $exec_when !== Constants::EXEC_EVENT_OCCURRED)
                    || ($window_mode !== Constants::WINDOW_PATTERN && $exec_when === Constants::EXEC_PATTERN_MATCHED)) {
                $invalid_hook_for_window_error = true;
            }

            // Required action parameters (explicit validation instead of silent fake defaults)
            $op_val = trim((string) ($op['value'] ?? ($op['event_name'] ?? '')));
            $op_tag = trim((string) ($op['tag'] ?? ''));
            $op_new_tag = trim((string) ($op['new_tag'] ?? ''));
            if ($action === Constants::ACTION_SET_NAME && $op_val === '') {
                $missing_op_param_msgs[] = _('Set name operation requires a non-empty event name.');
            }
            elseif (in_array($action, [
                Constants::ACTION_SET_TAG,
                Constants::ACTION_ADD_TAG,
                Constants::ACTION_SET_TAG_VALUE,
                Constants::ACTION_INCREASE_TAG_VALUE,
                Constants::ACTION_DECREASE_TAG_VALUE,
                Constants::ACTION_REMOVE_TAG
            ], true) && $op_tag === '') {
                $missing_op_param_msgs[] = _('Tag operation requires a non-empty tag name.');
            }
            elseif ($action === Constants::ACTION_RENAME_TAG && ($op_tag === '' || $op_new_tag === '')) {
                $missing_op_param_msgs[] = _('Rename tag operation requires both current Tag and New Tag names.');
            }
            elseif ($action === Constants::ACTION_RENAME_TAG && $op_tag === $op_new_tag) {
                $missing_op_param_msgs[] = _('Rename tag operation requires New Tag to differ from the current Tag.');
            }
            elseif ($action === Constants::ACTION_SUPPRESS && $op_val !== '' && $op_val !== '0') {
                $sup_sec = DurationParser::toSeconds($op_val, true);
                if (DurationParser::isMacro($op_val) || $sup_sec < 1 || $sup_sec > 157680000) {
                    $missing_op_param_msgs[] = _('Timed Suppress duration must use s/m/h/d/w/y between 1s and 5y (157680000s), or 0 for indefinite.');
                }
            }

            $filter_conds = is_array($op['conditions'] ?? null) ? $op['conditions'] : [];
            $scope_conds = is_array($op['scope_conditions'] ?? null) ? $op['scope_conditions'] : [];

            foreach ([$filter_conds, $scope_conds] as $cond_group_idx => $cond_list) {
                $seen_bool = [];
                foreach ($cond_list as $oc) {
                    if (!is_array($oc)) {
                        continue;
                    }
                    $norm_oc = Constants::normalizeOpCondition($oc);
                    $otype = (int) $norm_oc['type'];
                    if (!in_array($otype, Constants::VALID_OPCOND_TYPES, true)) {
                        $invalid_opcond_type_error = true;
                    }
                    elseif ($exec_when === Constants::EXEC_EVENT_OCCURRED
                            && ($otype === Constants::OPCOND_EVENT_FIRST || $otype === Constants::OPCOND_EVENT_LAST)) {
                        $invalid_opcond_for_hook_error = true;
                    }
                    if (in_array($otype, $bool_opcond_types, true)) {
                        if (isset($seen_bool[$otype])) {
                            $dup_bool_opcond_error = true;
                        }
                        $seen_bool[$otype] = true;
                    }
                    if (($otype === Constants::OPCOND_TAG_NAME || $otype === Constants::OPCOND_TAG_VALUE)
                            && trim($norm_oc['tag']) === '') {
                        $empty_tag_error = true;
                    }
                    if ($otype === Constants::OPCOND_TAG_VALUE
                            && in_array((int) $norm_oc['operator'], [Constants::OP_CONTAINS, Constants::OP_NOT_CONTAINS, Constants::OP_GTE, Constants::OP_LTE], true)
                            && trim($norm_oc['value']) === '') {
                        $empty_tag_val_error = true;
                    }
                }

                $is_scope = ($cond_group_idx === 1);
                $f_eval = $is_scope ? (int) ($op['scope_evaltype'] ?? 0) : (int) ($op['evaltype'] ?? 0);
                $f_formula = $is_scope ? trim((string) ($op['scope_formula'] ?? '')) : trim((string) ($op['formula'] ?? ''));
                if ($f_eval === Constants::EVAL_TYPE_EXPRESSION && (!$is_scope || $scope !== Constants::SCOPE_CURRENT)) {
                    self::validateCustomFormula(
                        $f_formula,
                        $cond_list,
                        $is_scope ? _('Target Events Filter custom expression formula is invalid.') : _('Operation Conditions custom expression formula is invalid.'),
                        $blocking_errors,
                        $items
                    );
                }
            }

            if (!$has_ignored_ctx_filter_warn
                    && ($exec_when === Constants::EXEC_WINDOW_CLOSED || $exec_when === Constants::EXEC_PATTERN_MATCHED)
                    && !empty($filter_conds)) {
                $has_ignored_ctx_filter_warn = true;
                $msg = _('Zabbix Server ignores Operation Conditions on Window closed and Pattern matched hooks (no single triggering event). Move those conditions to Target Events Filter (Applies to -> Filter).');
                $warnings[] = $msg;
                $items[] = [
                    'level' => 'warning',
                    'code' => 'IGNORED_EXECUTE_FILTER_NO_CTX',
                    'message' => $msg
                ];
            }

            if (!$has_unfiltered_scope_warn
                    && $scope !== Constants::SCOPE_CURRENT
                    && in_array($action, [Constants::ACTION_CLOSE, Constants::ACTION_SUPPRESS, Constants::ACTION_UNSUPPRESS], true)
                    && empty($scope_conds)) {
                $has_unfiltered_scope_warn = true;
                $msg = _('An operation targeting window events has an empty Target Events Filter and will modify ALL events in the window unfiltered (including upstream cause alerts). Add a Target Events Filter condition if only specific events should be affected.');
                $warnings[] = $msg;
                $items[] = [
                    'level' => 'warning',
                    'code' => 'UNFILTERED_WINDOW_SCOPE',
                    'message' => $msg
                ];
            }
        }

        if ($invalid_action_hook_error) {
            $msg = _('One or more operations use an Action that is not permitted for the selected Execute When stage.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_ACTION_FOR_HOOK', 'message' => $msg];
        }
        if ($invalid_hook_for_window_error) {
            $msg = _('One or more operations use an Execute When stage that is not allowed for the selected Time Window Mode.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_HOOK_FOR_WINDOW_MODE', 'message' => $msg];
        }
        foreach (array_unique($missing_op_param_msgs) as $m) {
            $blocking_errors[] = $m;
            $items[] = ['level' => 'error', 'code' => 'MISSING_OP_PARAM', 'message' => $m];
        }
        if ($invalid_opcond_type_error) {
            $msg = _('One or more operations contain an unsupported condition type.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_OP_CONDITION_TYPE', 'message' => $msg];
        }
        if ($invalid_opcond_for_hook_error) {
            $msg = _('First/Last event in time window conditions are not allowed in Before the Window (When Event Occurs).');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_OP_CONDITION_FOR_HOOK', 'message' => $msg];
        }
        if ($dup_bool_opcond_error) {
            $msg = _('Each boolean state condition (Problem state, First/Last in window, Symptom rank, Cloned/Suppressed state) can only appear once per filter.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'DUPLICATE_OP_CONDITION', 'message' => $msg];
        }
        if ($empty_tag_error) {
            $msg = _('Operation tag conditions require a non-empty tag name.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'EMPTY_OP_CONDITION_TAG',
                'message' => $msg
            ];
        }
        if ($empty_tag_val_error) {
            $msg = _('Tag value conditions using Contains, Does not contain, >=, or <= require a non-empty tag value.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'EMPTY_OP_CONDITION_VALUE',
                'message' => $msg
            ];
        }

        // Guardrail 3b: Tip when Increase / Decrease / Set tag value targets a tag not initialized in the rule
        $initialized_tags = [];
        $ev_cnt_tag = trim((string) ($rule['event_count_tag'] ?? ''));
        if ($ev_cnt_tag !== '') {
            $initialized_tags[$ev_cnt_tag] = true;
        }
        foreach ($operations as $op) {
            $act = (int) ($op['action'] ?? -1);
            $t_name = trim((string) ($op['tag'] ?? ''));
            if ($t_name !== '' && ($act === Constants::ACTION_SET_TAG || $act === Constants::ACTION_ADD_TAG)) {
                $initialized_tags[$t_name] = true;
            }
        }
        $uninitialized_mod_tags = [];
        foreach ($operations as $op) {
            $act = (int) ($op['action'] ?? -1);
            $t_name = trim((string) ($op['tag'] ?? ''));
            if ($t_name !== ''
                    && in_array($act, [
                        Constants::ACTION_SET_TAG_VALUE,
                        Constants::ACTION_INCREASE_TAG_VALUE,
                        Constants::ACTION_DECREASE_TAG_VALUE
                    ], true)
                    && !isset($initialized_tags[$t_name])) {
                $uninitialized_mod_tags[$t_name] = true;
            }
        }
        if (!empty($uninitialized_mod_tags)) {
            $tag_list_str = implode(', ', array_keys($uninitialized_mod_tags));
            $msg = sprintf(
                _('Tip: Increase, Decrease, or Set tag value (%s) only updates an existing tag. Make sure matching problems already carry that tag (with a numeric value for Increase/Decrease), or initialize it first with Set tag.'),
                $tag_list_str
            );
            $infos[] = $msg;
            $items[] = [
                'level' => 'info',
                'code' => 'UNINITIALIZED_TAG_MODIFICATION_TIP',
                'message' => $msg
            ];
        }

        // Guardrail 4: Cause & Symptoms Duration and Symptom Rank Checks
        if ($window_mode === Constants::WINDOW_CAUSE_SYMPTOMS) {
            $has_window_closed_unsuppress = false;
            $has_any_unsuppress = false;

            foreach ($operations as $op) {
                $action = (int) ($op['action'] ?? -1);
                $exec_when = (int) ($op['execute_when'] ?? -1);

                if ($action === Constants::ACTION_UNSUPPRESS) {
                    $has_any_unsuppress = true;
                    if ($exec_when === Constants::EXEC_WINDOW_CLOSED) {
                        $has_window_closed_unsuppress = true;
                    }
                }
            }

            if ($duration_sec > 0 && $duration_sec < 3600 && $has_window_closed_unsuppress) {
                $msg = _('Cause and symptoms windows close automatically when Duration expires. A duration shorter than 1h will unsuppress symptoms while the Cause problem is still open.');
                $warnings[] = $msg;
                $items[] = [
                    'level' => 'warning',
                    'code' => 'CAUSAL_SHORT_DURATION',
                    'message' => $msg
                ];
            }

            if ($has_any_unsuppress) {
                $msg = _("Unsuppressing a Symptom problem does not remove its Symptom rank. To release child problems as standalone problems on recovery, use the 'Close' action instead of 'Unsuppress' or switch to Pattern (JS).");
                $infos[] = $msg;
                $items[] = [
                    'level' => 'info',
                    'code' => 'SYMPTOM_UNSUPPRESS_RANK',
                    'message' => $msg
                ];
            }

            foreach ($operations as $op) {
                $action = (int) ($op['action'] ?? -1);
                $exec_when = (int) ($op['execute_when'] ?? -1);

                if ($exec_when === Constants::EXEC_EVENT_ADDED && $action === Constants::ACTION_SUPPRESS) {
                    $op_conds = array_merge(
                        is_array($op['conditions'] ?? null) ? $op['conditions'] : [],
                        is_array($op['scope_conditions'] ?? null) ? $op['scope_conditions'] : []
                    );
                    $has_guard = false;
                    foreach ($op_conds as $cond) {
                        $norm_c = Constants::normalizeOpCondition(is_array($cond) ? $cond : []);
                        if (($norm_c['type'] === Constants::OPCOND_EVENT_SYMPTOM && $norm_c['operator'] === Constants::OP_YES)
                                || ($norm_c['type'] === Constants::OPCOND_EVENT_FIRST && $norm_c['operator'] === Constants::OP_NO)) {
                            $has_guard = true;
                            break;
                        }
                    }

                    if (!$has_guard) {
                        $msg = _("Tip: Add 'Symptom rank: is symptom' so a standalone child event arriving into an empty window does not suppress itself.");
                        $infos[] = $msg;
                        $items[] = [
                            'level' => 'info',
                            'code' => 'CAUSAL_SYMPTOM_GUARD_TIP',
                            'message' => $msg
                        ];
                        break;
                    }
                }
            }
        }

        // Guardrail 5: Overlapping same-mode single-rule windows (Sliding once vs Sliding once; Cause & symptoms vs Cause & symptoms)
        $rule_status = (int) ($rule['status'] ?? Constants::RULE_STATUS_ENABLED);
        $current_id = (int) ($rule['cep_ruleid'] ?? 0);

        if ($rule_status === Constants::RULE_STATUS_ENABLED
                && ($window_mode === Constants::WINDOW_SIMPLE_ONCE || $window_mode === Constants::WINDOW_CAUSE_SYMPTOMS)) {
            foreach ($existing_rules as $other) {
                $other_id = (int) ($other['cep_ruleid'] ?? 0);
                if ($other_id > 0 && $other_id === $current_id) {
                    continue;
                }
                $other_status = (int) ($other['status'] ?? Constants::RULE_STATUS_ENABLED);
                $other_mode = (int) ($other['window_mode'] ?? Constants::WINDOW_NONE);

                if ($other_status === Constants::RULE_STATUS_ENABLED && $other_mode === $window_mode) {
                    if (self::rulesOverlap($rule, $other)) {
                        $curr_sort = (isset($rule['sortorder']) && $rule['sortorder'] !== '' && (int) $rule['sortorder'] >= 0) ? (int) $rule['sortorder'] : PHP_INT_MAX;
                        $other_sort = isset($other['sortorder']) && $other['sortorder'] !== '' ? (int) $other['sortorder'] : PHP_INT_MAX;
                        $other_runs_first = ($other_sort < $curr_sort) || ($other_sort === $curr_sort && $other_id > 0 && ($current_id === 0 || $other_id < $current_id));

                        if ($window_mode === Constants::WINDOW_CAUSE_SYMPTOMS) {
                            $msg = $other_runs_first
                                ? _('Note: Earlier Cause & Symptoms rule "%s" overlaps these conditions and will claim matching problems first.')
                                : _('Note: Only the first matching Cause & Symptoms rule in Sort Order runs for each problem (overlaps "%s").');
                        }
                        else {
                            $msg = $other_runs_first
                                ? _('Note: Earlier Sliding (once) rule "%s" overlaps these conditions and will claim matching problems first.')
                                : _('Note: Only the first matching Sliding (once) rule in Sort Order runs for each problem (overlaps "%s").');
                        }
                        $msg = sprintf($msg, (string) ($other['name'] ?? ('#' . $other_id)));
                        $notices[] = $msg;
                        $items[] = [
                            'level' => 'notice',
                            'code' => 'SINGLE_RULE_WINDOW_SHADOWING',
                            'message' => $msg
                        ];
                        break;
                    }
                }
            }
        }

        return [
            'valid' => empty($blocking_errors),
            'blocking_errors' => $blocking_errors,
            'warnings' => $warnings,
            'infos' => $infos,
            'notices' => $notices,
            'items' => $items
        ];
    }

    /**
     * Validate top-level rule target conditions and custom expression formula.
     */
    private static function validateRuleConditions(array $rule, array $conditions, array &$blocking_errors, array &$items): void {
        foreach ($conditions as $idx => $cond) {
            if (!is_array($cond)) {
                continue;
            }
            $type = (int) ($cond['type'] ?? -1);
            $op = (int) ($cond['operator'] ?? Constants::OP_EQUALS);
            $tag = trim((string) ($cond['tag'] ?? ''));
            $val = trim((string) ($cond['value'] ?? ($cond['tag_value'] ?? '')));
            $hostid = (int) ($cond['hostid'] ?? 0);
            $groupid = (int) ($cond['groupid'] ?? 0);
            $raw_fid = strtoupper(trim((string) ($cond['formulaid'] ?? '')));
            $fid = preg_match('/^[A-Z]+$/', $raw_fid) ? $raw_fid : Constants::indexToFormulaId($idx);

            if ($type === Constants::COND_EVENT_NAME && $val === '') {
                $msg = sprintf(_('Condition %s: Event name cannot be empty.'), $fid);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION', 'message' => $msg];
                break;
            }
            if ($type === Constants::COND_TAG_NAME && $tag === '' && $val === '') {
                $msg = sprintf(_('Condition %s: Tag name cannot be empty.'), $fid);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION', 'message' => $msg];
                break;
            }
            if ($type === Constants::COND_TAG_VALUE && $tag === '') {
                $msg = sprintf(_('Condition %s: Tag name cannot be empty.'), $fid);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION', 'message' => $msg];
                break;
            }
            if ($type === Constants::COND_TAG_VALUE
                    && in_array($op, [Constants::OP_CONTAINS, Constants::OP_NOT_CONTAINS, Constants::OP_GTE, Constants::OP_LTE], true)
                    && $val === '') {
                $msg = sprintf(_('Condition %s: Tag value cannot be empty for this operator.'), $fid);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION_VALUE', 'message' => $msg];
                break;
            }
            if ($type === Constants::COND_HOST && $hostid <= 0 && $val === '') {
                $msg = sprintf(_('Condition %s: Host cannot be empty.'), $fid);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION', 'message' => $msg];
                break;
            }
            if ($type === Constants::COND_HOST_GROUP && $groupid <= 0 && $val === '') {
                $msg = sprintf(_('Condition %s: Host group cannot be empty.'), $fid);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION', 'message' => $msg];
                break;
            }
            if ($type === Constants::COND_TIME_PERIOD) {
                if ($val === '') {
                    $msg = sprintf(_('Condition %s: Time period cannot be empty (e.g. 1-7,00:00-24:00).'), $fid);
                    $blocking_errors[] = $msg;
                    $items[] = ['level' => 'error', 'code' => 'EMPTY_RULE_CONDITION', 'message' => $msg];
                    break;
                }
                $tp_len = function_exists('mb_strlen') ? mb_strlen($val, 'UTF-8') : strlen($val);
                if ($tp_len > 255) {
                    $msg = sprintf(_('Condition %s: Time period must not exceed 255 characters.'), $fid);
                    $blocking_errors[] = $msg;
                    $items[] = ['level' => 'error', 'code' => 'INVALID_TIME_PERIOD', 'message' => $msg];
                    break;
                }
                if (!self::isValidTimePeriod($val)) {
                    $msg = sprintf(_('Condition %s: Invalid time period "%s" (expected d[-d],HH:MM-HH:MM such as 1-7,00:00-24:00, separated by ";").'), $fid, $val);
                    $blocking_errors[] = $msg;
                    $items[] = ['level' => 'error', 'code' => 'INVALID_TIME_PERIOD', 'message' => $msg];
                    break;
                }
            }
        }

        if ((int) ($rule['evaltype'] ?? Constants::EVAL_TYPE_AND_OR) === Constants::EVAL_TYPE_EXPRESSION) {
            self::validateCustomFormula(
                trim((string) ($rule['formula'] ?? '')),
                $conditions,
                _('Rule Conditions custom expression formula is invalid.'),
                $blocking_errors,
                $items
            );
        }
    }

    /**
     * Validate Zabbix API_TIME_PERIOD string syntax (1-7,hh:mm-hh:mm;..., no user macros, max 255 bytes).
     */
    private static function isValidTimePeriod(string $value): bool {
        if ($value === '' || strlen($value) > 255) {
            return false;
        }
        if (class_exists('\CTimePeriodsParser') && class_exists('\CParser')) {
            $parser = new \CTimePeriodsParser(['usermacros' => false]);
            return $parser->parse($value) === \CParser::PARSE_SUCCESS;
        }

        $segments = explode(';', $value);
        foreach ($segments as $seg) {
            if (!preg_match('/^([1-7])(?:-([1-7]))?,([0-9]{1,2}):([0-9]{2})-([0-9]{1,2}):([0-9]{2})$/', $seg, $m)) {
                return false;
            }
            $wd_from = (int) $m[1];
            $wd_till = ($m[2] !== '') ? (int) $m[2] : $wd_from;
            $h_from = (int) $m[3];
            $m_from = (int) $m[4];
            $h_till = (int) $m[5];
            $m_till = (int) $m[6];

            if ($wd_from > $wd_till || $m_from > 59 || $m_till > 59) {
                return false;
            }

            $time_from = $h_from * 3600 + $m_from * 60;
            $time_till = $h_till * 3600 + $m_till * 60;
            if ($time_from >= $time_till || $time_till > 86400) {
                return false;
            }
        }
        return true;
    }

    /**
     * Validate custom expression formula syntax and referenced condition formula IDs (A, B, ...).
     */
    private static function validateCustomFormula(
        string $formula,
        array $conditions,
        string $prefix,
        array &$blocking_errors,
        array &$items
    ): void {
        if (empty($conditions) || $formula === '') {
            $msg = $prefix . ' ' . _('Non-empty formula and conditions are required when Custom expression is selected.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
            return;
        }

        $available_ids = [];
        $duplicate_ids = [];
        foreach (array_values($conditions) as $idx => $cond) {
            $fid = strtoupper(trim((string) ($cond['formulaid'] ?? '')));
            if ($fid === '' || !preg_match('/^[A-Z]+$/', $fid)) {
                $fid = Constants::indexToFormulaId($idx);
            }
            if (isset($available_ids[$fid])) {
                $duplicate_ids[$fid] = true;
            }
            $available_ids[$fid] = true;
        }

        if (!empty($duplicate_ids)) {
            $dup = (string) array_key_first($duplicate_ids);
            $msg = $prefix . ' ' . sprintf(_('Duplicate condition formula ID "%s" is not allowed in Custom expression mode.'), $dup);
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
            return;
        }

        // Strict Zabbix CConditionFormulaParser grammar: A..Z IDs, lowercase "and"/"or"/"not", "(" / ")", spaces
        $state = 0; // 0=AFTER_OPEN_BRACE, 1=AFTER_OPERATOR, 2=AFTER_NOT_OPERATOR, 3=AFTER_CLOSE_BRACE, 4=AFTER_CONSTANT
        $depth = 0;
        $after_space = false;
        $len = strlen($formula);
        $p = 0;
        $used_ids = [];
        $syntax_error = '';

        while ($p < $len) {
            if ($formula[$p] === ' ') {
                $after_space = true;
                $p++;
                continue;
            }
            $ch = $formula[$p];
            $rest = substr($formula, $p);

            if ($state === 0 || $state === 1) {
                if ($ch === '(') {
                    $depth++;
                    $state = 0;
                    $after_space = false;
                    $p++;
                    continue;
                }
                if ($state === 1 && !$after_space) {
                    $syntax_error = sprintf(_('Expected space or "(" near "%s".'), $rest);
                    break;
                }
                if (preg_match('/^(and|or|not)(?![a-z])/', $rest, $km)) {
                    if ($km[1] !== 'not') {
                        $syntax_error = sprintf(_('Unexpected operator "%s" near "%s".'), $km[1], $rest);
                        break;
                    }
                    $state = 2;
                    $after_space = false;
                    $p += 3;
                    continue;
                }
                if (preg_match('/^[A-Z]+/', $rest, $cm)) {
                    $cid = $cm[0];
                    if (in_array($cid, ['AND', 'OR', 'NOT'], true) && !isset($available_ids[$cid])) {
                        $syntax_error = sprintf(_('Logical operator "%s" must be lowercase ("%s").'), $cid, strtolower($cid));
                        break;
                    }
                    $used_ids[$cid] = true;
                    $state = 4;
                    $after_space = false;
                    $p += strlen($cid);
                    continue;
                }
                $syntax_error = sprintf(_('Unexpected token near "%s".'), $rest);
                break;
            }
            elseif ($state === 2) {
                if ($ch === '(') {
                    $depth++;
                    $state = 0;
                    $after_space = false;
                    $p++;
                    continue;
                }
                if (!$after_space) {
                    $syntax_error = sprintf(_('Expected space or "(" after "not" near "%s".'), $rest);
                    break;
                }
                if (preg_match('/^[A-Z]+/', $rest, $cm)) {
                    $cid = $cm[0];
                    if (in_array($cid, ['AND', 'OR', 'NOT'], true) && !isset($available_ids[$cid])) {
                        $syntax_error = sprintf(_('Logical operator "%s" must be lowercase ("%s").'), $cid, strtolower($cid));
                        break;
                    }
                    $used_ids[$cid] = true;
                    $state = 4;
                    $after_space = false;
                    $p += strlen($cid);
                    continue;
                }
                $syntax_error = sprintf(_('Expected condition ID or "(" after "not" near "%s".'), $rest);
                break;
            }
            else {
                if ($ch === ')') {
                    if ($depth <= 0) {
                        $syntax_error = _('Unbalanced closing parenthesis.');
                        break;
                    }
                    $depth--;
                    $state = 3;
                    $after_space = false;
                    $p++;
                    continue;
                }
                if ($state === 4 && !$after_space) {
                    $syntax_error = sprintf(_('Expected space or ")" near "%s".'), $rest);
                    break;
                }
                if (preg_match('/^(and|or|not)(?![a-z])/', $rest, $km)) {
                    if ($km[1] === 'not') {
                        $syntax_error = sprintf(_('Unexpected "not" without binary operator near "%s".'), $rest);
                        break;
                    }
                    $state = 1;
                    $after_space = false;
                    $p += strlen($km[1]);
                    continue;
                }
                $syntax_error = sprintf(_('Expected "and", "or", or ")" near "%s".'), $rest);
                break;
            }
        }

        if ($syntax_error !== '') {
            $msg = $prefix . ' ' . $syntax_error;
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
            return;
        }
        if ($depth !== 0) {
            $msg = $prefix . ' ' . _('Unclosed parenthesis in formula.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
            return;
        }
        if ($state !== 3 && $state !== 4) {
            $msg = $prefix . ' ' . _('Formula cannot end with an operator or empty parentheses.');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
            return;
        }

        if (empty($used_ids)) {
            $msg = $prefix . ' ' . _('Formula must reference at least one condition ID (e.g. "A and B").');
            $blocking_errors[] = $msg;
            $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
            return;
        }

        foreach (array_keys($used_ids) as $id) {
            if (!isset($available_ids[$id])) {
                $msg = $prefix . ' ' . sprintf(_('Condition ID "%s" is missing from the conditions list.'), $id);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
                return;
            }
        }

        foreach (array_keys($available_ids) as $id) {
            if (!isset($used_ids[$id])) {
                $msg = $prefix . ' ' . sprintf(_('Condition ID "%s" is defined but not referenced in the formula.'), $id);
                $blocking_errors[] = $msg;
                $items[] = ['level' => 'error', 'code' => 'INVALID_FORMULA', 'message' => $msg];
                return;
            }
        }
    }

    /**
     * Perform static JS validation while ignoring comments, string literals, and regex literals.
     */
    private static function validatePatternScript(string $raw_script, array &$blocking_errors, array &$items): void {
        // Strip only comments first to safely inspect bracket accesses like e['host']
        $no_comments = self::stripJsTokens($raw_script, false);
        // Strip comments, string literals, and regex literals to prevent false positives
        $code_only = self::stripJsTokens($raw_script, true);

        if (preg_match('/\b(?:Curl)?HttpRequest\b/i', $code_only)) {
            $msg = _('HttpRequest is forbidden inside Pattern (JS) scripts because pattern evaluation runs under the CEP window mutex lock.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'JS_FORBIDDEN_HTTP_REQUEST',
                'message' => $msg
            ];
        }

        $has_host_dot = preg_match('/\.\s*host(?:id)?\b/', $code_only) === 1;
        $has_host_bracket = preg_match('/\[\s*([\'"])host(?:id)?\1\s*\]/', $no_comments) === 1;

        // Collect variable names bound to cep_get_events() and its elements
        $array_vars = [];
        if (preg_match_all('/\b(?:var|let|const)?\s*([a-zA-Z_$][\w$]*)\s*=\s*cep_get_events\s*\(\s*\)/', $code_only, $am)) {
            $array_vars = array_unique($am[1]);
        }

        $event_vars = [];
        $arr_sources = ['cep_get_events\s*\(\s*\)'];
        foreach ($array_vars as $av) {
            $arr_sources[] = preg_quote($av, '/');
        }
        $arr_pat = '(?:' . implode('|', $arr_sources) . ')';
        if (preg_match_all('/\b(?:var|let|const)?\s*([a-zA-Z_$][\w$]*)\s*=\s*' . $arr_pat . '\s*\[[^\]]+\]/', $code_only, $em)) {
            $event_vars = array_unique($em[1]);
        }

        $allowed_proxy_props = [
            'eventid', 'name', 'severity', 'clock', 'ns',
            'tags', 'is_open', 'is_suppressed', 'is_symptom', 'is_copied'
        ];
        $invalid_props = [];

        if (!empty($event_vars)) {
            $ev_pat = '(?:' . implode('|', array_map(static fn(string $v): string => preg_quote($v, '/'), $event_vars)) . ')';
            if (preg_match_all('/\b' . $ev_pat . '\s*\.\s*([a-zA-Z_$][\w$]*)\b/', $code_only, $pm)) {
                foreach ($pm[1] as $prop) {
                    if (!in_array($prop, $allowed_proxy_props, true)) {
                        $invalid_props[$prop] = true;
                    }
                }
            }
            if (preg_match_all('/\b' . $ev_pat . '\s*\[\s*([\'"])([a-zA-Z_$][\w$]*)\1\s*\]/', $no_comments, $bpm)) {
                foreach ($bpm[2] as $prop) {
                    if (!in_array($prop, $allowed_proxy_props, true)) {
                        $invalid_props[$prop] = true;
                    }
                }
            }
        }

        // Direct chained access: cep_get_events()[i].prop or arrayVar[i].prop
        if (preg_match_all('/' . $arr_pat . '\s*\[[^\]]+\]\s*\.\s*([a-zA-Z_$][\w$]*)\b/', $code_only, $dpm)) {
            foreach ($dpm[1] as $prop) {
                if (!in_array($prop, $allowed_proxy_props, true)) {
                    $invalid_props[$prop] = true;
                }
            }
        }
        if (preg_match_all('/' . $arr_pat . '\s*\[[^\]]+\]\s*\[\s*([\'"])([a-zA-Z_$][\w$]*)\1\s*\]/', $no_comments, $dbpm)) {
            foreach ($dbpm[2] as $prop) {
                if (!in_array($prop, $allowed_proxy_props, true)) {
                    $invalid_props[$prop] = true;
                }
            }
        }

        if ($has_host_dot || $has_host_bracket || isset($invalid_props['host']) || isset($invalid_props['hostid'])) {
            $msg = _('Invalid event property (.host / .hostid): cep_get_events() proxy objects do not expose host fields. Isolate hosts via Group by: Host or event tags.');
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'JS_INVALID_HOST_PROPERTY',
                'message' => $msg
            ];
            unset($invalid_props['host'], $invalid_props['hostid']);
        }

        if (!empty($invalid_props)) {
            $bad_list = implode(', ', array_map(static fn(string $p): string => '.' . $p, array_keys($invalid_props)));
            $msg = sprintf(
                _('Unsupported cep_get_events() proxy property (%s). Available properties are: eventid, name, severity, clock, ns, tags, is_open, is_suppressed, is_symptom, is_copied.'),
                $bad_list
            );
            $blocking_errors[] = $msg;
            $items[] = [
                'level' => 'error',
                'code' => 'JS_INVALID_EVENT_PROPERTY',
                'message' => $msg
            ];
        }
    }

    /**
     * Lexer stripping JS comments and optionally string/regex literals to avoid false positives in static analysis.
     */
    private static function stripJsTokens(string $src, bool $strip_strings_and_regex): string {
        $out = '';
        $len = strlen($src);
        $i = 0;
        $last_non_ws = '';

        while ($i < $len) {
            $ch = $src[$i];
            $next = ($i + 1 < $len) ? $src[$i + 1] : '';

            // Single-line comment
            if ($ch === '/' && $next === '/') {
                $i += 2;
                while ($i < $len && $src[$i] !== "\n" && $src[$i] !== "\r") {
                    $i++;
                }
                $out .= ' ';
                continue;
            }

            // Multi-line comment
            if ($ch === '/' && $next === '*') {
                $i += 2;
                while ($i + 1 < $len && !($src[$i] === '*' && $src[$i + 1] === '/')) {
                    $i++;
                }
                $i = min($len, $i + 2);
                $out .= ' ';
                continue;
            }

            // String or template literal
            if ($ch === '"' || $ch === "'" || $ch === '`') {
                $quote = $ch;
                $buf = $ch;
                $i++;
                while ($i < $len) {
                    $c = $src[$i];
                    $buf .= $c;
                    if ($c === '\\' && $i + 1 < $len) {
                        $i++;
                        $buf .= $src[$i];
                        $i++;
                        continue;
                    }
                    $i++;
                    if ($c === $quote) {
                        break;
                    }
                }
                $out .= $strip_strings_and_regex ? ($quote . $quote) : $buf;
                $last_non_ws = $quote;
                continue;
            }

            // Heuristic regex literal after token boundary / operator
            if ($ch === '/' && $strip_strings_and_regex
                    && ($last_non_ws === '' || strpos('(=,[!&|?:;{}+-*~^<>%', $last_non_ws) !== false)) {
                $j = $i + 1;
                $in_class = false;
                $closed = false;
                while ($j < $len && $src[$j] !== "\n" && $src[$j] !== "\r") {
                    $rc = $src[$j];
                    if ($rc === '\\' && $j + 1 < $len) {
                        $j += 2;
                        continue;
                    }
                    if ($rc === '[') {
                        $in_class = true;
                    }
                    elseif ($rc === ']') {
                        $in_class = false;
                    }
                    elseif ($rc === '/' && !$in_class) {
                        $closed = true;
                        $j++;
                        while ($j < $len && ctype_alpha($src[$j])) {
                            $j++;
                        }
                        break;
                    }
                    $j++;
                }
                if ($closed) {
                    $out .= ' /r/ ';
                    $i = $j;
                    $last_non_ws = '/';
                    continue;
                }
            }

            $out .= $ch;
            if (!ctype_space($ch)) {
                $last_non_ws = $ch;
            }
            $i++;
        }

        return $out;
    }

    /**
     * Check whether two same-mode exclusive rules can overlap, accounting for evaltype, operators, and sortorder/stop.
     */
    private static function rulesOverlap(array $rule_a, array $rule_b): bool {
        $conds_a = is_array($rule_a['conditions'] ?? null) ? $rule_a['conditions'] : [];
        $conds_b = is_array($rule_b['conditions'] ?? null) ? $rule_b['conditions'] : [];

        if (empty($conds_a) || empty($conds_b)) {
            return true;
        }

        $eval_a = (int) ($rule_a['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $eval_b = (int) ($rule_b['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);

        // When both rules require conjunctive groups (AND or AND/OR), any mutually exclusive shared type proves disjointness
        if (in_array($eval_a, [Constants::EVAL_TYPE_AND_OR, Constants::EVAL_TYPE_AND], true)
                && in_array($eval_b, [Constants::EVAL_TYPE_AND_OR, Constants::EVAL_TYPE_AND], true)) {
            $groups_a = self::groupConditionsForOverlap($conds_a, $eval_a);
            $groups_b = self::groupConditionsForOverlap($conds_b, $eval_b);

            foreach ($groups_a as $key => $list_a) {
                if (!isset($groups_b[$key])) {
                    continue;
                }
                $list_b = $groups_b[$key];
                $any_pair_compatible = false;
                foreach ($list_a as $ca) {
                    foreach ($list_b as $cb) {
                        if (self::singleConditionsOverlap($ca, $cb)) {
                            $any_pair_compatible = true;
                            break 2;
                        }
                    }
                }
                if (!$any_pair_compatible) {
                    return false;
                }
            }

            return true;
        }

        // For OR or custom expressions, overlap exists if any condition pair (or non-conflicting pair) can match together
        foreach ($conds_a as $ca) {
            foreach ($conds_b as $cb) {
                if (self::singleConditionsOverlap($ca, $cb)) {
                    return true;
                }
            }
        }

        return false;
    }

    /**
     * Group rule conditions by predicate key depending on AND vs AND/OR semantics.
     */
    private static function groupConditionsForOverlap(array $conds, int $evaltype): array {
        $groups = [];
        foreach (array_values($conds) as $idx => $c) {
            if (!is_array($c)) {
                continue;
            }
            $type = (int) ($c['type'] ?? -1);
            if ($evaltype === Constants::EVAL_TYPE_AND) {
                $key = 'c_' . $type . '_' . $idx;
                if ($type === Constants::COND_TAG_VALUE) {
                    $key = 'tv:' . strtolower(trim((string) ($c['tag'] ?? '')));
                }
                elseif (in_array($type, [Constants::COND_HOST, Constants::COND_HOST_GROUP, Constants::COND_SEVERITY], true)) {
                    $key = 't:' . $type;
                }
            }
            else {
                $key = ($type === Constants::COND_TAG_VALUE)
                    ? ('tv:' . strtolower(trim((string) ($c['tag'] ?? ''))))
                    : ('t:' . $type);
            }
            $groups[$key][] = $c;
        }
        return $groups;
    }

    /**
     * Determine whether two individual conditions can both be satisfied by a single incoming event.
     */
    private static function singleConditionsOverlap(array $ca, array $cb): bool {
        $type_a = (int) ($ca['type'] ?? -1);
        $type_b = (int) ($cb['type'] ?? -1);
        if ($type_a !== $type_b) {
            return true;
        }

        $op_a = (int) ($ca['operator'] ?? Constants::OP_EQUALS);
        $op_b = (int) ($cb['operator'] ?? Constants::OP_EQUALS);

        if ($type_a === Constants::COND_SEVERITY) {
            $mask_a = self::severityMask($op_a, (int) ($ca['value'] ?? 0));
            $mask_b = self::severityMask($op_b, (int) ($cb['value'] ?? 0));
            return ($mask_a & $mask_b) !== 0;
        }

        if ($type_a === Constants::COND_HOST) {
            $id_a = (int) ($ca['hostid'] ?? 0);
            $id_b = (int) ($cb['hostid'] ?? 0);
            $val_a = strtolower(trim((string) ($ca['value'] ?? '')));
            $val_b = strtolower(trim((string) ($cb['value'] ?? '')));
            $same = ($id_a > 0 && $id_b > 0) ? ($id_a === $id_b) : ($val_a === $val_b);
            if ($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_EQUALS) {
                return $same;
            }
            if (($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_NOT_EQUALS)
                    || ($op_b === Constants::OP_EQUALS && $op_a === Constants::OP_NOT_EQUALS)) {
                return !$same;
            }
            return true;
        }

        if ($type_a === Constants::COND_HOST_GROUP) {
            // An event can belong to multiple host groups unless one requires =G and another <>G
            $id_a = (int) ($ca['groupid'] ?? 0);
            $id_b = (int) ($cb['groupid'] ?? 0);
            $val_a = strtolower(trim((string) ($ca['value'] ?? '')));
            $val_b = strtolower(trim((string) ($cb['value'] ?? '')));
            $same = ($id_a > 0 && $id_b > 0) ? ($id_a === $id_b) : ($val_a === $val_b);
            if (($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_NOT_EQUALS)
                    || ($op_b === Constants::OP_EQUALS && $op_a === Constants::OP_NOT_EQUALS)) {
                return !$same;
            }
            return true;
        }

        if ($type_a === Constants::COND_TAG_VALUE) {
            $tag_a = strtolower(trim((string) ($ca['tag'] ?? '')));
            $tag_b = strtolower(trim((string) ($cb['tag'] ?? '')));
            if ($tag_a !== $tag_b) {
                return true;
            }
            $val_a = strtolower(trim((string) ($ca['value'] ?? '')));
            $val_b = strtolower(trim((string) ($cb['value'] ?? '')));
            return self::stringPredicatesOverlap($op_a, $val_a, $op_b, $val_b);
        }

        if ($type_a === Constants::COND_EVENT_NAME) {
            $val_a = strtolower(trim((string) ($ca['value'] ?? '')));
            $val_b = strtolower(trim((string) ($cb['value'] ?? '')));
            return self::stringPredicatesOverlap($op_a, $val_a, $op_b, $val_b);
        }

        if ($type_a === Constants::COND_TAG_NAME) {
            $val_a = strtolower(trim((string) ($ca['value'] ?? ($ca['tag'] ?? ''))));
            $val_b = strtolower(trim((string) ($cb['value'] ?? ($cb['tag'] ?? ''))));
            if (($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_NOT_EQUALS)
                    || ($op_b === Constants::OP_EQUALS && $op_a === Constants::OP_NOT_EQUALS)) {
                return $val_a !== $val_b;
            }
            return true;
        }

        return true;
    }

    /**
     * Bitmask over severities 0..5 for comparison operators.
     */
    private static function severityMask(int $op, int $sev): int {
        $mask = 0;
        for ($s = 0; $s <= 5; $s++) {
            $ok = match ($op) {
                Constants::OP_EQUALS => $s === $sev,
                Constants::OP_NOT_EQUALS => $s !== $sev,
                Constants::OP_GTE => $s >= $sev,
                Constants::OP_LTE => $s <= $sev,
                default => true
            };
            if ($ok) {
                $mask |= (1 << $s);
            }
        }
        return $mask;
    }

    /**
     * Check whether two string predicates over a single-valued attribute can both hold.
     */
    private static function stringPredicatesOverlap(int $op_a, string $val_a, int $op_b, string $val_b): bool {
        if ($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_EQUALS) {
            return $val_a === $val_b;
        }
        if ($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_NOT_EQUALS) {
            return $val_a !== $val_b;
        }
        if ($op_b === Constants::OP_EQUALS && $op_a === Constants::OP_NOT_EQUALS) {
            return $val_a !== $val_b;
        }
        if ($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_CONTAINS) {
            return $val_b === '' || strpos($val_a, $val_b) !== false;
        }
        if ($op_b === Constants::OP_EQUALS && $op_a === Constants::OP_CONTAINS) {
            return $val_a === '' || strpos($val_b, $val_a) !== false;
        }
        if ($op_a === Constants::OP_EQUALS && $op_b === Constants::OP_NOT_CONTAINS) {
            return $val_b === '' ? false : (strpos($val_a, $val_b) === false);
        }
        if ($op_b === Constants::OP_EQUALS && $op_a === Constants::OP_NOT_CONTAINS) {
            return $val_a === '' ? false : (strpos($val_b, $val_a) === false);
        }
        return true;
    }
}
