<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

/**
 * Constants and metadata definitions for Zabbix 8.0 Event Processing (CEP).
 * Aligned with native Zabbix 8.0 CCepRuleHelper and defines.inc.php IDs.
 */
class Constants {

    // Rule status
    public const RULE_STATUS_ENABLED = 0;
    public const RULE_STATUS_DISABLED = 1;

    // Pipeline stop flow
    public const FLOW_CONTINUE = 0;
    public const FLOW_STOP = 1;

    // Evaluation types for rule target and operation filters
    public const EVAL_TYPE_AND_OR = 0;
    public const EVAL_TYPE_AND = 1;
    public const EVAL_TYPE_OR = 2;
    public const EVAL_TYPE_EXPRESSION = 3;

    // UI Time Window Modes
    public const WINDOW_NONE = 0;
    public const WINDOW_SIMPLE_MULTI = 1;     // Sliding (multiple)
    public const WINDOW_SIMPLE_ONCE = 2;      // Sliding (once)
    public const WINDOW_CAUSE_SYMPTOMS = 3;   // Cause & symptoms
    public const WINDOW_PATTERN = 4;          // Pattern (JS)

    // Rule Target Condition Types
    public const COND_HOST_GROUP = 0;
    public const COND_HOST = 1;
    public const COND_EVENT_NAME = 2;
    public const COND_TAG_NAME = 3;
    public const COND_TAG_VALUE = 4;
    public const COND_SEVERITY = 5;
    public const COND_TIME_PERIOD = 6;

    // Condition Operators (aligned with Zabbix CONDITION_OPERATOR_*)
    public const OP_EQUALS = 0;
    public const OP_NOT_EQUALS = 1;
    public const OP_CONTAINS = 2;
    public const OP_NOT_CONTAINS = 3;
    public const OP_IN = 4;
    public const OP_GTE = 5;
    public const OP_LTE = 6;
    public const OP_NOT_IN = 7;
    public const OP_YES = 10; // CONDITION_OPERATOR_YES (True)
    public const OP_NO = 11;  // CONDITION_OPERATOR_NO (False)

    // Group By Types
    public const GROUP_BY_HOST = 0;
    public const GROUP_BY_HOST_GROUP = 1;
    public const GROUP_BY_TAG = 2;

    // Operation Execution Stages (execute_when) — 1:1 with CCepRuleHelper::WHEN_*
    public const EXEC_EVENT_OCCURRED = 0;   // Stage 1: Event occurred
    public const EXEC_EVENT_ADDED = 1;      // Stage 2: Event added to window
    public const EXEC_EVENT_EVICTED = 2;    // Stage 3: Event evicted
    public const EXEC_WINDOW_CLOSED = 3;    // Stage 3: Window closed
    public const EXEC_PATTERN_MATCHED = 4;  // Stage 2: Pattern matched
    public const EXEC_EVENT_CLOSED = 5;     // Stage 3: Event closed (Problem recovery)

    // Operation Actions
    public const ACTION_DISCARD = 0;
    public const ACTION_CLOSE = 1;
    public const ACTION_CLOSE_WINDOW = 2;
    public const ACTION_SUPPRESS = 3;
    public const ACTION_UNSUPPRESS = 4;
    public const ACTION_SET_TAG = 5;
    public const ACTION_REMOVE_TAG = 6;
    public const ACTION_SET_SEVERITY = 7;
    public const ACTION_INCREASE_SEVERITY = 8;
    public const ACTION_DECREASE_SEVERITY = 9;
    public const ACTION_SET_NAME = 10;
    public const ACTION_CLONE_FIRST = 11;
    public const ACTION_CLONE_LAST = 12;
    public const ACTION_ADD_TAG = 13;
    public const ACTION_SET_TAG_VALUE = 14;
    public const ACTION_INCREASE_TAG_VALUE = 15;
    public const ACTION_DECREASE_TAG_VALUE = 16;
    public const ACTION_RENAME_TAG = 17;

