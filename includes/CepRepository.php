<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

use API;
use DB;

/**
 * Repository managing native Zabbix 8.0 Event Processing (CEP) API persistence,
 * rule CRUD, pipeline ordering, tag catalog discovery, and drill-down inspector queries.
 *
 * All rule Create, Update, Clone, Status Toggle, Sort-Order Drag, Delete, Rule Loading,
 * and Time Window Reset operations execute strictly through native API::CepRule().
 * Read-only telemetry queries inspect runtime tables (cep_window, cep_window_event,
 * event_suppress, event_recovery, event_symptom, acknowledges).
 */
class CepRepository {

    // Native Zabbix 8.0 CCepRuleHelper window types (cep_rule_window.type)
    private const ZBX8_WINDOW_NONE = 0;
    private const ZBX8_WINDOW_SIMPLE_MULTIPLE = 1;
    private const ZBX8_WINDOW_CAUSE_SYMPTOM = 2;
    private const ZBX8_WINDOW_SIMPLE_ONCE = 3;
    private const ZBX8_WINDOW_PATTERN_MATCH = 4;

    // Native Zabbix 8.0 condition types (defines.inc.php)
    private const ZBX8_COND_EVENT_NAME = 3;
    private const ZBX8_COND_SEVERITY = 4;
    private const ZBX8_COND_TIME_PERIOD = 6;
    private const ZBX8_COND_EVENT_TAG = 25;
    private const ZBX8_COND_EVENT_TAG_VALUE = 26;
    private const ZBX8_COND_EVENT_OPEN = 30;
    private const ZBX8_COND_EVENT_FIRST = 31;
    private const ZBX8_COND_EVENT_LAST = 32;
    private const ZBX8_COND_EVENT_SYMPTOM = 33;
    private const ZBX8_COND_EVENT_COPIED = 34;
    private const ZBX8_COND_EVENT_SUPPRESSED = 35;
    private const ZBX8_COND_HOST_VISIBLE_NAME = 36;
    private const ZBX8_COND_HOST_GROUP_NAME = 37;

    // Native Zabbix 8.0 boolean condition operators (defines.inc.php)
    private const ZBX8_OP_YES = 10;
    private const ZBX8_OP_NO = 11;

    // Native Zabbix 8.0 operation execute_when (CCepRuleHelper::WHEN_*)
    private const ZBX8_WHEN_EVENT_OCCURRED = 0;
    private const ZBX8_WHEN_EVENT_ADDED = 1;
    private const ZBX8_WHEN_EVENT_EVICTED = 2;
    private const ZBX8_WHEN_WINDOW_CLOSED = 3;
    private const ZBX8_WHEN_PATTERN_MATCHED = 4;
    private const ZBX8_WHEN_EVENT_CLOSED = 5;

    // Native Zabbix 8.0 operation scope (CCepRuleHelper::SCOPE_*)
    private const ZBX8_SCOPE_CURRENT_EVENT = 0;
    private const ZBX8_SCOPE_OTHER_EVENTS = 1;
    private const ZBX8_SCOPE_ALL_EVENTS = 2;

    // Native Zabbix 8.0 operation types (CCepRuleHelper::OP_*)
    private const ZBX8_OP_SET_NAME = 1;
    private const ZBX8_OP_CLOSE_EVENT = 2;
    private const ZBX8_OP_DISCARD = 3;
    private const ZBX8_OP_SET_SEVERITY = 4;
    private const ZBX8_OP_INCREASE_SEVERITY = 5;
    private const ZBX8_OP_DECREASE_SEVERITY = 6;
    private const ZBX8_OP_SUPPRESS = 7;
    private const ZBX8_OP_UNSUPPRESS = 8;
    private const ZBX8_OP_CLONE_FIRST = 9;
    private const ZBX8_OP_CLONE_LAST = 10;
    private const ZBX8_OP_ADD_TAG = 11;
    private const ZBX8_OP_SET_TAG = 12;
    private const ZBX8_OP_SET_TAG_VALUE = 13;
    private const ZBX8_OP_INCREASE_TAG_VALUE = 14;
    private const ZBX8_OP_DECREASE_TAG_VALUE = 15;
    private const ZBX8_OP_RENAME_TAG = 16;
    private const ZBX8_OP_REMOVE_TAG = 17;
    private const ZBX8_OP_CLOSE_WINDOW = 18;
    private const ZBX8_OP_SET_CAUSE = 19;

    private const META_MARKER = '<!--quad_cep_meta:';
    private const META_SUFFIX = '-->';

    private static array $tableCache = [];
    private static array $columnCache = [];

    /**
     * Unwrap a CFrontendApiWrapper response, throwing a RuntimeException with the exact
     * Zabbix API validation error message when $result === false.
     */
    private static function unwrapApiResult(mixed $result, string $fallbackMessage): array {
        if ($result !== false && is_array($result)) {
            return $result;
        }

        $details = [];
        if (function_exists('get_and_clear_messages')) {
            foreach (get_and_clear_messages() as $msg) {
                if (!empty($msg['message'])) {
                    $details[] = (string) $msg['message'];
                }
            }
        }

        $error_text = !empty($details) ? implode(' ', $details) : $fallbackMessage;
        throw new \RuntimeException($error_text);
    }

    /**
     * Decode clean user description and embedded Wizard/Pro metadata from cep_rule.description.
     *
     * @return array{clean_description: string, mode: string, scenario_id: int, wizard_meta: string}
     */
    public static function decodeRuleDescription(string $raw_description): array {
        $pos = strpos($raw_description, self::META_MARKER);
        if ($pos === false) {
            return [
                'clean_description' => $raw_description,
                'mode' => 'pro',
                'scenario_id' => 0,
                'wizard_meta' => ''
            ];
        }

        $clean = rtrim(substr($raw_description, 0, $pos));
        $meta_start = $pos + strlen(self::META_MARKER);
        $end_pos = strrpos($raw_description, self::META_SUFFIX, $meta_start);
        $json_str = ($end_pos !== false)
            ? substr($raw_description, $meta_start, $end_pos - $meta_start)
            : substr($raw_description, $meta_start);

        $decoded = json_decode(trim($json_str), true);
        if (is_array($decoded) && ($decoded['mode'] ?? '') === 'wizard' && (int) ($decoded['scenario_id'] ?? 0) >= 1) {
            $scen_id = max(1, min(9, (int) $decoded['scenario_id']));
            $wizard_payload = [
                'mode' => 'wizard',
                'schema_v' => 3,
                'scenario_id' => $scen_id,
                'inputs' => is_array($decoded['inputs'] ?? null) ? $decoded['inputs'] : []
            ];
            return [
                'clean_description' => $clean,
                'mode' => 'wizard',
                'scenario_id' => $scen_id,
                'wizard_meta' => (string) json_encode($wizard_payload, JSON_UNESCAPED_SLASHES)
            ];
        }

        return [
            'clean_description' => $clean,
            'mode' => 'pro',
            'scenario_id' => 0,
            'wizard_meta' => ''
        ];
    }

    /**
     * Encode clean user description together with Wizard/Pro metadata and monotonic sync timestamp.
     * Updating the timestamp guarantees DB::update('cep_rule') runs on every API::CepRule()->update(),
     * firing Zabbix's cep_rule changelog trigger so Zabbix Server reloads rule definitions in shared memory.
     */
    public static function encodeRuleDescription(string $clean_description, string $scenario_type, string $wizard_meta_json): string {
        $parsed_existing = self::decodeRuleDescription($clean_description);
        $clean = trim($parsed_existing['clean_description']);
        $ts = (int) round(microtime(true) * 1000);

        $meta = ['mode' => 'pro', 'schema_v' => 3, 'ts' => $ts];
        if (preg_match('/^scenario_([1-9])$/', $scenario_type, $m)) {
            $scen_id = (int) $m[1];
            $decoded_wiz = ($wizard_meta_json !== '') ? json_decode($wizard_meta_json, true) : null;
            $inputs = (is_array($decoded_wiz) && is_array($decoded_wiz['inputs'] ?? null))
                ? $decoded_wiz['inputs']
                : [];
            $meta = [
                'mode' => 'wizard',
                'schema_v' => 3,
                'scenario_id' => $scen_id,
                'ts' => $ts,
                'inputs' => $inputs
            ];
        }

        $footer = self::META_MARKER . json_encode($meta, JSON_UNESCAPED_SLASHES | JSON_HEX_TAG) . self::META_SUFFIX;
        return ($clean !== '') ? ($clean . "\n" . $footer) : $footer;
    }

    /**
     * Check whether the native Zabbix 8.0 Event Processing (CEP) database tables exist.
     */
    public static function isCepSchemaAvailable(): bool {
        return self::tableExists('cep_rule')
            && self::tableExists('cep_rule_window')
            && self::tableExists('cep_condition')
            && self::tableExists('cep_operation')
            && self::tableExists('cep_window');
    }

    /**
     * Check if a table exists in the active Zabbix database (MySQL / PostgreSQL compatible).
     */
    public static function tableExists(string $table): bool {
        global $DB;
        $safe = preg_replace('/[^a-zA-Z0-9_]/', '', $table);
        if (isset(self::$tableCache[$safe])) {
            return self::$tableCache[$safe];
        }
        $db_name = !empty($DB['DATABASE']) ? self::escape((string) $DB['DATABASE']) : '';
        $schema_cond = ($db_name !== '' && ($DB['TYPE'] ?? '') === ZBX_DB_MYSQL)
            ? " AND table_schema = '" . $db_name . "'"
            : '';
        $sql = "SELECT 1 FROM information_schema.tables WHERE table_name = '" . $safe . "'" . $schema_cond . " LIMIT 1";
        $res = @DBselect($sql);
        $exists = ($res && DBfetch($res)) ? true : false;
        self::$tableCache[$safe] = $exists;
        return $exists;
    }

    /**
     * Check if a specific column exists on a given table.
     */
    public static function columnExists(string $table, string $column): bool {
        global $DB;
        $key = $table . '.' . $column;
        if (isset(self::$columnCache[$key])) {
            return self::$columnCache[$key];
        }

        $safe_t = preg_replace('/[^a-zA-Z0-9_]/', '', $table);
        $safe_c = preg_replace('/[^a-zA-Z0-9_]/', '', $column);
        $db_name = !empty($DB['DATABASE']) ? self::escape((string) $DB['DATABASE']) : '';
        $schema_cond = ($db_name !== '' && ($DB['TYPE'] ?? '') === ZBX_DB_MYSQL)
            ? " AND table_schema = '" . $db_name . "'"
            : '';
        $sql = "SELECT 1 FROM information_schema.columns WHERE table_name = '" . $safe_t . "' AND column_name = '" . $safe_c . "'" . $schema_cond . " LIMIT 1";
        $res = @DBselect($sql);
        $exists = ($res && DBfetch($res)) ? true : false;
        self::$columnCache[$key] = $exists;
        return $exists;
    }

    /**
     * Fetch the 6 Global CEP Engine Health counters for View 1 Top Summary Bar.
     *
     * @return array{
     *     open_problems_cache: int,
     *     active_windows: int,
     *     problems_in_windows: int,
     *     suppressed_problems: int,
     *     discarded_events: int,
     *     rules_with_errors: int,
     *     ipc_connected: bool,
     *     cep_schema_missing?: bool
     * }
     */
    public static function getGlobalStats(): array {
        if (!self::isCepSchemaAvailable()) {
            return [
                'open_problems_cache' => 0,
                'active_windows' => 0,
                'problems_in_windows' => 0,
                'suppressed_problems' => 0,
                'discarded_events' => 0,
                'rules_with_errors' => 0,
                'ipc_connected' => false,
                'cep_schema_missing' => true
            ];
        }

        $open_problems = 0;
        $res = @DBselect('SELECT COUNT(*) AS cnt FROM problem WHERE source = 0 AND object = 0 AND r_eventid IS NULL');
        if ($res && ($row = DBfetch($res))) {
            $open_problems = (int) $row['cnt'];
        }

        $ipc_stats = CepIpcService::getStats($open_problems, 0);

        $active_windows = 0;
        $res = @DBselect('SELECT COUNT(*) AS cnt FROM cep_window');
        if ($res && ($row = DBfetch($res))) {
            $active_windows = (int) $row['cnt'];
        }

        $problems_in_windows = 0;
        $res = @DBselect('SELECT COUNT(*) AS cnt FROM cep_window_event');
        if ($res && ($row = DBfetch($res))) {
            $problems_in_windows = (int) $row['cnt'];
        }

        // Suppressed Problems (Section 1.1): exclude resolved problems and expired suppressions
        $suppressed_problems = 0;
        if (self::columnExists('event_suppress', 'cep_ruleid')) {
            $now = time();
            $res = @DBselect(
                'SELECT COUNT(DISTINCT es.eventid) AS cnt ' .
                'FROM event_suppress es ' .
                'JOIN problem p ON es.eventid = p.eventid ' .
                'WHERE es.cep_ruleid IS NOT NULL AND p.r_eventid IS NULL ' .
                'AND (es.suppress_until = 0 OR es.suppress_until > ' . (int) $now . ')'
            );
            if ($res && ($row = DBfetch($res))) {
                $suppressed_problems = (int) $row['cnt'];
            }
        }

        $rules_with_errors = 0;
        $res = @DBselect("SELECT COUNT(*) AS cnt FROM cep_rule_rtdata WHERE error <> ''");
        if ($res && ($row = DBfetch($res))) {
            $rules_with_errors = (int) $row['cnt'];
        }

        return [
            'open_problems_cache' => $ipc_stats['events_num'],
            'active_windows' => $active_windows,
            'problems_in_windows' => $problems_in_windows,
            'suppressed_problems' => $suppressed_problems,
            'discarded_events' => $ipc_stats['events_discarded'],
            'rules_with_errors' => $rules_with_errors,
            'ipc_connected' => $ipc_stats['ipc_connected']
        ];
    }

    /**
     * Fetch all CEP rules strictly via native API::CepRule()->get() sorted by sortorder ASC,
     * enriched with live runtime counters from cep_window, cep_window_event, event_suppress,
     * event_recovery, and acknowledges.
     *
     * @param array   $filters    Optional dashboard filters (search, scenario, window_mode, status).
     * @param int[]   $only_ids   Optional subset of cep_ruleids to fetch.
     * @return array<int, array>
     */
    public static function getRules(array $filters = [], array $only_ids = [], bool $include_counts = true, int $lookback_sec = 86400): array {
        if (!self::isCepSchemaAvailable()) {
            return [];
        }

        $api_options = [
            'output' => ['cep_ruleid', 'name', 'window_type', 'stop', 'sortorder', 'description', 'status', 'error'],
            'selectFilter' => ['evaltype', 'eval_formula', 'formula', 'conditions'],
            'selectWindow' => [
                'duration',
                'capacity',
                'group_by_host_group',
                'group_by_host',
                'group_by_tags',
                'tags',
                'event_count_tag',
                'script'
            ],
            'selectOperations' => [
                'sortorder',
                'execute_when',
                'filter',
                'type',
                'event_name',
                'severity',
                'suppress_duration',
                'tag',
                'new_tag',
                'tag_value',
                'scope',
                'scope_filter'
            ],
            'sortfield' => ['sortorder', 'cep_ruleid'],
            'sortorder' => 'ASC'
        ];
        if (!empty($only_ids)) {
            $api_options['cep_ruleids'] = array_map('strval', $only_ids);
        }

        $api_rules = API::CepRule()->get($api_options);
        if ($api_rules === false || !is_array($api_rules)) {
            if (function_exists('get_and_clear_messages')) {
                get_and_clear_messages();
            }
            return [];
        }

        if (empty($api_rules)) {
            return [];
        }

        // Stage display ordering aligned with CCepRuleHelper::EXECUTE_WHEN_ORDER: [0, 1, 2, 5, 3, 4]
        $ui_stage_rank = [
            Constants::EXEC_EVENT_OCCURRED => 0,
            Constants::EXEC_EVENT_ADDED => 1,
            Constants::EXEC_EVENT_EVICTED => 2,
            Constants::EXEC_EVENT_CLOSED => 3,
            Constants::EXEC_WINDOW_CLOSED => 4,
            Constants::EXEC_PATTERN_MATCHED => 5
        ];

        $rules = [];
        foreach ($api_rules as $api_rule) {
            $id = (int) $api_rule['cep_ruleid'];
            $db_wtype = (int) ($api_rule['window_type'] ?? self::ZBX8_WINDOW_NONE);
            $ui_window_mode = self::mapDbWindowTypeToUi($db_wtype);

            $win = is_array($api_rule['window'] ?? null) ? $api_rule['window'] : [];
            $g_tags = [];
            if ((int) ($win['group_by_tags'] ?? 0) === 1 && is_array($win['tags'] ?? null)) {
                foreach ($win['tags'] as $t) {
                    $t = trim((string) $t);
                    if ($t !== '') {
                        $g_tags[] = $t;
                    }
                }
            }

            $decoded_desc = self::decodeRuleDescription((string) ($api_rule['description'] ?? ''));
            $scenario_type = ($decoded_desc['mode'] === 'wizard' && $decoded_desc['scenario_id'] >= 1)
                ? ('scenario_' . $decoded_desc['scenario_id'])
                : 'pro';

            $rule_filter = is_array($api_rule['filter'] ?? null) ? $api_rule['filter'] : [];
            $ui_conditions = [];
            if (is_array($rule_filter['conditions'] ?? null)) {
                foreach (array_values($rule_filter['conditions']) as $c_idx => $c_row) {
                    if (is_array($c_row)) {
                        $ui_conditions[] = self::mapApiConditionToUi($c_row, $c_idx);
                    }
                }
            }

            $ui_ops_indexed = [];
            if (is_array($api_rule['operations'] ?? null)) {
                foreach (array_values($api_rule['operations']) as $op_idx => $api_op) {
                    if (!is_array($api_op)) {
                        continue;
                    }
                    $mapped_op = self::mapApiOperationToUi($api_op);
                    $ui_ops_indexed[] = [
                        'orig_idx' => $op_idx,
                        'rank' => $ui_stage_rank[$mapped_op['execute_when']] ?? 99,
                        'op' => $mapped_op
                    ];
                }
            }

            usort($ui_ops_indexed, static function (array $a, array $b): int {
                return ($a['rank'] <=> $b['rank']) ?: ($a['orig_idx'] <=> $b['orig_idx']);
            });

            $ui_ops = [];
            foreach ($ui_ops_indexed as $s_idx => $entry) {
                $op_item = $entry['op'];
                $op_item['sortorder'] = $s_idx;
                $ui_ops[] = $op_item;
            }

            $rules[$id] = [
                'cep_ruleid' => $id,
                'name' => (string) ($api_rule['name'] ?? ''),
                'description' => $decoded_desc['clean_description'],
                'status' => (int) ($api_rule['status'] ?? Constants::RULE_STATUS_ENABLED),
                'sortorder' => (int) ($api_rule['sortorder'] ?? 0),
                'evaltype' => (int) ($rule_filter['evaltype'] ?? Constants::EVAL_TYPE_AND_OR),
                'formula' => (string) ($rule_filter['formula'] ?? ''),
                'stop' => (int) ($api_rule['stop'] ?? Constants::FLOW_STOP),
                'window_mode' => $ui_window_mode,
                'duration' => ($ui_window_mode !== Constants::WINDOW_NONE) ? (string) ($win['duration'] ?? '5m') : '0',
                'capacity' => ($ui_window_mode !== Constants::WINDOW_NONE)
                    ? (DurationParser::isMacro((string) ($win['capacity'] ?? ''))
                        ? trim((string) $win['capacity'])
                        : (int) ($win['capacity'] ?? 0))
                    : 0,
                'group_by_host' => ($ui_window_mode !== Constants::WINDOW_NONE) ? (int) ($win['group_by_host'] ?? 0) : 0,
                'group_by_group' => ($ui_window_mode !== Constants::WINDOW_NONE) ? (int) ($win['group_by_host_group'] ?? 0) : 0,
                'script' => ($ui_window_mode === Constants::WINDOW_PATTERN) ? (string) ($win['script'] ?? '') : '',
                'event_count_tag' => ($ui_window_mode === Constants::WINDOW_CAUSE_SYMPTOMS) ? (string) ($win['event_count_tag'] ?? '') : '',
                'scenario_type' => $scenario_type,
                'wizard_meta' => $decoded_desc['wizard_meta'],
                'error' => (string) ($api_rule['error'] ?? ''),
                'events_discarded' => 0,
                'conditions' => $ui_conditions,
                'group_by_tags' => $g_tags,
                'operations' => $ui_ops,
                'counts' => [
                    'windows' => 0,
                    'in_window' => 0,
                    'suppressed' => 0,
                    'closed' => 0,
                    'modified' => 0
                ]
            ];
        }

        if (!$include_counts) {
            return self::filterRules($rules, $filters);
        }

        // Enrich per-rule Affected Problems live telemetry counters (24h clock-bounded for history tables)
        $since = time() - max(60, $lookback_sec);

        $res = @DBselect('SELECT cep_ruleid, COUNT(*) AS cnt FROM cep_window GROUP BY cep_ruleid');
        while ($res && ($row = DBfetch($res))) {
            $rid = (int) $row['cep_ruleid'];
            if (isset($rules[$rid])) {
                $rules[$rid]['counts']['windows'] = (int) $row['cnt'];
            }
        }

        $res = @DBselect(
            'SELECT w.cep_ruleid, COUNT(we.eventid) AS cnt ' .
            'FROM cep_window w ' .
            'JOIN cep_window_event we ON w.cep_windowid = we.cep_windowid ' .
            'GROUP BY w.cep_ruleid'
        );
        while ($res && ($row = DBfetch($res))) {
            $rid = (int) $row['cep_ruleid'];
            if (isset($rules[$rid])) {
                $rules[$rid]['counts']['in_window'] = (int) $row['cnt'];
            }
        }

        if (self::columnExists('event_suppress', 'cep_ruleid')) {
            $now = time();
            $res = @DBselect(
                'SELECT es.cep_ruleid, COUNT(DISTINCT es.eventid) AS cnt ' .
                'FROM event_suppress es ' .
                'JOIN problem p ON es.eventid = p.eventid ' .
                'WHERE es.cep_ruleid IS NOT NULL AND p.r_eventid IS NULL ' .
                'AND (es.suppress_until = 0 OR es.suppress_until > ' . (int) $now . ') ' .
                'GROUP BY es.cep_ruleid'
            );
            while ($res && ($row = DBfetch($res))) {
                $rid = (int) $row['cep_ruleid'];
                if (isset($rules[$rid])) {
                    $rules[$rid]['counts']['suppressed'] = (int) $row['cnt'];
                }
            }
        }

        if (self::columnExists('event_recovery', 'cep_ruleid')) {
            $res = @DBselect(
                'SELECT er.cep_ruleid, COUNT(*) AS cnt ' .
                'FROM event_recovery er ' .
                'JOIN events r ON er.r_eventid = r.eventid ' .
                'WHERE er.cep_ruleid IS NOT NULL ' .
                'AND r.source = 0 AND r.object = 0 AND r.clock >= ' . (int) $since . ' ' .
                'GROUP BY er.cep_ruleid'
            );
            while ($res && ($row = DBfetch($res))) {
                $rid = (int) $row['cep_ruleid'];
                if (isset($rules[$rid])) {
                    $rules[$rid]['counts']['closed'] = (int) $row['cnt'];
                }
            }
        }

        if (self::columnExists('acknowledges', 'cep_ruleid')) {
            $res = @DBselect(
                'SELECT cep_ruleid, COUNT(*) AS cnt ' .
                'FROM acknowledges ' .
                'WHERE cep_ruleid IS NOT NULL ' .
                'AND clock >= ' . (int) $since . ' ' .
                'AND (action & ' . Constants::ZBX_PROBLEM_UPDATE_CEP . ') <> 0 ' .
                'GROUP BY cep_ruleid'
            );
            while ($res && ($row = DBfetch($res))) {
                $rid = (int) $row['cep_ruleid'];
                if (isset($rules[$rid])) {
                    $rules[$rid]['counts']['modified'] = (int) $row['cnt'];
                }
            }
        }

        return self::filterRules($rules, $filters);
    }

