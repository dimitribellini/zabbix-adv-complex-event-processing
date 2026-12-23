<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Actions;

use Modules\CepCorrelation\Includes\CepRepository;
use Modules\CepCorrelation\Includes\CepValidator;
use Modules\CepCorrelation\Includes\Constants;
use Modules\CepCorrelation\Includes\DurationParser;
use Modules\CepCorrelation\Includes\WizardMapper;

/**
 * Controller handling creation, update, preview, and pre-save guardrail validation
 * for both Guided 9-Template Wizard Mode and Pro Editor Mode.
 */
class RuleSave extends BaseAction {

    protected function checkPermissions(): bool {
        return $this->getUserType() >= USER_TYPE_SUPER_ADMIN;
    }

    protected function checkInput(): bool {
        $fields = [
            'payload' => 'required|string'
        ];

        return $this->validateInput($fields);
    }

    protected function doAction(): void {
        $raw_payload = (string) $this->getInput('payload', '');
        $payload = json_decode($raw_payload, true);
        if (!is_array($payload)) {
            $this->respondJson([
                'ok' => false,
                'error' => _('Invalid JSON rule payload.')
            ]);
            return;
        }

        $mode = (string) ($payload['mode'] ?? 'pro');
        $validate_only = !empty($payload['validate_only']);
        $preview_only = !empty($payload['preview_only']);

        if ($mode === 'wizard') {
            $scenario_id = max(1, min(9, (int) ($payload['scenario_id'] ?? 1)));
            $rule = WizardMapper::mapScenarioToRule($scenario_id, $payload);
        }
        else {
            $rule = $this->normalizeProRulePayload($payload);
        }

        $existing_rules = CepRepository::getRules([], [], false);
        $validation = CepValidator::validateRule($rule, $existing_rules);

        if ($preview_only || $validate_only) {
            $this->respondJson([
                'ok' => true,
                'mapped_rule' => $rule,
                'validation' => $validation
            ]);
            return;
        }

        if (!$validation['valid']) {
            $this->respondJson([
                'ok' => false,
                'error' => implode(' ', $validation['blocking_errors']),
                'validation' => $validation
            ]);
            return;
        }

        try {
            $saved_id = CepRepository::saveRule($rule);
            $windows_reset_requested = !empty($payload['reset_active_windows']) && $saved_id > 0;
            $windows_reset = false;
            $windows_reset_warning = '';
            if ($windows_reset_requested) {
                $windows_reset = CepRepository::resetRuleWindows($saved_id);
                if (!$windows_reset) {
                    $windows_reset_warning = _('Rule saved, but Zabbix Server failed to clear existing active time windows.');
                }
            }

            $base_msg = ((int) ($rule['cep_ruleid'] ?? 0) > 0)
                ? _('Event processing rule updated successfully.')
                : _('Event processing rule created successfully.');

            $this->respondJson([
                'ok' => true,
                'cep_ruleid' => $saved_id,
                'windows_reset' => $windows_reset,
                'windows_reset_requested' => $windows_reset_requested,
                'warning' => $windows_reset_warning,
                'validation' => $validation,
                'message' => ($windows_reset_warning !== '') ? ($base_msg . ' ' . $windows_reset_warning) : $base_msg
            ]);
        }
        catch (\Throwable $e) {
            $this->respondJson([
                'ok' => false,
                'error' => $e->getMessage(),
                'validation' => $validation
            ]);
        }
    }