    // Operation Target Scope (scope / applies_to) — 1:1 with CCepRuleHelper::SCOPE_*
    public const SCOPE_CURRENT = 0;
    public const SCOPE_OTHER = 1;
    public const SCOPE_ALL = 2;

    // Aliases for compatibility
    public const APPLY_CURRENT = 0;
    public const APPLY_OTHER = 1;
    public const APPLY_ALL = 2;

    // Native Zabbix 8.0 Operation Condition Types (Section 1.2)
    public const OPCOND_TAG_NAME = 25;         // Tag name
    public const OPCOND_TAG_VALUE = 26;        // Tag value
    public const OPCOND_PROBLEM_OPEN = 30;     // Problem state (10=opened, 11=not opened)
    public const OPCOND_EVENT_FIRST = 31;      // First in window (10=first, 11=not first)
    public const OPCOND_EVENT_LAST = 32;       // Last in window (10=last, 11=not last)
    public const OPCOND_EVENT_SYMPTOM = 33;    // Symptom rank (10=symptom, 11=not symptom)
    public const OPCOND_EVENT_CLONED = 34;     // Cloned state (10=cloned, 11=not cloned)
    public const OPCOND_EVENT_SUPPRESSED = 35; // Suppression state (10=suppressed, 11=not suppressed)

    public const VALID_OPCOND_TYPES = [
        self::OPCOND_TAG_NAME,
        self::OPCOND_TAG_VALUE,
        self::OPCOND_PROBLEM_OPEN,
        self::OPCOND_EVENT_FIRST,
        self::OPCOND_EVENT_LAST,
        self::OPCOND_EVENT_SYMPTOM,
        self::OPCOND_EVENT_CLONED,
        self::OPCOND_EVENT_SUPPRESSED
    ];

    // Zabbix Problem Update Action Flag for CEP Audit Log (acknowledges.action = 0x800)
    public const ZBX_PROBLEM_UPDATE_CEP = 2048;

    // IPC Commands
    public const IPC_CEP_GET_STATS = 'cep.stats.get';

