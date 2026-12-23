<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Actions;

use CControllerResponseData;
use CControllerResponseFatal;
use Modules\CepCorrelation\Includes\CepRepository;
use Modules\CepCorrelation\Includes\Constants;

/**
 * Main controller for View 1: Main Pipeline & Stats Dashboard (cep.dashboard.view).
 */
class DashboardView extends BaseAction {

    protected function init(): void {
        $this->disableCsrfValidation();
    }

    protected function checkInput(): bool {
        $fields = [
            'search' => 'string',
            'scenario' => 'string',
            'window_mode' => 'string',
            'status' => 'string',
            'kiosk' => 'in 0,1',
            'ajax' => 'in 0,1'
        ];

        $ret = $this->validateInput($fields);
        if (!$ret) {
            $this->setResponse(new CControllerResponseFatal());
        }

        return $ret;
    }

    protected function doAction(): void {
        $filters = [
            'search' => trim((string) $this->getInput('search', '')),
            'scenario' => trim((string) $this->getInput('scenario', 'all')),
            'window_mode' => trim((string) $this->getInput('window_mode', 'all')),
            'status' => trim((string) $this->getInput('status', 'all'))
        ];

        $stats = CepRepository::getGlobalStats();
        $all_rules = CepRepository::getRules([]);
        $rules = CepRepository::filterRules($all_rules, $filters);
        $active_windows = CepRepository::getAllActiveWindowsSummary($all_rules);
        $health_banner = $this->evaluateGlobalHealth($stats, $all_rules);

        $scenarios = Constants::getWizardScenarios();
        $can_manage = ($this->getUserType() >= USER_TYPE_SUPER_ADMIN);
        $is_ajax = ((int) $this->getInput('ajax', 0) === 1);

        if ($is_ajax) {
            ob_start();
            $pipeline_data = [
                'stats' => $stats,
                'rules' => $rules,
                'all_rules' => $all_rules,
                'filters' => $filters,
                'health_banner' => $health_banner,
                'scenarios' => $scenarios,
                'can_manage' => $can_manage
            ];
            include __DIR__ . '/../views/partials/pipeline_table.php';
            $table_html = ob_get_clean();

            header('Content-Type: application/json; charset=UTF-8');
            echo json_encode([
                'ok' => true,
                'stats' => $stats,
                'health_banner' => $health_banner,
                'table_html' => $table_html,
                'all_rules' => $all_rules,
                'active_windows' => $active_windows
            ], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE);
            exit;
        }

        $hosts = CepRepository::getHostMap();
        $hostgroups = CepRepository::getHostGroupMap();
        $tag_catalog = CepRepository::getAvailableTags();

        $csrf_tokens = [
            'cep.rule.save' => '',
            'cep.rule.manage' => ''
        ];
        if ($can_manage && class_exists('\CCsrfTokenHelper')) {
            $csrf_tokens['cep.rule.save'] = \CCsrfTokenHelper::get('cep.rule.save');
            $csrf_tokens['cep.rule.manage'] = \CCsrfTokenHelper::get('cep.rule.manage');
        }

        $data = [
            'stats' => $stats,
            'rules' => $rules,
            'all_rules' => $all_rules,
            'active_windows' => $active_windows,
            'filters' => $filters,
            'health_banner' => $health_banner,
            'hosts' => $hosts,
            'hostgroups' => $hostgroups,
            'tag_catalog' => $tag_catalog,
            'scenarios' => $scenarios,
            'can_manage' => $can_manage,
            'csrf_tokens' => $csrf_tokens,
            'kiosk' => (int) $this->getInput('kiosk', 0) === 1
        ];

        $response = new CControllerResponseData($data);
        $response->setTitle(_('Event Processing (CEP)'));
        $this->setResponse($response);
    }

    /**
     * Compute Status Reason Banner state and diagnostic summary text based on CEP Engine metrics.
     */
    private function evaluateGlobalHealth(array $stats, array $all_rules): array {
        if (!empty($stats['cep_schema_missing'])) {
            return [
                'state' => 'critical',
                'badge_class' => 'status-critical',
                'badge_label' => _('Zabbix 8.0 Required'),
                'reason_text' => _('Native Zabbix 8.0 Event Processing (CEP) database tables (cep_rule, cep_window) were not found. This module operates exclusively on Zabbix 8.0.')
            ];
        }

        $errors = (int) ($stats['rules_with_errors'] ?? 0);
        $windows = (int) ($stats['active_windows'] ?? 0);
        $suppressed = (int) ($stats['suppressed_problems'] ?? 0);
        $enabled_count = 0;

        foreach ($all_rules as $r) {
            if ((int) ($r['status'] ?? 0) === Constants::RULE_STATUS_ENABLED) {
                $enabled_count++;
            }
        }

        if ($errors > 0) {
            return [
                'state' => 'critical',
                'badge_class' => 'status-critical',
                'badge_label' => _('Error'),
                'reason_text' => sprintf(
                    _('%d event processing rule(s) reported runtime evaluation or JavaScript errors. Review the pipeline table below.'),
                    $errors
                )
            ];
        }

        if ($enabled_count === 0) {
            return [
                'state' => 'warning',
                'badge_class' => 'status-warning',
                'badge_label' => _('Standby'),
                'reason_text' => _('No enabled event processing rules in pipeline. Incoming problems are bypassing correlation windows.')
            ];
        }

        return [
            'state' => 'healthy',
            'badge_class' => 'status-healthy',
            'badge_label' => _('Healthy'),
            'reason_text' => sprintf(
                _('CEP correlation pipeline is active with %d enabled rule(s), %d active time window(s), and %d suppressed symptom/duplicate problem(s).'),
                $enabled_count,
                $windows,
                $suppressed
            )
        ];
    }
}
