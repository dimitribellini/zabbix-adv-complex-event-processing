<?php declare(strict_types = 1);

namespace Modules\CepCorrelation\Includes;

use CSinger;
use CSessionHelper;

/**
 * Service handling Zabbix Server IPC commands for the CEP Engine:
 * - ZBX_CEP_GET_STATS (stats.events_num, stats.events_discarded)
 * - ZBX_CEP_RESET_RULE (reset active windows for a specific cep_ruleid)
 */
class CepIpcService {

    /**
     * Retrieve global CEP runtime statistics cleanly without triggering
     * `unknown request` or `StatsAllowedIP not set` warnings on Zabbix Server.
     *
     * Checks whether a Zabbix internal stats item (`zabbix[stats,...]`) is already collected
     * in the database to extract live `cep` metrics if available, and verifies server IPC
     * reachability via native `status.get` (`type = ping`).
     *
     * @param int $fallback_open_problems Fallback count of open problems from DB.
     * @param int $fallback_discarded     Fallback count of discarded events from DB.
     * @return array{events_num: int, events_discarded: int, ipc_connected: bool}
     */
    public static function getStats(int $fallback_open_problems = 0, int $fallback_discarded = 0): array {
        $events_num = $fallback_open_problems;
        $events_discarded = $fallback_discarded;
        $fresh_since = time() - 600;
        $got_cep_item = false;

        // 1. Prefer fresh native Zabbix 8.0 `zabbix[cep]` / `zabbix[cep,...]` internal telemetry item.
        $res_cep = @DBselect(
            "SELECT ht.value FROM items i " .
            "JOIN history_text ht ON ht.itemid = i.itemid " .
            "WHERE (i.key_ = 'zabbix[cep]' OR i.key_ LIKE 'zabbix[cep,%') " .
            "AND i.status = 0 AND ht.clock >= " . (int) $fresh_since . " " .
            "ORDER BY ht.clock DESC LIMIT 1"
        );
        if ($res_cep && ($row = DBfetch($res_cep)) && !empty($row['value'])) {
            $decoded = json_decode((string) $row['value'], true);
            if (is_array($decoded)) {
                $got_cep_item = true;
                if (isset($decoded['cache']['events'])) {
                    $events_num = (int) $decoded['cache']['events'];
                }
                elseif (isset($decoded['events']['assessed'])) {
                    $events_num = (int) $decoded['events']['assessed'];
                }
                if (isset($decoded['events']['discarded'])) {
                    $events_discarded = (int) $decoded['events']['discarded'];
                }
            }
        }

        // 2. Fallback to fresh `zabbix[stats,...]` payload if `zabbix[cep]` is not yet collected.
        if (!$got_cep_item) {
            $res_stats = @DBselect(
                "SELECT ht.value FROM items i " .
                "JOIN history_text ht ON ht.itemid = i.itemid " .
                "WHERE i.key_ LIKE 'zabbix[stats%' AND i.status = 0 AND ht.clock >= " . (int) $fresh_since . " " .
                "ORDER BY ht.clock DESC LIMIT 1"
            );
            if ($res_stats && ($row = DBfetch($res_stats)) && !empty($row['value'])) {
                $decoded = json_decode((string) $row['value'], true);
                $data = is_array($decoded['data'] ?? null) ? $decoded['data'] : (is_array($decoded) ? $decoded : []);
                $cep = is_array($data['cep'] ?? null) ? $data['cep'] : [];
                if (isset($cep['cache']['events']) || isset($cep['events_num']) || isset($cep['events']['assessed'])) {
                    $events_num = (int) ($cep['cache']['events'] ?? $cep['events_num'] ?? $cep['events']['assessed']);
                }
                elseif (isset($cep['events']) && is_numeric($cep['events'])) {
                    $events_num = (int) $cep['events'];
                }
                if (isset($cep['events']['discarded']) || isset($cep['events_discarded']) || isset($cep['discarded'])) {
                    $events_discarded = (int) ($cep['events']['discarded'] ?? $cep['events_discarded'] ?? $cep['discarded']);
                }
            }
        }

        $ping = self::sendIpcRequest([
            'request' => 'status.get',
            'type' => 'ping'
        ], true);

        return [
            'events_num' => $events_num,
            'events_discarded' => $events_discarded,
            'ipc_connected' => is_array($ping) && ($ping['response'] ?? '') === 'success'
        ];
    }

    /**
     * Send a raw ZBXD\x01 JSON request to Zabbix Server if configured.
     *
     * @param array $payload     Request payload.
     * @param bool  $include_sid Whether to attach user session ID.
     * @return array|null Decoded JSON response or null on failure.
     */
    private static function sendIpcRequest(array $payload, bool $include_sid = true): ?array {
        global $ZBX_SERVER, $ZBX_SERVER_PORT;

        $host = !empty($ZBX_SERVER) ? (string) $ZBX_SERVER : '127.0.0.1';
        $port = !empty($ZBX_SERVER_PORT) ? (int) $ZBX_SERVER_PORT : 10051;

        if ($host === '' || $port <= 0) {
            return null;
        }

        if ($include_sid) {
            try {
                if (class_exists('CSessionHelper') && method_exists('CSessionHelper', 'getId')) {
                    $sid = CSessionHelper::getId();
                    if ($sid) {
                        $payload['sid'] = $sid;
                    }
                }
            }
            catch (\Throwable $e) {
                // Ignore session token lookup errors
            }
        }

        $json = json_encode($payload, JSON_UNESCAPED_SLASHES);
        if ($json === false) {
            return null;
        }

        $errno = 0;
        $errstr = '';
        $socket = @fsockopen($host, $port, $errno, $errstr, 0.35);
        if (!$socket) {
            return null;
        }

        stream_set_timeout($socket, 0, 350000);

        $length = strlen($json);
        $header = "ZBXD\x01" . pack('P', $length);
        $written = @fwrite($socket, $header . $json);
        if ($written === false) {
            @fclose($socket);
            return null;
        }

        $raw = '';
        while (!feof($socket)) {
            $chunk = @fread($socket, 4096);
            if ($chunk === false || $chunk === '') {
                break;
            }
            $raw .= $chunk;
        }
        @fclose($socket);

        if (strlen($raw) > 13 && substr($raw, 0, 5) === "ZBXD\x01") {
            $raw = substr($raw, 13);
        }

        $decoded = json_decode($raw, true);
        return is_array($decoded) ? $decoded : null;
    }
}