    /**
     * Normalize an operation condition object (supporting both Zabbix 8.0 native 25/26/30..35 + 10/11
     * and legacy 0..13 codes) into canonical {type, operator, tag, value}.
     */
    public static function normalizeOpCondition(array $oc): array {
        $raw_type = (int) ($oc['type'] ?? self::OPCOND_PROBLEM_OPEN);
        $raw_op = (int) ($oc['operator'] ?? self::OP_YES);
        $tag = trim((string) ($oc['tag'] ?? ''));
        $val = trim((string) ($oc['value'] ?? ($oc['tag_value'] ?? '')));
        $raw_fid = strtoupper(trim((string) ($oc['formulaid'] ?? '')));
        $fid = preg_match('/^[A-Z]+$/', $raw_fid) ? $raw_fid : '';

        $res = null;

        // Upgrade legacy 0..13 codes if present; leave unknown codes intact for strict validation
        if ($raw_type >= 0 && $raw_type <= 13) {
            $res = match ($raw_type) {
                0 => ['type' => self::OPCOND_PROBLEM_OPEN, 'operator' => self::OP_YES, 'tag' => '', 'value' => ''],
                11 => ['type' => self::OPCOND_PROBLEM_OPEN, 'operator' => self::OP_NO, 'tag' => '', 'value' => ''],
                1 => ['type' => self::OPCOND_EVENT_SUPPRESSED, 'operator' => self::OP_YES, 'tag' => '', 'value' => ''],
                2 => ['type' => self::OPCOND_EVENT_SUPPRESSED, 'operator' => self::OP_NO, 'tag' => '', 'value' => ''],
                3 => ['type' => self::OPCOND_EVENT_FIRST, 'operator' => self::OP_YES, 'tag' => '', 'value' => ''],
                4 => ['type' => self::OPCOND_EVENT_FIRST, 'operator' => self::OP_NO, 'tag' => '', 'value' => ''],
                12 => ['type' => self::OPCOND_EVENT_LAST, 'operator' => self::OP_YES, 'tag' => '', 'value' => ''],
                13 => ['type' => self::OPCOND_EVENT_LAST, 'operator' => self::OP_NO, 'tag' => '', 'value' => ''],
                5 => ['type' => self::OPCOND_EVENT_SYMPTOM, 'operator' => self::OP_YES, 'tag' => '', 'value' => ''],
                6 => ['type' => self::OPCOND_EVENT_SYMPTOM, 'operator' => self::OP_NO, 'tag' => '', 'value' => ''],
                7 => ['type' => self::OPCOND_EVENT_CLONED, 'operator' => self::OP_YES, 'tag' => '', 'value' => ''],
                8 => ['type' => self::OPCOND_EVENT_CLONED, 'operator' => self::OP_NO, 'tag' => '', 'value' => ''],
                9 => [
                    'type' => self::OPCOND_TAG_NAME,
                    'operator' => in_array($raw_op, [0, 1, 2, 3], true) ? $raw_op : self::OP_EQUALS,
                    'tag' => $tag,
                    'value' => ''
                ],
                10 => [
                    'type' => self::OPCOND_TAG_VALUE,
                    'operator' => in_array($raw_op, [0, 1, 2, 3, 5, 6], true) ? $raw_op : self::OP_EQUALS,
                    'tag' => $tag,
                    'value' => $val
                ]
            };
        }
        elseif ($raw_type === self::OPCOND_TAG_NAME) {
            $res = [
                'type' => self::OPCOND_TAG_NAME,
                'operator' => in_array($raw_op, [0, 1, 2, 3], true) ? $raw_op : self::OP_EQUALS,
                'tag' => $tag,
                'value' => ''
            ];
        }
        elseif ($raw_type === self::OPCOND_TAG_VALUE) {
            $res = [
                'type' => self::OPCOND_TAG_VALUE,
                'operator' => in_array($raw_op, [0, 1, 2, 3, 5, 6], true) ? $raw_op : self::OP_EQUALS,
                'tag' => $tag,
                'value' => $val
            ];
        }
        else {
            $bool_types = [
                self::OPCOND_PROBLEM_OPEN,
                self::OPCOND_EVENT_FIRST,
                self::OPCOND_EVENT_LAST,
                self::OPCOND_EVENT_SYMPTOM,
                self::OPCOND_EVENT_CLONED,
                self::OPCOND_EVENT_SUPPRESSED
            ];
            if (!in_array($raw_type, $bool_types, true)) {
                $res = [
                    'type' => $raw_type,
                    'operator' => $raw_op,
                    'tag' => $tag,
                    'value' => $val
                ];
            }
            else {
                $safe_op = ($raw_op === self::OP_NO) ? self::OP_NO : self::OP_YES;
                $res = [
                    'type' => $raw_type,
                    'operator' => $safe_op,
                    'tag' => '',
                    'value' => ''
                ];
            }
        }

        $res['formulaid'] = $fid;
        return $res;
    }

    /**
     * Enforce valid scope for a given execute_when hook (Section 1.3).
     */
    public static function normalizeScopeForHook(int $execute_when, int $requested_scope): int {
        if ($execute_when === self::EXEC_EVENT_OCCURRED) {
            return self::SCOPE_CURRENT;
        }
        if ($execute_when === self::EXEC_WINDOW_CLOSED || $execute_when === self::EXEC_PATTERN_MATCHED) {
            return self::SCOPE_ALL;
        }
        if (in_array($requested_scope, [self::SCOPE_CURRENT, self::SCOPE_OTHER, self::SCOPE_ALL], true)) {
            return $requested_scope;
        }
        return self::SCOPE_CURRENT;
    }

    /**
     * Convert a zero-based condition index into a Zabbix formula identifier (A..Z, AA..ZZ, ...).
     */
    public static function indexToFormulaId(int $index): string {
        $index = max(0, $index);
        $num = $index + 1;
        $label = '';
        while ($num > 0) {
            $num--;
            $label = chr(65 + ($num % 26)) . $label;
            $num = intdiv($num, 26);
        }
        return $label;
    }