    /**
     * Filter an already-fetched rule list in memory while preserving execution sortorder.
     *
     * @param array<int|string, array> $rules   Normalized rule array keyed or indexed cleanly.
     * @param array                    $filters Optional dashboard filters (search, scenario, window_mode, status).
     * @return array<int, array>
     */
    public static function filterRules(array $rules, array $filters = []): array {
        $search = strtolower(trim((string) ($filters['search'] ?? '')));
        $f_scenario = trim((string) ($filters['scenario'] ?? 'all'));
        $f_window = trim((string) ($filters['window_mode'] ?? 'all'));
        $f_status = trim((string) ($filters['status'] ?? 'all'));

        if ($search === ''
                && ($f_scenario === '' || $f_scenario === 'all')
                && ($f_window === '' || $f_window === 'all')
                && ($f_status === '' || $f_status === 'all')) {
            return array_values($rules);
        }

        $filtered = [];
        foreach ($rules as $rule) {
            if ($search !== '') {
                $haystack = strtolower($rule['name'] . ' ' . $rule['description'] . ' ' . self::formatRuleConditionsSummary($rule));
                if (strpos($haystack, $search) === false) {
                    continue;
                }
            }
            if ($f_scenario !== '' && $f_scenario !== 'all' && $rule['scenario_type'] !== $f_scenario) {
                continue;
            }
            if ($f_window !== '' && $f_window !== 'all' && (string) $rule['window_mode'] !== $f_window) {
                continue;
            }
            if ($f_status === 'enabled' && $rule['status'] !== Constants::RULE_STATUS_ENABLED) {
                continue;
            }
            if ($f_status === 'disabled' && $rule['status'] !== Constants::RULE_STATUS_DISABLED) {
                continue;
            }
            if ($f_status === 'error' && $rule['error'] === '') {
                continue;
            }

            $filtered[] = $rule;
        }

        return $filtered;
    }

    /**
     * Get a single rule by ID via native API::CepRule()->get().
     */
    public static function getRuleById(int $cep_ruleid, bool $include_counts = true): ?array {
        if ($cep_ruleid <= 0) {
            return null;
        }
        $matched = self::getRules([], [$cep_ruleid], $include_counts);
        return $matched[0] ?? null;
    }

    /**
     * Fetch lightweight summary rows for all currently open CEP windows across all rules.
     *
     * @param array<int, array> $rules Rule list returned by getRules().
     * @return array<int, array>
     */
    public static function getAllActiveWindowsSummary(array $rules = []): array {
        if (!self::isCepSchemaAvailable()) {
            return [];
        }

        $rules_by_id = [];
        foreach ($rules as $r) {
            if (isset($r['cep_ruleid'])) {
                $rules_by_id[(int) $r['cep_ruleid']] = $r;
            }
        }

        $host_names = self::getHostMap();
        $group_names = self::getHostGroupMap();
        $wm_labels = Constants::getWindowModeLabels();
        $now = time();

        $member_stats = [];
        $mres = @DBselect(
            'SELECT we.cep_windowid, COUNT(*) AS member_count, MAX(e.clock) AS latest_clock ' .
            'FROM cep_window_event we ' .
            'LEFT JOIN events e ON we.eventid = e.eventid ' .
            'GROUP BY we.cep_windowid'
        );
        while ($mres && ($mrow = DBfetch($mres))) {
            $member_stats[(int) $mrow['cep_windowid']] = [
                'member_count' => (int) ($mrow['member_count'] ?? 0),
                'latest_clock' => (int) ($mrow['latest_clock'] ?? 0)
            ];
        }

        $windows = [];
        $wres = @DBselect(
            'SELECT cep_windowid, cep_ruleid, group_by, groupid, hostid, tags, tags_value, created_at ' .
            'FROM cep_window ORDER BY created_at DESC, cep_windowid ASC'
        );
        while ($wres && ($wrow = DBfetch($wres))) {
            $wid = (int) $wrow['cep_windowid'];
            $rid = (int) $wrow['cep_ruleid'];
            $created_at = (int) ($wrow['created_at'] ?? 0);
            $rule = $rules_by_id[$rid] ?? null;

            $win_mode = $rule ? (int) $rule['window_mode'] : Constants::WINDOW_SIMPLE_MULTI;
            $win_label = $wm_labels[$win_mode] ?? _('Time Window');
            $dur_str = $rule ? trim((string) ($rule['duration'] ?? '5m')) : '';
            $is_macro_dur = ($dur_str !== '' && DurationParser::isMacro($dur_str));
            $dur_sec = $rule ? DurationParser::toSeconds($dur_str, false) : 300;
            $cap_raw = $rule ? trim((string) ($rule['capacity'] ?? '0')) : '0';

            $stats = $member_stats[$wid] ?? ['member_count' => 0, 'latest_clock' => 0];
            $exp = self::computeWindowExpiration(
                $win_mode,
                $created_at,
                $dur_sec,
                $stats['latest_clock'],
                $stats['latest_clock'],
                $dur_str,
                $now
            );

            $windows[] = [
                'cep_windowid' => $wid,
                'cep_ruleid' => $rid,
                'rule_name' => $rule ? (string) $rule['name'] : sprintf(_('Rule #%d'), $rid),
                'window_mode' => $win_mode,
                'window_label' => $win_label,
                'duration' => ($dur_str !== '' && $dur_str !== '0') ? $dur_str : '',
                'duration_sec' => $dur_sec,
                'is_macro_duration' => $is_macro_dur,
                'capacity' => $cap_raw,
                'group_by_summary' => self::formatWindowGroupSummary($wrow, $rule, $host_names, $group_names, true),
                'member_count' => $stats['member_count'],
                'created_at' => $created_at,
                'period_start' => $exp['period_start'],
                'expires_at' => $exp['expires_at'],
                'server_now' => $now
            ];
        }

        return $windows;
    }

    /**
     * Format human-readable window isolation summary from cep_window row + rule definition.
     * Matches Zabbix 8.0 C bitmask (0x01=HOSTGROUP, 0x02=HOST, 0x04=TAG).
     */
    private static function formatWindowGroupSummary(
        array $wrow,
        ?array $rule,
        array $host_names,
        array $group_names,
        bool $short = false
    ): string {
        $gb = (int) ($wrow['group_by'] ?? 0);
        $hid = (int) ($wrow['hostid'] ?? 0);
        $gid = (int) ($wrow['groupid'] ?? 0);
        $tags_str = trim((string) ($wrow['tags'] ?? ''));
        $tags_val = trim((string) ($wrow['tags_value'] ?? ''));
        $parts = [];

        if ($hid > 0) {
            $h_name = $host_names[$hid] ?? ('#' . $hid);
            $parts[] = $short ? sprintf(_('Host: %s'), $h_name) : sprintf(_('Host (%s)'), $h_name);
        }
        elseif (($gb & 0x02) !== 0) {
            $parts[] = $short ? _('Host: (none)') : _('Host (none)');
        }

        if ($gid > 0) {
            $g_name = $group_names[$gid] ?? ('#' . $gid);
            $parts[] = $short ? sprintf(_('Group: %s'), $g_name) : sprintf(_('Host group (%s)'), $g_name);
        }
        elseif (($gb & 0x01) !== 0) {
            $parts[] = $short ? _('Group: (none)') : _('Host group (none)');
        }

        if ($tags_str !== '') {
            if ($tags_val !== '' && strpos($tags_str, '=') === false) {
                $tag_disp = $short ? ($tags_str . ': ' . $tags_val) : ($tags_str . ' = ' . $tags_val);
            }
            else {
                $tag_disp = $tags_str;
            }
            $parts[] = $short ? sprintf(_('Tag: %s'), $tag_disp) : sprintf(_('Tag (%s)'), $tag_disp);
        }
        elseif (($gb & 0x04) !== 0) {
            $cfg_tags = ($rule && !empty($rule['group_by_tags']) && is_array($rule['group_by_tags']))
                ? implode(', ', $rule['group_by_tags'])
                : '';
            if ($cfg_tags !== '') {
                $parts[] = $short
                    ? sprintf(_('Tag %s (missing on events)'), $cfg_tags)
                    : sprintf(_('Tag: %s (missing on events)'), $cfg_tags);
            }
            else {
                $parts[] = _('Tag (missing on events)');
            }
        }

        if (empty($parts)) {
            return $short ? _('Global') : _('Global Window');
        }

        return implode(', ', $parts);
    }

    /**
     * Compute correlation window expiration semantics based on window_mode.
     *
     * Only Cause & Symptoms (WINDOW_CAUSE_SYMPTOMS = 3) uses a fixed tumbling period
     * anchored to created_at (advancing in duration steps matching cep_window.c).
     * Sliding (Multiple), Sliding (Once), and Pattern (JS) evict per-event (clock + duration <= now).
     *
     * @return array{is_sliding: bool, is_tumbling: bool, is_macro_duration: bool, period_start: int, anchor_at: int, expires_at: int}
     */
    public static function computeWindowExpiration(
        int $window_mode,
        int $created_at,
        int $duration_sec,
        int $latest_matched_clock = 0,
        int $latest_any_clock = 0,
        string $duration_raw = '',
        int $now = 0
    ): array {
        $is_tumbling = ($window_mode === Constants::WINDOW_CAUSE_SYMPTOMS);
        $is_macro = ($duration_raw !== '' && DurationParser::isMacro($duration_raw));
        $now_ts = $now > 0 ? $now : time();

        if ($is_tumbling) {
            $period_start = $created_at;
            if (!$is_macro && $created_at > 0 && $duration_sec > 0) {
                while ($period_start + $duration_sec <= $now_ts) {
                    $period_start += $duration_sec;
                }
            }
            $anchor_at = $period_start;
        }
        else {
            $period_start = $created_at;
            $anchor_at = max($created_at, $latest_matched_clock, $latest_any_clock);
        }

        $expires_at = (!$is_macro && $anchor_at > 0 && $duration_sec > 0) ? ($anchor_at + $duration_sec) : 0;

        return [
            'is_sliding' => !$is_tumbling,
            'is_tumbling' => $is_tumbling,
            'is_macro_duration' => $is_macro,
            'period_start' => $period_start,
            'anchor_at' => $anchor_at,
            'expires_at' => $expires_at
        ];
    }

    /**
     * Batch-hydrate events through native API::Event()->get() so Zabbix host-group RBAC applies
     * to non-Super Admin users, and fetch recovery clocks for resolved events.
     *
     * @param array<int> $eventids
     * @param bool       $with_acknowledges
     * @return array<int, array> Map keyed by integer eventid.
     */
    private static function hydrateEventsWithRbac(array $eventids, bool $with_acknowledges = false): array {
        $clean_ids = [];
        foreach ($eventids as $eid) {
            $id = (int) $eid;
            if ($id > 0) {
                $clean_ids[$id] = (string) $id;
            }
        }
        if (empty($clean_ids)) {
            return [];
        }

        $events_by_id = [];
        foreach (array_chunk(array_values($clean_ids), 500) as $chunk) {
            $opts = [
                'output' => [
                    'eventid', 'clock', 'ns', 'objectid', 'name', 'severity',
                    'flags', 'r_eventid', 'cause_eventid', 'suppressed'
                ],
                'eventids' => $chunk,
                'selectHosts' => ['hostid', 'name', 'host'],
                'selectTags' => ['tag', 'value'],
                'selectSuppressionData' => ['maintenanceid', 'suppress_until', 'userid', 'cep_ruleid'],
                'preservekeys' => true
            ];
            if ($with_acknowledges) {
                $opts['selectAcknowledges'] = ['acknowledgeid', 'clock', 'action', 'details', 'cep_ruleid'];
            }

            $res = API::Event()->get($opts);
            if ($res === false || !is_array($res)) {
                if (function_exists('get_and_clear_messages')) {
                    get_and_clear_messages();
                }
                continue;
            }
            foreach ($res as $eid_key => $ev_row) {
                $eid_int = (int) ($ev_row['eventid'] ?? $eid_key);
                if ($eid_int > 0) {
                    $events_by_id[$eid_int] = $ev_row;
                }
            }
        }

        // Batch-fetch recovery clocks (r_clock is not an Event API output field)
        $r_ids = [];
        foreach ($events_by_id as $ev) {
            $rid = (int) ($ev['r_eventid'] ?? 0);
            if ($rid > 0) {
                $r_ids[$rid] = (string) $rid;
            }
        }
        $r_clocks = [];
        if (!empty($r_ids)) {
            foreach (array_chunk(array_values($r_ids), 500) as $rchunk) {
                $rres = API::Event()->get([
                    'output' => ['eventid', 'clock'],
                    'eventids' => $rchunk,
                    'preservekeys' => true
                ]);
                if (is_array($rres)) {
                    foreach ($rres as $rk => $rrow) {
                        $r_clocks[(int) ($rrow['eventid'] ?? $rk)] = (int) ($rrow['clock'] ?? 0);
                    }
                }
                elseif (function_exists('get_and_clear_messages')) {
                    get_and_clear_messages();
                }
            }
        }

        foreach ($events_by_id as $eid => &$ev) {
            $rid = (int) ($ev['r_eventid'] ?? 0);
            $ev['r_clock'] = ($rid > 0 && isset($r_clocks[$rid])) ? $r_clocks[$rid] : 0;

            $host_label = _('Zabbix server');
            if (!empty($ev['hosts']) && is_array($ev['hosts'])) {
                $h0 = reset($ev['hosts']);
                if (is_array($h0)) {
                    $host_label = !empty($h0['name']) ? (string) $h0['name'] : (string) ($h0['host'] ?? _('Zabbix server'));
                }
            }
            $ev['host_label'] = $host_label;
        }
        unset($ev);

        return $events_by_id;
    }

