<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Actions;

use CControllerResponseFatal;
use Modules\CepCorrelation\Includes\CepRepository;
use Modules\CepCorrelation\Includes\Constants;

/**
 * Controller for Rule Inspector (Active Windows, Unified History, Rule Flow).
 * Queries cep_window, cep_window_event, event_suppress, event_recovery, and acknowledges
 * with native Event API host-group RBAC.
 */
class InspectorView extends BaseAction {

    protected function init(): void {
        $this->disableCsrfValidation();
    }

    protected function checkInput(): bool {
        $fields = [
            'cep_ruleid' => 'required|int32',
            'tab' => 'string',
            'range' => 'string',
            'history_filter' => 'string'
        ];

        $ret = $this->validateInput($fields);
        if (!$ret) {
            $this->setResponse(new CControllerResponseFatal());
        }

        return $ret;
    }

    protected function doAction(): void {
        $cep_ruleid = (int) $this->getInput('cep_ruleid', 0);
        $raw_tab = trim((string) $this->getInput('tab', 'windows'));
        $raw_range = trim((string) $this->getInput('range', '24h'));
        $raw_filter = trim((string) $this->getInput('history_filter', 'all'));

        $range_map = [
            '24h' => 86400,
            '7d' => 604800,
            '30d' => 2592000
        ];
        $range = isset($range_map[$raw_range]) ? $raw_range : '24h';
        $range_sec = $range_map[$range];

        $history_filter = in_array($raw_filter, ['all', 'suppressed', 'closed', 'modified'], true)
            ? $raw_filter
            : 'all';

        // Map legacy badge/tab targets cleanly to the 3-tab inspector
        $legacy_map = [
            'suppressed' => 'suppressed',
            'closed' => 'closed',
            'audit' => 'modified'
        ];
        if (isset($legacy_map[$raw_tab])) {
            $active_tab = 'history';
            if ($raw_filter === '' || $raw_filter === 'all') {
                $history_filter = $legacy_map[$raw_tab];
            }
        }
        elseif (in_array($raw_tab, ['windows', 'history', 'flow'], true)) {
            $active_tab = $raw_tab;
        }
        else {
            $active_tab = 'windows';
        }

        $inspector_data = CepRepository::getInspectorData($cep_ruleid, $range_sec);
        $is_stateless = ((int) ($inspector_data['rule']['window_mode'] ?? 0) === Constants::WINDOW_NONE);
        if ($is_stateless && $active_tab === 'windows') {
            $active_tab = 'history';
        }
        $inspector_data['active_tab'] = $active_tab;
        $inspector_data['range'] = $range;
        $inspector_data['history_filter'] = $history_filter;

        ob_start();
        include __DIR__ . '/../views/partials/inspector_modal.php';
        $html = ob_get_clean();

        $rule_name = $inspector_data['rule']['name'] ?? ('Rule #' . $cep_ruleid);
        $history_counts = $inspector_data['history_counts'] ?? [
            'all' => 0,
            'suppressed' => 0,
            'closed' => 0,
            'modified' => 0,
            'all_display' => '0',
            'suppressed_display' => '0',
            'closed_display' => '0',
            'modified_display' => '0'
        ];

        $this->respondJson([
            'ok' => true,
            'cep_ruleid' => $cep_ruleid,
            'rule_name' => $rule_name,
            'rule' => $inspector_data['rule'],
            'active_tab' => $active_tab,
            'range' => $range,
            'history_filter' => $history_filter,
            'windows' => $inspector_data['windows'],
            'window_context' => $inspector_data['window_context'],
            'history_counts' => $history_counts,
            'counts' => [
                'windows' => count($inspector_data['windows']),
                'history' => (int) ($history_counts['all'] ?? 0),
                'history_display' => (string) ($history_counts['all_display'] ?? '0')
            ],
            'html' => $html
        ]);
    }
}