    /**
     * Return human-readable labels for Window Modes.
     */
    public static function getWindowModeLabels(): array {
        return [
            self::WINDOW_NONE => _('No Window'),
            self::WINDOW_SIMPLE_MULTI => _('Sliding (multiple)'),
            self::WINDOW_SIMPLE_ONCE => _('Sliding (once)'),
            self::WINDOW_CAUSE_SYMPTOMS => _('Cause & symptoms'),
            self::WINDOW_PATTERN => _('Pattern (JS)')
        ];
    }

    /**
     * Return Pro Editor labels for Window Modes.
     */
    public static function getProWindowModeLabels(): array {
        return [
            self::WINDOW_NONE => _('No Window'),
            self::WINDOW_SIMPLE_MULTI => _('Sliding (Multiple)'),
            self::WINDOW_SIMPLE_ONCE => _('Sliding (Once)'),
            self::WINDOW_CAUSE_SYMPTOMS => _('Cause & Symptoms'),
            self::WINDOW_PATTERN => _('Pattern (JS)')
        ];
    }

    /**
     * Return compact 2-line explanations for all 5 Time Window Modes
     * displayed in the Pro Editor helper strip and tooltips.
     */
    public static function getWindowModeHelp(): array {
        return [
            self::WINDOW_NONE => [
                'label' => _('No Window'),
                'lead' => _('Processes each problem immediately as it occurs.'),
                'detail' => _('No events are kept in memory. Best for tag enrichment, severity changes, or dropping noise.'),
                'lead_html' => _('Processes each problem immediately as it occurs.'),
                'detail_html' => _('No events are kept in memory. Best for tag enrichment, severity changes, or dropping noise.')
            ],
            self::WINDOW_SIMPLE_MULTI => [
                'label' => _('Sliding (Multiple)'),
                'lead' => _('Keeps each problem for Duration based on its own timestamp.'),
                'detail' => _('Runs operations when problems enter, close, or expire (or when Capacity is full). Other rules of this mode can still match the same problem.'),
                'lead_html' => _('Keeps each problem for <strong>Duration</strong> based on its own timestamp.'),
                'detail_html' => _('Runs operations when problems enter, close, or expire (or when <strong>Capacity</strong> is full). Other rules of this mode can still match the same problem.')
            ],
            self::WINDOW_SIMPLE_ONCE => [
                'label' => _('Sliding (Once)'),
                'lead' => _('Same per-problem sliding timer as Sliding (Multiple), limited to one rule.'),
                'detail' => _('Only the first matching Sliding (Once) rule processes a problem; later rules of this mode skip it. Best for multi-step sequences.'),
                'lead_html' => _('Same per-problem sliding timer as <strong>Sliding (Multiple)</strong>, limited to one rule.'),
                'detail_html' => _('Only the <strong>first</strong> matching <strong>Sliding (Once)</strong> rule processes a problem; later rules of this mode skip it. Best for multi-step sequences.')
            ],
            self::WINDOW_CAUSE_SYMPTOMS => [
                'label' => _('Cause & Symptoms'),
                'lead' => _('Fixed-length window: 1st problem becomes Cause [C], later ones become Symptoms [S].'),
                'detail' => _('Window closes for all members at once when Duration ends. Only the first matching Cause & Symptoms rule runs per problem.'),
                'lead_html' => _('Fixed-length window: 1st problem becomes Cause <strong>[C]</strong>, later ones become Symptoms <strong>[S]</strong>.'),
                'detail_html' => _('Window closes for all members at once when <strong>Duration</strong> ends. Only the <strong>first</strong> matching <strong>Cause &amp; Symptoms</strong> rule runs per problem.')
            ],
            self::WINDOW_PATTERN => [
                'label' => _('Pattern (JS)'),
                'lead' => _('Keeps problems for Duration and runs a JavaScript check every second.'),
                'detail' => _('Executes When Pattern Matches operations whenever the script returns "true". Best for thresholds and cross-event checks.'),
                'lead_html' => _('Keeps problems for <strong>Duration</strong> and runs a JavaScript check every second.'),
                'detail_html' => _('Executes <strong>When Pattern Matches</strong> operations whenever the script returns &quot;true&quot;. Best for thresholds and cross-event checks.')
            ]
        ];
    }

