<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Actions;

use CController;
use CControllerResponseData;

require_once __DIR__ . '/../includes/Constants.php';
require_once __DIR__ . '/../includes/DurationParser.php';
require_once __DIR__ . '/../includes/WizardMapper.php';
require_once __DIR__ . '/../includes/CepValidator.php';
require_once __DIR__ . '/../includes/CepAuditParser.php';
require_once __DIR__ . '/../includes/CepIpcService.php';
require_once __DIR__ . '/../includes/CepRepository.php';

/**
 * Base controller for QUAD - Event Processing (CEP) module actions.
 */
abstract class BaseAction extends CController {

    /**
     * Base initialization keeps Zabbix CSRF token validation enabled by default.
     * Read-only GET views may explicitly opt out via disableCsrfValidation().
     */
    protected function init(): void {
    }

    /**
     * Verify that the user has at least standard Zabbix user access.
     */
    protected function checkPermissions(): bool {
        return $this->getUserType() >= USER_TYPE_ZABBIX_USER;
    }

    /**
     * Send a JSON response compatible with Zabbix layout.json.
     *
     * @param array $payload Associative payload to encode as JSON.
     */
    protected function respondJson(array $payload): void {
        $this->setResponse(
            new CControllerResponseData([
                'main_block' => json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)
            ])
        );
    }
}
