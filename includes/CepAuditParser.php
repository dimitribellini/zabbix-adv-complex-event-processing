<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

/**
 * Parser for acknowledges.details JSON payloads produced by cep_rule_operation.c.
 * Converts {"cep":[{"operation": op, ...}]} into human-readable audit log entries.
 */
class CepAuditParser {

    // Native Zabbix 8.0 CCepRuleHelper::OP_* database codes stored in acknowledges.details.
    private const ZBX_OP_SET_NAME = 1;
    private const ZBX_OP_CLOSE_EVENT = 2;
    private const ZBX_OP_DISCARD = 3;
    private const ZBX_OP_SET_SEVERITY = 4;
    private const ZBX_OP_INCREASE_SEVERITY = 5;
    private const ZBX_OP_DECREASE_SEVERITY = 6;
    private const ZBX_OP_SUPPRESS = 7;
    private const ZBX_OP_UNSUPPRESS = 8;
    private const ZBX_OP_CLONE_FIRST = 9;
    private const ZBX_OP_CLONE_LAST = 10;
    private const ZBX_OP_ADD_TAG = 11;
    private const ZBX_OP_SET_TAG = 12;
    private const ZBX_OP_SET_TAG_VALUE = 13;
    private const ZBX_OP_INCREASE_TAG_VALUE = 14;
    private const ZBX_OP_DECREASE_TAG_VALUE = 15;
    private const ZBX_OP_RENAME_TAG = 16;
    private const ZBX_OP_REMOVE_TAG = 17;
    private const ZBX_OP_CLOSE_WINDOW = 18;
    private const ZBX_OP_SET_CAUSE = 19;