    /**
     * Return allowed UI Action IDs grouped by Execute When stage (1:1 with CCepRuleHelper::OPERATION_TYPES_BY_EXECUTE_WHEN).
     *
     * @return array<int, array<int>>
     */
    public static function getAllowedActionsByExecuteWhen(): array {
        return [
            self::EXEC_EVENT_OCCURRED => [
                self::ACTION_SET_NAME, self::ACTION_CLOSE, self::ACTION_DISCARD,
                self::ACTION_SET_SEVERITY, self::ACTION_INCREASE_SEVERITY, self::ACTION_DECREASE_SEVERITY,
                self::ACTION_SUPPRESS, self::ACTION_UNSUPPRESS,
                self::ACTION_ADD_TAG, self::ACTION_SET_TAG, self::ACTION_SET_TAG_VALUE,
                self::ACTION_INCREASE_TAG_VALUE, self::ACTION_DECREASE_TAG_VALUE, self::ACTION_RENAME_TAG, self::ACTION_REMOVE_TAG
            ],
            self::EXEC_EVENT_ADDED => [
                self::ACTION_SET_NAME, self::ACTION_CLOSE,
                self::ACTION_SET_SEVERITY, self::ACTION_INCREASE_SEVERITY, self::ACTION_DECREASE_SEVERITY,
                self::ACTION_SUPPRESS, self::ACTION_UNSUPPRESS,
                self::ACTION_ADD_TAG, self::ACTION_SET_TAG, self::ACTION_SET_TAG_VALUE,
                self::ACTION_INCREASE_TAG_VALUE, self::ACTION_DECREASE_TAG_VALUE, self::ACTION_RENAME_TAG, self::ACTION_REMOVE_TAG,
                self::ACTION_CLOSE_WINDOW
            ],
            self::EXEC_EVENT_EVICTED => [
                self::ACTION_SET_NAME, self::ACTION_CLOSE,
                self::ACTION_SET_SEVERITY, self::ACTION_INCREASE_SEVERITY, self::ACTION_DECREASE_SEVERITY,
                self::ACTION_SUPPRESS, self::ACTION_UNSUPPRESS,
                self::ACTION_CLONE_FIRST, self::ACTION_CLONE_LAST,
                self::ACTION_ADD_TAG, self::ACTION_SET_TAG, self::ACTION_SET_TAG_VALUE,
                self::ACTION_INCREASE_TAG_VALUE, self::ACTION_DECREASE_TAG_VALUE, self::ACTION_RENAME_TAG, self::ACTION_REMOVE_TAG,
                self::ACTION_CLOSE_WINDOW
            ],
            self::EXEC_WINDOW_CLOSED => [
                self::ACTION_SET_NAME, self::ACTION_CLOSE,
                self::ACTION_SET_SEVERITY, self::ACTION_INCREASE_SEVERITY, self::ACTION_DECREASE_SEVERITY,
                self::ACTION_SUPPRESS, self::ACTION_UNSUPPRESS,
                self::ACTION_CLONE_FIRST, self::ACTION_CLONE_LAST,
                self::ACTION_ADD_TAG, self::ACTION_SET_TAG, self::ACTION_SET_TAG_VALUE,
                self::ACTION_INCREASE_TAG_VALUE, self::ACTION_DECREASE_TAG_VALUE, self::ACTION_RENAME_TAG, self::ACTION_REMOVE_TAG
            ],
            self::EXEC_PATTERN_MATCHED => [
                self::ACTION_SET_NAME, self::ACTION_CLOSE, self::ACTION_DISCARD,
                self::ACTION_SET_SEVERITY, self::ACTION_INCREASE_SEVERITY, self::ACTION_DECREASE_SEVERITY,
                self::ACTION_SUPPRESS, self::ACTION_UNSUPPRESS,
                self::ACTION_CLONE_FIRST, self::ACTION_CLONE_LAST,
                self::ACTION_ADD_TAG, self::ACTION_SET_TAG, self::ACTION_SET_TAG_VALUE,
                self::ACTION_INCREASE_TAG_VALUE, self::ACTION_DECREASE_TAG_VALUE, self::ACTION_RENAME_TAG, self::ACTION_REMOVE_TAG,
                self::ACTION_CLOSE_WINDOW
            ],
            self::EXEC_EVENT_CLOSED => [
                self::ACTION_SET_NAME,
                self::ACTION_SET_SEVERITY, self::ACTION_INCREASE_SEVERITY, self::ACTION_DECREASE_SEVERITY,
                self::ACTION_SUPPRESS, self::ACTION_UNSUPPRESS,
                self::ACTION_CLONE_FIRST, self::ACTION_CLONE_LAST,
                self::ACTION_ADD_TAG, self::ACTION_SET_TAG, self::ACTION_SET_TAG_VALUE,
                self::ACTION_INCREASE_TAG_VALUE, self::ACTION_DECREASE_TAG_VALUE, self::ACTION_RENAME_TAG, self::ACTION_REMOVE_TAG,
                self::ACTION_CLOSE_WINDOW
            ]
        ];
    }