    /**
     * Normalize Pro Editor payload into a canonical CEP rule definition obeying Sections 1.2, 1.3 & 1.4.
     */
    private function normalizeProRulePayload(array $payload): array {
        $cep_ruleid = (int) ($payload['cep_ruleid'] ?? 0);
        $name = trim((string) ($payload['name'] ?? ''));
        $status = isset($payload['status']) ? (int) $payload['status'] : Constants::RULE_STATUS_ENABLED;
        $sortorder = isset($payload['sortorder']) && $payload['sortorder'] !== '' ? (int) $payload['sortorder'] : -1;

        $raw_evaltype = (int) ($payload['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $formula = trim((string) ($payload['formula'] ?? ''));
        $evaltype = in_array($raw_evaltype, [0, 1, 2, 3], true) ? $raw_evaltype : Constants::EVAL_TYPE_AND_OR;

        // Section 1.4: Default stop = 1 unless explicitly 0
        $stop = array_key_exists('stop', $payload)
            ? (!empty($payload['stop']) ? Constants::FLOW_STOP : Constants::FLOW_CONTINUE)
            : Constants::FLOW_STOP;

        $window_mode = (int) ($payload['window_mode'] ?? Constants::WINDOW_NONE);

        if ($window_mode === Constants::WINDOW_NONE) {
            $duration = '0';
        }
        elseif (!array_key_exists('duration', $payload)) {
            $duration = '10m';
        }
        else {
            $duration = trim((string) $payload['duration']);
        }

        $capacity_mode = (string) ($payload['capacity_mode'] ?? 'unlimited');
        $raw_cap = trim((string) ($payload['capacity'] ?? '0'));
        if ($window_mode === Constants::WINDOW_NONE || $capacity_mode !== 'limited') {
            $capacity = 0;
        }
        elseif (DurationParser::isMacro($raw_cap)) {
            $capacity = $raw_cap;
        }
        elseif ($raw_cap !== '' && ctype_digit($raw_cap)) {
            $cap_num = (int) $raw_cap;
            $capacity = ($cap_num <= 2147483647) ? $cap_num : $raw_cap;
        }
        else {
            // Preserve invalid strings/out-of-range numbers so CepValidator rejects them explicitly
            $capacity = ($raw_cap === '') ? 'invalid' : $raw_cap;
        }

        $group_by_host = ($window_mode !== Constants::WINDOW_NONE && !empty($payload['group_by_host'])) ? 1 : 0;
        $group_by_group = ($window_mode !== Constants::WINDOW_NONE && !empty($payload['group_by_group'])) ? 1 : 0;
        $group_by_tags = [];
        if ($window_mode !== Constants::WINDOW_NONE) {
            if (is_array($payload['group_by_tags'] ?? null)) {
                foreach ($payload['group_by_tags'] as $t) {
                    $tc = trim((string) $t);
                    if ($tc !== '' && !in_array($tc, $group_by_tags, true)) {
                        $group_by_tags[] = $tc;
                    }
                }
            }
            elseif (!empty($payload['group_by_tags'])) {
                $group_by_tags = WizardMapper::parseTagList((string) $payload['group_by_tags']);
            }
        }

        $event_count_tag = '';
        if ($window_mode === Constants::WINDOW_CAUSE_SYMPTOMS) {
            if (array_key_exists('event_count_tag_enabled', $payload)) {
                $event_count_tag = !empty($payload['event_count_tag_enabled'])
                    ? trim((string) ($payload['event_count_tag'] ?? ''))
                    : '';
            }
            else {
                $event_count_tag = trim((string) ($payload['event_count_tag'] ?? ''));
            }
        }

        $script = ($window_mode === Constants::WINDOW_PATTERN) ? trim((string) ($payload['script'] ?? '')) : '';
        $conditions = WizardMapper::normalizeTargetConditions(is_array($payload['conditions'] ?? null) ? $payload['conditions'] : []);

        $operations = [];
        $raw_ops = is_array($payload['operations'] ?? null) ? $payload['operations'] : [];
        foreach ($raw_ops as $op) {
            if (!is_array($op)) {
                continue;
            }
            $exec_when = (int) ($op['execute_when'] ?? Constants::EXEC_EVENT_OCCURRED);
            if (!in_array($exec_when, [0, 1, 2, 3, 4, 5], true)) {
                $exec_when = Constants::EXEC_EVENT_OCCURRED;
            }
            if ($window_mode === Constants::WINDOW_NONE && $exec_when !== Constants::EXEC_EVENT_OCCURRED) {
                continue;
            }
            // Preserve EXEC_EVENT_EVICTED on Cause & Symptoms regardless of capacity (supported by Zabbix 8.0)

            $requested_scope = isset($op['scope'])
                ? (int) $op['scope']
                : (int) ($op['applies_to'] ?? Constants::SCOPE_CURRENT);
            $scope = Constants::normalizeScopeForHook($exec_when, $requested_scope);

            $op_conds = [];
            if (is_array($op['conditions'] ?? null)) {
                foreach (array_values($op['conditions']) as $cidx => $oc) {
                    if (is_array($oc)) {
                        $norm_c = Constants::normalizeOpCondition($oc);
                        $fid = strtoupper(trim((string) ($oc['formulaid'] ?? '')));
                        $norm_c['formulaid'] = preg_match('/^[A-Z]+$/', $fid) ? $fid : Constants::indexToFormulaId($cidx);
                        $op_conds[] = $norm_c;
                    }
                }
            }

            $op_scope_conds = [];
            if (is_array($op['scope_conditions'] ?? null)) {
                foreach (array_values($op['scope_conditions']) as $scidx => $soc) {
                    if (is_array($soc)) {
                        $norm_sc = Constants::normalizeOpCondition($soc);
                        $sfid = strtoupper(trim((string) ($soc['formulaid'] ?? '')));
                        $norm_sc['formulaid'] = preg_match('/^[A-Z]+$/', $sfid) ? $sfid : Constants::indexToFormulaId($scidx);
                        $op_scope_conds[] = $norm_sc;
                    }
                }
            }

            $raw_op_evaltype = (int) ($op['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
            $op_formula = trim((string) ($op['formula'] ?? ''));
            $safe_op_evaltype = in_array($raw_op_evaltype, [0, 1, 2, 3], true) ? $raw_op_evaltype : Constants::EVAL_TYPE_AND_OR;

            $raw_scope_evaltype = (int) ($op['scope_evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
            $scope_formula = trim((string) ($op['scope_formula'] ?? ''));
            $safe_scope_evaltype = in_array($raw_scope_evaltype, [0, 1, 2, 3], true) ? $raw_scope_evaltype : Constants::EVAL_TYPE_AND_OR;

            // Section 1.3: Window closed (3) and Pattern matched (4) put target conditions strictly into scope_conditions
            if ($exec_when === Constants::EXEC_WINDOW_CLOSED || $exec_when === Constants::EXEC_PATTERN_MATCHED) {
                $scope = Constants::SCOPE_ALL;
                if (empty($op_scope_conds) && !empty($op_conds)) {
                    $op_scope_conds = $op_conds;
                    $safe_scope_evaltype = $safe_op_evaltype;
                    $scope_formula = $op_formula;
                }
                $op_conds = [];
                $safe_op_evaltype = Constants::EVAL_TYPE_AND_OR;
                $op_formula = '';
            }
            elseif ($scope === Constants::SCOPE_CURRENT) {
                $op_scope_conds = [];
                $safe_scope_evaltype = Constants::EVAL_TYPE_AND_OR;
                $scope_formula = '';
            }

            $operations[] = [
                'sortorder' => count($operations),
                'execute_when' => $exec_when,
                'action' => (int) ($op['action'] ?? Constants::ACTION_SET_TAG),
                'scope' => $scope,
                'applies_to' => $scope,
                'tag' => trim((string) ($op['tag'] ?? '')),
                'new_tag' => trim((string) ($op['new_tag'] ?? '')),
                'value' => trim((string) ($op['value'] ?? '')),
                'severity' => max(0, min(5, (int) ($op['severity'] ?? 0))),
                'evaltype' => $safe_op_evaltype,
                'formula' => ($safe_op_evaltype === Constants::EVAL_TYPE_EXPRESSION) ? $op_formula : '',
                'conditions' => $op_conds,
                'scope_evaltype' => $safe_scope_evaltype,
                'scope_formula' => ($safe_scope_evaltype === Constants::EVAL_TYPE_EXPRESSION) ? $scope_formula : '',
                'scope_conditions' => $op_scope_conds
            ];
        }

        $result = [
            'cep_ruleid' => $cep_ruleid,
            'name' => $name,
            'status' => $status,
            'sortorder' => $sortorder,
            'evaltype' => $evaltype,
            'formula' => $formula,
            'stop' => $stop,
            'window_mode' => $window_mode,
            'duration' => $duration,
            'capacity' => $capacity,
            'capacity_mode' => $capacity_mode,
            'group_by_host' => $group_by_host,
            'group_by_group' => $group_by_group,
            'group_by_tags' => $group_by_tags,
            'event_count_tag' => $event_count_tag,
            'script' => $script,
            'scenario_type' => 'pro',
            'wizard_meta' => '',
            'conditions' => $conditions,
            'operations' => $operations
        ];
        if (array_key_exists('description', $payload)) {
            $result['description'] = trim((string) $payload['description']);
        }

        return $result;
    }
}