    /**
     * Detect Upstream/Downstream parent and child tag pair from a rule's saved operations
     * (works identically for Guided Wizard Template #3 rules and converted Pro rules).
     *
     * @return array{parent_tag: string, parent_val: string, child_tag: string, child_val: string}|null
     */
    private static function extractTopologyTagPair(?array $rule): ?array {
        if (!$rule || empty($rule['operations']) || !is_array($rule['operations'])) {
            return null;
        }

        $parent = null;
        $child = null;

        foreach ($rule['operations'] as $op) {
            if (!is_array($op)) {
                continue;
            }
            $ew = (int) ($op['execute_when'] ?? -1);
            $act = (int) ($op['action'] ?? -1);

            if ($ew === Constants::EXEC_EVENT_CLOSED && $act === Constants::ACTION_CLOSE_WINDOW && $parent === null) {
                foreach (($op['conditions'] ?? []) as $c) {
                    if (!is_array($c)) {
                        continue;
                    }
                    $ct = (int) ($c['type'] ?? -1);
                    $co = (int) ($c['operator'] ?? -1);
                    $tag = trim((string) ($c['tag'] ?? ''));
                    if (($ct === Constants::OPCOND_TAG_VALUE || $ct === Constants::OPCOND_TAG_NAME)
                            && $co === Constants::OP_EQUALS && $tag !== '') {
                        $parent = [
                            'tag' => $tag,
                            'val' => ($ct === Constants::OPCOND_TAG_VALUE) ? trim((string) ($c['value'] ?? '')) : ''
                        ];
                        break;
                    }
                }
            }
            elseif ($act === Constants::ACTION_SUPPRESS
                    && ($ew === Constants::EXEC_EVENT_ADDED || $ew === Constants::EXEC_PATTERN_MATCHED)
                    && $child === null) {
                $cond_list = ($ew === Constants::EXEC_PATTERN_MATCHED)
                    ? ($op['scope_conditions'] ?? [])
                    : array_merge($op['conditions'] ?? [], $op['scope_conditions'] ?? []);
                foreach ($cond_list as $c) {
                    if (!is_array($c)) {
                        continue;
                    }
                    $ct = (int) ($c['type'] ?? -1);
                    $co = (int) ($c['operator'] ?? -1);
                    $tag = trim((string) ($c['tag'] ?? ''));
                    if (($ct === Constants::OPCOND_TAG_VALUE || $ct === Constants::OPCOND_TAG_NAME)
                            && $co === Constants::OP_EQUALS && $tag !== '') {
                        $child = [
                            'tag' => $tag,
                            'val' => ($ct === Constants::OPCOND_TAG_VALUE) ? trim((string) ($c['value'] ?? '')) : ''
                        ];
                        break;
                    }
                }
            }
        }

        if ($parent === null || $child === null) {
            return null;
        }
        if ($parent['tag'] === $child['tag'] && $parent['val'] === $child['val']) {
            return null;
        }

        return [
            'parent_tag' => $parent['tag'],
            'parent_val' => $parent['val'],
            'child_tag' => $child['tag'],
            'child_val' => $child['val']
        ];
    }

    /**
     * Check whether an event's tags array contains the target tag name (and optional exact tag value).
     */
    private static function rawEventHasTag(array $raw_tags, string $tag, string $val): bool {
        if ($tag === '') {
            return false;
        }
        foreach ($raw_tags as $tg) {
            if (!is_array($tg) || trim((string) ($tg['tag'] ?? '')) !== $tag) {
                continue;
            }
            if ($val === '' || (string) ($tg['value'] ?? '') === $val) {
                return true;
            }
        }
        return false;
    }

