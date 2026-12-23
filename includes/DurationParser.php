<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

/**
 * Utility class for parsing Zabbix time suffixes (s, m, h, d, w, y) and formatting human-readable durations.
 */
class DurationParser {

    /**
     * Check whether a value is a Zabbix user macro (e.g., "{$CEP_DURATION}" or "{$MACRO:\"context\"}").
     *
     * @param string $value Candidate string.
     * @return bool True if it matches Zabbix user macro syntax.
     */
    public static function isMacro(string $value): bool {
        $value = trim($value);
        return preg_match('/^\{\$[A-Z0-9_.]+(?::.*)?\}$/s', $value) === 1;
    }

    /**
     * Convert a Zabbix duration string (e.g., "30s", "5m", "1h", "14d", "2w", "1y") into seconds.
     *
     * @param string $duration   Duration string.
     * @param bool   $allow_year Allow "y"/"Y" suffix (supported on suppress_duration, not window.duration).
     * @return int Duration in seconds (0 if invalid, empty, disallowed suffix, or macro).
     */
    public static function toSeconds(string $duration, bool $allow_year = true): int {
        $duration = trim($duration);
        if ($duration === '' || $duration === '0') {
            return 0;
        }

        if (ctype_digit($duration)) {
            return (int) $duration;
        }

        if (preg_match('/^(\d+)\s*([smhdwySMHDWY])$/', $duration, $matches)) {
            $val = (int) $matches[1];
            $unit = strtolower($matches[2]);
            switch ($unit) {
                case 's':
                    return $val;
                case 'm':
                    return $val * 60;
                case 'h':
                    return $val * 3600;
                case 'd':
                    return $val * 86400;
                case 'w':
                    return $val * 604800;
                case 'y':
                    return $allow_year ? ($val * 31536000) : 0;
            }
        }

        return 0;
    }

    /**
     * Format a duration in seconds into a concise human-readable string (e.g., "1h 12m 5s").
     *
     * @param int $seconds Duration in seconds.
     * @return string Formatted string.
     */
    public static function formatSeconds(int $seconds): string {
        if ($seconds <= 0) {
            return '0s';
        }

        $days = intdiv($seconds, 86400);
        $seconds %= 86400;
        $hours = intdiv($seconds, 3600);
        $seconds %= 3600;
        $minutes = intdiv($seconds, 60);
        $secs = $seconds % 60;

        $parts = [];
        if ($days > 0) {
            $parts[] = $days . 'd';
        }
        if ($hours > 0) {
            $parts[] = $hours . 'h';
        }
        if ($minutes > 0) {
            $parts[] = $minutes . 'm';
        }
        if ($secs > 0 && $days === 0) {
            $parts[] = $secs . 's';
        }

        return implode(' ', array_slice($parts, 0, 3));
    }
}
