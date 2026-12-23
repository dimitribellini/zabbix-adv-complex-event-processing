# Changelog

All notable changes to **QUAD - Event Processing (CEP)** are documented in this file.

## [Unreleased]

### Added
- Added live `repetition` counter option (`Active repeats` via `Increase` and `Decrease tag value`, `Total repeats` via `Increase tag value`, or `Off`) and `suppressed_by = flapping` tagging to Guided Wizard Template #2 (`Suppress Flapping Problems`), keeping 1 visible problem by default so suppressed repeats stay inspectable and collapsible (`[▾ N]`, `N repeats`) inside Rule Inspector `Active Windows` and `History`.
- Added optional `symptoms` counter tag (`window.event_count_tag`) to Guided Wizard Template #3 Option A (`Cause & symptoms`), live `repetition` counter + `suppressed_by = threshold` tagging to Template #6, `suppressed_by = quorum` tagging to Template #7, plain-English default tags across Templates #4/#8/#9 (`closed_by = expired`, `escalation = multiple`, `correlation = pending`), and a Pro Editor `CepValidator` tip when `Increase`, `Decrease`, or `Set tag value` targets an uninitialized tag.
- Added top-level `Active Windows` monitor view, full-page 3-tab Rule Inspector (`Active Windows`, `History`, `Rule Flow`), interactive visual window timeline (`QuadCepWindowTimeline` with `Full Window` / `Focus Events` zoom and event detail drawer), interactive SVG rule flowchart (`QuadCepRuleFlowchart`), and bulk pipeline actions (`Enable`, `Disable`, `Reset windows`, `Delete`).
- Added semantic `Upstream`, `Downstream`, and `Suppressed` role badges, left-aligned `[▾ N]` disclosure tree grouping (`Grouped` / `Arrival` switch across `Timeline` and `Table` views), two-phase `Open -> Suppressed` timeline bars with vertical causal trigger lines, smart `Focus Events` auto-zoom on multi-hour windows, and a redesigned `History` tab consolidating 1 lifecycle row per problem under collapsible Cause / Upstream Incident cards (`By Incident` / `Raw Log` toggle).
- Added optional auto-managed `suppressed_by = upstream_outage` reason tagging to Guided Wizard Template #3 Option B (`When Pattern Matches -> Set tag`, paired with automatic `When Window Closes -> Remove tag` on `Unsuppress` recovery) with backward-compatible round-trip loading for legacy rules.
- Added read-only view/inspector support for standard `User` roles (`USER_TYPE_ZABBIX_USER`) with Super Admin RBAC enforcement and UI gating on all rule creation, modification, deletion, toggle, clone, reorder, and window reset controls.
- Added full `Custom expression` (`evaltype = 3`) `formula`, `scope_formula`, and editable condition ID (`A..Z`) support across Guided Wizard, Pro Editor, client guardrails, `CepValidator`, `WizardMapper`, `RuleSave`, `CepRepository`, and `RuleFlowVisualizer`.
- Added support for all 18 Zabbix 8.0 CEP operations (`0..17`, including tag value arithmetic and `Rename tag`) and exact per-hook execution allow-lists (`0..5`).
- Added interactive Time Window Mode help guides in Pro Editor, Guided Wizard, and Live Rule Flow, explaining Sliding vs. Static vs. Pattern modes, FIFO eviction, and single-rule exclusivity.
- Expanded Guided Wizard to a clean Two-Tier 9-Template catalog (4 Everyday Correlation Templates + collapsible `Show 5 Advanced & Pattern Templates` covering Job Retries, Burst Threshold, Redundancy/Quorum Loss JS, Multi-Signal Compound Escalation JS, and External RCA Quarantine) with client-side real-time `RuleFlowVisualizer` synchronization.
- Added 4 C-engine-compliant idempotent ES5 `Pattern (JS)` presets (*Burst Threshold*, *Redundancy / Quorum Loss*, *Multi-Signal Compound Escalation*, and *Oscillation / Flapping Detection*) accessible via `[Load JS Preset...]` with inline parameter controls in the Pro Editor.
- Added Structured Logical Condition Cards across Wizard and Pro Editor with dynamic `[ AND ]` / `[ OR ]` boolean divider pills matching `cep_rule.c:234` evaluation rules and per-card duplicate boolean state prevention.
- Added dual `Triggering Event Conditions` (`op.filter`) and `Target Events Filter` (`op.scope_filter`) operation cards when `Applies to` (`scope`) targets `Other events` or `All events` on `Event added`, `Event evicted`, or `Event closed`.
- Added Forked Exit Topology (`WINDOW EXIT & RECOVERY TRIGGERS` tree branches), mode-accurate Stage 2 headers (`1s Tick` for `Pattern (JS)`), per-stage operation numbering (`1.`, `2.`), and prominent orange `ALL WINDOW EVENTS (UNFILTERED)` warning pills in `RuleFlowVisualizer`.
- Added searchable live Zabbix tag and tag-value autocomplete comboboxes (`host_tag`, `trigger_tag`, `problem_tag`), native `Clone` rule row action, lossless Guided Wizard metadata persistence (`<!--quad_cep_meta:...-->`), one-way `Convert to Pro Rule`, and pre-checked `Reset active time windows upon saving` (`API::CepRule()->resetTimeWindows()`).