    /**
     * Fetch Rule Inspector data (Active Windows, Unified Clock-Bounded History, and Rule Context)
     * with native Zabbix Event API host-group RBAC enforcement.
     */
    public static function getInspectorData(int $cep_ruleid, int $range_sec = 86400): array {
        $allowed_ranges = [86400, 604800, 2592000];
        if (!in_array($range_sec, $allowed_ranges, true)) {
            $range_sec = 86400;
        }
        $now = time();
        $since = $now - $range_sec;

        $empty_counts = [
            'all' => 0,
            'suppressed' => 0,
            'closed' => 0,
            'modified' => 0,
            'suppressed_has_more' => false,
            'closed_has_more' => false,
            'modified_has_more' => false,
            'all_display' => '0',
            'suppressed_display' => '0',
            'closed_display' => '0',
            'modified_display' => '0'
        ];

        if (!self::isCepSchemaAvailable()) {
            return [
                'rule' => null,
                'windows' => [],
                'window_context' => [
                    'window_mode' => Constants::WINDOW_NONE,
                    'duration' => '0',
                    'duration_sec' => 0,
                    'is_macro_duration' => false,
                    'capacity' => 0,
                    'server_now' => $now
                ],
                'history' => [],
                'history_items' => [],
                'history_groups' => [],
                'has_history_groups' => false,
                'history_counts' => $empty_counts,
                'range_sec' => $range_sec
            ];
        }

        $rule = self::getRuleById($cep_ruleid, false);
        $host_names = self::getHostMap();
        $group_names = self::getHostGroupMap();

        $win_mode = $rule ? (int) $rule['window_mode'] : Constants::WINDOW_SIMPLE_MULTI;
        $duration_str = $rule ? trim((string) ($rule['duration'] ?? '')) : '';
        $duration_is_macro = DurationParser::isMacro($duration_str);
        $duration_sec = $rule ? DurationParser::toSeconds($duration_str, false) : 300;
        $capacity_raw = $rule ? ($rule['capacity'] ?? 0) : 0;

        $window_context = [
            'window_mode' => $win_mode,
            'duration' => ($duration_str !== '' && $duration_str !== '0') ? $duration_str : '',
            'duration_sec' => $duration_sec,
            'is_macro_duration' => $duration_is_macro,
            'capacity' => $capacity_raw,
            'server_now' => $now
        ];

        // 1. Active Windows: fetch window + member IDs only, then hydrate via API::Event()->get() for RBAC
        $raw_windows = [];
        $win_ids = [];
        $res = @DBselect(
            'SELECT cep_windowid, cep_ruleid, group_by, groupid, hostid, tags, tags_value, created_at ' .
            'FROM cep_window ' .
            'WHERE cep_ruleid = ' . (int) $cep_ruleid . ' ' .
            'ORDER BY created_at DESC, cep_windowid ASC'
        );
        while ($res && ($wrow = DBfetch($res))) {
            $wid = (int) $wrow['cep_windowid'];
            $raw_windows[$wid] = $wrow;
            $win_ids[] = $wid;
        }

        $members_by_win = [];
        $win_eventids = [];
        if (!empty($win_ids)) {
            $mres = @DBselect(
                'SELECT cep_windowid, eventid, event_index ' .
                'FROM cep_window_event ' .
                'WHERE cep_windowid IN (' . implode(',', array_map('intval', $win_ids)) . ') ' .
                'ORDER BY cep_windowid ASC, event_index ASC'
            );
            while ($mres && ($mrow = DBfetch($mres))) {
                $wid = (int) $mrow['cep_windowid'];
                $eid = (int) $mrow['eventid'];
                $members_by_win[$wid][] = [
                    'eventid' => $eid,
                    'event_index' => (int) $mrow['event_index']
                ];
                if ($eid > 0) {
                    $win_eventids[$eid] = $eid;
                }
            }
        }

        $hydrated_win_events = self::hydrateEventsWithRbac($win_eventids, true);

        $today_ymd = date('Y-m-d', $now);
        $format_ts = static function (int $ts) use ($today_ymd): string {
            if ($ts <= 0) {
                return '';
            }
            return (date('Y-m-d', $ts) === $today_ymd)
                ? date('H:i:s', $ts)
                : date('Y-m-d H:i:s', $ts);
        };

        $windows = [];
        $topo_tags = self::extractTopologyTagPair($rule);
        $member_notes_by_eid = [];
        foreach ($raw_windows as $win_id => $wrow) {
            $created_at = (int) $wrow['created_at'];
            $group_summary = self::formatWindowGroupSummary($wrow, $rule, $host_names, $group_names, false);

            $raw_win_members = $members_by_win[$win_id] ?? [];
            $visible_rows = [];
            $cause_index_by_id = [];
            $earliest_non_copied_ev_id = 0;
            $min_non_copied_idx = null;
            $latest_any_clock = 0;

            foreach ($raw_win_members as $wm_row) {
                $ev_id = $wm_row['eventid'];
                if (!isset($hydrated_win_events[$ev_id])) {
                    continue;
                }
                $ev = $hydrated_win_events[$ev_id];
                $idx = $wm_row['event_index'];
                $is_copied = ((int) ($ev['flags'] ?? 0)) !== 0;
                $cause_id = (int) ($ev['cause_eventid'] ?? 0);
                $ev_clock = !empty($ev['clock']) ? (int) $ev['clock'] : $created_at;
                if ($ev_clock > $latest_any_clock) {
                    $latest_any_clock = $ev_clock;
                }

                $visible_rows[] = ['idx' => $idx, 'ev_id' => $ev_id, 'ev' => $ev];
                if ($cause_id > 0 && !isset($cause_index_by_id[$cause_id])) {
                    $cause_index_by_id[$cause_id] = 0;
                }
                if (!$is_copied && $cause_id === 0) {
                    if ($min_non_copied_idx === null || $idx < $min_non_copied_idx
                        || ($idx === $min_non_copied_idx && $ev_id < $earliest_non_copied_ev_id)) {
                        $min_non_copied_idx = $idx;
                        $earliest_non_copied_ev_id = $ev_id;
                    }
                }
            }

            foreach ($visible_rows as $vr) {
                $scan_ev_id = $vr['ev_id'];
                if (isset($cause_index_by_id[$scan_ev_id])) {
                    $cause_index_by_id[$scan_ev_id] = max(1, (int) $vr['idx']);
                }
            }

            $exp_info = self::computeWindowExpiration(
                $win_mode,
                $created_at,
                $duration_sec,
                $latest_any_clock,
                $latest_any_clock,
                $duration_str,
                $now
            );
            $period_start = $exp_info['period_start'];
            $anchor_at = $exp_info['anchor_at'];
            $expires_at = $exp_info['expires_at'];

            $members = [];
            foreach ($visible_rows as $vr) {
                $ev_id = $vr['ev_id'];
                $idx = $vr['idx'];
                $ev = $vr['ev'];

                $obj_id = (int) ($ev['objectid'] ?? 0);
                $clock = !empty($ev['clock']) ? (int) $ev['clock'] : $created_at;
                $r_eventid = (int) ($ev['r_eventid'] ?? 0);
                $r_clock = (int) ($ev['r_clock'] ?? 0);
                $cause_ev_id = (int) ($ev['cause_eventid'] ?? 0);
                $is_symptom = ($cause_ev_id > 0);
                $is_copied = ((int) ($ev['flags'] ?? 0)) !== 0;

                $is_suppressed = false;
                $suppressed_by_rule = false;
                $suppress_until = 0;
                if (!empty($ev['suppression_data']) && is_array($ev['suppression_data'])) {
                    foreach ($ev['suppression_data'] as $sd) {
                        $su = (int) ($sd['suppress_until'] ?? 0);
                        if ($su === 0 || $su > $now) {
                            $is_suppressed = true;
                            if ((int) ($sd['cep_ruleid'] ?? 0) === $cep_ruleid) {
                                $suppressed_by_rule = true;
                                $suppress_until = $su;
                                break;
                            }
                            $suppress_until = $su;
                        }
                    }
                }
                if (!$is_suppressed && $r_eventid === 0 && (int) ($ev['suppressed'] ?? 0) === 1) {
                    $is_suppressed = true;
                }

                $state = 'PROBLEM';
                if ($r_eventid > 0) {
                    $state = 'RESOLVED';
                }
                elseif ($is_suppressed) {
                    $state = 'SUPPRESSED';
                }

                $cause_order = '';
                if ($is_copied) {
                    $role = _('Cloned Alert');
                }
                elseif ($is_symptom) {
                    $cause_idx = $cause_index_by_id[$cause_ev_id] ?? 0;
                    $cause_order = ($cause_idx > 0) ? ('#' . $cause_idx) : '';
                    $role = ($cause_idx > 0)
                        ? sprintf(_('Symptom (of #%d)'), $cause_idx)
                        : _('Symptom');
                }
                elseif ($win_mode === Constants::WINDOW_CAUSE_SYMPTOMS) {
                    if (isset($cause_index_by_id[$ev_id]) || $idx <= 1
                        || ($ev_id === $earliest_non_copied_ev_id && empty($cause_index_by_id))) {
                        $role = ($idx <= 1) ? _('Cause (First event)') : sprintf(_('Cause (#%d)'), $idx);
                    }
                    else {
                        $role = sprintf(_('Member (#%d in window)'), $idx);
                    }
                }
                elseif ($idx <= 1) {
                    $role = _('First event (#1)');
                }
                elseif ($ev_id === $earliest_non_copied_ev_id) {
                    $role = sprintf(_('Earliest in window (#%d)'), $idx);
                }
                else {
                    $role = sprintf(_('Member (#%d in window)'), $idx);
                }

                $updates = [];
                $suppress_at = 0;
                if (!empty($ev['acknowledges']) && is_array($ev['acknowledges'])) {
                    $rule_acks = [];
                    foreach ($ev['acknowledges'] as $ack) {
                        if ((int) ($ack['cep_ruleid'] ?? 0) === $cep_ruleid
                                && (((int) ($ack['action'] ?? 0) & Constants::ZBX_PROBLEM_UPDATE_CEP) !== 0)) {
                            $rule_acks[] = $ack;
                        }
                    }
                    usort($rule_acks, static function (array $a, array $b): int {
                        return ((int) ($a['clock'] ?? 0)) <=> ((int) ($b['clock'] ?? 0));
                    });
                    foreach ($rule_acks as $ack) {
                        $ack_clock = (int) ($ack['clock'] ?? $clock);
                        $raw_det = (string) ($ack['details'] ?? '');
                        $parsed = CepAuditParser::parseDetails($raw_det);
                        if ($is_suppressed && (stripos($raw_det, '"operation":7') !== false || stripos($raw_det, '"suppress"') !== false)) {
                            $suppress_at = $ack_clock;
                        }
                        $updates[] = [
                            'clock' => $ack_clock,
                            'text' => implode(', ', $parsed)
                        ];
                    }
                }
                if ($is_suppressed && $suppress_at <= 0) {
                    $suppress_at = $clock;
                }

                $ev_tags = [];
                if (!empty($ev['tags']) && is_array($ev['tags'])) {
                    foreach ($ev['tags'] as $tg) {
                        if (!is_array($tg) || !isset($tg['tag'])) {
                            continue;
                        }
                        $tname = trim((string) $tg['tag']);
                        if ($tname === '') {
                            continue;
                        }
                        $ev_tags[] = [
                            'tag' => $tname,
                            'value' => (string) ($tg['value'] ?? '')
                        ];
                    }
                    usort($ev_tags, static function (array $a, array $b): int {
                        return strcmp($a['tag'], $b['tag']) ?: strcmp($a['value'], $b['value']);
                    });
                }

                $evict_at = 0;
                if (!$duration_is_macro && $duration_sec > 0) {
                    $evict_at = ($win_mode === Constants::WINDOW_CAUSE_SYMPTOMS)
                        ? ($period_start + $duration_sec)
                        : ($clock + $duration_sec);
                }

                if ($duration_is_macro) {
                    $time_left_fmt = sprintf(_('Dynamic (%s)'), $duration_str);
                }
                elseif ($evict_at > 0) {
                    $diff_left = $evict_at - $now;
                    $time_left_fmt = ($diff_left < 0)
                        ? sprintf(_('Overdue %s'), DurationParser::formatSeconds(abs($diff_left)))
                        : DurationParser::formatSeconds($diff_left);
                }
                else {
                    $time_left_fmt = _('Indefinite');
                }

                $members[] = [
                    'eventid' => $ev_id,
                    'event_index' => $idx,
                    'order' => '#' . max(1, $idx),
                    'clock' => $clock,
                    'time_formatted' => date('H:i:s', $clock),
                    'date_formatted' => date('Y-m-d H:i:s', $clock),
                    'r_eventid' => $r_eventid,
                    'r_clock' => $r_clock,
                    'evict_at' => $evict_at,
                    'time_left_formatted' => $time_left_fmt,
                    'cause_eventid' => $cause_ev_id,
                    'cause_order' => $cause_order,
                    'is_copied' => $is_copied,
                    'suppressed' => $is_suppressed,
                    'suppressed_by_rule' => $suppressed_by_rule,
                    'suppress_until' => $suppress_until,
                    'suppress_at' => $suppress_at,
                    'parent_clock' => 0,
                    'tags' => $ev_tags,
                    'host' => (string) $ev['host_label'],
                    'name' => !empty($ev['name']) ? (string) $ev['name'] : sprintf(_('Problem event #%d'), $ev_id),
                    'severity' => isset($ev['severity']) ? (int) $ev['severity'] : 3,
                    'state' => $state,
                    'role' => $role,
                    'updates' => $updates,
                    'problem_url' => 'zabbix.php?action=problem.view&filter_set=1&show_suppressed=1&show_symptoms=1'
                        . ($obj_id > 0 ? '&triggerids[]=' . $obj_id : '')
                ];
            }

            // Enrich semantic role_kind, role_short, and cross-event correlation_note across Option A, Option B, and Pattern/Sliding rules
            $win_ev_meta = [];
            $symptoms_by_cause = [];
            $parent_eids = [];
            $child_eids = [];
            $open_parent_eids = [];
            $suppressed_child_labels = [];
            $open_cloned_eids = [];
            $lead_repeat_eid = 0;
            $suppressed_repeat_labels = [];

            foreach ($members as $m_scan) {
                $s_eid = (int) $m_scan['eventid'];
                $s_open = ((int) $m_scan['r_eventid'] === 0);
                $win_ev_meta[$s_eid] = [
                    'name' => (string) $m_scan['name'],
                    'host' => (string) $m_scan['host'],
                    'is_open' => $s_open
                ];
                $s_cause = (int) ($m_scan['cause_eventid'] ?? 0);
                if ($s_cause > 0) {
                    $symptoms_by_cause[$s_cause][] = '#' . $s_eid;
                }
                if (!empty($m_scan['is_copied']) && $s_open) {
                    $open_cloned_eids[] = $s_eid;
                }
                if ($topo_tags !== null) {
                    $s_tags = is_array($m_scan['tags'] ?? null) ? $m_scan['tags'] : [];
                    if (self::rawEventHasTag($s_tags, $topo_tags['parent_tag'], $topo_tags['parent_val'])) {
                        $parent_eids[$s_eid] = true;
                        if ($s_open) {
                            $open_parent_eids[] = $s_eid;
                        }
                    }
                    elseif (self::rawEventHasTag($s_tags, $topo_tags['child_tag'], $topo_tags['child_val'])) {
                        $child_eids[$s_eid] = true;
                        if (!empty($m_scan['suppressed'])) {
                            $suppressed_child_labels[] = '#' . $s_eid;
                        }
                    }
                }
            }

            // Detect single kept-visible lead problem + suppressed repeats in Sliding windows
            if ($win_mode !== Constants::WINDOW_CAUSE_SYMPTOMS
                    && $topo_tags === null
                    && empty($open_cloned_eids)
                    && $earliest_non_copied_ev_id > 0) {
                $lead_ok = false;
                foreach ($members as $m_scan) {
                    $s_eid = (int) $m_scan['eventid'];
                    if ($s_eid === $earliest_non_copied_ev_id) {
                        if ((int) $m_scan['r_eventid'] === 0 && empty($m_scan['suppressed'])) {
                            $lead_ok = true;
                        }
                    }
                    elseif (!empty($m_scan['suppressed_by_rule'])) {
                        $suppressed_repeat_labels[] = '#' . $s_eid;
                    }
                }
                if ($lead_ok && !empty($suppressed_repeat_labels)) {
                    $lead_repeat_eid = $earliest_non_copied_ev_id;
                }
            }

            foreach ($members as &$m_ref) {
                $r_eid = (int) $m_ref['eventid'];
                $r_idx = max(1, (int) ($m_ref['event_index'] ?? 1));
                $r_cause = (int) ($m_ref['cause_eventid'] ?? 0);
                $role_kind = 'member';
                $role_short = _('Member');
                $corr_note = '';
                $rel_eid = 0;

                if (!empty($m_ref['is_copied'])) {
                    $role_kind = 'cloned';
                    $role_short = _('Cloned');
                }
                elseif ($r_cause > 0) {
                    $role_kind = 'symptom';
                    $role_short = _('[S] Symptom');
                    $rel_eid = $r_cause;
                    if (isset($win_ev_meta[$r_cause])) {
                        $cm = $win_ev_meta[$r_cause];
                        $corr_note = sprintf(_('Symptom of %s (#%d) on %s'), $cm['name'], $r_cause, $cm['host']);
                    }
                    elseif (isset($hydrated_win_events[$r_cause])) {
                        $cev = $hydrated_win_events[$r_cause];
                        $corr_note = sprintf(
                            _('Symptom of %s (#%d) on %s'),
                            (string) ($cev['name'] ?? ('#' . $r_cause)),
                            $r_cause,
                            (string) ($cev['host_label'] ?? '')
                        );
                    }
                }
                elseif ($win_mode === Constants::WINDOW_CAUSE_SYMPTOMS && stripos((string) $m_ref['role'], 'Cause') !== false) {
                    $role_kind = 'cause';
                    $role_short = _('[C] Cause');
                    if (!empty($symptoms_by_cause[$r_eid])) {
                        $scnt = count($symptoms_by_cause[$r_eid]);
                        $corr_note = sprintf(
                            _('Root cause of %d symptom problem(s) in this window (%s)'),
                            $scnt,
                            implode(', ', array_slice($symptoms_by_cause[$r_eid], 0, 6))
                        );
                    }
                }
                elseif (isset($parent_eids[$r_eid])) {
                    $m_ref['role'] = sprintf(_('Upstream (#%d)'), $r_idx);
                    $role_kind = 'cause';
                    $role_short = _('Upstream');
                    if ((int) $m_ref['r_eventid'] === 0 && !empty($suppressed_child_labels)) {
                        $ccnt = count($suppressed_child_labels);
                        $corr_note = sprintf(
                            _('Suppressing %d downstream problem(s) in this window (%s)'),
                            $ccnt,
                            implode(', ', array_slice($suppressed_child_labels, 0, 6))
                        );
                    }
                }
                elseif (isset($child_eids[$r_eid])) {
                    if (!empty($m_ref['suppressed'])) {
                        $m_ref['role'] = sprintf(_('Downstream · Suppressed (#%d)'), $r_idx);
                        $role_kind = 'symptom';
                        $role_short = _('Downstream');
                        $cand_parents = !empty($open_parent_eids) ? $open_parent_eids : array_keys($parent_eids);
                        if (!empty($cand_parents)) {
                            $pid = (int) $cand_parents[0];
                            $pm = $win_ev_meta[$pid];
                            $rel_eid = $pid;
                            $corr_note = !empty($open_parent_eids)
                                ? sprintf(_('Suppressed while upstream problem %s (#%d) on %s is open'), $pm['name'], $pid, $pm['host'])
                                : sprintf(_('Correlated under upstream problem %s (#%d) on %s'), $pm['name'], $pid, $pm['host']);
                        }
                    }
                    else {
                        $m_ref['role'] = sprintf(_('Downstream (#%d)'), $r_idx);
                        $role_kind = 'member';
                        $role_short = _('Downstream');
                    }
                }
                elseif ($lead_repeat_eid > 0 && $r_eid === $lead_repeat_eid) {
                    $m_ref['role'] = sprintf(_('Visible (#%d)'), $r_idx);
                    $role_kind = 'cause';
                    $role_short = _('Primary');
                    $rcnt = count($suppressed_repeat_labels);
                    $corr_note = sprintf(
                        _('Keeping #%d visible while suppressing %d repeat(s) in this window (%s)'),
                        $r_eid,
                        $rcnt,
                        implode(', ', array_slice($suppressed_repeat_labels, 0, 6))
                    );
                }
                elseif (!empty($m_ref['suppressed_by_rule'])) {
                    $m_ref['role'] = sprintf(_('Suppressed (#%d)'), $r_idx);
                    $role_kind = 'suppressed';
                    $role_short = _('Suppressed');
                    if (!empty($open_cloned_eids)) {
                        $clid = $open_cloned_eids[0];
                        $clm = $win_ev_meta[$clid];
                        $rel_eid = $clid;
                        $corr_note = sprintf(_('Suppressed after summary alert %s (#%d) was raised'), $clm['name'], $clid);
                    }
                    elseif ($lead_repeat_eid > 0 && isset($win_ev_meta[$lead_repeat_eid])) {
                        $lm = $win_ev_meta[$lead_repeat_eid];
                        $rel_eid = $lead_repeat_eid;
                        $m_ref['role'] = sprintf(_('Repeat · Suppressed (#%d)'), $r_idx);
                        $role_short = _('Repeat');
                        $corr_note = sprintf(_('Repeated problem suppressed while %s (#%d) is open'), $lm['name'], $lead_repeat_eid);
                    }
                }

                $m_ref['role_kind'] = $role_kind;
                $m_ref['role_short'] = $role_short;
                $m_ref['correlation_note'] = $corr_note;
                $m_ref['related_eventid'] = $rel_eid;
                if ($corr_note !== '') {
                    $member_notes_by_eid[$r_eid] = $corr_note;
                }
            }
            unset($m_ref);

            // Build 1-level Parent -> Children hierarchy so both Table and Timeline group correlated alerts cleanly
            $members_by_eid = [];
            foreach ($members as $a_pos => &$m_init) {
                $m_init['arrival_rank'] = $a_pos + 1;
                $m_init['grouped_rank'] = $a_pos + 1;
                $m_init['group_parent_id'] = 0;
                $m_init['group_child_count'] = 0;
                $m_init['group_child_label'] = '';
                $m_init['is_last_child'] = false;
                $members_by_eid[(int) $m_init['eventid']] = $m_init;
            }
            unset($m_init);

            $children_by_parent = [];
            foreach ($members as $m_chk) {
                $c_eid = (int) $m_chk['eventid'];
                $p_eid = (int) ($m_chk['related_eventid'] ?? 0);
                if ($p_eid > 0 && $p_eid !== $c_eid && isset($members_by_eid[$p_eid])
                        && (int) ($members_by_eid[$p_eid]['related_eventid'] ?? 0) === 0) {
                    $children_by_parent[$p_eid][] = $c_eid;
                }
            }

            $has_groups = !empty($children_by_parent);
            if ($has_groups) {
                $child_parent_map = [];
                foreach ($children_by_parent as $p_eid => $c_list) {
                    foreach ($c_list as $c_eid) {
                        $child_parent_map[$c_eid] = (int) $p_eid;
                    }
                }

                // Order correlated parent groups first (anchored by earliest event in the group), followed by standalone events
                $parent_roots = [];
                $standalone_roots = [];
                foreach ($members as $m_root) {
                    $r_eid = (int) $m_root['eventid'];
                    if (isset($child_parent_map[$r_eid])) {
                        continue;
                    }
                    if (!empty($children_by_parent[$r_eid])) {
                        $min_arr = (int) $m_root['arrival_rank'];
                        foreach ($children_by_parent[$r_eid] as $ce) {
                            $min_arr = min($min_arr, (int) $members_by_eid[$ce]['arrival_rank']);
                        }
                        $parent_roots[] = ['eid' => $r_eid, 'anchor' => $min_arr];
                    }
                    else {
                        $standalone_roots[] = $r_eid;
                    }
                }

                usort($parent_roots, static function (array $a, array $b): int {
                    return ($a['anchor'] <=> $b['anchor']) ?: ($a['eid'] <=> $b['eid']);
                });

                $grouped_members = [];
                foreach ($parent_roots as $pr) {
                    $p_eid = (int) $pr['eid'];
                    $p_row = $members_by_eid[$p_eid];
                    $c_list = $children_by_parent[$p_eid];
                    $c_cnt = count($c_list);
                    $p_row['group_child_count'] = $c_cnt;
                    if ($win_mode === Constants::WINDOW_CAUSE_SYMPTOMS) {
                        $p_row['group_child_label'] = ($c_cnt === 1) ? _('1 symptom') : sprintf(_('%d symptoms'), $c_cnt);
                    }
                    elseif (isset($parent_eids[$p_eid])) {
                        $p_row['group_child_label'] = ($c_cnt === 1) ? _('1 downstream') : sprintf(_('%d downstream'), $c_cnt);
                    }
                    elseif ($lead_repeat_eid > 0 && $p_eid === $lead_repeat_eid) {
                        $p_row['group_child_label'] = ($c_cnt === 1) ? _('1 repeat') : sprintf(_('%d repeats'), $c_cnt);
                    }
                    else {
                        $p_row['group_child_label'] = ($c_cnt === 1) ? _('1 correlated') : sprintf(_('%d correlated'), $c_cnt);
                    }
                    $p_row['grouped_rank'] = count($grouped_members) + 1;
                    $grouped_members[] = $p_row;

                    foreach ($c_list as $c_pos => $c_eid) {
                        $c_row = $members_by_eid[$c_eid];
                        $c_row['group_parent_id'] = $p_eid;
                        $c_row['parent_clock'] = (int) ($p_row['clock'] ?? 0);
                        $c_row['is_last_child'] = ($c_pos === $c_cnt - 1);
                        $c_row['grouped_rank'] = count($grouped_members) + 1;
                        $grouped_members[] = $c_row;
                    }
                }

                foreach ($standalone_roots as $s_eid) {
                    $s_row = $members_by_eid[$s_eid];
                    $s_row['grouped_rank'] = count($grouped_members) + 1;
                    $grouped_members[] = $s_row;
                }

                $members = $grouped_members;
            }

            $opened_fmt = $format_ts($created_at);
            $last_match_fmt = $format_ts($anchor_at);
            $expires_fmt = $duration_is_macro
                ? sprintf(_('Dynamic (%s)'), $duration_str)
                : (($expires_at > 0) ? $format_ts($expires_at) : _('Indefinite'));

            $windows[] = [
                'cep_windowid' => $win_id,
                'group_by_summary' => $group_summary,
                'has_groups' => $has_groups,
                'is_sliding' => $exp_info['is_sliding'],
                'is_tumbling' => $exp_info['is_tumbling'],
                'is_macro_duration' => $duration_is_macro,
                'duration_label' => ($duration_str !== '' && $duration_str !== '0') ? $duration_str : '',
                'duration_sec' => $duration_sec,
                'capacity' => $capacity_raw,
                'created_at' => $created_at,
                'period_start' => $period_start,
                'opened_formatted' => $opened_fmt,
                'anchor_at' => $anchor_at,
                'last_match_formatted' => $last_match_fmt,
                'expires_at' => $expires_at,
                'expires_formatted' => $expires_fmt,
                'members' => $members
            ];
        }

        // 2. Unified Clock-Bounded History Feed (Suppressed + Closed + Modified, LIMIT 101, zero COUNT(*))
        $raw_srows = [];
        $suppressed_has_more = false;
        if (self::columnExists('event_suppress', 'cep_ruleid')) {
            $sres = @DBselect(
                'SELECT es.eventid, es.suppress_until ' .
                'FROM event_suppress es ' .
                'JOIN problem p ON es.eventid = p.eventid ' .
                'WHERE es.cep_ruleid = ' . (int) $cep_ruleid . ' AND p.r_eventid IS NULL ' .
                'AND (es.suppress_until = 0 OR es.suppress_until > ' . (int) $now . ') ' .
                'ORDER BY p.clock DESC LIMIT 101'
            );
            while ($sres && ($row = DBfetch($sres))) {
                $raw_srows[] = $row;
            }
            if (count($raw_srows) > 100) {
                $suppressed_has_more = true;
                $raw_srows = array_slice($raw_srows, 0, 100);
            }
        }

        $raw_crows = [];
        $closed_has_more = false;
        if (self::columnExists('event_recovery', 'cep_ruleid')) {
            $cres = @DBselect(
                'SELECT er.eventid, er.r_eventid, r.clock AS r_clock ' .
                'FROM event_recovery er ' .
                'JOIN events r ON er.r_eventid = r.eventid ' .
                'WHERE er.cep_ruleid = ' . (int) $cep_ruleid . ' ' .
                'AND r.source = 0 AND r.object = 0 AND r.clock >= ' . (int) $since . ' ' .
                'ORDER BY r.clock DESC LIMIT 101'
            );
            while ($cres && ($row = DBfetch($cres))) {
                $raw_crows[] = $row;
            }
            if (count($raw_crows) > 100) {
                $closed_has_more = true;
                $raw_crows = array_slice($raw_crows, 0, 100);
            }
        }

        $raw_arows = [];
        $modified_has_more = false;
        if (self::columnExists('acknowledges', 'cep_ruleid') && self::columnExists('acknowledges', 'details')) {
            $ares = @DBselect(
                'SELECT a.acknowledgeid, a.eventid, a.clock, a.details ' .
                'FROM acknowledges a ' .
                'WHERE a.cep_ruleid = ' . (int) $cep_ruleid . ' ' .
                'AND a.clock >= ' . (int) $since . ' ' .
                'AND (a.action & ' . Constants::ZBX_PROBLEM_UPDATE_CEP . ') <> 0 ' .
                'ORDER BY a.clock DESC LIMIT 101'
            );
            while ($ares && ($row = DBfetch($ares))) {
                $raw_arows[] = $row;
            }
            if (count($raw_arows) > 100) {
                $modified_has_more = true;
                $raw_arows = array_slice($raw_arows, 0, 100);
            }
        }

        $hist_eventids = [];
        foreach ($raw_srows as $row) {
            $hist_eventids[(int) $row['eventid']] = (int) $row['eventid'];
        }
        foreach ($raw_crows as $row) {
            $hist_eventids[(int) $row['eventid']] = (int) $row['eventid'];
        }
        foreach ($raw_arows as $row) {
            $hist_eventids[(int) $row['eventid']] = (int) $row['eventid'];
        }

        // Map active window parent relationships by child eventid for instant History reuse
        $active_parent_by_child = [];
        $active_group_by_child = [];
        $active_role_by_parent = [];
        foreach ($windows as $w_item) {
            $w_gsum = (string) ($w_item['group_by_summary'] ?? '');
            foreach (($w_item['members'] ?? []) as $wm) {
                $wm_eid = (int) ($wm['eventid'] ?? 0);
                if ($wm_eid > 0 && (int) ($wm['group_child_count'] ?? 0) > 0) {
                    $active_role_by_parent[$wm_eid] = (string) ($wm['role_short'] ?? _('Primary'));
                }
            }
            foreach (($w_item['members'] ?? []) as $wm) {
                $wm_eid = (int) ($wm['eventid'] ?? 0);
                $wm_pid = (int) ($wm['group_parent_id'] ?? 0);
                if ($wm_eid > 0 && $wm_pid > 0) {
                    $active_parent_by_child[$wm_eid] = $wm_pid;
                    $active_group_by_child[$wm_eid] = $w_gsum;
                }
            }
        }

        $hydrated_hist = self::hydrateEventsWithRbac($hist_eventids, false);

        // Batch-hydrate any referenced cause_eventids not already loaded so Option A History shows Cause host/ID
        $missing_cause_ids = [];
        foreach ($hydrated_hist as $hev) {
            $cid = (int) ($hev['cause_eventid'] ?? 0);
            if ($cid > 0 && !isset($hydrated_hist[$cid]) && !isset($hydrated_win_events[$cid])) {
                $missing_cause_ids[$cid] = $cid;
            }
        }
        foreach ($active_parent_by_child as $apid) {
            if ($apid > 0 && !isset($hydrated_hist[$apid]) && !isset($hydrated_win_events[$apid])) {
                $missing_cause_ids[$apid] = $apid;
            }
        }
        $extra_causes = !empty($missing_cause_ids) ? self::hydrateEventsWithRbac($missing_cause_ids, false) : [];
        $cause_lookup = $hydrated_win_events + $hydrated_hist + $extra_causes;

        // For historical Option B (Pattern JS) child events after window closure, resolve matching Upstream parent via RBAC Event API
        $hist_topo_parents = [];
        if ($topo_tags !== null && !empty($hydrated_hist)) {
            $unlinked_children = [];
            $min_c_clock = PHP_INT_MAX;
            foreach ($hydrated_hist as $h_eid => $hev) {
                if ((int) ($hev['cause_eventid'] ?? 0) > 0 || isset($active_parent_by_child[$h_eid])) {
                    continue;
                }
                $htags = is_array($hev['tags'] ?? null) ? $hev['tags'] : [];
                if (self::rawEventHasTag($htags, $topo_tags['child_tag'], $topo_tags['child_val'])) {
                    $unlinked_children[$h_eid] = $hev;
                    $hc = (int) ($hev['clock'] ?? $now);
                    if ($hc > 0 && $hc < $min_c_clock) {
                        $min_c_clock = $hc;
                    }
                }
            }
            if (!empty($unlinked_children)) {
                $tag_filter = ['tag' => $topo_tags['parent_tag']];
                if ($topo_tags['parent_val'] !== '') {
                    $tag_filter['value'] = $topo_tags['parent_val'];
                    $tag_filter['operator'] = 1; // Exact match
                }
                else {
                    $tag_filter['operator'] = 4; // Exists
                }
                $p_candidates = API::Event()->get([
                    'output' => ['eventid', 'clock', 'objectid', 'name', 'severity', 'r_eventid'],
                    'source' => 0,
                    'object' => 0,
                    'value' => 1,
                    'time_from' => max(0, ($min_c_clock < PHP_INT_MAX ? $min_c_clock : $since) - 7 * 86400),
                    'time_till' => $now,
                    'tags' => [$tag_filter],
                    'selectHosts' => ['hostid', 'name', 'host'],
                    'selectTags' => ['tag', 'value'],
                    'sortfield' => 'eventid',
                    'sortorder' => 'DESC',
                    'limit' => 100,
                    'preservekeys' => true
                ]);
                if (is_array($p_candidates) && !empty($p_candidates)) {
                    $cand_eids = array_map('intval', array_keys($p_candidates));
                    $hydrated_cands = self::hydrateEventsWithRbac($cand_eids, false);
                    $cause_lookup = $cause_lookup + $hydrated_cands;
                    $g_tags_cfg = ($rule && is_array($rule['group_by_tags'] ?? null)) ? $rule['group_by_tags'] : [];
                    $gb_host_cfg = !empty($rule['group_by_host']);

                    foreach ($unlinked_children as $c_eid => $cev) {
                        $c_tags = is_array($cev['tags'] ?? null) ? $cev['tags'] : [];
                        $c_hid = (int) (($cev['hosts'][0]['hostid'] ?? 0));
                        $c_open = (int) ($cev['clock'] ?? 0);
                        $c_rec = (int) ($cev['r_clock'] ?? 0);

                        foreach ($hydrated_cands as $p_eid => $pev) {
                            if ($gb_host_cfg && (int) ($pev['hosts'][0]['hostid'] ?? -1) !== $c_hid) {
                                continue;
                            }
                            $p_tags = is_array($pev['tags'] ?? null) ? $pev['tags'] : [];
                            $tags_ok = true;
                            foreach ($g_tags_cfg as $gt_key) {
                                $cv = null;
                                $pv = null;
                                foreach ($c_tags as $tg) {
                                    if (($tg['tag'] ?? '') === $gt_key) {
                                        $cv = (string) ($tg['value'] ?? '');
                                        break;
                                    }
                                }
                                foreach ($p_tags as $tg) {
                                    if (($tg['tag'] ?? '') === $gt_key) {
                                        $pv = (string) ($tg['value'] ?? '');
                                        break;
                                    }
                                }
                                if ($cv === null || $pv === null || $cv !== $pv) {
                                    $tags_ok = false;
                                    break;
                                }
                            }
                            if (!$tags_ok) {
                                continue;
                            }
                            $p_open = (int) ($pev['clock'] ?? 0);
                            $p_rec = (int) ($pev['r_clock'] ?? 0);
                            $c_end = ($c_rec > 0) ? $c_rec : $now;
                            $p_end = ($p_rec > 0) ? $p_rec : $now;
                            if ($p_open <= $c_end + 10 && $p_end >= $c_open - 10) {
                                $hist_topo_parents[$c_eid] = (int) $p_eid;
                                break;
                            }
                        }
                    }
                }
                elseif (function_exists('get_and_clear_messages')) {
                    get_and_clear_messages();
                }
            }
        }

        // Build both (A) Consolidated 1-row-per-problem lifecycle items + Incident Groups, and (B) Raw chronological audit log
        $history = [];
        $problems_map = [];

        $ensure_prob_entry = static function (int $ev_id, array $ev) use (&$problems_map): void {
            if (isset($problems_map[$ev_id])) {
                return;
            }
            $open_clock = (int) ($ev['clock'] ?? 0);
            $obj_id = (int) ($ev['objectid'] ?? 0);
            $r_eid = (int) ($ev['r_eventid'] ?? 0);
            $problems_map[$ev_id] = [
                'eventid' => $ev_id,
                'host' => (string) $ev['host_label'],
                'name' => (string) ($ev['name'] ?? ''),
                'severity' => (int) ($ev['severity'] ?? 3),
                'open_clock' => $open_clock,
                'open_formatted' => $open_clock > 0 ? date('Y-m-d H:i:s', $open_clock) : '',
                'open_short' => $open_clock > 0 ? date('H:i:s', $open_clock) : '',
                'last_clock' => $open_clock,
                'r_eventid' => $r_eid,
                'r_clock' => (int) ($ev['r_clock'] ?? 0),
                'is_suppressed' => false,
                'suppress_until' => 0,
                'is_closed' => false,
                'closed_dur_sec' => 0,
                'is_modified' => false,
                'ack_steps' => [],
                'problem_url' => 'zabbix.php?action=problem.view&filter_set=1'
                    . ($r_eid > 0 ? '&show=2' : '')
                    . '&show_suppressed=1&show_symptoms=1'
                    . ($obj_id > 0 ? '&triggerids[]=' . $obj_id : '')
            ];
        };

        foreach ($raw_srows as $row) {
            $ev_id = (int) $row['eventid'];
            if (!isset($hydrated_hist[$ev_id])) {
                continue;
            }
            $ev = $hydrated_hist[$ev_id];
            $ensure_prob_entry($ev_id, $ev);
            $until = (int) ($row['suppress_until'] ?? 0);
            $problems_map[$ev_id]['is_suppressed'] = true;
            $problems_map[$ev_id]['suppress_until'] = $until;

            $clock = (int) ($ev['clock'] ?? 0);
            $obj_id = (int) ($ev['objectid'] ?? 0);
            $until_fmt = ($until === 0) ? _('Indefinitely') : date('Y-m-d H:i:s', $until);
            $details_str = sprintf(_('Suppressed until %s'), $until_fmt);
            $cid = (int) ($ev['cause_eventid'] ?? 0);
            if ($cid > 0) {
                $c_host = !empty($cause_lookup[$cid]['host_label']) ? (' (' . $cause_lookup[$cid]['host_label'] . ')') : '';
                $details_str .= ' · ' . sprintf(_('Symptom of #%d%s'), $cid, $c_host);
            }
            elseif (!empty($member_notes_by_eid[$ev_id])) {
                $details_str .= ' · ' . $member_notes_by_eid[$ev_id];
            }

            $history[] = [
                'entry_type' => 'suppressed',
                'clock' => $clock,
                'time_formatted' => date('Y-m-d H:i:s', $clock),
                'eventid' => $ev_id,
                'host' => (string) $ev['host_label'],
                'name' => (string) ($ev['name'] ?? ''),
                'severity' => (int) ($ev['severity'] ?? 3),
                'action_label' => _('Suppressed'),
                'details' => $details_str,
                'parsed_changes' => [],
                'problem_url' => 'zabbix.php?action=problem.view&filter_set=1&show_suppressed=1&show_symptoms=1'
                    . ($obj_id > 0 ? '&triggerids[]=' . $obj_id : '')
            ];
        }

        foreach ($raw_crows as $row) {
            $ev_id = (int) $row['eventid'];
            if (!isset($hydrated_hist[$ev_id])) {
                continue;
            }
            $ev = $hydrated_hist[$ev_id];
            $ensure_prob_entry($ev_id, $ev);
            $clock = (int) ($ev['clock'] ?? 0);
            $r_clock = (int) ($row['r_clock'] ?? ($ev['r_clock'] ?? $clock));
            $dur = max(0, $r_clock - $clock);
            $problems_map[$ev_id]['is_closed'] = true;
            $problems_map[$ev_id]['closed_dur_sec'] = $dur;
            if ($r_clock > $problems_map[$ev_id]['last_clock']) {
                $problems_map[$ev_id]['last_clock'] = $r_clock;
            }

            $obj_id = (int) ($ev['objectid'] ?? 0);
            $details_str = sprintf(_('Closed after %s (opened %s)'), DurationParser::formatSeconds($dur), date('Y-m-d H:i:s', $clock));
            $cid = (int) ($ev['cause_eventid'] ?? 0);
            if ($cid > 0) {
                $c_host = !empty($cause_lookup[$cid]['host_label']) ? (' (' . $cause_lookup[$cid]['host_label'] . ')') : '';
                $details_str .= ' · ' . sprintf(_('Symptom of #%d%s'), $cid, $c_host);
            }

            $history[] = [
                'entry_type' => 'closed',
                'clock' => $r_clock,
                'time_formatted' => date('Y-m-d H:i:s', $r_clock),
                'eventid' => $ev_id,
                'host' => (string) $ev['host_label'],
                'name' => (string) ($ev['name'] ?? ''),
                'severity' => (int) ($ev['severity'] ?? 3),
                'action_label' => _('Closed'),
                'details' => $details_str,
                'parsed_changes' => [],
                'problem_url' => 'zabbix.php?action=problem.view&filter_set=1&show=2&show_suppressed=1&show_symptoms=1'
                    . ($obj_id > 0 ? '&triggerids[]=' . $obj_id : '')
            ];
        }

        foreach ($raw_arows as $row) {
            $ev_id = (int) $row['eventid'];
            if (!isset($hydrated_hist[$ev_id])) {
                continue;
            }
            $ev = $hydrated_hist[$ev_id];
            $ensure_prob_entry($ev_id, $ev);
            $clock = (int) $row['clock'];
            $raw_details = (string) ($row['details'] ?? '');
            $parsed = CepAuditParser::parseDetails($raw_details);
            $problems_map[$ev_id]['is_modified'] = true;
            if ($clock > $problems_map[$ev_id]['last_clock']) {
                $problems_map[$ev_id]['last_clock'] = $clock;
            }
            $problems_map[$ev_id]['ack_steps'][] = [
                'clock' => $clock,
                'time_short' => date('H:i:s', $clock),
                'changes' => $parsed
            ];

            $obj_id = (int) ($ev['objectid'] ?? 0);
            $history[] = [
                'entry_type' => 'modified',
                'clock' => $clock,
                'time_formatted' => date('Y-m-d H:i:s', $clock),
                'eventid' => $ev_id,
                'host' => (string) $ev['host_label'],
                'name' => (string) ($ev['name'] ?? ''),
                'severity' => (int) ($ev['severity'] ?? 3),
                'action_label' => _('Modified'),
                'details' => implode(', ', $parsed),
                'parsed_changes' => $parsed,
                'problem_url' => 'zabbix.php?action=problem.view&filter_set=1&show=2&show_suppressed=1&show_symptoms=1'
                    . ($obj_id > 0 ? '&triggerids[]=' . $obj_id : '')
            ];
        }

        usort($history, static function (array $a, array $b): int {
            return ($b['clock'] <=> $a['clock']) ?: ($b['eventid'] <=> $a['eventid']);
        });

        // Finalize consolidated per-problem lifecycle rows and count distinct problems per category
        $sup_cnt = 0;
        $cls_cnt = 0;
        $mod_cnt = 0;
        $history_items = [];

        foreach ($problems_map as $ev_id => $p_item) {
            if ($p_item['is_suppressed']) {
                $sup_cnt++;
            }
            if ($p_item['is_closed']) {
                $cls_cnt++;
            }
            if ($p_item['is_modified']) {
                $mod_cnt++;
            }

            usort($p_item['ack_steps'], static function (array $a, array $b): int {
                return $a['clock'] <=> $b['clock'];
            });

            // Build concise chronological step pills for this problem
            $step_groups = [];
            $has_close_pill = false;
            foreach ($p_item['ack_steps'] as $ast) {
                $pills = [];
                foreach ($ast['changes'] as $chg) {
                    $c_low = strtolower($chg);
                    $cls = 'k8s-tag-info';
                    if (strpos($c_low, 'suppress') !== false && strpos($c_low, 'unsuppress') === false) {
                        $cls = 'k8s-tag-warning';
                    }
                    elseif (strpos($c_low, 'close') !== false || strpos($c_low, 'unsuppress') !== false) {
                        $cls = 'k8s-tag-success';
                        if (strpos($c_low, 'close problem') !== false) {
                            $has_close_pill = true;
                            $chg = sprintf(_('Closed after %s'), DurationParser::formatSeconds((int) $p_item['closed_dur_sec']));
                        }
                    }
                    $pills[] = ['text' => $chg, 'cls' => $cls];
                }
                if (!empty($pills)) {
                    $step_groups[] = [
                        'clock' => $ast['clock'],
                        'time_short' => $ast['time_short'],
                        'pills' => $pills
                    ];
                }
            }

            if ($p_item['is_suppressed'] && empty($step_groups)) {
                $u = (int) $p_item['suppress_until'];
                $u_txt = ($u === 0) ? _('Suppressed (Indefinite)') : sprintf(_('Suppressed until %s'), date('Y-m-d H:i', $u));
                $step_groups[] = [
                    'clock' => $p_item['last_clock'],
                    'time_short' => date('H:i:s', (int) $p_item['last_clock']),
                    'pills' => [['text' => $u_txt, 'cls' => 'k8s-tag-warning']]
                ];
            }
            if ($p_item['is_closed'] && !$has_close_pill) {
                $rc = $p_item['r_clock'] > 0 ? $p_item['r_clock'] : $p_item['last_clock'];
                $step_groups[] = [
                    'clock' => $rc,
                    'time_short' => date('H:i:s', (int) $rc),
                    'pills' => [[
                        'text' => sprintf(_('Closed after %s'), DurationParser::formatSeconds((int) $p_item['closed_dur_sec'])),
                        'cls' => 'k8s-tag-success'
                    ]]
                ];
            }

            if ($p_item['is_closed']) {
                $state_label = _('Closed');
                $state_cls = 'status-healthy';
            }
            elseif ($p_item['is_suppressed']) {
                $state_label = _('Suppressed');
                $state_cls = 'status-warning';
            }
            elseif ($p_item['r_eventid'] > 0) {
                $state_label = _('Modified · Resolved');
                $state_cls = 'status-secondary';
            }
            else {
                $state_label = _('Modified');
                $state_cls = 'status-info';
            }

            $cats = [];
            if ($p_item['is_suppressed']) {
                $cats[] = 'suppressed';
            }
            if ($p_item['is_closed']) {
                $cats[] = 'closed';
            }
            if ($p_item['is_modified']) {
                $cats[] = 'modified';
            }

            // Determine parent cause/upstream event for Incident Grouping in History
            $ev_raw = $hydrated_hist[$ev_id];
            $parent_eid = (int) ($ev_raw['cause_eventid'] ?? 0);
            $parent_role_badge = _('[C] Cause');
            if ($parent_eid <= 0 && isset($active_parent_by_child[$ev_id])) {
                $parent_eid = (int) $active_parent_by_child[$ev_id];
                $parent_role_badge = $active_role_by_parent[$parent_eid] ?? _('Upstream');
            }
            elseif ($parent_eid <= 0 && isset($hist_topo_parents[$ev_id])) {
                $parent_eid = (int) $hist_topo_parents[$ev_id];
                $parent_role_badge = _('Upstream');
            }

            $p_item['last_formatted'] = $format_ts((int) $p_item['last_clock']);
            $p_item['last_full'] = date('Y-m-d H:i:s', (int) $p_item['last_clock']);
            $p_item['state_label'] = $state_label;
            $p_item['state_cls'] = $state_cls;
            $p_item['categories'] = $cats;
            $p_item['step_groups'] = $step_groups;
            $p_item['parent_eventid'] = $parent_eid;
            $p_item['parent_role_badge'] = ($parent_eid > 0) ? $parent_role_badge : '';
            $history_items[$ev_id] = $p_item;
        }

        uasort($history_items, static function (array $a, array $b): int {
            return ($b['last_clock'] <=> $a['last_clock']) ?: ($b['eventid'] <=> $a['eventid']);
        });

        // Assemble Incident Groups when problems belong to a Cause / Upstream parent
        $incident_buckets = [];
        $standalone_hist = [];
        $g_tags_cfg = ($rule && is_array($rule['group_by_tags'] ?? null)) ? $rule['group_by_tags'] : [];

        foreach ($history_items as $ev_id => $p_item) {
            $p_eid = (int) $p_item['parent_eventid'];
            if ($p_eid > 0 && isset($cause_lookup[$p_eid])) {
                if (!isset($incident_buckets[$p_eid])) {
                    $pev = $cause_lookup[$p_eid];
                    $p_obj = (int) ($pev['objectid'] ?? 0);
                    $p_resolved = ((int) ($pev['r_eventid'] ?? 0) > 0);
                    $scope_label = $active_group_by_child[$ev_id] ?? '';
                    if ($scope_label === '' && !empty($g_tags_cfg) && is_array($pev['tags'] ?? null)) {
                        $sp = [];
                        foreach ($g_tags_cfg as $gk) {
                            foreach ($pev['tags'] as $tg) {
                                if (($tg['tag'] ?? '') === $gk && ($tg['value'] ?? '') !== '') {
                                    $sp[] = $gk . ' = ' . $tg['value'];
                                    break;
                                }
                            }
                        }
                        if (!empty($sp)) {
                            $scope_label = implode(', ', $sp);
                        }
                    }
                    $incident_buckets[$p_eid] = [
                        'group_key' => 'parent_' . $p_eid,
                        'is_incident' => true,
                        'parent_eventid' => $p_eid,
                        'role_badge' => $p_item['parent_role_badge'] ?: _('Cause'),
                        'host' => (string) ($pev['host_label'] ?? ''),
                        'name' => (string) ($pev['name'] ?? ('#' . $p_eid)),
                        'severity' => (int) ($pev['severity'] ?? 4),
                        'is_resolved' => $p_resolved,
                        'state_label' => $p_resolved ? _('Resolved') : _('Open'),
                        'state_cls' => $p_resolved ? 'status-healthy' : 'status-critical',
                        'scope_label' => $scope_label,
                        'latest_clock' => (int) $p_item['last_clock'],
                        'problem_url' => 'zabbix.php?action=problem.view&filter_set=1'
                            . ($p_resolved ? '&show=2' : '')
                            . '&show_suppressed=1&show_symptoms=1'
                            . ($p_obj > 0 ? '&triggerids[]=' . $p_obj : ''),
                        'items' => []
                    ];
                }
                if ((int) $p_item['last_clock'] > $incident_buckets[$p_eid]['latest_clock']) {
                    $incident_buckets[$p_eid]['latest_clock'] = (int) $p_item['last_clock'];
                }
                $incident_buckets[$p_eid]['items'][] = $p_item;
            }
            else {
                $standalone_hist[] = $p_item;
            }
        }

        $has_history_groups = !empty($incident_buckets);
        $history_groups = array_values($incident_buckets);
        usort($history_groups, static function (array $a, array $b): int {
            return ($b['latest_clock'] <=> $a['latest_clock']) ?: ($b['parent_eventid'] <=> $a['parent_eventid']);
        });
        if ($has_history_groups && !empty($standalone_hist)) {
            $history_groups[] = [
                'group_key' => 'standalone',
                'is_incident' => false,
                'parent_eventid' => 0,
                'role_badge' => _('Standalone'),
                'host' => '',
                'name' => _('Standalone Affected Problems'),
                'severity' => 0,
                'is_resolved' => false,
                'state_label' => '',
                'state_cls' => '',
                'scope_label' => '',
                'latest_clock' => (int) ($standalone_hist[0]['last_clock'] ?? 0),
                'problem_url' => '',
                'items' => $standalone_hist
            ];
        }

        $all_cnt = count($history_items);
        $any_more = $suppressed_has_more || $closed_has_more || $modified_has_more;

        $history_counts = [
            'all' => $all_cnt,
            'suppressed' => $sup_cnt,
            'closed' => $cls_cnt,
            'modified' => $mod_cnt,
            'suppressed_has_more' => $suppressed_has_more,
            'closed_has_more' => $closed_has_more,
            'modified_has_more' => $modified_has_more,
            'all_display' => $any_more ? ($all_cnt . '+') : (string) $all_cnt,
            'suppressed_display' => $suppressed_has_more ? ($sup_cnt . '+') : (string) $sup_cnt,
            'closed_display' => $closed_has_more ? ($cls_cnt . '+') : (string) $cls_cnt,
            'modified_display' => $modified_has_more ? ($mod_cnt . '+') : (string) $mod_cnt
        ];

        return [
            'rule' => $rule,
            'windows' => $windows,
            'window_context' => $window_context,
            'history' => $history,
            'history_items' => array_values($history_items),
            'history_groups' => $history_groups,
            'has_history_groups' => $has_history_groups,
            'history_counts' => $history_counts,
            'range_sec' => $range_sec
        ];
    }