    /**
     * Parse raw JSON details from acknowledges.details and return an array of human-readable change strings.
     *
     * @param string $raw_details Raw JSON string from acknowledges.details.
     * @return array<string> List of human-readable descriptions.
     */
    public static function parseDetails(string $raw_details): array {
        $raw_details = trim($raw_details);
        if ($raw_details === '') {
            return [_('Event modified by CEP rule')];
        }

        $decoded = json_decode($raw_details, true);
        if (!is_array($decoded)) {
            return [rtrim($raw_details, '.')];
        }

        $cep_ops = $decoded['cep'] ?? $decoded;
        if (!is_array($cep_ops)) {
            return [_('Event modified by CEP rule')];
        }

        // Normalize single associative operation object
        if (isset($cep_ops['operation']) || isset($cep_ops['action'])) {
            $cep_ops = [$cep_ops];
        }

        $severities = Constants::getSeverityLabels();
        $summaries = [];
        $has_unknown = false;

        foreach ($cep_ops as $entry) {
            if (!is_array($entry)) {
                continue;
            }

            if (!empty($entry['summary']) && is_string($entry['summary'])) {
                $summaries[] = rtrim(trim($entry['summary']), '.');
                continue;
            }

            $op = $entry['operation'] ?? $entry['action'] ?? '';
            $op_str = is_string($op) ? strtolower(trim($op)) : '';
            $op_int = is_numeric($op) ? (int) $op : -1;

            if ($op_str === 'set_severity' || $op_str === 'increase_severity' || $op_str === 'decrease_severity'
                    || $op_str === 'severity'
                    || $op_int === self::ZBX_OP_SET_SEVERITY
                    || $op_int === self::ZBX_OP_INCREASE_SEVERITY
                    || $op_int === self::ZBX_OP_DECREASE_SEVERITY) {
                $sev_obj = is_array($entry['severity'] ?? null) ? $entry['severity'] : [];
                $raw_old = $sev_obj['old'] ?? $entry['old_severity'] ?? null;
                $raw_new = $sev_obj['new'] ?? $entry['new_severity'] ?? (is_scalar($entry['severity'] ?? null) ? $entry['severity'] : null);

                $old_sev = ($raw_old !== null) ? ($severities[(int) $raw_old] ?? (string) $raw_old) : null;
                $new_sev = ($raw_new !== null) ? ($severities[(int) $raw_new] ?? (string) $raw_new) : _('Unknown');

                if ($op_str === 'increase_severity' || $op_int === self::ZBX_OP_INCREASE_SEVERITY) {
                    $summaries[] = ($old_sev !== null && $old_sev !== $new_sev)
                        ? sprintf(_('Increase severity: %s -> %s'), $old_sev, $new_sev)
                        : sprintf(_('Increase severity: %s'), $new_sev);
                }
                elseif ($op_str === 'decrease_severity' || $op_int === self::ZBX_OP_DECREASE_SEVERITY) {
                    $summaries[] = ($old_sev !== null && $old_sev !== $new_sev)
                        ? sprintf(_('Decrease severity: %s -> %s'), $old_sev, $new_sev)
                        : sprintf(_('Decrease severity: %s'), $new_sev);
                }
                else {
                    $summaries[] = sprintf(_('Set severity: %s'), $new_sev);
                }
            }
            elseif ($op_str === 'add_tag' || $op_int === self::ZBX_OP_ADD_TAG) {
                $tag_obj = is_array($entry['tag'] ?? null) ? $entry['tag'] : [];
                $tag = (string) ($tag_obj['tag'] ?? (is_string($entry['tag'] ?? null) ? $entry['tag'] : ''));
                $val_node = $tag_obj['value'] ?? $entry['value'] ?? '';
                $val = is_array($val_node) ? (string) ($val_node['new'] ?? '') : (string) $val_node;
                $summaries[] = ($val !== '')
                    ? sprintf(_('Add tag: %s = %s'), $tag, $val)
                    : sprintf(_('Add tag: %s'), $tag);
            }
            elseif ($op_str === 'set_tag' || $op_int === self::ZBX_OP_SET_TAG) {
                $tag_obj = is_array($entry['tag'] ?? null) ? $entry['tag'] : [];
                $tag = (string) ($tag_obj['tag'] ?? (is_string($entry['tag'] ?? null) ? $entry['tag'] : ''));
                $val_node = $tag_obj['value'] ?? $entry['value'] ?? '';
                if (is_array($val_node) && isset($val_node['old'], $val_node['new'])
                        && (string) $val_node['old'] !== '' && (string) $val_node['old'] !== (string) $val_node['new']) {
                    $summaries[] = sprintf(_('Set tag: %s (%s -> %s)'), $tag, (string) $val_node['old'], (string) $val_node['new']);
                }
                else {
                    $val = is_array($val_node) ? (string) ($val_node['new'] ?? '') : (string) $val_node;
                    $summaries[] = ($val !== '')
                        ? sprintf(_('Set tag: %s = %s'), $tag, $val)
                        : sprintf(_('Set tag: %s'), $tag);
                }
            }
            elseif ($op_str === 'set_tag_value' || $op_int === self::ZBX_OP_SET_TAG_VALUE) {
                $tag_obj = is_array($entry['tag'] ?? null) ? $entry['tag'] : [];
                $tag = (string) ($tag_obj['tag'] ?? (is_string($entry['tag'] ?? null) ? $entry['tag'] : ''));
                $val_node = $tag_obj['value'] ?? $entry['value'] ?? '';
                $val = is_array($val_node) ? (string) ($val_node['new'] ?? '') : (string) $val_node;
                $summaries[] = ($val !== '')
                    ? sprintf(_('Set tag value: %s = %s'), $tag, $val)
                    : sprintf(_('Set tag value: %s'), $tag);
            }
            elseif ($op_str === 'increase_tag_value' || $op_str === 'decrease_tag_value'
                    || $op_int === self::ZBX_OP_INCREASE_TAG_VALUE
                    || $op_int === self::ZBX_OP_DECREASE_TAG_VALUE) {
                $tag_obj = is_array($entry['tag'] ?? null) ? $entry['tag'] : [];
                $tag = (string) ($tag_obj['tag'] ?? (is_string($entry['tag'] ?? null) ? $entry['tag'] : ''));
                $val_node = $tag_obj['value'] ?? $entry['value'] ?? '';
                $prefix = ($op_int === self::ZBX_OP_INCREASE_TAG_VALUE || $op_str === 'increase_tag_value')
                    ? _('Increase tag value')
                    : _('Decrease tag value');

                if (is_array($val_node) && (isset($val_node['old']) || isset($val_node['new']))) {
                    $old_v = (string) ($val_node['old'] ?? '');
                    $new_v = (string) ($val_node['new'] ?? '');
                    if ($old_v !== '' && $new_v !== '') {
                        $summaries[] = sprintf('%s: %s (%s -> %s)', $prefix, $tag, $old_v, $new_v);
                    }
                    elseif ($new_v !== '') {
                        $summaries[] = sprintf('%s: %s = %s', $prefix, $tag, $new_v);
                    }
                    else {
                        $summaries[] = sprintf('%s: %s', $prefix, $tag);
                    }
                }
                else {
                    $val_str = is_scalar($val_node) ? (string) $val_node : '';
                    $summaries[] = ($val_str !== '')
                        ? sprintf('%s: %s = %s', $prefix, $tag, $val_str)
                        : sprintf('%s: %s', $prefix, $tag);
                }
            }
            elseif ($op_str === 'rename_tag' || $op_int === self::ZBX_OP_RENAME_TAG) {
                $tag_obj = is_array($entry['tag'] ?? null) ? $entry['tag'] : [];
                $tag_pair = is_array($tag_obj['tag'] ?? null) ? $tag_obj['tag'] : [];
                $old_tag = (string) ($tag_pair['old'] ?? $tag_obj['old_tag'] ?? $entry['old_tag'] ?? (is_string($entry['tag'] ?? null) ? $entry['tag'] : ''));
                $new_tag = (string) ($tag_pair['new'] ?? $tag_obj['new_tag'] ?? $entry['new_tag'] ?? $entry['value'] ?? '');
                if ($old_tag !== '' && $new_tag !== '') {
                    $summaries[] = sprintf(_('Rename tag: %s -> %s'), $old_tag, $new_tag);
                }
                else {
                    $summaries[] = sprintf(_('Rename tag: %s'), $new_tag !== '' ? $new_tag : $old_tag);
                }
            }
            elseif ($op_str === 'remove_tag' || $op_int === self::ZBX_OP_REMOVE_TAG) {
                $tag_obj = is_array($entry['tag'] ?? null) ? $entry['tag'] : [];
                $tag = (string) ($tag_obj['tag'] ?? (is_string($entry['tag'] ?? null) ? $entry['tag'] : ''));
                $val_node = $tag_obj['value'] ?? $entry['value'] ?? '';
                $val = is_array($val_node) ? (string) ($val_node['old'] ?? '') : (string) $val_node;
                $summaries[] = ($val !== '')
                    ? sprintf(_('Remove tag: %s = %s'), $tag, $val)
                    : sprintf(_('Remove tag: %s'), $tag);
            }
            elseif ($op_str === 'set_name' || $op_str === 'rename' || $op_int === self::ZBX_OP_SET_NAME) {
                $name_obj = is_array($entry['name'] ?? null) ? $entry['name'] : [];
                $new_name = (string) ($name_obj['new'] ?? (is_string($entry['name'] ?? null) ? $entry['name'] : ($entry['value'] ?? '')));
                $summaries[] = sprintf(_('Set name: "%s"'), $new_name);
            }
            elseif ($op_str === 'symptom' || $op_str === 'link_symptom' || $op_int === self::ZBX_OP_SET_CAUSE
                    || isset($entry['cause_eventid']) || isset($entry['cause'])) {
                $cause_obj = is_array($entry['cause'] ?? null) ? $entry['cause'] : [];
                $cause_id = (string) ($cause_obj['eventid'] ?? $entry['cause_eventid'] ?? $entry['parent_eventid'] ?? $entry['value'] ?? '');
                $summaries[] = ($cause_id !== '')
                    ? sprintf(_('Link as symptom to event #%s'), $cause_id)
                    : _('Set as symptom');
            }
            elseif ($op_str === 'suppress' || $op_int === self::ZBX_OP_SUPPRESS) {
                $sup_obj = is_array($entry['suppress'] ?? null) ? $entry['suppress'] : [];
                $until = $sup_obj['until'] ?? ($entry['suppress_until'] ?? ($entry['value'] ?? '0'));
                $until_str = (string) $until;
                if ($until_str === '0' || $until_str === '' || $until_str === 'indefinite') {
                    $summaries[] = _('Suppress');
                }
                elseif (ctype_digit($until_str) && (int) $until_str > 0) {
                    $summaries[] = sprintf(_('Suppress until %s'), date('Y-m-d H:i', (int) $until_str));
                }
                else {
                    $summaries[] = sprintf(_('Suppress (%s)'), $until_str);
                }
            }
            elseif ($op_str === 'unsuppress' || $op_int === self::ZBX_OP_UNSUPPRESS) {
                $summaries[] = _('Unsuppress');
            }
            elseif ($op_str === 'clone_first' || $op_str === 'clone_last' || $op_str === 'clone'
                    || $op_int === self::ZBX_OP_CLONE_FIRST || $op_int === self::ZBX_OP_CLONE_LAST) {
                $src_id = (string) ($entry['source_eventid'] ?? $entry['value'] ?? '');
                $summaries[] = ($src_id !== '')
                    ? sprintf(_('Clone event (from #%s)'), $src_id)
                    : _('Clone event');
            }
            elseif ($op_str === 'close' || $op_int === self::ZBX_OP_CLOSE_EVENT) {
                $summaries[] = _('Close problem');
            }
            elseif ($op_str === 'discard' || $op_int === self::ZBX_OP_DISCARD) {
                $summaries[] = _('Discard');
            }
            elseif ($op_str === 'close_window' || $op_int === self::ZBX_OP_CLOSE_WINDOW) {
                $summaries[] = _('Close window');
            }
            else {
                $has_unknown = true;
                $summaries[] = sprintf(_('Executed CEP operation (%s)'), (string) $op);
            }
        }

        if ($has_unknown && class_exists('\CCepRuleHelper') && method_exists('\CCepRuleHelper', 'buildActionDetailsMessage')) {
            try {
                $native_msg = \CCepRuleHelper::buildActionDetailsMessage($raw_details);
                if (is_string($native_msg) && trim($native_msg) !== '' && strpos($native_msg, '*UNKNOWN*') === false) {
                    $lines = array_values(array_filter(array_map(static function ($line) {
                        return rtrim(trim($line), '.');
                    }, explode(PHP_EOL, $native_msg))));
                    if (!empty($lines)) {
                        return $lines;
                    }
                }
            }
            catch (\Throwable $e) {
                // Keep structured output
            }
        }

        if (empty($summaries)) {
            return [_('Event modified by CEP rule')];
        }

        return $summaries;
    }
}
