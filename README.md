# QUAD - Event Processing (CEP)

<div align="center">

[![GitHub](https://img.shields.io/badge/GITHUB-DIMITRIBELLINI%2FZABBIX--ADV--COMPLEX--EVENT--PROCESSING-24292F?style=for-the-badge&logo=github&logoColor=white)](https://github.com/dimitribellini/zabbix-adv-complex-event-processing)
[![Release](https://img.shields.io/github/v/release/dimitribellini/zabbix-adv-complex-event-processing?style=for-the-badge&label=RELEASE&color=0A84FF&logo=github&logoColor=white)](https://github.com/dimitribellini/zabbix-adv-complex-event-processing/releases)
[![Zabbix](https://img.shields.io/badge/ZABBIX-8.0%2B-D40000?style=for-the-badge&logo=zabbix&logoColor=white)](#quick-start)
[![PHP](https://img.shields.io/badge/PHP-8.2%20--%208.4-777BB4?style=for-the-badge&logo=php&logoColor=white)](#quick-start)
[![License](https://img.shields.io/badge/LICENSE-GPL--2.0-4CC61E?style=for-the-badge)](#license)

Native Zabbix 8.0 frontend module for Complex Event Processing (`API::CepRule()`), featuring a pipeline dashboard, causal window timeline inspector, 9-template correlation wizard, 3-stage Pro rule editor, and interactive SVG flowcharts.

[**Releases**](https://github.com/dimitribellini/zabbix-adv-complex-event-processing/releases) · [**Quick Start**](#quick-start) · [**Features**](#features) · [**Rule Inspector**](#rule-inspector) · [**Rule Flowchart**](#rule-flowchart) · [**Rule Wizard**](#rule-wizard) · [**Pro Editor**](#pro-editor) · [**Correlation Templates**](#correlation-templates) · [**Window Modes**](#window-modes) · [**Architecture**](#architecture)

</div>

---

<div align="center">
  <img src="screenshots/cep_fig1_pipeline.png" alt="QUAD - Event Processing (CEP) Pipeline Dashboard" width="100%" />
</div>

---

## Quick Start

Download the latest release archive from [GitHub Releases](https://github.com/dimitribellini/zabbix-adv-complex-event-processing/releases) or clone the repository directly into your Zabbix 8.0 frontend `modules/` directory.

### Prerequisites

- **Zabbix**: `8.0.0` or newer (requires native `API::CepRule()` and `cep_rule`, `cep_rule_window`, `cep_condition`, `cep_operation`, `cep_window` tables)
- **PHP**: `8.2` – `8.4`

### Release Archive Install

```bash
curl -fsSL https://github.com/dimitribellini/zabbix-adv-complex-event-processing/releases/latest/download/zabbix-adv-cep.tar.gz \
  | sudo tar -xz -C /usr/share/zabbix/ui/modules/
```

*(If your distribution installs the Zabbix web root directly at `/usr/share/zabbix`, extract into `/usr/share/zabbix/modules/` instead.)*

### Git Clone Install

```bash
sudo git clone https://github.com/dimitribellini/zabbix-adv-complex-event-processing.git \
  /usr/share/zabbix/ui/modules/cep-correlation
```

### Enable Module

1. In Zabbix 8.0 Frontend, open **Administration -> General -> Modules**.
2. Click **Scan directory**, then enable **QUAD - Event Processing (CEP)**.
3. Open **Data collection -> Event processing**.

---

## Features

- **Native Zabbix 8.0 API Integration**: Executes 100% of rule creation, updates, cloning, pipeline drag-and-drop ordering, status toggles, bulk actions, and window resets through `API::CepRule()`, with host-group RBAC filtering via `API::Event()->get()`.
- **Engine Health KPIs**: Live counters for `Open Problems in Cache`, `Active Time Windows`, `Problems in Windows`, `Suppressed Problems` (unresolved problems only), `Discarded Events` (`zabbix[cep]`), and `Rules with Errors`, paired with a diagnostic status banner.
- **Execution Pipeline Table**: Ordered by `sortorder ASC` with drag-and-drop reordering (`::`), template subtitles, time window and `Group by` badges, target filter summaries, clickable affected-problem counters (`Windows`, `In Window`, `Suppressed`, `Closed`, `Modified`), flow pills (`Stop` vs `Continue`), and bulk actions (`Enable`, `Disable`, `Reset windows`, `Delete`).
- **Active Windows Monitor**: Cross-rule view listing all open correlation windows across the pipeline with window mode (`Sliding` vs `Fixed tumbling period`), grouping scope (`Host`, `Host group`, `Tag`), member counts, live expiry countdowns, and one-click drill-down.
- **Zero-CLS Async Polling**: Incremental AJAX refresh updates KPIs, pipeline rows, and active window counters without layout shifts or redundant host/tag catalog queries.
- **Role-Based Access Control**: Super Admins receive full rule authoring and pipeline control; standard `User` and `Admin` roles receive read-only pipeline, timeline, history, and flowchart visibility scoped to permitted host groups.
- **Theme Adaptability**: Full support for all 4 native Zabbix themes (*Blue*, *Dark*, *High-Contrast Light*, *High-Contrast Dark*), **QUAD - GUI Plus** (`gui-extra`) presets (*Ocean Blue*, *Deep Slate*, *Total Black*, *Monochrome*, *Soft Azure*, *Silver Gray*), Kiosk mode (`kiosk=1`), and Dashboard URL iframe widgets.

---

## Rule Inspector

<div align="center">
  <img src="screenshots/cep_fig2_inspector_timeline.png" alt="QUAD - Event Processing (CEP) Active Windows Timeline Inspector" width="100%" />
</div>

- **Visual Window Timeline**: Interactive HTML/CSS timeline (`QuadCepWindowTimeline`) with `Full Window` and smart `Focus Events` zoom modes, two-phase `Open -> Suppressed` event bars, vertical dashed `Source trigger` causal lines, purple `CEP update` markers, and live expiry countdowns.
- **Semantic Role Hierarchy**: Dedicated `[▾ N]` disclosure tree gutter grouping `Cause` / `Symptom`, `Upstream` / `Downstream`, and visible lead problems with collapsible suppressed `repeats` in both **Timeline** and **Table** modes (`Grouped` vs `Arrival` order).
- **Event Correlation Drawer**: Clicking any lane displays event timestamps, shared window expiry, event tags, chronological `CEP UPDATES` (`Set tag`, `Increase tag value`, `Link as symptom`), and clickable cross-event navigation (`Root cause of N symptom problem(s)` / `Select #<eventid>`).
- **Incident History**: Clock-bounded (`24h`, `7d`, `30d`) lifecycle log consolidating `event_suppress`, `event_recovery`, and `acknowledges` (`action & 2048`) into one lifecycle row per affected problem under collapsible Cause / Upstream Incident cards (`By Incident` vs `Raw Log`).

---

## Rule Flowchart

<div align="center">
  <img src="screenshots/cep_fig3_flowchart.png" alt="QUAD - Event Processing (CEP) Interactive SVG Rule Flowchart" width="100%" />
</div>

- **End-to-End Execution Topology**: Interactive SVG diagram (`QuadCepRuleFlowchart`) with pan, zoom, `Fit`, and fullscreen `Expand` controls available inside the Rule Inspector, Guided Wizard, and Pro Editor.
- **Stage Visualization**: Maps incoming target conditions, window mode and `Group by` keys, Cause/Symptom ranking branches or `1s Tick` JavaScript evaluation loops, target event filters, and forked window exit or problem recovery triggers.
- **Unfiltered Target Warnings**: Highlights operations targeting `All window events` without a scope filter so broad close or suppress actions are spotted before saving.

---

## Rule Wizard

<div align="center">
  <img src="screenshots/cep_fig4_wizard.png" alt="QUAD - Event Processing (CEP) 9-Template Guided Rule Wizard" width="100%" />
</div>

- **Two-Tier 9-Template Catalog**: Separates 4 everyday correlation patterns from 5 collapsible advanced templates so common enrichment, flapping, and outage rules take seconds to configure.
- **Live Split Preview**: 60% guided parameter form paired with a 40% real-time SVG rule flowchart that updates immediately as conditions, tags, durations, and strategies change.
- **Searchable Tag Autocomplete**: Combobox inputs pre-populated from live Zabbix `host_tag`, `trigger_tag`, and `problem_tag` catalogs.
- **Lossless Re-Editing**: Stores compact wizard state metadata (`<!--quad_cep_meta:...-->`) inside `cep_rule.description` for round-trip Guided Wizard editing, plus one-click **Convert to Pro Rule** whenever custom multi-stage logic is needed.

---

## Pro Editor

<div align="center">
  <img src="screenshots/cep_fig5_pro_editor.png" alt="QUAD - Event Processing (CEP) 3-Stage Pro Rule Editor" width="100%" />
</div>

- **Three Chronological Stages**: Organizes all 6 Zabbix 8.0 `execute_when` hooks into **Before the Window** (`Event occurred`), **Entering the Window** (`Event added`, `Pattern matched`), and **Outside the Window** (`Event evicted`, `Event closed`, `Window closed`).
- **All 18 Native CEP Operations**: Supports `Discard`, `Close`, `Close window`, `Suppress`, `Unsuppress`, `Clone first`, `Clone last`, `Set name`, severity mutations (`Set`, `Increase`, `Decrease`), and tag mutations (`Add`, `Set`, `Set value`, `Increase value`, `Decrease value`, `Rename`, `Remove`).
- **Dual Structured Condition Cards**: Separates **Triggering Event Conditions** (`op.filter`) from **Target Events Filter** (`op.scope_filter`) with `And/Or`, `And`, `Or`, and validated `Custom expression` (`A and (B or C)`) support.
- **ES5 JavaScript Pattern Presets**: Includes 4 idempotent Duktape-compatible presets (*Burst Threshold*, *Redundancy / Quorum Loss*, *Multi-Signal Compound Escalation*, *Oscillation / Flapping Detection*) with inline parameter controls.
- **Pre-Save C-Engine Guardrails**: Client- and server-side `CepValidator` checks block unsupported `HttpRequest` calls, invalid `cep_get_events()` proxy properties, duplicate boolean conditions, invalid duration/capacity ranges (with `{$USER_MACRO}` support), uninitialized tag value arithmetic, and mode shadowing conflicts.

---

## Correlation Templates

### Everyday Templates

1. **Template 1 — Modify or Drop Problems**: Immediate tag enrichment, severity overrides, problem renaming, or pre-database noise discard (`No Window`).
2. **Template 2 — Suppress Flapping Problems**:
   - *Method A (`Repeat Count`)*: Keeps the first problem visible, lazy-initializes and updates a live `repetition` counter tag (`Active repeats` via `Increase` / `Decrease tag value`, or `Total repeats` via `Increase tag value`), suppresses or closes extra repeats (`suppressed_by = flapping`), and closes the window when the visible problem recovers.
   - *Method B (`Open <-> Resolved Oscillation`)*: Dampens flapping triggers after repeated open/resolved cycles in a `Pattern (JS)` window, defaulting to a timed `30m` cooldown (`suppressed_by = flapping`).
3. **Template 3 — Upstream / Downstream Outage Grouping**:
   - *Option A (`Cause & symptoms`)*: Ranks the upstream parent as `Cause #1`, tracks downstream counts via `symptoms` (`event_count_tag`), suppresses downstream `Symptoms`, and closes symptoms when the parent recovers.
   - *Option B (`Pattern (JS)`)*: Order-independent suppression that hides downstream problems whenever an upstream parent is open (even when downstream alerts arrive first), stamps `suppressed_by = upstream_outage`, and removes the tag automatically on `Unsuppress` recovery.
4. **Template 4 — Auto-Close Old Problems**: Resolves stale open problems automatically upon window eviction with optional `closed_by = expired` tagging.

### Advanced Templates

5. **Template 5 — Clear Failures on Success**: Holds transient job failure events in a `Sliding (Once)` window and closes them automatically if a matching recovery/success event arrives in time.
6. **Template 6 — Alert After Repeated Events**: Suppresses raw burst events (`suppressed_by = threshold`), raises a single cloned summary problem once *N* events occur within the `Pattern (JS)` window, and increments `repetition` on subsequent hits.
7. **Template 7 — Cluster / Redundancy Quorum Loss**: Evaluates distinct failing entity tags in `Pattern (JS)` and raises a critical cloned quorum alert only when at least *K* redundant nodes fail concurrently (`suppressed_by = quorum`).
8. **Template 8 — Multi-Problem Severity Escalation**: Escalates open problem severities when at least *M* distinct triggers overlap on the same host or service (`escalation = multiple`).
9. **Template 9 — Hold Problems for External Correlation**: Quarantines new problems for a short hold duration (`correlation = pending`) and unsuppresses standalone problems (`correlation = standalone`) if not linked as symptoms before expiry.

---

## Window Modes

| Mode | Zabbix `window_type` | Lifecycle Behavior | Primary Use Case |
| :--- | :--- | :--- | :--- |
| `No Window` | `0` | Stateless immediate evaluation before DB commit | Tag enrichment, severity override, noise discard |
| `Sliding (Multiple)` | `1` | Per-event independent expiry (`event_clock + duration`) and FIFO capacity eviction | Repeat-count throttling, stale problem auto-close |
| `Sliding (Once)` | `3` | Shared timer extended on each matching arrival; closes all members together | Job retry windows, silence-after-burst correlation |
| `Cause & Symptoms` | `2` | Fixed tumbling period; ranks `#1` as `Cause` and `#2..N` as native Zabbix `Symptoms` | Deterministic upstream/downstream root-cause linking |
| `Pattern (JS)` | `4` | Sliding timer with 1-second Duktape ES5 evaluation (`cep_get_events()`) | Order-independent topology outage, quorum loss, oscillation |

---

## Permissions

| Zabbix Role | Access Level |
| :--- | :--- |
| **Super Admin** | Full access to view telemetry and create, edit, clone, reorder, enable/disable, reset windows, and delete CEP rules |
| **Admin / User** | Read-only access to Pipeline Rules, Active Windows, Rule Inspector timelines, incident history, and SVG rule flowcharts (filtered by native host-group permissions) |

---

## Architecture

```text
cep-correlation/
├── Module.php                          # Zabbix 8.0 module registration (Data collection -> Event processing)
├── manifest.json                       # Module metadata (manifest_version 2.0, _version_base 8.0)
├── actions/
│   ├── BaseAction.php                  # Shared controller helpers, RBAC checks, and JSON response formatting
│   ├── DashboardView.php               # Pipeline dashboard, KPI health evaluation, and AJAX polling endpoint
│   ├── InspectorView.php               # Active window hydration, semantic roles, and incident history endpoint
│   ├── RuleManage.php                  # Pipeline drag-and-drop reorder, toggle, clone, reset, and bulk actions
│   └── RuleSave.php                    # Wizard/Pro rule normalization, validation, and API::CepRule() persistence
├── includes/
│   ├── CepAuditParser.php              # Parser for native CEP JSON audit trails (acknowledges.action & 2048)
│   ├── CepIpcService.php               # Zabbix server liveness check and zabbix[cep] discarded-event telemetry
│   ├── CepRepository.php               # API::CepRule() persistence, RBAC event hydration, and topology role mapper
│   ├── CepValidator.php                # Pre-save C-engine guardrails, formula parser, and ES5 JS pattern checks
│   ├── Constants.php                   # Zabbix 8.0 CEP condition/operation IDs, templates, and JS presets
│   ├── DurationParser.php              # Duration and {$USER_MACRO} range parser aligned with CCepRule
│   └── WizardMapper.php                # Deterministic compiler for all 9 correlation templates
├── views/
│   ├── cep.dashboard.view.php          # Main SSR shell, KPI strip, view switcher, and Active Windows monitor
│   └── partials/
│       ├── inspector_modal.php         # Full-page 3-tab Rule Inspector (Active Windows, History, Rule Flow)
│       ├── pipeline_table.php          # Execution pipeline table with drag handles and live counters
│       ├── pro_editor_modal.php        # 3-stage Pro rule editor with dual condition cards and JS presets
│       └── wizard_modal.php            # Two-step 9-template Guided Wizard with live SVG flowchart preview
└── assets/
    ├── css/cep.correlation.css         # Scoped module styles compatible with Zabbix and GUI Plus themes
    └── js/
        ├── cep.correlation.js          # Pipeline controller, Wizard/Pro state sync, and tag autocomplete
        ├── cep.rule.flowchart.js       # Interactive SVG rule flowchart engine (QuadCepRuleFlowchart)
        └── cep.window.timeline.js      # Interactive causal window timeline renderer (QuadCepWindowTimeline)
```

---

## License

Released under the [GNU General Public License v2.0](LICENSE).