    /**
     * Save (create or update) a CEP rule strictly through native API::CepRule()->create() / update().
     *
     * @param array $rule Normalized CEP rule definition.
     * @return int Saved cep_ruleid.
     */
    public static function saveRule(array $rule): int {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }

        $cep_ruleid = (int) ($rule['cep_ruleid'] ?? 0);
        $all_meta = self::unwrapApiResult(
            API::CepRule()->get([
                'output' => ['cep_ruleid', 'sortorder', 'status', 'description'],
                'sortfield' => ['sortorder', 'cep_ruleid'],
                'sortorder' => 'ASC'
            ]),
            _('Failed to load existing CEP rules from Zabbix API.')
        );

        $existing_row = null;
        $other_rows = [];
        foreach ($all_meta as $mrow) {
            $mid = (int) $mrow['cep_ruleid'];
            if ($cep_ruleid > 0 && $mid === $cep_ruleid) {
                $existing_row = $mrow;
            }
            else {
                $other_rows[] = [
                    'cep_ruleid' => $mid,
                    'sortorder' => (int) $mrow['sortorder']
                ];
            }
        }
        $is_new = ($existing_row === null);

        $clean_desc = array_key_exists('description', $rule)
            ? (string) $rule['description']
            : ($existing_row !== null
                ? self::decodeRuleDescription((string) ($existing_row['description'] ?? ''))['clean_description']
                : '');

