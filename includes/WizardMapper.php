<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

/**
 * Deterministic input-to-backend mapper for all 9 Guided Wizard Scenarios
 * and the 4 Generic Pattern (JS) Presets (Sections 2 & 3).
 */
class WizardMapper {

    /**
     * Generate a C-engine compliant ES5 JavaScript pattern script (Section 3.1 & 3.2).
     *
     * Obeys:
     * 1. 1-second tick idempotency (verifies unprocessed target events exist before returning "true").
     * 2. Valid cep_js.c proxy properties only (eventid, name, severity, clock, ns, tags, is_open, is_suppressed, is_symptom, is_copied).
     * 3. Pure Duktape ES5 syntax and zero HttpRequest calls.
     */
    public static function buildJsPresetScript(string $preset_id, array $params = []): string {
        switch ($preset_id) {
            case 'upstream_downstream':
                $parent_tag = self::jsStringLiteral((string) ($params['parentTag'] ?? 'role'));
                $parent_val = self::jsStringLiteral((string) ($params['parentVal'] ?? 'upstream'));
                $child_tag = self::jsStringLiteral((string) ($params['childTag'] ?? 'role'));
                $child_val = self::jsStringLiteral((string) ($params['childVal'] ?? 'downstream'));

                return "var events = cep_get_events();\n"
                    . "var parentTag = " . $parent_tag . ";\n"
                    . "var parentVal = " . $parent_val . ";\n"
                    . "var childTag = " . $child_tag . ";\n"
                    . "var childVal = " . $child_val . ";\n"
                    . "function hasTag(ev, key, val) {\n"
                    . "    if (!ev.tags) {\n"
                    . "        return false;\n"
                    . "    }\n"
                    . "    for (var t = 0; t < ev.tags.length; t++) {\n"
                    . "        if (ev.tags[t].tag === key && (val === \"\" || ev.tags[t].value === val)) {\n"
                    . "            return true;\n"
                    . "        }\n"
                    . "    }\n"
                    . "    return false;\n"
                    . "}\n"
                    . "var hasOpenParent = false;\n"
                    . "var hasUnsuppressedChild = false;\n"
                    . "for (var i = 0; i < events.length; i++) {\n"
                    . "    var e = events[i];\n"
                    . "    if (e.is_open && hasTag(e, parentTag, parentVal)) {\n"
                    . "        hasOpenParent = true;\n"
                    . "    }\n"
                    . "    if (e.is_open && !e.is_suppressed && hasTag(e, childTag, childVal)) {\n"
                    . "        hasUnsuppressedChild = true;\n"
                    . "    }\n"
                    . "}\n"
                    . "return (hasOpenParent && hasUnsuppressedChild) ? \"true\" : \"false\";";

            case 'quorum_loss':
                $entity_tag = self::jsStringLiteral((string) ($params['entityTag'] ?? 'node'));
                $min_k = max(2, (int) ($params['minDistinctCount'] ?? 2));

                return "var events = cep_get_events();\n"
                    . "if (events.length === 0 || events[events.length - 1].is_copied) {\n"
                    . "    return \"false\";\n"
                    . "}\n"
                    . "var entityTag = " . $entity_tag . ";\n"
                    . "var minDistinctCount = " . $min_k . ";\n"
                    . "function hasTag(ev, key, val) {\n"
                    . "    if (!ev.tags) {\n"
                    . "        return false;\n"
                    . "    }\n"
                    . "    for (var t = 0; t < ev.tags.length; t++) {\n"
                    . "        if (ev.tags[t].tag === key && (val === \"\" || ev.tags[t].value === val)) {\n"
                    . "            return true;\n"
                    . "        }\n"
                    . "    }\n"
                    . "    return false;\n"
                    . "}\n"
                    . "var seen = {};\n"
                    . "var distinctCount = 0;\n"
                    . "for (var i = 0; i < events.length; i++) {\n"
                    . "    var e = events[i];\n"
                    . "    if (e.is_copied && e.is_open) {\n"
                    . "        return \"false\";\n"
                    . "    }\n"
                    . "    if (e.is_open && !e.is_copied && !hasTag(e, \"cep_quorum_counted\", \"1\") && e.tags) {\n"
                    . "        for (var j = 0; j < e.tags.length; j++) {\n"
                    . "            if (e.tags[j].tag === entityTag && e.tags[j].value !== \"\") {\n"
                    . "                var val = e.tags[j].value;\n"
                    . "                if (!seen[val]) {\n"
                    . "                    seen[val] = true;\n"
                    . "                    distinctCount++;\n"
                    . "                }\n"
                    . "            }\n"
                    . "        }\n"
                    . "    }\n"
                    . "}\n"
                    . "return distinctCount >= minDistinctCount ? \"true\" : \"false\";";

            case 'compound_escalation':
                $min_m = max(2, (int) ($params['minDistinctNames'] ?? 2));
                $target_sev = max(1, min(5, (int) ($params['targetSeverity'] ?? 4)));

                return "var events = cep_get_events();\n"
                    . "var minDistinctNames = " . $min_m . ";\n"
                    . "var targetSeverity = " . $target_sev . ";\n"
                    . "var names = {};\n"
                    . "var distinctNames = 0;\n"
                    . "var needsEscalation = false;\n"
                    . "var hasHigherSeverity = false;\n"
                    . "for (var i = 0; i < events.length; i++) {\n"
                    . "    var e = events[i];\n"
                    . "    if (e.is_open) {\n"
                    . "        if (!names[e.name]) {\n"
                    . "            names[e.name] = true;\n"
                    . "            distinctNames++;\n"
                    . "        }\n"
                    . "        if (e.severity < targetSeverity) {\n"
                    . "            needsEscalation = true;\n"
                    . "        } else if (e.severity > targetSeverity) {\n"
                    . "            hasHigherSeverity = true;\n"
                    . "        }\n"
                    . "    }\n"
                    . "}\n"
                    . "return (distinctNames >= minDistinctNames && needsEscalation && !hasHigherSeverity) ? \"true\" : \"false\";";

            case 'oscillation_flapping':
            default:
                $min_cycles = max(1, (int) ($params['minResolvedCycles'] ?? 2));

                return "var events = cep_get_events();\n"
                    . "var minResolvedCycles = " . $min_cycles . ";\n"
                    . "var resolvedByName = {};\n"
                    . "var openUnsuppressedByName = {};\n"
                    . "for (var i = 0; i < events.length; i++) {\n"
                    . "    var e = events[i];\n"
                    . "    var key = e.name || \"\";\n"
                    . "    if (!e.is_open) {\n"
                    . "        resolvedByName[key] = (resolvedByName[key] || 0) + 1;\n"
                    . "    } else if (!e.is_suppressed) {\n"
                    . "        openUnsuppressedByName[key] = true;\n"
                    . "    }\n"
                    . "}\n"
                    . "for (var name in openUnsuppressedByName) {\n"
                    . "    if (Object.prototype.hasOwnProperty.call(openUnsuppressedByName, name)) {\n"
                    . "        if ((resolvedByName[name] || 0) >= minResolvedCycles) {\n"
                    . "            return \"true\";\n"
                    . "        }\n"
                    . "    }\n"
                    . "}\n"
                    . "return \"false\";";
        }
    }