### Changed
- Routed 100% of rule create, update, clone, reorder, status toggle, deletion, and window reset operations exclusively through Zabbix 8.0 native `API::CepRule()` with zero standalone SQL writes to CEP tables.
- Implemented strict `scope` (`Applies to`) locks per `execute_when` hook (`Current event` on `Event occurred`, `All events` with conditions in `scope_filter` on `Window closed` and `Pattern matched`), same-hook-only `[↑]` / `[↓]` operation reordering, and `stop = 1` pipeline default for all correlation templates except pure enrichment (`stop = 0`).
- Added client- and server-side C-engine JavaScript guardrails blocking `HttpRequest` network calls and non-existent `.host` / `.hostid` event proxy properties on `cep_get_events()`.
- Renamed Pro Editor and Live Rule Flow execution stages from `STAGE 1` / `STAGE 2` / `STAGE 3` to **`Before the Window`**, **`Entering the Window`**, and **`Outside the Window`** with per-stage `1.`, `2.` numbering, standardized `Time window` section header and `+ Add Condition` / `+ Add Operation` button casing, and aligned Stage 2/3 `Applies to:` + `[↑][↓][×]` controls onto a single row.
- Rendered `0`-condition operation cards as a compact single header bar (`.is-empty`) without an inner box or `Type of calculation:` selector, removed default `Problem state: is opened` auto-seeding on Stage 3 operations, and automatically stripped disallowed conditions when switching an operation hook to `When Problem Recovers`.

### Fixed
- Fixed `CepAuditParser` Zabbix 8.0 `operation: 19` (`ZBX_OP_SET_CAUSE`) JSON extraction to read `cause.eventid` (`{"operation":19,"cause":{"eventid":...}}`), restoring `Link as symptom to event #<id>` descriptions in `CEP Updates` and `History`.
- Enforce action-scoped CSRF token validation and `POST` HTTP method checks on all mutating `cep.rule.save` and `cep.rule.manage` operations.
- Align `CepIpcService::getStats()` with safe Zabbix 8.0 item/history IPC queries and `status.get` liveness ping, eliminating deprecated `stats.get` warnings.
- Extend `CepAuditParser` with native `CCepRuleHelper::buildActionDetailsMessage()` support and numeric op codes `1..19` while preserving severity `0` (`Not classified`) across audit logs, Scenario #1/#6 mappers, and flow badges.
- Harden `CepValidator`, `DurationParser`, `RuleSave`, and client guardrails against empty rule/operation conditions, missing operation parameters (`Set name`, tag ops, `Rename tag`), duplicate boolean conditions, invalid custom formulas, invalid JS pattern proxy properties/bracket access, out-of-range durations/capacities (with `{$USER_MACRO}` support and exact `CCepRule` unit rules: `s/m/h/d/w` up to `365d` for window duration, `s/m/h/d/w/y` up to `5y` for timed suppress), and cross-mode/disjoint false-positive shadowing warnings.
- Fix sliding expiration display for `Pattern (JS)` and `Sliding` windows in `CepRepository` and Inspector (`Last match` + updated `Expires/Closes`), exclude expired suppression records from active counts, batch host/trigger lookups without silent `LIMIT 500` caps, add inspector truncation notices for `Closed` and `Audit Log`, and guard Scenario #2 suppress ops (`OPCOND_PROBLEM_OPEN = YES`) and Scenario #8 escalation (`hasHigherSeverity`).
- Replace translucent/RGBA badge backgrounds and borders with 100% solid high-contrast surface colors for GUI Plus and native Zabbix themes.
- Fixed bidirectional boolean operation condition mapping (`(type, operator)` across IDs `30..35` with `10` = `CONDITION_OPERATOR_YES` and `11` = `CONDITION_OPERATOR_NO`) so negated states (`is not symptom`, `is not suppressed`, `is not cloned`, `is not first`) never flip to positive upon reopening a saved rule.
- Fixed Upstream / Downstream Outage Grouping (Template #3 Option A `Cause & symptoms` and Option B order-independent `Pattern (JS)`) `7d` unlimited window configuration and mutually exclusive `filter` vs `scope_filter` state conditions.
- Excluded resolved problems (`JOIN problem p ON es.eventid = p.eventid WHERE es.cep_ruleid IS NOT NULL AND p.r_eventid IS NULL`) from both global KPI and per-rule `Suppressed Problems` counters.
- Eliminated duplicate `CepRepository::getRules()` calls in `DashboardView` via in-memory `CepRepository::filterRules()`, skipped `getHostMap()`, `getHostGroupMap()`, `getAvailableTags()` (`6x SELECT DISTINCT`), and CSRF token generation during `ajax=1` polling, added static caching to `CepRepository::tableExists()`, hoisted per-rule `event_suppress` / `event_symptom` lookups outside the active-window loop in `CepRepository::getInspectorData()`, and preserved existing user `description` when saving rules from the Guided Wizard.

### Removed
- Removed all vendor/hardware-specific names from template descriptions and defaults, circle `(1)(2)(3)` visualizer headers, and the legacy `Restore Demo Pipeline` action.
- Removed the visible `Sort Order` numeric input from the Pro Editor modal header, replacing it with automatic end-of-pipeline append (`max(sortorder) + 1`) on creation and `sortorder` preservation on edit.

## [1.0.0] - 2026-11-10

### Added
- Implemented View 1 Main Pipeline & Stats Dashboard (`cep.dashboard.view`) with Global CEP Engine Health KPI counters, Status Reason Banner, filter bar, Zero Layout Shift (CLS) async auto-refresh, and drag-and-drop execution pipeline ordering (`[::]`).
- Implemented View 2 Rule Inspector Modal (`cep.inspector.view`) with live telemetry tabs (`Active Windows`, `Suppressed Problems`, `Closed`, and `Modification Audit Log` JSON parser) and `Reset Time Windows`.
- Implemented Guided Wizard Modal (`WizardMapper`) and Pro Editor Modal (`CepValidator`) with full theme adaptability for all 4 native Zabbix themes and all QUAD - GUI Plus presets.