        $scenario_type = (string) ($rule['scenario_type'] ?? 'pro');
        $wizard_meta = (string) ($rule['wizard_meta'] ?? '');
        $encoded_description = self::encodeRuleDescription($clean_desc, $scenario_type, $wizard_meta);

        $requested_sortorder = isset($rule['sortorder']) ? (int) $rule['sortorder'] : -1;
        if ($requested_sortorder >= 0) {
            $target_pos = max(0, min(count($other_rows), $requested_sortorder));
        }
        elseif (!$is_new) {
            $target_pos = max(0, min(count($other_rows), (int) ($existing_row['sortorder'] ?? count($other_rows))));
        }
        else {
            $target_pos = count($other_rows);
        }

        $status = isset($rule['status'])
            ? (int) $rule['status']
            : ($existing_row !== null ? (int) $existing_row['status'] : Constants::RULE_STATUS_ENABLED);

        $api_payload = self::buildApiRulePayload(
            $rule,
            $is_new ? 0 : $cep_ruleid,
            $encoded_description,
            $target_pos,
            $status
        );

        if ($is_new) {
            $created = self::unwrapApiResult(
                API::CepRule()->create([$api_payload]),
                _('Failed to create CEP rule via Zabbix API.')
            );
            $cep_ruleid = (int) ($created['cep_ruleids'][0] ?? 0);
        }
        else {
            self::unwrapApiResult(
                API::CepRule()->update([$api_payload]),
                _('Failed to update CEP rule via Zabbix API.')
            );
        }

        // Splice rule into exact $target_pos and update shifted sibling sortorders strictly via API::CepRule()->update()
        $other_ids = array_column($other_rows, 'cep_ruleid');
        $old_sort_by_id = array_column($other_rows, 'sortorder', 'cep_ruleid');
        array_splice($other_ids, $target_pos, 0, [$cep_ruleid]);

        $sort_updates = [];
        foreach ($other_ids as $idx => $rid) {
            if ($rid === $cep_ruleid) {
                continue;
            }
            if (($old_sort_by_id[$rid] ?? -1) !== $idx) {
                $sort_updates[] = [
                    'cep_ruleid' => (string) $rid,
                    'sortorder' => $idx
                ];
            }
        }
        if (!empty($sort_updates)) {
            self::unwrapApiResult(
                API::CepRule()->update($sort_updates),
                _('Failed to update CEP pipeline sort order via Zabbix API.')
            );
        }