    /**
     * Return human-readable labels for Execute When stages.
     */
    public static function getExecuteWhenLabels(): array {
        return [
            self::EXEC_EVENT_OCCURRED => _('Event occurred'),
            self::EXEC_EVENT_ADDED => _('Event added to window'),
            self::EXEC_PATTERN_MATCHED => _('Pattern matched'),
            self::EXEC_EVENT_EVICTED => _('Event evicted'),
            self::EXEC_EVENT_CLOSED => _('Event closed'),
            self::EXEC_WINDOW_CLOSED => _('Window closed')
        ];
    }

    /**
     * Return Pro Editor descriptive labels for Execute When.
     */
    public static function getProExecuteWhenLabels(): array {
        return [
            self::EXEC_EVENT_OCCURRED => _('When Event Occurs'),
            self::EXEC_EVENT_ADDED => _('When Event Joins Window'),
            self::EXEC_PATTERN_MATCHED => _('When Pattern Matches'),
            self::EXEC_EVENT_EVICTED => _('When Duration Expires'),
            self::EXEC_EVENT_CLOSED => _('When Problem Recovers'),
            self::EXEC_WINDOW_CLOSED => _('When Window Closes')
        ];
    }

    /**
     * Return human-readable labels for Operation Actions.
     */
    public static function getActionLabels(): array {
        return [
            self::ACTION_DISCARD => _('Discard'),
            self::ACTION_CLOSE => _('Close'),
            self::ACTION_CLOSE_WINDOW => _('Close (window)'),
            self::ACTION_SUPPRESS => _('Suppress'),
            self::ACTION_UNSUPPRESS => _('Unsuppress'),
            self::ACTION_ADD_TAG => _('Add tag'),
            self::ACTION_SET_TAG => _('Set tag'),
            self::ACTION_SET_TAG_VALUE => _('Set tag value'),
            self::ACTION_INCREASE_TAG_VALUE => _('Increase tag value'),
            self::ACTION_DECREASE_TAG_VALUE => _('Decrease tag value'),
            self::ACTION_RENAME_TAG => _('Rename tag'),
            self::ACTION_REMOVE_TAG => _('Remove tag'),
            self::ACTION_SET_SEVERITY => _('Set severity'),
            self::ACTION_INCREASE_SEVERITY => _('Increase severity'),
            self::ACTION_DECREASE_SEVERITY => _('Decrease severity'),
            self::ACTION_SET_NAME => _('Set name'),
            self::ACTION_CLONE_FIRST => _('Clone first'),
            self::ACTION_CLONE_LAST => _('Clone last')
        ];
    }

