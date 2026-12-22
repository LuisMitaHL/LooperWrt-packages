# luci-app-usteer-pro Specification

UX/UI and frontend behavior for `luci-app-usteer-pro`. Companion to the daemon/policy
specification (`usteer-pro/SPEC.md`). The current flat 10-tab knob form is cleanup backlog.

## Purpose and principles

- Make multi-AP steering effortless in mixed deployments and temporary sites: automatic safe defaults
  and intent-level controls first; raw daemon knobs never required for normal operation.
- Progressive disclosure: monitoring and clear decisions up front; all documented daemon options
  remain reachable under **Settings → Advanced**.
- Single source of truth: daemon schema/defaults/capabilities and UCI drive the UI; no duplicated
  policy math or silent defaults. UI-only labels/help text are allowed.
- Standard LuCI components and theme variables, minimal custom CSS, responsive and accessible.
  Theme-aware light/dark; status never conveyed by color alone. Keyboard/focus, labels, semantic
  headings, and mobile table/drawer behavior are required.
- English source strings + shipped Spanish (`es`) via standard `po2lmo`; other locales deferred until
  translated. Use the `usteer-pro` identity everywhere visible/runtime (`Usteer Pro`, menu/view/route,
  ACL, init/config paths); no `usteer-ng` references.
- No fake controls or fabricated data: unavailable capabilities/actions are disabled with an
  explanation; daemon-down, mismatch, loading, empty, and stale states are explicit.

## Information architecture

Single LuCI app entry (`Network → Usteer Pro`) with four deep-linkable areas; detail views use
drawers/modals without losing list/filter state.

- **Overview** (landing):
  - Daemon health/status, current profile or `Custom settings` state, automatic vs monitor-only status.
  - Non-blocking setup/review card for detected radios/APs/peers and suggested non-normal roles;
    suggestions marked as guesses, apply/reject individually, never silently written.
  - Actionable alerts/warnings (unavailable hostapd/kernel capability, missing/uncertain topology,
    off-radar settings, unsupported profile options), each with cause and suggested resolution.
  - At-a-glance counts: APs/radios, associated clients, recent steering activity; bounded recent-event
    feed; links into Clients/Network/Settings. No raw threshold knobs on Overview.
- **Clients**:
  - Searchable/filterable client table/grouped rows: MAC/hostname, connected AP, radio, band, signal,
    capability/status badges, active steering state or override.
  - Client detail drawer: protocol capabilities (802.11k/v, supported bands/rates), current/seen
    AP/BSS/band/signal, steering state/reason, recent attempts/outcomes/cooldown, and per-MAC policy
    overrides (none/never steer, preferred/forbidden method, aggressiveness, sticky). Overrides are
    persisted in documented UCI options, visible as badges, and editable/removable; they take
    precedence over automatic choice except that `monitor-only` still blocks all steering.
- **Network**:
  - APs/radios grouped into cards/tables: AP name/address, radio, bands/detected hardware
    capability, class, role badge, tier, client count, capacity/load bars with text values, and
    inline class/role edit plus apply/reject suggestion actions.
  - Role suggestions (`edge`/`directional`/`last_resort`) require confirmation; `normal` auto
    assignment may be automatic. Applying a suggestion writes explicit documented UCI options.
  - Hearing map: searchable/filterable table of local/remote client sightings and BSS/radio details.
    No node-link topology graph dependency in v1.
- **Settings**:
  - Primary intent controls: deployment/profile choices (default auto/balanced, temporary/mixed
    venue, high-density, legacy/IoT, monitor-only), `Custom settings` labeling, reset-to-automatic
    defaults, and only scope-critical setup the daemon cannot infer. No raw threshold math.
  - **Advanced** (collapsed by default): every daemon schema option grouped logically, with
    description, canonical default/recommended value, unit/range, changed-from-default indicator,
    validation, and per-field reset. Search/filter when the catalog is large. Missing/unknown options
    are never hidden; parity tests fail on drift.

## Key flows and behavior

- **First run / automatic setup**: daemon starts with safe automatic defaults immediately; no
  mandatory wizard. Overview shows a review card if suggestions or required setup exist. Dismissing
  keeps safe behavior; applying writes explicit UCI values. Existing manual config is never
  overwritten by detection.
- **Profiles**: selecting a profile previews what it changes and any skipped/unavailable options,
  then applies via explicit documented UCI writes. No hidden runtime overlay: a later manual option
  edit produces `Custom settings` and is not silently reverted. Reset-to-auto requires confirmation
  and names affected options; network/interface/SSID/syslog-like unrelated settings are untouched
  unless documented as part of that action. Temporary deployments use the same quick profile/apply/
  reset flow with immediate local convergence, no controller/cloud dependency.
- **Per-client overrides**: create/edit/remove from client detail using intent labels with advanced
  values available; show active overrides and their effect in client rows/detail. In `monitor-only`,
  explain that no steering occurs regardless of overrides.
- **Warnings and errors**: distinguish error/warning/info; show actionable cause/fix, not alert spam.
  Transient steering decisions belong in the recent-event feed. Destructive/reset actions require
  confirmation. Refreshing monitoring data never discards unsaved form edits.
- **Observability**: recent steering decisions/outcomes/reasons come from a bounded in-memory daemon
  ring buffer via ubus, filterable by client/action/severity; no persistent event database. The UI
  states that history clears on daemon restart. No manual roam/steer/kick actions in v1, including
  Advanced; steering is automatic or policy-override driven.

## Data, API, and packaging contracts

- Consume only the coherent `usteer-pro` ubus API and documented UCI schema; no legacy `usteer` ubus
  config methods, no parsing syslog/hostapd_cli for policy, no compatibility shims.
- Add read-only structured ubus views needed by the UI (capabilities/health, client diagnostics and
  attempts, recent bounded events, schema/profile capability metadata). Validate and version these
  contracts; if a method is absent from an older daemon, disable that view with a clear mismatch
  warning and never crash. All permissions use least-privilege `luci-app-usteer-pro` ACL scoped to
  `usteer-pro` ubus/UCI/init paths; remove broad unused exec/file grants.
- The daemon remains canonical for option names/defaults/validation/profile values; LuCI option
  bindings, profile tables, and ACL must be verified by automated parity tests. All daemon options
  must appear in Advanced and nothing undocumented may be written.

## Acceptance scenarios

1. Fresh minimal install lands on Overview with daemon healthy, automatic safe configuration, and
   (when present) review suggestions; no blocking wizard and no suggestion silently applied.
2. Applying a profile previews effects, explicitly writes documented UCI values, and manual edits
   afterward remain as `Custom settings`; reset restores automatic defaults after confirmation.
3. Mixed-client list/detail shows legacy vs capable STA protocol capabilities, steering state/reason,
   attempt outcomes/cooldowns, and working per-MAC overrides; `monitor-only` visibly disables effects.
4. Network view shows AP/radio roles, class, capability, capacity/load bars; role hints require
   confirmation; hearing map filters correctly; no topology graph is required.
5. All daemon schema options and defaults appear in collapsed Advanced with changed/current markers
   and per-field reset; no raw knobs block first-run setup; parity test catches drift.
6. Recent events are bounded, filterable, identify decisions/outcomes, clear on restart with clear
   labeling, and persist nowhere; no manual kick/steer button exists.
7. UI passes keyboard/focus/responsive/theme checks, ships compiled English/Spanish strings, uses
   only `usteer-pro` identity and scoped ACL, and handles daemon-down/method-mismatch gracefully.
