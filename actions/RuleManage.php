<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Actions;

use Modules\CepCorrelation\Includes\CepRepository;

/**
 * Controller for pipeline management operations:
 * - Drag-and-drop sortorder recalculation (reorder)
 * - Enable / Disable toggle (toggle)
 * - Rule deletion (delete)
 * - Reset Time Windows via IPC ZBX_CEP_RESET_RULE (reset_windows)
 * - Retrieve full rule JSON for editing (get_rule)
 */
class RuleManage extends BaseAction {

    protected function init(): void {
        $method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));
        $subaction = trim((string) ($_GET['subaction'] ?? ''));
        if ($method === 'GET' && $subaction === 'get_rule') {
            $this->disableCsrfValidation();
        }
    }

    protected function checkPermissions(): bool {
        if ($this->getUserType() < USER_TYPE_ZABBIX_USER) {
            return false;
        }
        $subaction = trim((string) $this->getInput('subaction', ''));
        if ($subaction === 'get_rule') {
            return true;
        }
        return $this->getUserType() >= USER_TYPE_SUPER_ADMIN;
    }

    protected function checkInput(): bool {
        $fields = [
            'subaction' => 'required|string',
            'cep_ruleid' => 'int32',
            'cep_ruleids' => 'string',
            'status' => 'int32',
            'ordered_ids' => 'string'
        ];

        return $this->validateInput($fields);
    }

    /**
     * Parse JSON or comma-separated cep_ruleids input into unique positive integers.
     *
     * @return array<int>
     */
    private function parseRuleIdsInput(): array {
        $raw = trim((string) $this->getInput('cep_ruleids', ''));
        if ($raw === '') {
            return [];
        }
        $decoded = json_decode($raw, true);
        $items = is_array($decoded) ? $decoded : explode(',', $raw);
        $ids = [];
        foreach ($items as $item) {
            $id = (int) $item;
            if ($id > 0 && !in_array($id, $ids, true)) {
                $ids[] = $id;
            }
        }
        return $ids;
    }

    protected function doAction(): void {
        $subaction = trim((string) $this->getInput('subaction', ''));
        $cep_ruleid = (int) $this->getInput('cep_ruleid', 0);

        if ($subaction !== 'get_rule' && strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
            $this->respondJson(['ok' => false, 'error' => _('POST method required for mutating rule operations.')]);
            return;
        }

        try {
            switch ($subaction) {
                case 'reorder':
                    $raw_order = (string) $this->getInput('ordered_ids', '');
                    $ids = json_decode($raw_order, true);
                    if (!is_array($ids)) {
                        $ids = explode(',', $raw_order);
                    }
                    CepRepository::reorderRules($ids);
                    $this->respondJson([
                        'ok' => true,
                        'message' => _('Execution pipeline order updated.')
                    ]);
                    return;

                case 'toggle':
                case 'toggle_status':
                    $status = (int) $this->getInput('status', 0);
                    if ($cep_ruleid <= 0) {
                        $this->respondJson(['ok' => false, 'error' => _('Invalid rule ID.')]);
                        return;
                    }
                    CepRepository::toggleRuleStatus($cep_ruleid, $status);
                    $this->respondJson([
                        'ok' => true,
                        'cep_ruleid' => $cep_ruleid,
                        'status' => $status,
                        'message' => ($status === 0) ? _('Rule enabled.') : _('Rule disabled.')
                    ]);
                    return;

                case 'clone':
                    if ($cep_ruleid <= 0) {
                        $this->respondJson(['ok' => false, 'error' => _('Invalid rule ID.')]);
                        return;
                    }
                    $cloned_id = CepRepository::cloneRule($cep_ruleid);
                    $this->respondJson([
                        'ok' => true,
                        'cep_ruleid' => $cloned_id,
                        'message' => _('Event processing rule cloned (disabled by default).')
                    ]);
                    return;

                case 'delete':
                    if ($cep_ruleid <= 0) {
                        $this->respondJson(['ok' => false, 'error' => _('Invalid rule ID.')]);
                        return;
                    }
                    CepRepository::deleteRule($cep_ruleid);
                    $this->respondJson([
                        'ok' => true,
                        'cep_ruleid' => $cep_ruleid,
                        'message' => _('Event processing rule deleted.')
                    ]);
                    return;

                case 'reset_windows':
                    if ($cep_ruleid <= 0) {
                        $this->respondJson(['ok' => false, 'error' => _('Invalid rule ID.')]);
                        return;
                    }
                    CepRepository::resetRuleWindows($cep_ruleid, true);
                    $this->respondJson([
                        'ok' => true,
                        'cep_ruleid' => $cep_ruleid,
                        'ipc_sent' => true,
                        'message' => _('Active time windows cleared for this rule.')
                    ]);
                    return;

                case 'bulk_enable':
                    $ids = $this->parseRuleIdsInput();
                    if (empty($ids)) {
                        $this->respondJson(['ok' => false, 'error' => _('No rules selected.')]);
                        return;
                    }
                    $cnt = CepRepository::bulkToggleRuleStatus($ids, 0);
                    $this->respondJson([
                        'ok' => true,
                        'processed' => $cnt,
                        'message' => sprintf(_('Enabled %d rule(s).'), $cnt)
                    ]);
                    return;

                case 'bulk_disable':
                    $ids = $this->parseRuleIdsInput();
                    if (empty($ids)) {
                        $this->respondJson(['ok' => false, 'error' => _('No rules selected.')]);
                        return;
                    }
                    $cnt = CepRepository::bulkToggleRuleStatus($ids, 1);
                    $this->respondJson([
                        'ok' => true,
                        'processed' => $cnt,
                        'message' => sprintf(_('Disabled %d rule(s).'), $cnt)
                    ]);
                    return;

                case 'bulk_reset_windows':
                    $ids = $this->parseRuleIdsInput();
                    if (empty($ids)) {
                        $this->respondJson(['ok' => false, 'error' => _('No rules selected.')]);
                        return;
                    }
                    $cnt = CepRepository::bulkResetRuleWindows($ids);
                    $this->respondJson([
                        'ok' => true,
                        'processed' => $cnt,
                        'message' => sprintf(_('Reset active time windows for %d rule(s).'), count($ids))
                    ]);
                    return;

                case 'bulk_clone':
                    $ids = $this->parseRuleIdsInput();
                    if (empty($ids)) {
                        $this->respondJson(['ok' => false, 'error' => _('No rules selected.')]);
                        return;
                    }
                    $cloned = [];
                    foreach ($ids as $id) {
                        $cloned[] = CepRepository::cloneRule($id);
                    }
                    $this->respondJson([
                        'ok' => true,
                        'processed' => count($cloned),
                        'cloned_ids' => $cloned,
                        'message' => sprintf(_('Cloned %d rule(s) (disabled by default).'), count($cloned))
                    ]);
                    return;

                case 'bulk_delete':
                    $ids = $this->parseRuleIdsInput();
                    if (empty($ids)) {
                        $this->respondJson(['ok' => false, 'error' => _('No rules selected.')]);
                        return;
                    }
                    $cnt = CepRepository::bulkDeleteRules($ids);
                    $this->respondJson([
                        'ok' => true,
                        'processed' => $cnt,
                        'message' => sprintf(_('Deleted %d rule(s).'), $cnt)
                    ]);
                    return;

                case 'get_rule':
                    if ($cep_ruleid <= 0) {
                        $this->respondJson(['ok' => false, 'error' => _('Invalid rule ID.')]);
                        return;
                    }
                    $rule = CepRepository::getRuleById($cep_ruleid);
                    if (!$rule) {
                        $this->respondJson(['ok' => false, 'error' => _('Rule not found.')]);
                        return;
                    }
                    $this->respondJson([
                        'ok' => true,
                        'rule' => $rule
                    ]);
                    return;

                default:
                    $this->respondJson([
                        'ok' => false,
                        'error' => _('Unsupported management subaction.')
                    ]);
            }
        }
        catch (\Throwable $e) {
            $this->respondJson([
                'ok' => false,
                'error' => $e->getMessage()
            ]);
        }
    }
}