    /**
     * Return human-readable labels for Scope / Applies To.
     */
    public static function getAppliesToLabels(): array {
        return [
            self::SCOPE_CURRENT => _('Current event'),
            self::SCOPE_OTHER => _('Other events'),
            self::SCOPE_ALL => _('All window events')
        ];
    }

    /**
     * Return Structured Logical Condition Card category labels (Section 4.3).
     */
    public static function getOpConditionLabels(): array {
        return [
            self::OPCOND_TAG_VALUE => _('Tag value'),
            self::OPCOND_TAG_NAME => _('Tag name'),
            self::OPCOND_PROBLEM_OPEN => _('Problem state'),
            self::OPCOND_EVENT_SUPPRESSED => _('Suppression state'),
            self::OPCOND_EVENT_FIRST => _('First in window'),
            self::OPCOND_EVENT_LAST => _('Last in window'),
            self::OPCOND_EVENT_SYMPTOM => _('Symptom rank'),
            self::OPCOND_EVENT_CLONED => _('Cloned state')
        ];
    }

    /**
     * Return boolean state operator labels per operation condition type (10 = True, 11 = False).
     */
    public static function getOpConditionStateLabels(): array {
        return [
            self::OPCOND_PROBLEM_OPEN => [
                self::OP_YES => _('is opened'),
                self::OP_NO => _('is not opened')
            ],
            self::OPCOND_EVENT_SUPPRESSED => [
                self::OP_YES => _('is suppressed'),
                self::OP_NO => _('is not suppressed')
            ],
            self::OPCOND_EVENT_FIRST => [
                self::OP_YES => _('is first event'),
                self::OP_NO => _('is not first event')
            ],
            self::OPCOND_EVENT_LAST => [
                self::OP_YES => _('is last event'),
                self::OP_NO => _('is not last event')
            ],
            self::OPCOND_EVENT_SYMPTOM => [
                self::OP_YES => _('is symptom'),
                self::OP_NO => _('is not symptom')
            ],
            self::OPCOND_EVENT_CLONED => [
                self::OP_YES => _('is cloned'),
                self::OP_NO => _('is not cloned')
            ]
        ];
    }

    /**
     * Return Zabbix trigger severity names.
     */
    public static function getSeverityLabels(): array {
        return [
            0 => _('Not classified'),
            1 => _('Information'),
            2 => _('Warning'),
            3 => _('Average'),
            4 => _('High'),
            5 => _('Disaster')
        ];
    }

    /**
     * Return metadata for the 4 Generic Pattern (JS) Presets (Section 3.2).
     */
    public static function getJsPresets(): array {
        return [
            'upstream_downstream' => [
                'id' => 'upstream_downstream',
                'title' => _('Order-Independent Upstream / Downstream Check'),
                'description' => _('Matches when at least one open upstream parent problem and one open unsuppressed downstream child problem co-exist in the window.')
            ],
            'quorum_loss' => [
                'id' => 'quorum_loss',
                'title' => _('Redundancy / Quorum Loss (K Distinct Entities Failing)'),
                'description' => _('Matches when at least K distinct entity tag values have open raw problems and no cloned summary alert is currently open.')
            ],
            'compound_escalation' => [
                'id' => 'compound_escalation',
                'title' => _('Multi-Signal Compound Escalation (M Distinct Signals)'),
                'description' => _('Matches when at least M distinct problem names are concurrently open, at least one problem is below the target severity, and no open problem already exceeds the target severity.')
            ],
            'oscillation_flapping' => [
                'id' => 'oscillation_flapping',
                'title' => _('True Open <-> Resolved Oscillation (Flapping)'),
                'description' => _('Matches when any problem name has resolved at least N times in the window and currently has an open unsuppressed occurrence.')
            ]
        ];
    }