    /**
     * Convert Wizard inputs for Scenarios 1..9 into a normalized CEP rule payload.
     *
     * @param int   $scenario_id Scenario number (1..9).
     * @param array $input       User inputs from Wizard Step 2.
     * @return array Normalized CEP rule definition ready for CepRepository::saveRule().
     */
    public static function mapScenarioToRule(int $scenario_id, array $input): array {
        $scenario_id = max(1, min(9, $scenario_id));
        $name = trim((string) ($input['name'] ?? ''));
        if ($name === '') {
            $scenarios = Constants::getWizardScenarios();
            $name = $scenarios[$scenario_id]['title'] ?? _('Wizard CEP Rule');
        }

        $conditions = self::normalizeTargetConditions($input['conditions'] ?? []);
        $raw_evaltype = (int) ($input['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $evaltype = in_array($raw_evaltype, [0, 1, 2, 3], true) ? $raw_evaltype : Constants::EVAL_TYPE_AND_OR;
        $formula = ($evaltype === Constants::EVAL_TYPE_EXPRESSION) ? trim((string) ($input['formula'] ?? '')) : '';
        $status = isset($input['status']) ? (int) $input['status'] : Constants::RULE_STATUS_ENABLED;
        $sortorder = isset($input['sortorder']) && $input['sortorder'] !== '' ? (int) $input['sortorder'] : -1;

        $meta_inputs = $input;
        unset($meta_inputs['validate_only'], $meta_inputs['preview_only'], $meta_inputs['reset_active_windows'], $meta_inputs['mode']);

        $rule = [
            'cep_ruleid' => isset($input['cep_ruleid']) ? (int) $input['cep_ruleid'] : 0,
            'name' => $name,
            'status' => $status,
            'sortorder' => $sortorder,
            'evaltype' => $evaltype,
            'formula' => $formula,
            'stop' => Constants::FLOW_STOP,
            'window_mode' => Constants::WINDOW_NONE,
            'duration' => '0',
            'capacity' => 0,
            'group_by_host' => 0,
            'group_by_group' => 0,
            'event_count_tag' => '',
            'script' => '',
            'scenario_type' => 'scenario_' . $scenario_id,
            'wizard_meta' => json_encode([
                'mode' => 'wizard',
                'schema_v' => 3,
                'scenario_id' => $scenario_id,
                'inputs' => $meta_inputs
            ], JSON_UNESCAPED_SLASHES),
            'conditions' => $conditions,
            'group_by_tags' => [],
            'operations' => []
        ];
        if (array_key_exists('description', $input)) {
            $rule['description'] = trim((string) $input['description']);
        }

        return match ($scenario_id) {
            1 => self::mapScenario1($rule, $input),
            2 => self::mapScenario2($rule, $input),
            3 => self::mapScenario3($rule, $input),
            4 => self::mapScenario4($rule, $input),
            5 => self::mapScenario5($rule, $input),
            6 => self::mapScenario6($rule, $input),
            7 => self::mapScenario7($rule, $input),
            8 => self::mapScenario8($rule, $input),
            9 => self::mapScenario9($rule, $input),
            default => self::mapScenario1($rule, $input)
        };
    }

    /**
     * Template #1: Modify or Drop Problems (No Window).
     * Pure enrichment defaults to stop = 0 (Continue); Drop defaults to stop = 1 (Stop).
     */
    private static function mapScenario1(array $rule, array $input): array {
        $rule['window_mode'] = Constants::WINDOW_NONE;
        $rule['duration'] = '0';
        $rule['capacity'] = 0;

        $action_choice = (string) ($input['s1_action_choice'] ?? 'modify');
        $continue_next = (string) ($input['s1_continue'] ?? '1');

        if (in_array($action_choice, ['ignore', 'drop', 'discard'], true)) {
            $rule['stop'] = Constants::FLOW_STOP;
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_OCCURRED,
                Constants::ACTION_DISCARD,
                Constants::SCOPE_CURRENT
            );
        }
        else {
            $rule['stop'] = ($continue_next === '0') ? Constants::FLOW_STOP : Constants::FLOW_CONTINUE;

            if (!empty($input['s1_mod_tag_enabled'])) {
                $tag_name = trim((string) ($input['s1_tag_name'] ?? ''));
                $tag_value = trim((string) ($input['s1_tag_value'] ?? ''));
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_OCCURRED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_CURRENT,
                    ['tag' => $tag_name, 'value' => $tag_value]
                );
            }

            if (!empty($input['s1_mod_severity_enabled'])) {
                $sev_mode = (string) ($input['s1_severity_mode'] ?? 'set');
                $sev_val = max(0, min(5, (int) ($input['s1_severity_value'] ?? 4)));
                $action_code = Constants::ACTION_SET_SEVERITY;
                if ($sev_mode === 'increase') {
                    $action_code = Constants::ACTION_INCREASE_SEVERITY;
                }
                elseif ($sev_mode === 'decrease') {
                    $action_code = Constants::ACTION_DECREASE_SEVERITY;
                }
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_OCCURRED,
                    $action_code,
                    Constants::SCOPE_CURRENT,
                    ['severity' => $sev_val]
                );
            }

            if (!empty($input['s1_mod_name_enabled'])) {
                $new_name = trim((string) ($input['s1_new_name'] ?? ''));
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_OCCURRED,
                    Constants::ACTION_SET_NAME,
                    Constants::SCOPE_CURRENT,
                    ['value' => $new_name]
                );
            }
        }

        return $rule;
    }

    /**
     * Template #2: Suppress Flapping Problems.
     * Supports Method A (Sliding Capacity Throttling) and Method B (True Open <-> Resolved Oscillation JS).
     */
    private static function mapScenario2(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $method = (string) ($input['s2_method'] ?? 'sliding');
        $duration = trim((string) ($input['s2_duration'] ?? '1h'));
        $rule['duration'] = ($duration !== '') ? $duration : '1h';

        $rule['group_by_host'] = array_key_exists('s2_group_host', $input)
            ? (!empty($input['s2_group_host']) ? 1 : 0)
            : 1;
        $rule['group_by_group'] = !empty($input['s2_group_hostgroup']) ? 1 : 0;
        $rule['group_by_tags'] = self::parseTagList((string) ($input['s2_group_tags'] ?? ''));

        $suppress_mode = (string) ($input['s2_suppress_mode'] ?? (($method === 'oscillation') ? 'duration' : 'indefinite'));
        $suppress_duration = ($suppress_mode === 'duration')
            ? (trim((string) ($input['s2_suppress_duration'] ?? (($method === 'oscillation') ? '30m' : '1h'))) ?: '30m')
            : '0';

        $reason_tag_enabled = array_key_exists('s2_reason_tag_enabled', $input)
            ? !empty($input['s2_reason_tag_enabled'])
            : true;
        $reason_tag_name = trim((string) ($input['s2_reason_tag_name'] ?? 'suppressed_by'));
        $reason_tag_value = trim((string) ($input['s2_reason_tag_value'] ?? 'flapping'));

        if ($method === 'oscillation') {
            $rule['window_mode'] = Constants::WINDOW_PATTERN;
            $rule['capacity'] = 0;
            $cycles = max(1, (int) ($input['s2_oscillation_cycles'] ?? 2));
            $rule['script'] = self::buildJsPresetScript('oscillation_flapping', [
                'minResolvedCycles' => $cycles
            ]);

            $osc_target_scope = [
                ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_SUPPRESSED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
            ];

            if ($reason_tag_enabled && $reason_tag_name !== '') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_PATTERN_MATCHED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_ALL,
                    [
                        'tag' => $reason_tag_name,
                        'value' => $reason_tag_value,
                        'scope_conditions' => $osc_target_scope
                    ]
                );
            }

            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SUPPRESS,
                Constants::SCOPE_ALL,
                [
                    'value' => $suppress_duration,
                    'scope_conditions' => $osc_target_scope
                ]
            );

            return $rule;
        }

        // Method A: Repeat Deduplication & Live Repetition Counter
        $rule['window_mode'] = Constants::WINDOW_SIMPLE_MULTI;
        $keep_visible = max(1, (int) ($input['s2_capacity'] ?? 1));
        $extra_action = (string) ($input['s2_extra_action'] ?? 'suppress');
        $count_mode = (string) ($input['s2_count_mode'] ?? (($extra_action === 'close') ? 'total' : 'active'));
        if ($extra_action === 'close' && $count_mode === 'active') {
            $count_mode = 'total';
        }
        $count_tag = trim((string) ($input['s2_count_tag'] ?? 'repetition'));
        $use_counter = ($count_mode !== 'off' && $count_tag !== '');

        $first_yes = [
            ['type' => Constants::OPCOND_EVENT_FIRST, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];
        $first_no = [
            ['type' => Constants::OPCOND_EVENT_FIRST, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
        ];

        if ($keep_visible === 1) {
            // Single visible problem mode: keep all events in window (Capacity = Unlimited) so repeats appear in Active Windows
            $rule['capacity'] = 0;

            if ($use_counter) {
                // Lazy-initialize repetition = 0 on #1 only when the first repeat arrives (0 extra tags on single events)
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_ADDED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_OTHER,
                    [
                        'tag' => $count_tag,
                        'value' => '0',
                        'conditions' => $first_no,
                        'scope_conditions' => [
                            ['type' => Constants::OPCOND_EVENT_FIRST, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                            ['type' => Constants::OPCOND_TAG_NAME, 'operator' => Constants::OP_NOT_EQUALS, 'tag' => $count_tag, 'value' => '']
                        ]
                    ]
                );

                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_ADDED,
                    Constants::ACTION_INCREASE_TAG_VALUE,
                    Constants::SCOPE_OTHER,
                    [
                        'tag' => $count_tag,
                        'conditions' => $first_no,
                        'scope_conditions' => $first_yes
                    ]
                );
            }

            if ($extra_action === 'close') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_ADDED,
                    Constants::ACTION_CLOSE,
                    Constants::SCOPE_CURRENT,
                    ['conditions' => $first_no]
                );
            }
            else {
                if ($reason_tag_enabled && $reason_tag_name !== '') {
                    $rule['operations'][] = self::makeOp(
                        Constants::EXEC_EVENT_ADDED,
                        Constants::ACTION_SET_TAG,
                        Constants::SCOPE_CURRENT,
                        [
                            'tag' => $reason_tag_name,
                            'value' => $reason_tag_value,
                            'conditions' => $first_no
                        ]
                    );
                }

                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_ADDED,
                    Constants::ACTION_SUPPRESS,
                    Constants::SCOPE_CURRENT,
                    [
                        'value' => $suppress_duration,
                        'conditions' => $first_no
                    ]
                );

                if ($use_counter && $count_mode === 'active') {
                    $rule['operations'][] = self::makeOp(
                        Constants::EXEC_EVENT_CLOSED,
                        Constants::ACTION_DECREASE_TAG_VALUE,
                        Constants::SCOPE_OTHER,
                        [
                            'tag' => $count_tag,
                            'conditions' => $first_no,
                            'scope_conditions' => $first_yes
                        ]
                    );
                }
            }

            // Close the correlation window when the visible lead problem recovers so future failures start fresh
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_CLOSED,
                Constants::ACTION_CLOSE_WINDOW,
                Constants::SCOPE_CURRENT,
                ['conditions' => $first_yes]
            );

            if ($extra_action !== 'close') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_WINDOW_CLOSED,
                    Constants::ACTION_CLOSE,
                    Constants::SCOPE_ALL,
                    [
                        'scope_conditions' => [
                            ['type' => Constants::OPCOND_EVENT_FIRST, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => ''],
                            ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                            ['type' => Constants::OPCOND_EVENT_SUPPRESSED, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                        ]
                    ]
                );
            }

            return $rule;
        }

        // Multi-slot capacity mode (when Keep Visible > 1, preserving backward compatibility)
        $rule['capacity'] = $keep_visible;
        $evict_extra_conds = [
            ['type' => Constants::OPCOND_TAG_VALUE, 'operator' => Constants::OP_NOT_EQUALS, 'tag' => 'cep_accepted', 'value' => '1'],
            ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];

        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_ADDED,
            Constants::ACTION_SET_TAG,
            Constants::SCOPE_CURRENT,
            ['tag' => 'cep_accepted', 'value' => '1']
        );

        if ($use_counter) {
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_EVICTED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_OTHER,
                [
                    'tag' => $count_tag,
                    'value' => '0',
                    'conditions' => $evict_extra_conds,
                    'scope_conditions' => [
                        ['type' => Constants::OPCOND_EVENT_FIRST, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                        ['type' => Constants::OPCOND_TAG_NAME, 'operator' => Constants::OP_NOT_EQUALS, 'tag' => $count_tag, 'value' => '']
                    ]
                ]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_EVICTED,
                Constants::ACTION_INCREASE_TAG_VALUE,
                Constants::SCOPE_OTHER,
                [
                    'tag' => $count_tag,
                    'conditions' => $evict_extra_conds,
                    'scope_conditions' => $first_yes
                ]
            );
        }

        if ($extra_action === 'close') {
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_EVICTED,
                Constants::ACTION_CLOSE,
                Constants::SCOPE_CURRENT,
                ['conditions' => $evict_extra_conds]
            );
        }
        else {
            if ($reason_tag_enabled && $reason_tag_name !== '') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_EVICTED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_CURRENT,
                    [
                        'tag' => $reason_tag_name,
                        'value' => $reason_tag_value,
                        'conditions' => $evict_extra_conds
                    ]
                );
            }
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_EVICTED,
                Constants::ACTION_SUPPRESS,
                Constants::SCOPE_CURRENT,
                [
                    'value' => $suppress_duration,
                    'conditions' => $evict_extra_conds
                ]
            );
        }

        return $rule;
    }

    /**
     * Template #3: Upstream / Downstream Outage Grouping (Section 2.2).
     * Option A: Cause & Symptom Ranking + Re-Check on Recovery (Cause & symptoms, 7d, Unlimited).
     * Option B: Order-Independent Upstream / Downstream Suppression (Pattern JS, 7d, Unlimited).
     */
    private static function mapScenario3(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $option = (string) ($input['s3_option'] ?? 'cause_symptoms');

        $duration = trim((string) ($input['s3_duration'] ?? '7d'));
        $rule['duration'] = ($duration !== '') ? $duration : '7d';
        $rule['capacity'] = 0;

        $group_type = (string) ($input['s3_group_type'] ?? 'tag');
        if ($group_type === 'hostgroup') {
            $rule['group_by_group'] = 1;
            $rule['group_by_host'] = 0;
            $rule['group_by_tags'] = [];
        }
        else {
            $rule['group_by_group'] = 0;
            $rule['group_by_host'] = 0;
            $tags = self::parseTagList((string) ($input['s3_group_tag'] ?? 'site'));
            $rule['group_by_tags'] = !empty($tags) ? $tags : ['site'];
        }

        $parent_tag = trim((string) ($input['s3_parent_tag'] ?? 'role')) ?: 'role';
        $parent_val = trim((string) ($input['s3_parent_val'] ?? 'upstream'));
        $child_tag = trim((string) ($input['s3_child_tag'] ?? 'role')) ?: 'role';
        $child_val = trim((string) ($input['s3_child_val'] ?? 'downstream'));

        $parent_cond = ($parent_val !== '')
            ? ['type' => Constants::OPCOND_TAG_VALUE, 'operator' => Constants::OP_EQUALS, 'tag' => $parent_tag, 'value' => $parent_val]
            : ['type' => Constants::OPCOND_TAG_NAME, 'operator' => Constants::OP_EQUALS, 'tag' => $parent_tag, 'value' => ''];

        $not_parent_cond = ($parent_val !== '')
            ? ['type' => Constants::OPCOND_TAG_VALUE, 'operator' => Constants::OP_NOT_EQUALS, 'tag' => $parent_tag, 'value' => $parent_val]
            : ['type' => Constants::OPCOND_TAG_NAME, 'operator' => Constants::OP_NOT_EQUALS, 'tag' => $parent_tag, 'value' => ''];

        $child_cond = ($child_val !== '')
            ? ['type' => Constants::OPCOND_TAG_VALUE, 'operator' => Constants::OP_EQUALS, 'tag' => $child_tag, 'value' => $child_val]
            : ['type' => Constants::OPCOND_TAG_NAME, 'operator' => Constants::OP_EQUALS, 'tag' => $child_tag, 'value' => ''];

        if ($option === 'order_independent_js') {
            // Option B: Order-Independent Upstream / Downstream Suppression (Pattern JS)
            $rule['window_mode'] = Constants::WINDOW_PATTERN;
            $rule['script'] = self::buildJsPresetScript('upstream_downstream', [
                'parentTag' => $parent_tag,
                'parentVal' => $parent_val,
                'childTag' => $child_tag,
                'childVal' => $child_val
            ]);

            $recovery_action = ((string) ($input['s3_b_recovery_action'] ?? 'unsuppress') === 'close')
                ? Constants::ACTION_CLOSE
                : Constants::ACTION_UNSUPPRESS;

            $b_tag_enabled = !empty($input['s3_b_tag_enabled']);
            $b_tag_name = trim((string) ($input['s3_b_tag_name'] ?? 'suppressed_by'));
            $b_tag_value = trim((string) ($input['s3_b_tag_value'] ?? 'upstream_outage'));

            $unsuppressed_child_scope = [
                $child_cond,
                ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_SUPPRESSED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
            ];
            $suppressed_child_scope = [
                $child_cond,
                ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_SUPPRESSED, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
            ];

            if ($b_tag_enabled && $b_tag_name !== '') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_PATTERN_MATCHED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_ALL,
                    [
                        'tag' => $b_tag_name,
                        'value' => $b_tag_value,
                        'scope_conditions' => $unsuppressed_child_scope
                    ]
                );
            }

            // Op 2.1 (execute_when: 4, scope: 2): filter=[], scope_filter=[Tag <Child>, Opened=True (10), Suppressed=False (11)] -> Suppress(0)
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SUPPRESS,
                Constants::SCOPE_ALL,
                [
                    'value' => '0',
                    'scope_conditions' => $unsuppressed_child_scope
                ]
            );

            // Op 3.1 (execute_when: 5, scope: 0): filter=[Tag <Parent>] -> Close (window)
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_CLOSED,
                Constants::ACTION_CLOSE_WINDOW,
                Constants::SCOPE_CURRENT,
                [
                    'conditions' => [$parent_cond]
                ]
            );

            if ($recovery_action === Constants::ACTION_UNSUPPRESS && $b_tag_enabled && $b_tag_name !== '') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_WINDOW_CLOSED,
                    Constants::ACTION_REMOVE_TAG,
                    Constants::SCOPE_ALL,
                    [
                        'tag' => $b_tag_name,
                        'scope_conditions' => $suppressed_child_scope
                    ]
                );
            }

            // Op 3.2 (execute_when: 3, scope: 2): filter=[], scope_filter=[Tag <Child>, Opened=True (10), Suppressed=True (10)] -> Unsuppress (or Close)
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_WINDOW_CLOSED,
                $recovery_action,
                Constants::SCOPE_ALL,
                [
                    'scope_conditions' => $suppressed_child_scope
                ]
            );

            return $rule;
        }

        // Option A: Cause & Symptom Ranking + Re-Check on Recovery (Cause & symptoms, 7d, Unlimited)
        $rule['window_mode'] = Constants::WINDOW_CAUSE_SYMPTOMS;
        $a_count_enabled = array_key_exists('s3_a_count_enabled', $input)
            ? !empty($input['s3_a_count_enabled'])
            : false;
        $a_count_tag = trim((string) ($input['s3_a_count_tag'] ?? 'symptoms'));
        $rule['event_count_tag'] = ($a_count_enabled && $a_count_tag !== '') ? $a_count_tag : '';

        // Op 2.1 (execute_when: 1, scope: 0): filter=[Tag <Parent> != <val>, Symptom=False (11)] -> Close (window)
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_ADDED,
            Constants::ACTION_CLOSE_WINDOW,
            Constants::SCOPE_CURRENT,
            [
                'conditions' => [
                    $not_parent_cond,
                    ['type' => Constants::OPCOND_EVENT_SYMPTOM, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
                ]
            ]
        );

        // Op 2.2 (execute_when: 1, scope: 0): filter=[Tag <Child>, Symptom=True (10)] -> Suppress (0)
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_ADDED,
            Constants::ACTION_SUPPRESS,
            Constants::SCOPE_CURRENT,
            [
                'value' => '0',
                'conditions' => [
                    $child_cond,
                    ['type' => Constants::OPCOND_EVENT_SYMPTOM, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                ]
            ]
        );

        // Op 3.1 (execute_when: 5, scope: 0): filter=[Tag <Parent>] -> Close (window)
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_CLOSED,
            Constants::ACTION_CLOSE_WINDOW,
            Constants::SCOPE_CURRENT,
            [
                'conditions' => [$parent_cond]
            ]
        );

        // Op 3.2 (execute_when: 3, scope: 2): filter=[], scope_filter=[Tag <Child>, Opened=True (10), Symptom=True (10)] -> Close
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_WINDOW_CLOSED,
            Constants::ACTION_CLOSE,
            Constants::SCOPE_ALL,
            [
                'scope_conditions' => [
                    $child_cond,
                    ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                    ['type' => Constants::OPCOND_EVENT_SYMPTOM, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                ]
            ]
        );

        return $rule;
    }

    /**
     * Template #4: Auto-Close Old Problems (Time-To-Live).
     */
    private static function mapScenario4(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $rule['window_mode'] = Constants::WINDOW_SIMPLE_MULTI;
        $duration = trim((string) ($input['s4_duration'] ?? '14d'));
        $rule['duration'] = ($duration !== '') ? $duration : '14d';
        $rule['capacity'] = 0;
        $rule['group_by_host'] = 0;
        $rule['group_by_group'] = 0;
        $rule['group_by_tags'] = [];

        if (!empty($input['s4_audit_tag_enabled'])) {
            $tag_name = trim((string) ($input['s4_audit_tag_name'] ?? 'closed_by'));
            $tag_value = trim((string) ($input['s4_audit_tag_value'] ?? 'expired'));
            if ($tag_name !== '') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_EVENT_EVICTED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_CURRENT,
                    [
                        'tag' => $tag_name,
                        'value' => $tag_value,
                        'conditions' => [
                            ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                        ]
                    ]
                );
            }
        }

        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_EVICTED,
            Constants::ACTION_CLOSE,
            Constants::SCOPE_CURRENT,
            [
                'conditions' => [
                    ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                ]
            ]
        );

        return $rule;
    }

    /**
     * Template #5: Clear Failures on Success (Job Retries).
     */
    private static function mapScenario5(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $rule['window_mode'] = Constants::WINDOW_SIMPLE_ONCE;
        $duration = trim((string) ($input['s5_duration'] ?? '2h'));
        $rule['duration'] = ($duration !== '') ? $duration : '2h';
        $rule['capacity'] = 0;

        $rule['group_by_host'] = array_key_exists('s5_group_host', $input)
            ? (!empty($input['s5_group_host']) ? 1 : 0)
            : 1;
        $rule['group_by_group'] = 0;
        $rule['group_by_tags'] = self::parseTagList((string) ($input['s5_group_tags'] ?? 'job_id'));

        $success_tag = trim((string) ($input['s5_success_tag'] ?? 'status')) ?: 'status';
        $success_val = trim((string) ($input['s5_success_val'] ?? 'success'));

        $success_cond = ($success_val !== '')
            ? ['type' => Constants::OPCOND_TAG_VALUE, 'operator' => Constants::OP_EQUALS, 'tag' => $success_tag, 'value' => $success_val]
            : ['type' => Constants::OPCOND_TAG_NAME, 'operator' => Constants::OP_EQUALS, 'tag' => $success_tag, 'value' => ''];

        // Op 2.1: Close window when success event arrives
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_ADDED,
            Constants::ACTION_CLOSE_WINDOW,
            Constants::SCOPE_CURRENT,
            ['conditions' => [$success_cond]]
        );

        // Op 3.1: Close all open problems in window via scope_filter (scope = 2)
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_WINDOW_CLOSED,
            Constants::ACTION_CLOSE,
            Constants::SCOPE_ALL,
            [
                'scope_conditions' => [
                    ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                ]
            ]
        );

        return $rule;
    }

    /**
     * Template #6: Burst Threshold (N Events in X Time — JS).
     */
    private static function mapScenario6(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $rule['window_mode'] = Constants::WINDOW_PATTERN;
        $duration = trim((string) ($input['s6_duration'] ?? '5m'));
        $rule['duration'] = ($duration !== '') ? $duration : '5m';
        $rule['capacity'] = 0;

        $rule['group_by_host'] = array_key_exists('s6_group_host', $input)
            ? (!empty($input['s6_group_host']) ? 1 : 0)
            : 1;
        $rule['group_by_group'] = !empty($input['s6_group_hostgroup']) ? 1 : 0;
        $rule['group_by_tags'] = self::parseTagList((string) ($input['s6_group_tags'] ?? ''));

        $threshold_n = max(2, (int) ($input['s6_threshold_n'] ?? 3));
        $hide_raw = (string) ($input['s6_hide_raw'] ?? 'no_threshold_only');
        $new_alert_name = trim((string) ($input['s6_new_alert_name'] ?? 'Repeated event threshold exceeded')) ?: 'Repeated event threshold exceeded';
        $new_alert_severity = max(0, min(5, (int) ($input['s6_new_alert_severity'] ?? 4)));

        $burst_helper = "var events = cep_get_events();\n"
            . "if (events.length === 0 || events[events.length - 1].is_copied) {\n"
            . "    return \"false\";\n"
            . "}\n"
            . "function hasTag(ev, key, val) {\n"
            . "    if (!ev.tags) {\n"
            . "        return false;\n"
            . "    }\n"
            . "    for (var t = 0; t < ev.tags.length; t++) {\n"
            . "        if (ev.tags[t].tag === key && (val === \"\" || ev.tags[t].value === val)) {\n"
            . "            return true;\n"
            . "        }\n"
            . "    }\n"
            . "    return false;\n"
            . "}\n"
            . "var count = 0;\n"
            . "for (var i = 0; i < events.length; i++) {\n"
            . "    var e = events[i];\n"
            . "    if (e.is_copied && e.is_open) {\n"
            . "        return \"false\";\n"
            . "    }\n";

        if ($hide_raw === 'yes_continuous') {
            $rule['script'] = $burst_helper
                . "    if (!e.is_copied && e.is_open && !hasTag(e, \"cep_burst_counted\", \"1\")) {\n"
                . "        count++;\n"
                . "    }\n"
                . "}\n"
                . "return count >= " . $threshold_n . " ? \"true\" : \"false\";";
        }
        else {
            $rule['script'] = $burst_helper
                . "    if (!e.is_copied && e.is_open && !e.is_suppressed && !hasTag(e, \"cep_burst_counted\", \"1\")) {\n"
                . "        count++;\n"
                . "    }\n"
                . "}\n"
                . "return count >= " . $threshold_n . " ? \"true\" : \"false\";";
        }

        $cloned_true = [
            ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];
        $cloned_false = [
            ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
        ];

        $s6_count_enabled = array_key_exists('s6_count_enabled', $input)
            ? !empty($input['s6_count_enabled'])
            : true;
        $s6_count_tag = trim((string) ($input['s6_count_tag'] ?? 'repetition'));

        // Stage 1: Customize cloned burst alert
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_SET_NAME,
            Constants::SCOPE_CURRENT,
            ['value' => $new_alert_name, 'conditions' => $cloned_true]
        );
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_SET_SEVERITY,
            Constants::SCOPE_CURRENT,
            ['severity' => $new_alert_severity, 'conditions' => $cloned_true]
        );
        if ($s6_count_enabled && $s6_count_tag !== '') {
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_OCCURRED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_CURRENT,
                ['tag' => $s6_count_tag, 'value' => (string) $threshold_n, 'conditions' => $cloned_true]
            );
        }
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_UNSUPPRESS,
            Constants::SCOPE_CURRENT,
            ['conditions' => $cloned_true]
        );

        if ($s6_count_enabled && $s6_count_tag !== '') {
            // Live-increment repetition tag on open cloned summary alert when additional raw events join
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_ADDED,
                Constants::ACTION_INCREASE_TAG_VALUE,
                Constants::SCOPE_OTHER,
                [
                    'tag' => $s6_count_tag,
                    'conditions' => $cloned_false,
                    'scope_conditions' => [
                        ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                        ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                    ]
                ]
            );
        }

        $counted_scope = [
            ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => ''],
            ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];

        if ($hide_raw === 'yes_continuous') {
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_ADDED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_CURRENT,
                [
                    'tag' => 'suppressed_by',
                    'value' => 'threshold',
                    'conditions' => $cloned_false
                ]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_EVENT_ADDED,
                Constants::ACTION_SUPPRESS,
                Constants::SCOPE_CURRENT,
                [
                    'value' => '0',
                    'conditions' => $cloned_false
                ]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_CLONE_LAST,
                Constants::SCOPE_ALL,
                ['scope_conditions' => $cloned_false]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_ALL,
                [
                    'tag' => 'cep_burst_counted',
                    'value' => '1',
                    'scope_conditions' => $counted_scope
                ]
            );
        }
        else {
            $raw_unsuppressed = [
                ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_SUPPRESSED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
            ];
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_CLONE_LAST,
                Constants::SCOPE_ALL,
                ['scope_conditions' => $cloned_false]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_ALL,
                [
                    'tag' => 'suppressed_by',
                    'value' => 'threshold',
                    'scope_conditions' => $raw_unsuppressed
                ]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SUPPRESS,
                Constants::SCOPE_ALL,
                ['value' => '0', 'scope_conditions' => $raw_unsuppressed]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_ALL,
                [
                    'tag' => 'cep_burst_counted',
                    'value' => '1',
                    'scope_conditions' => $counted_scope
                ]
            );
        }

        return $rule;
    }

    /**
     * Template #7: Redundancy / Quorum Loss (K Distinct Entities Failing — JS).
     */
    private static function mapScenario7(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $rule['window_mode'] = Constants::WINDOW_PATTERN;
        $duration = trim((string) ($input['s7_duration'] ?? '10m'));
        $rule['duration'] = ($duration !== '') ? $duration : '10m';
        $rule['capacity'] = 0;

        $rule['group_by_host'] = !empty($input['s7_group_host']) ? 1 : 0;
        $rule['group_by_group'] = !empty($input['s7_group_hostgroup']) ? 1 : 0;
        $rule['group_by_tags'] = self::parseTagList((string) ($input['s7_group_tags'] ?? 'cluster'));

        $entity_tag = trim((string) ($input['s7_entity_tag'] ?? 'node')) ?: 'node';
        $min_k = max(2, (int) ($input['s7_min_distinct'] ?? 2));
        $alert_name = trim((string) ($input['s7_alert_name'] ?? 'Quorum loss: Multiple distinct entities failing')) ?: 'Quorum loss: Multiple distinct entities failing';
        $alert_severity = max(0, min(5, (int) ($input['s7_alert_severity'] ?? 5)));
        $suppress_members = (string) ($input['s7_suppress_members'] ?? 'no');

        $rule['script'] = self::buildJsPresetScript('quorum_loss', [
            'entityTag' => $entity_tag,
            'minDistinctCount' => $min_k
        ]);

        $cloned_true = [
            ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];

        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_SET_NAME,
            Constants::SCOPE_CURRENT,
            ['value' => $alert_name, 'conditions' => $cloned_true]
        );
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_SET_SEVERITY,
            Constants::SCOPE_CURRENT,
            ['severity' => $alert_severity, 'conditions' => $cloned_true]
        );
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_UNSUPPRESS,
            Constants::SCOPE_CURRENT,
            ['conditions' => $cloned_true]
        );

        $rule['operations'][] = self::makeOp(
            Constants::EXEC_PATTERN_MATCHED,
            Constants::ACTION_CLONE_LAST,
            Constants::SCOPE_ALL,
            [
                'scope_conditions' => [
                    ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
                ]
            ]
        );

        if ($suppress_members === 'yes') {
            $quorum_member_scope = [
                ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => ''],
                ['type' => Constants::OPCOND_EVENT_SUPPRESSED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => '']
            ];
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SET_TAG,
                Constants::SCOPE_ALL,
                [
                    'tag' => 'suppressed_by',
                    'value' => 'quorum',
                    'scope_conditions' => $quorum_member_scope
                ]
            );
            $rule['operations'][] = self::makeOp(
                Constants::EXEC_PATTERN_MATCHED,
                Constants::ACTION_SUPPRESS,
                Constants::SCOPE_ALL,
                [
                    'value' => '0',
                    'scope_conditions' => $quorum_member_scope
                ]
            );
        }

        $rule['operations'][] = self::makeOp(
            Constants::EXEC_PATTERN_MATCHED,
            Constants::ACTION_SET_TAG,
            Constants::SCOPE_ALL,
            [
                'tag' => 'cep_quorum_counted',
                'value' => '1',
                'scope_conditions' => [
                    ['type' => Constants::OPCOND_EVENT_CLONED, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => ''],
                    ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
                ]
            ]
        );

        return $rule;
    }

    /**
     * Template #8: Multi-Signal Compound Escalation (M Distinct Signals Co-occurring — JS).
     */
    private static function mapScenario8(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $rule['window_mode'] = Constants::WINDOW_PATTERN;
        $duration = trim((string) ($input['s8_duration'] ?? '10m'));
        $rule['duration'] = ($duration !== '') ? $duration : '10m';
        $rule['capacity'] = 0;

        $rule['group_by_host'] = array_key_exists('s8_group_host', $input)
            ? (!empty($input['s8_group_host']) ? 1 : 0)
            : 1;
        $rule['group_by_group'] = !empty($input['s8_group_hostgroup']) ? 1 : 0;
        $rule['group_by_tags'] = self::parseTagList((string) ($input['s8_group_tags'] ?? ''));

        $min_m = max(2, (int) ($input['s8_min_signals'] ?? 2));
        $target_sev = max(1, min(5, (int) ($input['s8_target_severity'] ?? 4)));

        $rule['script'] = self::buildJsPresetScript('compound_escalation', [
            'minDistinctNames' => $min_m,
            'targetSeverity' => $target_sev
        ]);

        $open_scope = [
            ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];

        $rule['operations'][] = self::makeOp(
            Constants::EXEC_PATTERN_MATCHED,
            Constants::ACTION_SET_SEVERITY,
            Constants::SCOPE_ALL,
            [
                'severity' => $target_sev,
                'scope_conditions' => $open_scope
            ]
        );

        if (!empty($input['s8_tag_enabled'])) {
            $t_name = trim((string) ($input['s8_tag_name'] ?? 'escalation'));
            $t_val = trim((string) ($input['s8_tag_value'] ?? 'multiple'));
            if ($t_name !== '') {
                $rule['operations'][] = self::makeOp(
                    Constants::EXEC_PATTERN_MATCHED,
                    Constants::ACTION_SET_TAG,
                    Constants::SCOPE_ALL,
                    [
                        'tag' => $t_name,
                        'value' => $t_val,
                        'scope_conditions' => $open_scope
                    ]
                );
            }
        }

        return $rule;
    }

    /**
     * Template #9: Quarantine for External RCA ("Pause & Evaluate").
     */
    private static function mapScenario9(array $rule, array $input): array {
        $rule['stop'] = Constants::FLOW_STOP;
        $rule['window_mode'] = Constants::WINDOW_SIMPLE_MULTI;
        $duration = trim((string) ($input['s9_duration'] ?? '30s'));
        $rule['duration'] = ($duration !== '') ? $duration : '30s';
        $rule['capacity'] = 0;
        $rule['group_by_host'] = 0;
        $rule['group_by_group'] = 0;
        $rule['group_by_tags'] = [];

        $tracking_tag = trim((string) ($input['s9_tracking_tag'] ?? 'correlation')) ?: 'correlation';

        // Op 1.1: Quarantine immediately on problem creation
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_SUPPRESS,
            Constants::SCOPE_CURRENT,
            ['value' => '0']
        );

        // Op 1.2: Mark tracking tag = pending
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_OCCURRED,
            Constants::ACTION_SET_TAG,
            Constants::SCOPE_CURRENT,
            ['tag' => $tracking_tag, 'value' => 'pending']
        );

        $evict_conds = [
            ['type' => Constants::OPCOND_EVENT_SYMPTOM, 'operator' => Constants::OP_NO, 'tag' => '', 'value' => ''],
            ['type' => Constants::OPCOND_TAG_VALUE, 'operator' => Constants::OP_EQUALS, 'tag' => $tracking_tag, 'value' => 'pending'],
            ['type' => Constants::OPCOND_PROBLEM_OPEN, 'operator' => Constants::OP_YES, 'tag' => '', 'value' => '']
        ];

        // Op 3.1: Failsafe release if not linked as symptom by external RCA
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_EVICTED,
            Constants::ACTION_UNSUPPRESS,
            Constants::SCOPE_CURRENT,
            ['conditions' => $evict_conds]
        );

        // Op 3.2: Mark tracking tag = standalone
        $rule['operations'][] = self::makeOp(
            Constants::EXEC_EVENT_EVICTED,
            Constants::ACTION_SET_TAG,
            Constants::SCOPE_CURRENT,
            ['tag' => $tracking_tag, 'value' => 'standalone', 'conditions' => $evict_conds]
        );

        return $rule;
    }

    /**
     * Build a canonical normalized operation array with explicit scope, filter, and scope_filter.
     */
    private static function makeOp(int $execute_when, int $action, int $scope, array $extra = []): array {
        $norm_scope = Constants::normalizeScopeForHook($execute_when, $scope);
        return [
            'execute_when' => $execute_when,
            'action' => $action,
            'scope' => $norm_scope,
            'applies_to' => $norm_scope,
            'tag' => (string) ($extra['tag'] ?? ''),
            'new_tag' => (string) ($extra['new_tag'] ?? ''),
            'value' => (string) ($extra['value'] ?? ''),
            'severity' => (int) ($extra['severity'] ?? 0),
            'evaltype' => (int) ($extra['evaltype'] ?? Constants::EVAL_TYPE_AND_OR),
            'formula' => (string) ($extra['formula'] ?? ''),
            'conditions' => is_array($extra['conditions'] ?? null) ? array_values($extra['conditions']) : [],
            'scope_evaltype' => (int) ($extra['scope_evaltype'] ?? Constants::EVAL_TYPE_AND_OR),
            'scope_formula' => (string) ($extra['scope_formula'] ?? ''),
            'scope_conditions' => is_array($extra['scope_conditions'] ?? null) ? array_values($extra['scope_conditions']) : []
        ];
    }

    /**
     * Escape a PHP string as a safe JSON/JS string literal.
     */
    private static function jsStringLiteral(string $val): string {
        return (string) json_encode($val, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
    }

    /**
     * Normalize target conditions array.
     */
    public static function normalizeTargetConditions(array $raw_conditions): array {
        $normalized = [];
        $idx = 0;
        foreach ($raw_conditions as $cond) {
            if (!is_array($cond)) {
                continue;
            }
            $type = (int) ($cond['type'] ?? Constants::COND_TAG_VALUE);
            $operator = (int) ($cond['operator'] ?? Constants::OP_EQUALS);
            $tag = trim((string) ($cond['tag'] ?? ''));
            $value = trim((string) ($cond['value'] ?? ''));
            $groupid = (int) ($cond['groupid'] ?? 0);
            $hostid = (int) ($cond['hostid'] ?? 0);

            $raw_fid = strtoupper(trim((string) ($cond['formulaid'] ?? '')));
            $formulaid = preg_match('/^[A-Z]+$/', $raw_fid)
                ? $raw_fid
                : Constants::indexToFormulaId((int) $idx);
            $normalized[] = [
                'type' => $type,
                'operator' => $operator,
                'tag' => $tag,
                'value' => $value,
                'groupid' => $groupid,
                'hostid' => $hostid,
                'formulaid' => $formulaid
            ];
            $idx++;
        }

        return $normalized;
    }

    /**
     * Parse comma-separated tag names into clean list.
     */
    public static function parseTagList(string $raw): array {
        $parts = explode(',', $raw);
        $tags = [];
        foreach ($parts as $part) {
            $t = trim($part);
            if ($t !== '' && !in_array($t, $tags, true)) {
                $tags[] = $t;
            }
        }
        return $tags;
    }
}
