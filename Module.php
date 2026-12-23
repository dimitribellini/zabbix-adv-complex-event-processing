<?php declare(strict_types = 1);

namespace Modules\CepCorrelation;

use APP;
use CMenuItem;
use Zabbix\Core\CModule;

/**
 * Main module registration class for QUAD - Event Processing (CEP).
 * Registers the Event processing pipeline dashboard under Data collection.
 */
class Module extends CModule {

    /**
     * Initialize the module and attach menu item under Data collection -> Event processing.
     */
    public function init(): void {
        APP::Component()->get('menu.main')
            ->findOrAdd(_('Data collection'))
            ->getSubmenu()
            ->findOrAdd(_('Event processing'))
            ->setAction('cep.dashboard.view');
    }
}