    /**
     * Return all 9 Wizard Scenarios metadata (4 Everyday + 5 Advanced Templates).
     */
    public static function getWizardScenarios(): array {
        return [
            1 => [
                'id' => 1,
                'code' => 'scenario_1',
                'tier' => 'primary',
                'title' => _('Modify or Drop Problems'),
                'short' => _('Modify or Drop Problems'),
                'description' => _('Add or update tags, change problem severity, rename problems, or drop unwanted events before notifications run.'),
                'subtitle' => _('Applies changes immediately as each problem is created, without holding events in a time window.')
            ],
            2 => [
                'id' => 2,
                'code' => 'scenario_2',
                'tier' => 'primary',
                'title' => _('Suppress Flapping Problems'),
                'short' => _('Suppress Flapping Problems'),
                'description' => _('Allow the first few occurrences of a repeating problem, then suppress or close extra repeats within a set time.'),
                'subtitle' => _('Tracks problem frequency per host or tag and silences excessive repeats until the window expires.')
            ],
            3 => [
                'id' => 3,
                'code' => 'scenario_3',
                'tier' => 'primary',
                'title' => _('Upstream / Downstream Outage Grouping'),
                'short' => _('Upstream / Downstream Outage Grouping'),
                'description' => _('Hide downstream alerts (e.g., switches or APs) while an upstream device at the same site or group is down.'),
                'subtitle' => _('Groups related problems by site or tag so operators only see the upstream root cause during an outage.')
            ],
            4 => [
                'id' => 4,
                'code' => 'scenario_4',
                'tier' => 'primary',
                'title' => _('Auto-Close Old Problems'),
                'short' => _('Auto-Close Old Problems'),
                'description' => _('Automatically close open problems (such as traps or webhooks) if they stay unresolved past a maximum age.'),
                'subtitle' => _('Keeps problems in a timer window and resolves them automatically if they are still open when time expires.')
            ],
            5 => [
                'id' => 5,
                'code' => 'scenario_5',
                'tier' => 'advanced',
                'title' => _('Clear Failures on Success (Job Retries)'),
                'short' => _('Clear Failures on Success'),
                'description' => _('Hold failed job or backup attempts in a window and close all of them automatically when a success event arrives.'),
                'subtitle' => _('Tracks retry sequences per job and resolves previous failure problems as soon as recovery/success is reported.')
            ],
            6 => [
                'id' => 6,
                'code' => 'scenario_6',
                'tier' => 'advanced',
                'title' => _('Alert After Repeated Events (Threshold)'),
                'short' => _('Alert After Repeated Events'),
                'description' => _('Suppress individual low-priority events and raise one high-severity problem only after a count threshold is reached.'),
                'subtitle' => _('Counts matching events within a time window and creates a single summary problem when the limit is met.')
            ],
            7 => [
                'id' => 7,
                'code' => 'scenario_7',
                'tier' => 'advanced',
                'title' => _('Cluster / Redundancy Quorum Loss'),
                'short' => _('Cluster / Redundancy Quorum Loss'),
                'description' => _('Raise a critical problem only when multiple distinct nodes, links, or instances fail at the same time in a group.'),
                'subtitle' => _('Counts unique failing members (by tag) rather than total alerts so single-node noise does not trigger a cluster alert.')
            ],
            8 => [
                'id' => 8,
                'code' => 'scenario_8',
                'tier' => 'advanced',
                'title' => _('Multi-Problem Severity Escalation'),
                'short' => _('Multi-Problem Severity Escalation'),
                'description' => _('Increase problem severity when multiple different triggers fire at the same time on the same host or service.'),
                'subtitle' => _('Monitors open problems per host or service and escalates severity when distinct issues overlap.')
            ],
            9 => [
                'id' => 9,
                'code' => 'scenario_9',
                'tier' => 'advanced',
                'title' => _('Hold Problems for External Correlation'),
                'short' => _('Hold Problems for External Correlation'),
                'description' => _('Temporarily suppress new problems for a short hold period while an external tool links root causes via API.'),
                'subtitle' => _('Pauses visibility on creation; if the problem is not marked as a symptom before the timer ends, it unsuppresses automatically.')
            ]
        ];
    }
}