        return $cep_ruleid;
    }

    /**
     * Clone an existing CEP rule via native API::CepRule()->create(), placing the disabled copy directly below it.
     */
    public static function cloneRule(int $cep_ruleid): int {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }

        $source = self::getRuleById($cep_ruleid, false);
        if ($source === null) {
            throw new \RuntimeException(_('Source rule not found.'));
        }

        $all_names = self::unwrapApiResult(
            API::CepRule()->get(['output' => ['name']]),
            _('Failed to query existing CEP rule names.')
        );
        $existing_names = [];
        foreach ($all_names as $nrow) {
            $existing_names[strtolower((string) ($nrow['name'] ?? ''))] = true;
        }

        $base_name = trim((string) $source['name']);
        $candidate = $base_name . ' (Copy)';
        $suffix = 2;
        while (isset($existing_names[strtolower($candidate)])) {
            $candidate = $base_name . ' (Copy ' . $suffix . ')';
            $suffix++;
        }

        $copy = $source;
        $copy['cep_ruleid'] = 0;
        $copy['name'] = $candidate;
        $copy['status'] = Constants::RULE_STATUS_DISABLED;
        $copy['sortorder'] = ((int) ($source['sortorder'] ?? 0)) + 1;

        if (!empty($copy['wizard_meta'])) {
            $meta = json_decode((string) $copy['wizard_meta'], true);
            if (is_array($meta)) {
                $meta['inputs'] = is_array($meta['inputs'] ?? null) ? $meta['inputs'] : [];
                $meta['inputs']['cep_ruleid'] = 0;
                $meta['inputs']['name'] = $candidate;
                $meta['inputs']['status'] = Constants::RULE_STATUS_DISABLED;
                $copy['wizard_meta'] = (string) json_encode($meta, JSON_UNESCAPED_SLASHES);
            }
        }

        return self::saveRule($copy);
    }

    /**
     * Reorder rules according to an ordered array of cep_ruleid integers (0, 1, 2, ...) via API::CepRule()->update().
     *
     * @param array<int> $ordered_ids Ordered rule IDs.
     */
    public static function reorderRules(array $ordered_ids): void {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }

        $clean_ids = [];
        foreach ($ordered_ids as $raw_id) {
            $id = (int) $raw_id;
            if ($id > 0 && !in_array($id, $clean_ids, true)) {
                $clean_ids[] = $id;
            }
        }

        $all_meta = self::unwrapApiResult(
            API::CepRule()->get([
                'output' => ['cep_ruleid', 'sortorder'],
                'sortfield' => ['sortorder', 'cep_ruleid'],
                'sortorder' => 'ASC'
            ]),
            _('Failed to fetch CEP rule order from Zabbix API.')
        );

        $current_sort = [];
        foreach ($all_meta as $row) {
            $rid = (int) $row['cep_ruleid'];
            $current_sort[$rid] = (int) $row['sortorder'];
            if ($rid > 0 && !in_array($rid, $clean_ids, true)) {
                $clean_ids[] = $rid;
            }
        }

        $updates = [];
        foreach ($clean_ids as $idx => $id) {
            if (!isset($current_sort[$id])) {
                continue;
            }
            if ($current_sort[$id] !== $idx) {
                $updates[] = [
                    'cep_ruleid' => (string) $id,
                    'sortorder' => $idx
                ];
            }
        }

        if (!empty($updates)) {
            self::unwrapApiResult(
                API::CepRule()->update($updates),
                _('Failed to reorder CEP rules via Zabbix API.')
            );
        }
    }

    /**
     * Ensure all rules have contiguous sortorder (0, 1, 2, ...) without duplicates via API::CepRule()->update().
     */
    public static function normalizeSortOrder(): void {
        if (!self::isCepSchemaAvailable()) {
            return;
        }

        $all_meta = API::CepRule()->get([
            'output' => ['cep_ruleid', 'sortorder'],
            'sortfield' => ['sortorder', 'cep_ruleid'],
            'sortorder' => 'ASC'
        ]);
        if ($all_meta === false || !is_array($all_meta)) {
            if (function_exists('get_and_clear_messages')) {
                get_and_clear_messages();
            }
            return;
        }

        $updates = [];
        foreach (array_values($all_meta) as $idx => $row) {
            $id = (int) $row['cep_ruleid'];
            if ((int) $row['sortorder'] !== $idx) {
                $updates[] = [
                    'cep_ruleid' => (string) $id,
                    'sortorder' => $idx
                ];
            }
        }

        if (!empty($updates)) {
            self::unwrapApiResult(
                API::CepRule()->update($updates),
                _('Failed to normalize CEP pipeline sort order via Zabbix API.')
            );
        }
    }

    /**
     * Toggle rule status (0 = Enabled, 1 = Disabled) strictly via native API::CepRule()->update().
     */
    public static function toggleRuleStatus(int $cep_ruleid, int $status): void {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }
        $st = ($status === Constants::RULE_STATUS_DISABLED) ? Constants::RULE_STATUS_DISABLED : Constants::RULE_STATUS_ENABLED;
        self::unwrapApiResult(
            API::CepRule()->update([[
                'cep_ruleid' => (string) $cep_ruleid,
                'status' => $st
            ]]),
            _('Failed to toggle CEP rule status via Zabbix API.')
        );
    }

    /**
     * Delete a CEP rule strictly via native API::CepRule()->delete() and re-normalize pipeline sortorder.
     */
    public static function deleteRule(int $cep_ruleid): void {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }
        $id = (int) $cep_ruleid;

        try {
            self::resetRuleWindows($id);
        }
        catch (\Throwable $e) {
            // Best-effort runtime window reset prior to rule deletion
        }

        self::unwrapApiResult(
            API::CepRule()->delete([(string) $id]),
            _('Failed to delete CEP rule via Zabbix API.')
        );
        self::normalizeSortOrder();
    }

    /**
     * Batch-toggle rule status via a single native API::CepRule()->update() call.
     *
     * @param array<int> $cep_ruleids
     * @param int        $status
     * @return int Number of updated rules.
     */
    public static function bulkToggleRuleStatus(array $cep_ruleids, int $status): int {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }
        $clean_ids = self::sanitizeRuleIdList($cep_ruleids);
        if (empty($clean_ids)) {
            return 0;
        }
        $st = ($status === Constants::RULE_STATUS_DISABLED) ? Constants::RULE_STATUS_DISABLED : Constants::RULE_STATUS_ENABLED;
        $updates = [];
        foreach ($clean_ids as $id) {
            $updates[] = [
                'cep_ruleid' => (string) $id,
                'status' => $st
            ];
        }
        self::unwrapApiResult(
            API::CepRule()->update($updates),
            _('Failed to bulk update CEP rule status via Zabbix API.')
        );
        return count($updates);
    }

    /**
     * Batch-delete CEP rules via a single native API::CepRule()->delete() call and normalize sortorder once.
     *
     * @param array<int> $cep_ruleids
     * @return int Number of deleted rules.
     */
    public static function bulkDeleteRules(array $cep_ruleids): int {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }
        $clean_ids = self::sanitizeRuleIdList($cep_ruleids);
        if (empty($clean_ids)) {
            return 0;
        }
        foreach ($clean_ids as $id) {
            try {
                self::resetRuleWindows($id);
            }
            catch (\Throwable $e) {
                // Best-effort runtime window reset prior to rule deletion
            }
        }
        self::unwrapApiResult(
            API::CepRule()->delete(array_map('strval', $clean_ids)),
            _('Failed to bulk delete CEP rules via Zabbix API.')
        );
        self::normalizeSortOrder();
        return count($clean_ids);
    }

    /**
     * Batch-reset active time windows for multiple rules via native API::CepRule()->resettimewindows().
     *
     * @param array<int> $cep_ruleids
     * @return int Number of rules whose windows were reset.
     */
    public static function bulkResetRuleWindows(array $cep_ruleids): int {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }
        $clean_ids = self::sanitizeRuleIdList($cep_ruleids);
        $reset_count = 0;
        foreach ($clean_ids as $id) {
            if (self::resetRuleWindows($id, false)) {
                $reset_count++;
            }
        }
        return $reset_count;
    }

    /**
     * Sanitize a list of cep_ruleids into unique positive integers.
     *
     * @param array<mixed> $raw_ids
     * @return array<int>
     */
    private static function sanitizeRuleIdList(array $raw_ids): array {
        $out = [];
        foreach ($raw_ids as $raw) {
            $id = (int) $raw;
            if ($id > 0 && !in_array($id, $out, true)) {
                $out[] = $id;
            }
        }
        return $out;
    }

    /**
     * Reset active time windows for a specific rule strictly via native API::CepRule()->resettimewindows().
     */
    public static function resetRuleWindows(int $cep_ruleid, bool $throw_on_error = false): bool {
        if (!self::isCepSchemaAvailable()) {
            throw new \RuntimeException(_('Zabbix 8.0 Event Processing (CEP) database schema is required.'));
        }
        $id = (int) $cep_ruleid;

        $res = API::CepRule()->resettimewindows(['cep_ruleid' => (string) $id]);
        if ($res !== false && is_array($res)) {
            return true;
        }
        if ($throw_on_error) {
            self::unwrapApiResult($res, _('Failed to reset active time windows via Zabbix API.'));
        }
        if (function_exists('get_and_clear_messages')) {
            get_and_clear_messages();
        }
        return false;
    }

    /**
     * Format human-readable target conditions summary for a rule row in the Execution Pipeline Table.
     */
    public static function formatRuleConditionsSummary(array $rule): string {
        $conditions = $rule['conditions'] ?? [];
        if (empty($conditions)) {
            return _('All incoming problems');
        }

        $hosts = self::getHostMap();
        $groups = self::getHostGroupMap();
        $severities = Constants::getSeverityLabels();
        $op_symbols = [
            Constants::OP_EQUALS => '=',
            Constants::OP_NOT_EQUALS => '!=',
            Constants::OP_CONTAINS => _('contains'),
            Constants::OP_NOT_CONTAINS => _('not contains'),
            Constants::OP_IN => _('in'),
            Constants::OP_GTE => '>=',
            Constants::OP_LTE => '<=',
            Constants::OP_NOT_IN => _('not in')
        ];

        $parts = [];
        foreach ($conditions as $c) {
            $type = (int) ($c['type'] ?? 0);
            $op = $op_symbols[(int) ($c['operator'] ?? 0)] ?? '=';
            $tag = (string) ($c['tag'] ?? '');
            $val = (string) ($c['value'] ?? '');
            $gid = (int) ($c['groupid'] ?? 0);
            $hid = (int) ($c['hostid'] ?? 0);

            switch ($type) {
                case Constants::COND_HOST_GROUP:
                    $gname = ($val !== '') ? $val : ($groups[$gid] ?? ('#' . $gid));
                    $parts[] = sprintf(_('Host group %s %s'), $op, $gname);
                    break;
                case Constants::COND_HOST:
                    $hname = ($val !== '') ? $val : ($hosts[$hid] ?? ('#' . $hid));
                    $parts[] = sprintf(_('Host %s %s'), $op, $hname);
                    break;
                case Constants::COND_EVENT_NAME:
                    $parts[] = sprintf(_('Problem %s "%s"'), $op, $val);
                    break;
                case Constants::COND_TAG_NAME:
                    $parts[] = sprintf(_('Tag %s %s'), $op, $tag);
                    break;
                case Constants::COND_TAG_VALUE:
                    $parts[] = sprintf(_('Tag: %s %s %s'), $tag, $op, $val);
                    break;
                case Constants::COND_SEVERITY:
                    $sname = $severities[(int) $val] ?? $val;
                    $parts[] = sprintf(_('Severity %s %s'), $op, $sname);
                    break;
                case Constants::COND_TIME_PERIOD:
                    $parts[] = sprintf(_('Time period %s %s'), $op, $val);
                    break;
            }
        }

        return implode(' · ', $parts);
    }

    /**
     * Format human-readable Group By summary for a rule.
     * Returns empty string when stateless or ungrouped so the UI omits the sub-label cleanly.
     */
    public static function formatGroupBySummary(array $rule): string {
        if ((int) ($rule['window_mode'] ?? 0) === Constants::WINDOW_NONE) {
            return '';
        }

        $items = [];
        if (!empty($rule['group_by_host'])) {
            $items[] = _('Host');
        }
        if (!empty($rule['group_by_group'])) {
            $items[] = _('Host group');
        }
        if (!empty($rule['group_by_tags']) && is_array($rule['group_by_tags'])) {
            foreach ($rule['group_by_tags'] as $t) {
                $items[] = sprintf(_('Tag (%s)'), $t);
            }
        }

        return empty($items) ? '' : sprintf(_('Group by: %s'), implode(', ', $items));
    }

    /**
     * Map native Zabbix 8.0 cep_rule_window.type to UI Constants::WINDOW_*.
     */
    private static function mapDbWindowTypeToUi(int $db_type): int {
        return match ($db_type) {
            self::ZBX8_WINDOW_SIMPLE_MULTIPLE => Constants::WINDOW_SIMPLE_MULTI,
            self::ZBX8_WINDOW_SIMPLE_ONCE => Constants::WINDOW_SIMPLE_ONCE,
            self::ZBX8_WINDOW_CAUSE_SYMPTOM => Constants::WINDOW_CAUSE_SYMPTOMS,
            self::ZBX8_WINDOW_PATTERN_MATCH => Constants::WINDOW_PATTERN,
            default => Constants::WINDOW_NONE
        };
    }

    /**
     * Map UI Constants::WINDOW_* to native Zabbix 8.0 cep_rule_window.type.
     */
    private static function mapUiWindowModeToDb(int $ui_mode): int {
        return match ($ui_mode) {
            Constants::WINDOW_SIMPLE_MULTI => self::ZBX8_WINDOW_SIMPLE_MULTIPLE,
            Constants::WINDOW_SIMPLE_ONCE => self::ZBX8_WINDOW_SIMPLE_ONCE,
            Constants::WINDOW_CAUSE_SYMPTOMS => self::ZBX8_WINDOW_CAUSE_SYMPTOM,
            Constants::WINDOW_PATTERN => self::ZBX8_WINDOW_PATTERN_MATCH,
            default => self::ZBX8_WINDOW_NONE
        };
    }

    /**
     * Map a native API::CepRule()->get() rule filter condition object to UI condition array.
     */
    private static function mapApiConditionToUi(array $row, int $idx): array {
        static $hosts_by_name = null;
        static $groups_by_name = null;

        $db_type = (int) ($row['type'] ?? self::ZBX8_COND_EVENT_TAG_VALUE);
        $op = (int) ($row['operator'] ?? Constants::OP_EQUALS);
        $formulaid = !empty($row['formulaid']) ? (string) $row['formulaid'] : Constants::indexToFormulaId($idx);

        if ($db_type === self::ZBX8_COND_HOST_GROUP_NAME) {
            if ($groups_by_name === null) {
                $groups_by_name = array_flip(self::getHostGroupMap());
            }
            return [
                'type' => Constants::COND_HOST_GROUP,
                'operator' => ($op > 7) ? Constants::OP_EQUALS : $op,
                'tag' => '',
                'value' => (string) ($row['host_group_name'] ?? ''),
                'groupid' => (int) ($groups_by_name[(string) ($row['host_group_name'] ?? '')] ?? 0),
                'hostid' => 0,
                'formulaid' => $formulaid
            ];
        }

        if ($db_type === self::ZBX8_COND_HOST_VISIBLE_NAME) {
            if ($hosts_by_name === null) {
                $hosts_by_name = array_flip(self::getHostMap());
            }
            return [
                'type' => Constants::COND_HOST,
                'operator' => ($op > 7) ? Constants::OP_EQUALS : $op,
                'tag' => '',
                'value' => (string) ($row['host_name'] ?? ''),
                'groupid' => 0,
                'hostid' => (int) ($hosts_by_name[(string) ($row['host_name'] ?? '')] ?? 0),
                'formulaid' => $formulaid
            ];
        }

        return match ($db_type) {
            self::ZBX8_COND_EVENT_NAME => [
                'type' => Constants::COND_EVENT_NAME,
                'operator' => ($op > 7) ? Constants::OP_CONTAINS : $op,
                'tag' => '',
                'value' => (string) ($row['event_name'] ?? ''),
                'groupid' => 0,
                'hostid' => 0,
                'formulaid' => $formulaid
            ],
            self::ZBX8_COND_EVENT_TAG => [
                'type' => Constants::COND_TAG_NAME,
                'operator' => ($op <= 3) ? $op : Constants::OP_EQUALS,
                'tag' => (string) ($row['tag'] ?? ''),
                'value' => '',
                'groupid' => 0,
                'hostid' => 0,
                'formulaid' => $formulaid
            ],
            self::ZBX8_COND_SEVERITY => [
                'type' => Constants::COND_SEVERITY,
                'operator' => ($op > 7) ? Constants::OP_EQUALS : $op,
                'tag' => '',
                'value' => (string) ($row['severity'] ?? 0),
                'groupid' => 0,
                'hostid' => 0,
                'formulaid' => $formulaid
            ],
            self::ZBX8_COND_TIME_PERIOD => [
                'type' => Constants::COND_TIME_PERIOD,
                'operator' => in_array($op, [Constants::OP_IN, Constants::OP_NOT_IN], true) ? $op : Constants::OP_IN,
                'tag' => '',
                'value' => (string) ($row['time_period'] ?? ''),
                'groupid' => 0,
                'hostid' => 0,
                'formulaid' => $formulaid
            ],
            default => [
                'type' => Constants::COND_TAG_VALUE,
                'operator' => ($op > 7) ? Constants::OP_EQUALS : $op,
                'tag' => (string) ($row['tag'] ?? ''),
                'value' => (string) ($row['tag_value'] ?? ''),
                'groupid' => 0,
                'hostid' => 0,
                'formulaid' => $formulaid
            ]
        };
    }

    /**
     * Build a complete API::CepRule() create/update payload strictly adhering to CCepRule validation rules.
     */
    private static function buildApiRulePayload(
        array $rule,
        int $cep_ruleid,
        string $encoded_description,
        int $sortorder,
        int $status
    ): array {
        $name = trim((string) ($rule['name'] ?? 'Untitled CEP Rule'));
        if ($name === '') {
            $name = 'Untitled CEP Rule';
        }
        $stop = ((int) ($rule['stop'] ?? Constants::FLOW_STOP) === Constants::FLOW_STOP)
            ? Constants::FLOW_STOP
            : Constants::FLOW_CONTINUE;

        $ui_window_mode = (int) ($rule['window_mode'] ?? Constants::WINDOW_NONE);
        $db_window_type = self::mapUiWindowModeToDb($ui_window_mode);

        $hosts_map = self::getHostMap();
        $groups_map = self::getHostGroupMap();

        $raw_evaltype = (int) ($rule['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $raw_formula = trim((string) ($rule['formula'] ?? ''));
        $raw_conditions = is_array($rule['conditions'] ?? null) ? array_values($rule['conditions']) : [];

        $use_custom_formula = ($raw_evaltype === Constants::EVAL_TYPE_EXPRESSION && $raw_formula !== '' && !empty($raw_conditions));
        $api_evaltype = $use_custom_formula
            ? Constants::EVAL_TYPE_EXPRESSION
            : (in_array($raw_evaltype, [0, 1, 2], true) ? $raw_evaltype : Constants::EVAL_TYPE_AND_OR);

        $api_conditions = [];
        foreach ($raw_conditions as $idx => $cond) {
            if (!is_array($cond)) {
                continue;
            }
            $mapped_c = self::mapUiConditionToApi($cond, $hosts_map, $groups_map);
            if ($use_custom_formula) {
                $fid = strtoupper(trim((string) ($cond['formulaid'] ?? '')));
                $mapped_c['formulaid'] = preg_match('/^[A-Z]+$/', $fid) ? $fid : Constants::indexToFormulaId($idx);
            }
            $api_conditions[] = $mapped_c;
        }

        $filter = [
            'evaltype' => $api_evaltype,
            'formula' => $use_custom_formula ? $raw_formula : '',
            'conditions' => $api_conditions
        ];

        $payload = [
            'name' => $name,
            'description' => $encoded_description,
            'status' => ($status === Constants::RULE_STATUS_DISABLED) ? Constants::RULE_STATUS_DISABLED : Constants::RULE_STATUS_ENABLED,
            'stop' => $stop,
            'sortorder' => max(0, $sortorder),
            'window_type' => $db_window_type,
            'filter' => $filter
        ];
        if ($cep_ruleid > 0) {
            $payload['cep_ruleid'] = (string) $cep_ruleid;
        }

        if ($db_window_type !== self::ZBX8_WINDOW_NONE) {
            $duration = trim((string) ($rule['duration'] ?? '5m'));
            if ($duration === '' || $duration === '0') {
                $duration = '5m';
            }
            $raw_capacity = trim((string) ($rule['capacity'] ?? '0'));
            $capacity = DurationParser::isMacro($raw_capacity)
                ? $raw_capacity
                : max(0, min(2147483647, (int) $raw_capacity));
            $group_by_host = ((int) ($rule['group_by_host'] ?? 0) === 1) ? 1 : 0;
            $group_by_group = ((int) ($rule['group_by_group'] ?? 0) === 1) ? 1 : 0;

            $raw_tags = is_array($rule['group_by_tags'] ?? null) ? $rule['group_by_tags'] : [];
            $clean_tags = [];
            foreach ($raw_tags as $t) {
                $t = trim((string) $t);
                if ($t !== '' && !in_array($t, $clean_tags, true)) {
                    $clean_tags[] = $t;
                }
            }
            $group_by_tags_flag = !empty($clean_tags) ? 1 : 0;

            $script = '';
            if ($db_window_type === self::ZBX8_WINDOW_PATTERN_MATCH) {
                $script = trim((string) ($rule['script'] ?? ''));
            }

            $payload['window'] = [
                'duration' => $duration,
                'capacity' => $capacity,
                'group_by_host_group' => $group_by_group,
                'group_by_host' => $group_by_host,
                'group_by_tags' => $group_by_tags_flag,
                'tags' => ($group_by_tags_flag === 1) ? array_values($clean_tags) : [],
                'event_count_tag' => ($db_window_type === self::ZBX8_WINDOW_CAUSE_SYMPTOM)
                    ? trim((string) ($rule['event_count_tag'] ?? ''))
                    : '',
                'script' => $script
            ];
        }

        // Build & sort operations strictly according to CCepRuleHelper::EXECUTE_WHEN_ORDER: [0, 1, 2, 5, 3, 4]
        $raw_ops = is_array($rule['operations'] ?? null) ? array_values($rule['operations']) : [];
        if ($db_window_type === self::ZBX8_WINDOW_NONE) {
            $raw_ops = array_values(array_filter($raw_ops, static function ($op): bool {
                return is_array($op) && (int) ($op['execute_when'] ?? 0) === Constants::EXEC_EVENT_OCCURRED;
            }));
        }

        $order_list = (class_exists('CCepRuleHelper') && defined('CCepRuleHelper::EXECUTE_WHEN_ORDER'))
            ? \CCepRuleHelper::EXECUTE_WHEN_ORDER
            : [
                self::ZBX8_WHEN_EVENT_OCCURRED,
                self::ZBX8_WHEN_EVENT_ADDED,
                self::ZBX8_WHEN_EVENT_EVICTED,
                self::ZBX8_WHEN_EVENT_CLOSED,
                self::ZBX8_WHEN_WINDOW_CLOSED,
                self::ZBX8_WHEN_PATTERN_MATCHED
            ];
        $exec_order_rank = array_flip($order_list);

        $mapped_ops = [];
        foreach ($raw_ops as $orig_idx => $op) {
            if (!is_array($op)) {
                continue;
            }
            $api_op = self::mapUiOperationToApi($op, $db_window_type);
            $mapped_ops[] = [
                'orig_idx' => $orig_idx,
                'rank' => $exec_order_rank[$api_op['execute_when']] ?? 99,
                'api_op' => $api_op
            ];
        }

        usort($mapped_ops, static function (array $a, array $b): int {
            return ($a['rank'] <=> $b['rank']) ?: ($a['orig_idx'] <=> $b['orig_idx']);
        });

        $final_ops = [];
        foreach ($mapped_ops as $op_idx => $entry) {
            $api_op = $entry['api_op'];
            $api_op['sortorder'] = $op_idx;
            $final_ops[] = $api_op;
        }
        $payload['operations'] = $final_ops;

        return $payload;
    }

    /**
     * Map a UI rule condition array to an API::CepRule() filter condition object.
     */
    private static function mapUiConditionToApi(array $cond, array $hosts_map, array $groups_map): array {
        $ui_type = (int) ($cond['type'] ?? Constants::COND_TAG_VALUE);
        $op = (int) ($cond['operator'] ?? Constants::OP_EQUALS);
        $tag = trim((string) ($cond['tag'] ?? ''));
        $val = trim((string) ($cond['value'] ?? ''));
        $gid = (int) ($cond['groupid'] ?? 0);
        $hid = (int) ($cond['hostid'] ?? 0);

        switch ($ui_type) {
            case Constants::COND_HOST_GROUP:
                return [
                    'type' => self::ZBX8_COND_HOST_GROUP_NAME,
                    'operator' => in_array($op, [0, 1, 2, 3], true) ? $op : Constants::OP_EQUALS,
                    'host_group_name' => ($val !== '')
                        ? $val
                        : (($gid > 0 && isset($groups_map[$gid])) ? $groups_map[$gid] : '')
                ];

            case Constants::COND_HOST:
                return [
                    'type' => self::ZBX8_COND_HOST_VISIBLE_NAME,
                    'operator' => in_array($op, [0, 1, 2, 3], true) ? $op : Constants::OP_EQUALS,
                    'host_name' => ($val !== '')
                        ? $val
                        : (($hid > 0 && isset($hosts_map[$hid])) ? $hosts_map[$hid] : '')
                ];

            case Constants::COND_EVENT_NAME:
                return [
                    'type' => self::ZBX8_COND_EVENT_NAME,
                    'operator' => in_array($op, [0, 1, 2, 3], true) ? $op : Constants::OP_CONTAINS,
                    'event_name' => $val
                ];

            case Constants::COND_TAG_NAME:
                return [
                    'type' => self::ZBX8_COND_EVENT_TAG,
                    'operator' => in_array($op, [0, 1, 2, 3], true) ? $op : Constants::OP_EQUALS,
                    'tag' => ($tag !== '') ? $tag : $val
                ];

            case Constants::COND_SEVERITY:
                return [
                    'type' => self::ZBX8_COND_SEVERITY,
                    'operator' => in_array($op, [0, 1, 5, 6], true) ? $op : Constants::OP_EQUALS,
                    'severity' => max(0, min(5, (int) $val))
                ];

            case Constants::COND_TIME_PERIOD:
                return [
                    'type' => self::ZBX8_COND_TIME_PERIOD,
                    'operator' => in_array($op, [4, 7], true) ? $op : Constants::OP_IN,
                    'time_period' => $val
                ];

            case Constants::COND_TAG_VALUE:
            default:
                $safe_op = in_array($op, [0, 1, 2, 3, 5, 6], true) ? $op : Constants::OP_EQUALS;
                return [
                    'type' => self::ZBX8_COND_EVENT_TAG_VALUE,
                    'operator' => $safe_op,
                    'tag' => $tag,
                    'tag_value' => $val
                ];
        }
    }

    /**
     * Deserialize a native API::CepRule()->get() operation object to UI operation array
     * preserving scope, Triggering Event Conditions (filter), and Target Events Filter (scope_filter)
     * as well as bidirectional (type, operator) 10/11 state mapping (Sections 1.2 & 1.3).
     */
    private static function mapApiOperationToUi(array $row): array {
        $db_when = (int) ($row['execute_when'] ?? self::ZBX8_WHEN_EVENT_OCCURRED);
        $ui_when = in_array($db_when, [0, 1, 2, 3, 4, 5], true) ? $db_when : Constants::EXEC_EVENT_OCCURRED;

        $db_type = (int) ($row['type'] ?? self::ZBX8_OP_SET_TAG);
        $ui_action = Constants::ACTION_SET_TAG;
        $tag = (string) ($row['tag'] ?? '');
        $new_tag = '';
        $val = (string) ($row['tag_value'] ?? '');
        $sev = (int) ($row['severity'] ?? 0);

        switch ($db_type) {
            case self::ZBX8_OP_DISCARD:
                $ui_action = Constants::ACTION_DISCARD;
                break;
            case self::ZBX8_OP_CLOSE_EVENT:
                $ui_action = Constants::ACTION_CLOSE;
                break;
            case self::ZBX8_OP_CLOSE_WINDOW:
                $ui_action = Constants::ACTION_CLOSE_WINDOW;
                break;
            case self::ZBX8_OP_SUPPRESS:
                $ui_action = Constants::ACTION_SUPPRESS;
                $val = (string) ($row['suppress_duration'] ?? '0');
                break;
            case self::ZBX8_OP_UNSUPPRESS:
                $ui_action = Constants::ACTION_UNSUPPRESS;
                break;
            case self::ZBX8_OP_ADD_TAG:
                $ui_action = Constants::ACTION_ADD_TAG;
                break;
            case self::ZBX8_OP_SET_TAG:
                $ui_action = Constants::ACTION_SET_TAG;
                break;
            case self::ZBX8_OP_SET_TAG_VALUE:
                $ui_action = Constants::ACTION_SET_TAG_VALUE;
                break;
            case self::ZBX8_OP_INCREASE_TAG_VALUE:
                $ui_action = Constants::ACTION_INCREASE_TAG_VALUE;
                $val = '';
                break;
            case self::ZBX8_OP_DECREASE_TAG_VALUE:
                $ui_action = Constants::ACTION_DECREASE_TAG_VALUE;
                $val = '';
                break;
            case self::ZBX8_OP_RENAME_TAG:
                $ui_action = Constants::ACTION_RENAME_TAG;
                $new_tag = (string) ($row['new_tag'] ?? '');
                $val = '';
                break;
            case self::ZBX8_OP_REMOVE_TAG:
                $ui_action = Constants::ACTION_REMOVE_TAG;
                $val = '';
                break;
            case self::ZBX8_OP_SET_SEVERITY:
                $ui_action = Constants::ACTION_SET_SEVERITY;
                break;
            case self::ZBX8_OP_INCREASE_SEVERITY:
                $ui_action = Constants::ACTION_INCREASE_SEVERITY;
                break;
            case self::ZBX8_OP_DECREASE_SEVERITY:
                $ui_action = Constants::ACTION_DECREASE_SEVERITY;
                break;
            case self::ZBX8_OP_SET_NAME:
                $ui_action = Constants::ACTION_SET_NAME;
                $val = (string) ($row['event_name'] ?? '');
                break;
            case self::ZBX8_OP_CLONE_FIRST:
                $ui_action = Constants::ACTION_CLONE_FIRST;
                break;
            case self::ZBX8_OP_CLONE_LAST:
                $ui_action = Constants::ACTION_CLONE_LAST;
                break;
            default:
                $ui_action = Constants::ACTION_SET_TAG;
                break;
        }

        $raw_scope = isset($row['scope']) ? (int) $row['scope'] : Constants::SCOPE_CURRENT;
        $scope = Constants::normalizeScopeForHook($ui_when, $raw_scope);

        $api_filter = is_array($row['filter'] ?? null) ? $row['filter'] : [];
        $api_scope_filter = is_array($row['scope_filter'] ?? null) ? $row['scope_filter'] : [];

        $filter_evaltype = (int) ($api_filter['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $filter_formula = (string) ($api_filter['formula'] ?? '');
        $scope_evaltype = (int) ($api_scope_filter['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $scope_formula = (string) ($api_scope_filter['formula'] ?? '');

        $filter_conds = [];
        if (is_array($api_filter['conditions'] ?? null)) {
            foreach (array_values($api_filter['conditions']) as $fc_idx => $fc) {
                if (is_array($fc)) {
                    $filter_conds[] = self::mapApiOpConditionToUi($fc, $fc_idx);
                }
            }
        }

        $scope_conds = [];
        if (is_array($api_scope_filter['conditions'] ?? null)) {
            foreach (array_values($api_scope_filter['conditions']) as $sc_idx => $sc) {
                if (is_array($sc)) {
                    $scope_conds[] = self::mapApiOpConditionToUi($sc, $sc_idx);
                }
            }
        }

        // Heal legacy pre-fix rules where Window closed (3) or Pattern matched (4) stored target conditions in op.filter
        if (($ui_when === Constants::EXEC_WINDOW_CLOSED || $ui_when === Constants::EXEC_PATTERN_MATCHED)
                && empty($scope_conds) && !empty($filter_conds)) {
            $scope_conds = $filter_conds;
            $scope_evaltype = $filter_evaltype;
            $scope_formula = $filter_formula;
            $filter_conds = [];
            $filter_evaltype = Constants::EVAL_TYPE_AND_OR;
            $filter_formula = '';
        }

        if ($scope === Constants::SCOPE_CURRENT) {
            $scope_conds = [];
            $scope_evaltype = Constants::EVAL_TYPE_AND_OR;
            $scope_formula = '';
        }

        return [
            'sortorder' => (int) ($row['sortorder'] ?? 0),
            'execute_when' => $ui_when,
            'action' => $ui_action,
            'scope' => $scope,
            'applies_to' => $scope,
            'tag' => $tag,
            'new_tag' => $new_tag,
            'value' => $val,
            'severity' => $sev,
            'evaltype' => $filter_evaltype,
            'formula' => $filter_formula,
            'conditions' => $filter_conds,
            'scope_evaltype' => $scope_evaltype,
            'scope_formula' => $scope_formula,
            'scope_conditions' => $scope_conds
        ];
    }

    /**
     * Serialize a UI operation array to a native API::CepRule() operation object
     * strictly obeying Section 1.2 (operator 10 vs 11) and Section 1.3 (scope, filter vs scope_filter).
     */
    private static function mapUiOperationToApi(array $op, int $db_window_type): array {
        $db_when = (int) ($op['execute_when'] ?? Constants::EXEC_EVENT_OCCURRED);
        if (!in_array($db_when, [0, 1, 2, 3, 4, 5], true)) {
            $db_when = self::ZBX8_WHEN_EVENT_OCCURRED;
        }

        if ($db_window_type === self::ZBX8_WINDOW_NONE) {
            $db_when = self::ZBX8_WHEN_EVENT_OCCURRED;
        }
        elseif ($db_window_type !== self::ZBX8_WINDOW_PATTERN_MATCH && $db_when === self::ZBX8_WHEN_PATTERN_MATCHED) {
            $db_when = self::ZBX8_WHEN_EVENT_ADDED;
        }

        $ui_action = (int) ($op['action'] ?? Constants::ACTION_SET_TAG);

        // Guard stage/action compatibility per CCepRuleHelper::OPERATION_TYPES_BY_EXECUTE_WHEN
        if (!in_array($db_when, [self::ZBX8_WHEN_EVENT_OCCURRED, self::ZBX8_WHEN_PATTERN_MATCHED], true)
                && $ui_action === Constants::ACTION_DISCARD) {
            $ui_action = Constants::ACTION_CLOSE;
        }
        if ($db_when === self::ZBX8_WHEN_EVENT_OCCURRED
                && in_array($ui_action, [Constants::ACTION_CLOSE_WINDOW, Constants::ACTION_CLONE_FIRST, Constants::ACTION_CLONE_LAST], true)) {
            $ui_action = Constants::ACTION_CLOSE;
        }
        if ($db_when === self::ZBX8_WHEN_EVENT_ADDED
                && in_array($ui_action, [Constants::ACTION_CLONE_FIRST, Constants::ACTION_CLONE_LAST], true)) {
            $db_when = ($db_window_type === self::ZBX8_WINDOW_PATTERN_MATCH)
                ? self::ZBX8_WHEN_PATTERN_MATCHED
                : self::ZBX8_WHEN_EVENT_EVICTED;
        }
        if ($db_when === self::ZBX8_WHEN_WINDOW_CLOSED && $ui_action === Constants::ACTION_CLOSE_WINDOW) {
            $ui_action = Constants::ACTION_CLOSE;
        }
        if ($db_when === self::ZBX8_WHEN_EVENT_CLOSED && $ui_action === Constants::ACTION_CLOSE) {
            $ui_action = Constants::ACTION_CLOSE_WINDOW;
        }

        $requested_scope = isset($op['scope'])
            ? (int) $op['scope']
            : (int) ($op['applies_to'] ?? Constants::SCOPE_CURRENT);
        $scope = Constants::normalizeScopeForHook($db_when, $requested_scope);

        $raw_filter_conds = is_array($op['conditions'] ?? null) ? array_values($op['conditions']) : [];
        $raw_scope_conds = is_array($op['scope_conditions'] ?? null) ? array_values($op['scope_conditions']) : [];

        $raw_filter_evaltype = (int) ($op['evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $raw_filter_formula = trim((string) ($op['formula'] ?? ''));
        $raw_scope_evaltype = (int) ($op['scope_evaltype'] ?? Constants::EVAL_TYPE_AND_OR);
        $raw_scope_formula = trim((string) ($op['scope_formula'] ?? ''));

        // Section 1.3 exact filter vs scope_filter placement
        if ($db_when === self::ZBX8_WHEN_WINDOW_CLOSED || $db_when === self::ZBX8_WHEN_PATTERN_MATCHED) {
            // Valid scope is 2 (All events) ONLY; target event conditions strictly in op.scope_filter
            $scope = self::ZBX8_SCOPE_ALL_EVENTS;
            if (empty($raw_scope_conds) && !empty($raw_filter_conds)) {
                $raw_scope_conds = $raw_filter_conds;
                $raw_scope_evaltype = $raw_filter_evaltype;
                $raw_scope_formula = $raw_filter_formula;
            }
            $raw_filter_conds = [];
            $raw_filter_evaltype = Constants::EVAL_TYPE_AND_OR;
            $raw_filter_formula = '';
        }
        elseif ($scope === self::ZBX8_SCOPE_CURRENT_EVENT) {
            // Valid on 0 (Occurred) and 1, 2, 5 with Current event: conditions in op.filter; op.scope_filter empty
            $raw_scope_conds = [];
            $raw_scope_evaltype = Constants::EVAL_TYPE_AND_OR;
            $raw_scope_formula = '';
        }

        $use_filter_expr = ($raw_filter_evaltype === Constants::EVAL_TYPE_EXPRESSION && $raw_filter_formula !== '' && !empty($raw_filter_conds));
        $api_filter_conds = self::serializeOpConditionsList($raw_filter_conds, $db_when, $db_window_type, $use_filter_expr);
        $use_filter_expr = $use_filter_expr && !empty($api_filter_conds);

        $use_scope_expr = ($scope !== self::ZBX8_SCOPE_CURRENT_EVENT
            && $raw_scope_evaltype === Constants::EVAL_TYPE_EXPRESSION
            && $raw_scope_formula !== ''
            && !empty($raw_scope_conds));
        $api_scope_conds = ($scope === self::ZBX8_SCOPE_CURRENT_EVENT)
            ? []
            : self::serializeOpConditionsList($raw_scope_conds, $db_when, $db_window_type, $use_scope_expr);
        $use_scope_expr = $use_scope_expr && !empty($api_scope_conds);

        $safe_filter_evaltype = $use_filter_expr
            ? Constants::EVAL_TYPE_EXPRESSION
            : ((!empty($api_filter_conds) && in_array($raw_filter_evaltype, [0, 1, 2], true))
                ? $raw_filter_evaltype
                : Constants::EVAL_TYPE_AND_OR);
        $safe_scope_evaltype = $use_scope_expr
            ? Constants::EVAL_TYPE_EXPRESSION
            : (($scope !== self::ZBX8_SCOPE_CURRENT_EVENT && !empty($api_scope_conds) && in_array($raw_scope_evaltype, [0, 1, 2], true))
                ? $raw_scope_evaltype
                : Constants::EVAL_TYPE_AND_OR);

        $tag = trim((string) ($op['tag'] ?? ''));
        $new_tag = trim((string) ($op['new_tag'] ?? ''));
        $val = trim((string) ($op['value'] ?? ''));
        $sev = max(0, min(5, (int) ($op['severity'] ?? 0)));

        $api_op = [
            'sortorder' => 0,
            'execute_when' => $db_when,
            'type' => self::ZBX8_OP_SET_TAG,
            'scope' => $scope,
            'filter' => [
                'evaltype' => $safe_filter_evaltype,
                'formula' => $use_filter_expr ? $raw_filter_formula : '',
                'conditions' => $api_filter_conds
            ],
            'scope_filter' => [
                'evaltype' => ($scope === self::ZBX8_SCOPE_CURRENT_EVENT) ? 0 : $safe_scope_evaltype,
                'formula' => ($scope === self::ZBX8_SCOPE_CURRENT_EVENT || !$use_scope_expr) ? '' : $raw_scope_formula,
                'conditions' => $api_scope_conds
            ]
        ];

        switch ($ui_action) {
            case Constants::ACTION_DISCARD:
                $api_op['type'] = self::ZBX8_OP_DISCARD;
                break;
            case Constants::ACTION_CLOSE:
                $api_op['type'] = self::ZBX8_OP_CLOSE_EVENT;
                break;
            case Constants::ACTION_CLOSE_WINDOW:
                $api_op['type'] = self::ZBX8_OP_CLOSE_WINDOW;
                break;
            case Constants::ACTION_SUPPRESS:
                $api_op['type'] = self::ZBX8_OP_SUPPRESS;
                $api_op['suppress_duration'] = ($val !== '') ? $val : '0';
                break;
            case Constants::ACTION_UNSUPPRESS:
                $api_op['type'] = self::ZBX8_OP_UNSUPPRESS;
                break;
            case Constants::ACTION_ADD_TAG:
                $api_op['type'] = self::ZBX8_OP_ADD_TAG;
                $api_op['tag'] = $tag;
                $api_op['tag_value'] = $val;
                break;
            case Constants::ACTION_SET_TAG:
                $api_op['type'] = self::ZBX8_OP_SET_TAG;
                $api_op['tag'] = $tag;
                $api_op['tag_value'] = $val;
                break;
            case Constants::ACTION_SET_TAG_VALUE:
                $api_op['type'] = self::ZBX8_OP_SET_TAG_VALUE;
                $api_op['tag'] = $tag;
                $api_op['tag_value'] = $val;
                break;
            case Constants::ACTION_INCREASE_TAG_VALUE:
                $api_op['type'] = self::ZBX8_OP_INCREASE_TAG_VALUE;
                $api_op['tag'] = $tag;
                break;
            case Constants::ACTION_DECREASE_TAG_VALUE:
                $api_op['type'] = self::ZBX8_OP_DECREASE_TAG_VALUE;
                $api_op['tag'] = $tag;
                break;
            case Constants::ACTION_RENAME_TAG:
                $api_op['type'] = self::ZBX8_OP_RENAME_TAG;
                $api_op['tag'] = $tag;
                $api_op['new_tag'] = $new_tag;
                break;
            case Constants::ACTION_REMOVE_TAG:
                $api_op['type'] = self::ZBX8_OP_REMOVE_TAG;
                $api_op['tag'] = $tag;
                break;
            case Constants::ACTION_SET_SEVERITY:
                $api_op['type'] = self::ZBX8_OP_SET_SEVERITY;
                $api_op['severity'] = $sev;
                break;
            case Constants::ACTION_INCREASE_SEVERITY:
                $api_op['type'] = self::ZBX8_OP_INCREASE_SEVERITY;
                break;
            case Constants::ACTION_DECREASE_SEVERITY:
                $api_op['type'] = self::ZBX8_OP_DECREASE_SEVERITY;
                break;
            case Constants::ACTION_SET_NAME:
                $api_op['type'] = self::ZBX8_OP_SET_NAME;
                $api_op['event_name'] = $val;
                break;
            case Constants::ACTION_CLONE_FIRST:
                $api_op['type'] = self::ZBX8_OP_CLONE_FIRST;
                break;
            case Constants::ACTION_CLONE_LAST:
                $api_op['type'] = self::ZBX8_OP_CLONE_LAST;
                break;
            default:
                $api_op['type'] = self::ZBX8_OP_SET_TAG;
                $api_op['tag'] = $tag;
                $api_op['tag_value'] = $val;
                break;
        }

        return $api_op;
    }

    /**
     * Serialize and deduplicate a list of UI operation conditions for either op.filter or op.scope_filter.
     */
    private static function serializeOpConditionsList(
        array $raw_conds,
        int $db_when,
        int $db_window_type,
        bool $include_formulaid = false
    ): array {
        $result = [];
        $seen_state_types = [];
        $idx = 0;

        foreach ($raw_conds as $oc) {
            if (!is_array($oc)) {
                continue;
            }
            $mapped_oc = self::mapUiOpConditionToApi($oc);
            $ctype = (int) $mapped_oc['type'];

            // Stage 1 (WHEN_EVENT_OCCURRED) forbids EVENT_FIRST and EVENT_LAST
            if ($db_when === self::ZBX8_WHEN_EVENT_OCCURRED
                    && ($ctype === self::ZBX8_COND_EVENT_FIRST || $ctype === self::ZBX8_COND_EVENT_LAST)) {
                continue;
            }

            // Zabbix API uniq_by_values forbids duplicate boolean state condition types (30..35) in the same filter
            if ($ctype !== self::ZBX8_COND_EVENT_TAG && $ctype !== self::ZBX8_COND_EVENT_TAG_VALUE) {
                if (isset($seen_state_types[$ctype])) {
                    continue;
                }
                $seen_state_types[$ctype] = true;
            }

            if ($include_formulaid) {
                $fid = strtoupper(trim((string) ($oc['formulaid'] ?? '')));
                $mapped_oc['formulaid'] = preg_match('/^[A-Z]+$/', $fid) ? $fid : Constants::indexToFormulaId($idx);
            }
            $idx++;

            $result[] = $mapped_oc;
        }

        return $result;
    }

    /**
     * Deserialize a native API::CepRule()->get() operation condition object to UI {type, operator, tag, value}.
     * Inspects (type, operator) together for state types 30..35 (10 = True, 11 = False, Section 1.2).
     */
    private static function mapApiOpConditionToUi(array $row, int $idx = 0): array {
        $db_type = (int) ($row['type'] ?? self::ZBX8_COND_EVENT_OPEN);
        $op = (int) ($row['operator'] ?? self::ZBX8_OP_YES);
        $fid = !empty($row['formulaid']) ? (string) $row['formulaid'] : Constants::indexToFormulaId($idx);

        if ($db_type === self::ZBX8_COND_EVENT_TAG) {
            return [
                'type' => Constants::OPCOND_TAG_NAME,
                'operator' => in_array($op, [0, 1, 2, 3], true) ? $op : Constants::OP_EQUALS,
                'tag' => (string) ($row['tag'] ?? ''),
                'value' => '',
                'formulaid' => $fid
            ];
        }

        if ($db_type === self::ZBX8_COND_EVENT_TAG_VALUE) {
            return [
                'type' => Constants::OPCOND_TAG_VALUE,
                'operator' => in_array($op, [0, 1, 2, 3, 5, 6], true) ? $op : Constants::OP_EQUALS,
                'tag' => (string) ($row['tag'] ?? ''),
                'value' => (string) ($row['tag_value'] ?? ''),
                'formulaid' => $fid
            ];
        }

        $bool_types = [
            self::ZBX8_COND_EVENT_OPEN,
            self::ZBX8_COND_EVENT_FIRST,
            self::ZBX8_COND_EVENT_LAST,
            self::ZBX8_COND_EVENT_SYMPTOM,
            self::ZBX8_COND_EVENT_COPIED,
            self::ZBX8_COND_EVENT_SUPPRESSED
        ];
        $safe_type = in_array($db_type, $bool_types, true) ? $db_type : self::ZBX8_COND_EVENT_OPEN;
        $safe_op = ($op === self::ZBX8_OP_NO) ? Constants::OP_NO : Constants::OP_YES;

        return [
            'type' => $safe_type,
            'operator' => $safe_op,
            'tag' => '',
            'value' => '',
            'formulaid' => $fid
        ];
    }

    /**
     * Serialize a UI operation condition object to a native API::CepRule() operation filter condition object.
     * Inspects (type, operator) together for state types 30..35 (10 = True, 11 = False, Section 1.2).
     */
    private static function mapUiOpConditionToApi(array $oc): array {
        $norm = Constants::normalizeOpCondition($oc);
        $type = (int) $norm['type'];
        $op = (int) $norm['operator'];
        $tag = trim((string) $norm['tag']);
        $val = trim((string) $norm['value']);

        if ($type === Constants::OPCOND_TAG_NAME) {
            return [
                'type' => self::ZBX8_COND_EVENT_TAG,
                'operator' => in_array($op, [0, 1, 2, 3], true) ? $op : Constants::OP_EQUALS,
                'tag' => $tag
            ];
        }

        if ($type === Constants::OPCOND_TAG_VALUE) {
            $safe_op = in_array($op, [0, 1, 2, 3, 5, 6], true) ? $op : Constants::OP_EQUALS;
            return [
                'type' => self::ZBX8_COND_EVENT_TAG_VALUE,
                'operator' => $safe_op,
                'tag' => $tag,
                'tag_value' => $val
            ];
        }

        return [
            'type' => $type,
            'operator' => ($op === Constants::OP_NO) ? self::ZBX8_OP_NO : self::ZBX8_OP_YES
        ];
    }

    /**
     * Get map of hostid => host display name.
     */
    public static function getHostMap(): array {
        static $map = null;
        if ($map !== null) {
            return $map;
        }
        $map = [];
        $res = @DBselect('SELECT hostid, name, host FROM hosts WHERE status IN (0, 1) AND flags IN (0, 4) ORDER BY name ASC');
        while ($res && ($row = DBfetch($res))) {
            $map[(int) $row['hostid']] = !empty($row['name']) ? (string) $row['name'] : (string) $row['host'];
        }
        return $map;
    }

    /**
     * Get map of groupid => host group name.
     */
    public static function getHostGroupMap(): array {
        static $map = null;
        if ($map !== null) {
            return $map;
        }
        $map = [];
        $res = @DBselect('SELECT groupid, name FROM hstgrp ORDER BY name ASC');
        while ($res && ($row = DBfetch($res))) {
            $map[(int) $row['groupid']] = (string) $row['name'];
        }
        return $map;
    }

    /**
     * Query distinct Zabbix tags and values across host_tag, trigger_tag, and problem_tag
     * to power searchable tag autocomplete comboboxes in Wizard and Pro Mode (Section 2.1).
     *
     * @return array{tags: array<int, string>, values_by_tag: array<string, array<int, string>>}
     */
    public static function getAvailableTags(): array {
        static $catalog = null;
        if ($catalog !== null) {
            return $catalog;
        }

        $tag_set = [];
        $val_map = [];
        $internal_tags = [
            'cep_accepted' => true,
            'cep_burst_counted' => true,
            'cep_quorum_counted' => true
        ];
        $tables = ['host_tag', 'trigger_tag', 'problem_tag'];

        foreach ($tables as $tbl) {
            if (!self::tableExists($tbl)) {
                continue;
            }
            $res = @DBselect('SELECT DISTINCT tag, value FROM ' . $tbl . ' ORDER BY tag ASC');
            while ($res && ($row = DBfetch($res))) {
                $t = trim((string) ($row['tag'] ?? ''));
                $v = trim((string) ($row['value'] ?? ''));
                if ($t === '' || isset($internal_tags[strtolower($t)])) {
                    continue;
                }
                $tag_set[$t] = true;
                if (!isset($val_map[$t])) {
                    $val_map[$t] = [];
                }
                if ($v !== '' && count($val_map[$t]) < 50 && !in_array($v, $val_map[$t], true)) {
                    $val_map[$t][] = $v;
                }
            }
        }

        // Include tags referenced in existing CEP rule and operation conditions so rule-defined tags are immediately suggested
        $cep_cond_tables = ['cep_condition', 'cep_operation_condition', 'cep_operation_scope_condition'];
        foreach ($cep_cond_tables as $ctbl) {
            if (!self::tableExists($ctbl) || !self::columnExists($ctbl, 'tag')) {
                continue;
            }
            $val_col = self::columnExists($ctbl, 'tag_value') ? 'tag_value' : "''";
            $res = @DBselect('SELECT DISTINCT tag, ' . $val_col . " AS value FROM " . $ctbl . " WHERE tag <> ''");
            while ($res && ($row = DBfetch($res))) {
                $t = trim((string) ($row['tag'] ?? ''));
                $v = trim((string) ($row['value'] ?? ''));
                if ($t !== '' && !isset($internal_tags[strtolower($t)])) {
                    $tag_set[$t] = true;
                    if (!isset($val_map[$t])) {
                        $val_map[$t] = [];
                    }
                    if ($v !== '' && count($val_map[$t]) < 50 && !in_array($v, $val_map[$t], true)) {
                        $val_map[$t][] = $v;
                    }
                }
            }
        }

        $tags = array_keys($tag_set);
        natcasesort($tags);
        $tags = array_values($tags);

        foreach ($val_map as $k => $vals) {
            natcasesort($vals);
            $val_map[$k] = array_values($vals);
        }

        $catalog = [
            'tags' => $tags,
            'values_by_tag' => $val_map
        ];

        return $catalog;
    }

    private static array $triggerHostCache = [];

    /**
     * Batch pre-resolve trigger host names in a single SQL query to eliminate N+1 Inspector lookups.
     *
     * @param array<int> $triggerids List of trigger object IDs.
     */
    private static function warmTriggerHostCache(array $triggerids): void {
        $missing = [];
        foreach ($triggerids as $tid) {
            $id = (int) $tid;
            if ($id > 0 && !isset(self::$triggerHostCache[$id])) {
                $missing[$id] = $id;
            }
        }
        if (empty($missing)) {
            return;
        }

        foreach (array_chunk(array_values($missing), 500) as $chunk) {
            $res = @DBselect(
                'SELECT f.triggerid, h.name, h.host ' .
                'FROM functions f ' .
                'JOIN items i ON f.itemid = i.itemid ' .
                'JOIN hosts h ON i.hostid = h.hostid ' .
                'WHERE f.triggerid IN (' . implode(',', array_map('intval', $chunk)) . ')'
            );
            while ($res && ($row = DBfetch($res))) {
                $tid = (int) $row['triggerid'];
                if (!isset(self::$triggerHostCache[$tid])) {
                    self::$triggerHostCache[$tid] = !empty($row['name']) ? (string) $row['name'] : (string) $row['host'];
                }
            }
        }

        foreach ($missing as $id) {
            if (!isset(self::$triggerHostCache[$id])) {
                self::$triggerHostCache[$id] = _('Zabbix server');
            }
        }
    }

    /**
     * Resolve host display name from a trigger objectid.
     */
    private static function resolveTriggerHost(int $triggerid): string {
        if ($triggerid <= 0) {
            return _('Zabbix server');
        }
        if (isset(self::$triggerHostCache[$triggerid])) {
            return self::$triggerHostCache[$triggerid];
        }

        self::warmTriggerHostCache([$triggerid]);
        return self::$triggerHostCache[$triggerid] ?? _('Zabbix server');
    }

    /**
     * Escape a string for SQL literals.
     */
    private static function escape(string $value): string {
        return str_replace(["\\", "'"], ["\\\\", "''"], $value);
    }
}
