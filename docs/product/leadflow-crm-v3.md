# Leadflow CRM 3.0 — Admissions operations and security

**Product requirements • 16 December 2026 • Draft for approval**  
Audience — admissions leads, administrators, engineering and QA.  
Baseline — [main at f983f47](https://github.com/Vishal-Mernstack/crationcopy/tree/f983f4763dc9558e2caab0c16c309286da07da8e). This document specifies target behaviour. Release gates below require separate implementation and verification.

## 1. Product outcome

An employee opens the CRM and immediately knows which leads just arrived and which callbacks are due. A manager can select Vishal, see how many interested leads he owns, open those records, and verify his most recent work. An administrator can trace a student from first enquiry through transfers, calls, enrollment and a later registration without losing attribution.

**Pilot success measures.** Establish a two-week baseline for median first response time, share of callbacks completed on time, and enquiry-to-enrollment conversion by platform. Compare weekly using the same definitions. Require zero cross-team disclosures in authorization tests and zero duplicate attempts, enrollments or notifications in retry tests. Business targets require admissions approval.

| Area | Verified baseline | Required change |
|---|---|---|
| Work queues | Status tabs, IST callback filters, attempt comparisons and structured reasons | Fresh vs reassigned, receipt time, separate work inbox, exact attempt shortcuts, clearer reasons |
| Access | Admin and agent roles, team text, manual and round-robin assignment | Real teams, manager scope, manager-owned leads, custom allocation |
| Calling | Device dialer link and manual outcomes | Browser voice session, verified inbound events, live alerts and reconciliation |
| Student history | Repeat enquiry linked to phone, one enrollment reference on lead | Verified student identity and multiple enrollment records |
| Reporting | Admin portfolios, activity dates and employee drill-down | Manager-scoped reporting, Interested work and last activity for each lead |
| Campaigns | Source and campaign text, outbound campaigns and explicit attribution | Connected acquisition platforms, immutable touches and conversion cohorts |

Implementation references — [store](../../store.mjs), [HTTP routes](../../server.mjs), [client](../../public/app.js), [regression tests](../../test/v2.test.mjs).

## 2. Roles and data boundaries

**P0 · Access must be enforced before enabling manager accounts.** An administrator retains organization-wide oversight. Each lead has one current owner and a responsible team. A manager can also own personal leads. Peers cannot browse one another’s portfolios.

| Action | Administrator | Manager | Employee |
|---|---|---|---|
| Create teams, appoint managers, change roles | Yes | No | No |
| View active leads and search | Organization | Explicitly managed teams plus own | Own assignments |
| View employee reports | Organization | Managed team activity only | Own aggregates |
| Write call results and notes | Review and correct by audited action | Own leads | Own leads |
| Allocate or transfer | Any eligible owner or manager | Within managed team, if delegated | No |
| View history | Full | Events recorded under authorized team scope | Current assignment only |
| Dump, restore, bulk export, connectors and credentials | Yes, audited | No | No |
| Campaign analytics | Organization | Team-scoped aggregate and allowed leads | Source on own leads only |

**FR-01 · Team setup.** Admin creates a unique team, chooses an active manager, adds members, sets availability and capacity, and reviews the resulting access list before saving. Proposed default is one primary team per employee and explicit manager-to-team memberships. Shared names never confer access. If no manager is appointed, the admin handles escalations. Deactivate teams only after resolving open ownership.

**FR-02 · Membership changes.** Show a handoff preview for transfers, departures and manager replacement. Revoke old access immediately, including open tabs, exports, live notification subscriptions and call tokens. Preserve historical team IDs on events. A former manager loses team access. A new manager sees that team’s authorized history only. If a lead leaves a team, its past work remains in that team’s aggregate totals. Hide its current contact details and disable the lead link for that team.

**FR-03 · Custom allocation.** Admin selects individual records, a saved filter or an import batch. Choose a named employee or manager, or specify exact quantities per recipient. Preview eligible total, destination, skipped reasons and remainder. Use oldest receipt first, then lead ID, for automatic selection. Reject excess allocation. Assign each lead once. Example — from 100 eligible leads, assign 40 to Vishal, 35 to Rahul and 15 to the manager. Leave 10 in the authorized unassigned queue. Keep round robin as a separate option. Manager ownership in round robin requires explicit opt-in.

**FR-04 · Transfers.** Require a reason, current version and destination authorization. Commit assignment end, new owner, team, receipt timestamp, history and notification together. Same-owner assignment is a no-op. Transfer resets current attempt count and starts Untouched. Keep lifetime attempts, original source, consent, old owner and previous disposition. If a callback is pending, preserve the promised time, transfer the task and notify the new owner. Never silently discard it. Block routine transfer of archived, opted-out and verified enrolled records. Handle new student enquiries through FR-13.

## 3. Lead directory and work inbox

**FR-05 · Receipt and freshness.** Show three separate times on a lead — first enquiry, CRM import/creation and current assignment received. Use the server’s assignment start for “Received by me”. Display IST and elapsed waiting time. Store UTC. Unknown source time stays blank. Filters accept date and time, including Today, Yesterday, Last 7 days and Custom. Use inclusive local calendar days with an exclusive next-day boundary.

| Queue or filter | Definition |
|---|---|
| Fresh Untouched | First assignment, no logged work under that assignment |
| Reassigned Untouched | Subsequent assignment, no logged work by the new owner |
| All Untouched | Both queues, excluding unassigned and archived records |
| My work inbox | Untouched and open callbacks, deduplicated by lead with both badges if applicable |
| Call Back | Today, Tomorrow, Overdue, Upcoming and Custom date/time |
| Interested | Hot, Cold, Future Prospect, plus Unclassified for legacy records |
| Call attempts | 0, 1, 2, 3, 4+, or numeric comparison against current assignment or lifetime |
| Call result | Connected, Did Not Pick Up, Switched Off, No Incoming, Busy, Wrong Number, Invalid Number |
| Other queues | Not Interested, Not Workable, Enrolled, Re-register, Inbound, Outbound, Retry Review and admin-only Dump |

Opening a record, receiving an assignment or clicking Dial does not count as work. A logged attempt, manual conversation or documented substantive disposition ends untouched status. A manual communication on an untouched lead moves it to Contacting unless the employee chooses another valid disposition.

**FR-06 · Combined filters.** Allow team, owner, course, platform, source, campaign, current status, dependent reason, temperature, date field, activity direction, latest result, any historical result, count comparator, callback due and enrollment type. Use AND between fields and OR within a multi-select. Clear incompatible child filters on parent change. Display active chips, matching count, reset, server pagination and stable sorting. Selecting a dashboard count opens the same authorized query. Export must use the same scope. A filter cannot widen role access.

### Disposition rules

**FR-07 · Store lifecycle, result, priority, next task and archive state independently.** A failed retry on a Hot lead preserves its interest level. An unanswered first call can move to Call Back when a due time is chosen. The caller can schedule a follow-up for an Interested lead without changing its status.

| Status | Required data and exact options |
|---|---|
| Untouched | Set by assignment only |
| Contacting | Recorded work, outcome or note and next action where appropriate |
| Interested | Hot, Cold or Future Prospect. Require a next review date for Future Prospect |
| Call Back | Today or Tomorrow quick pick plus time, or custom date/time. Require a future due time for a new task |
| Not Interested | Price too high, Decision changed, Value not offered, Looking for a different course, Looking for offline classes, Going to a competitor, Other with explanation |
| Not Workable | Not eligible, Age above course limit, Age below course limit, Wrong number, Invalid number, Undergraduate, Not working, Other with explanation |
| Enrolled | Verified student, course, intake, enrollment date, unique reference and verifier |

Require remarks on disposition changes. Eligibility reasons trigger human review against approved course criteria. Never reject automatically using age, education or employment. Keep the old combined “Undergraduate / not working” value as legacy until reviewed. Preserve old labels in history. Wrong and invalid numbers suspend outreach to that destination until corrected and verified.

**FR-08 · Callback tasks.** Save owner, due time, creator, changes, completion time and result. Rescheduling requires reason and preserves old due time. Show overdue tasks first, then earliest deadline. Today includes overdue items from today. Tomorrow excludes them. A single lead may appear in multiple views. Completing one task cannot close another. Legacy date-only callbacks display “Time unspecified” and require confirmation before a timed reminder.

**FR-09 · Attempt thresholds and Dump.** Count distinct outbound attempts that actually reached dialing, including unanswered attempts. Exclude inbound calls, repeated provider events, dialer opens and setup failures. Display attempt 1, 2, 3 and the full count after 3. Provide <, =, >, ≤, ≥ and Between with a visible scope selector. Proposed defaults — review after three unsuccessful attempts per assignment and flag at ten lifetime outbound attempts. A lead called exactly ten times matches =10 and ≥10, never >10. Allow an admin to select a flagged cohort, inspect last outcome, callbacks and consent, and archive eligible records with a required reason. Never auto-dump. Restore requires a reason and preserves history and opt-outs. Archive hides the record from normal views and cancels pending outreach.

## 4. Inbound, outbound and alerts

**FR-10 · Call from the website.** On an authorized lead, present Call, connection state, microphone permission, mute, hang up, elapsed time and wrap-up. The backend checks current ownership, contact restrictions and call policy before issuing a short-lived voice session bound to employee and destination. Resolve the number on the server. Never allow arbitrary destinations through this control. A configured voice provider and approved business number are required. If unavailable, offer a clearly labelled device-dialer fallback with manual logging. Keep browser calling off until configured. Disable recording by default.

**FR-11 · Receive calls.** Accept authenticated provider events for ringing, answered, ended, missed and failed. Match the business number and normalized caller within authorized scope. Known lead → current owner. Unavailable owner → designated team queue. Unknown caller → restricted inbound queue. Multiple matches → human resolution with no automatic merge. Notify the authorized recipient as the phone rings, with Answer if browser voice is available and Open lead if authorized. Resolve simultaneous answers atomically. Close duplicate ringing alerts across devices. Missed calls create one follow-up and an unread alert. An inbound call never increases outbound attempt counts or restores marketing consent.

**FR-12 · Notifications.** Deliver assigned Untouched, transferred Untouched, incoming call, missed call, callback due and review alerts. Create durable in-app notifications and use an authenticated event stream for active sessions. Reconnect from the last event and retrieve unread items after downtime. Deduplicate by recipient, type and event ID. Group bulk assignments into one alert with exact count and a filtered link. Show read/unread, mark all read and authorized deep links. Use masked generic text on lock screens. Optional browser notifications require permission. If permission is denied, keep the in-app inbox. Proposed target is p95 under 3 seconds from accepted ringing event to a connected client, and under 5 seconds for new lead alerts.

**Failure handling.** Keep provider call ID, leg ID, event ID, direction, timestamps, employee, assignment and business number. One conversation may have several legs. Deduplicate transitions and preserve terminal states on late events. Associate manual wrap-up with the existing call. Reconcile unmatched events and provider outages in an admin queue. If ownership changes during a call, preserve original employee credit and block stale lead changes pending review. Mark manual records and provider-confirmed records separately.

## 5. Enrolled and Re-register

**FR-13 · Returning students.** Keep a persistent student identity with multiple enquiries and enrollments. Search by verified student ID or enrollment reference. A phone or email match is a candidate for confirmation, especially for shared family numbers. Keep the original enrollment intact.

1. A returning student enquires. Create a linked enquiry with its own campaign, receipt, owner and next action. Display it in Returning enquiries.
2. On confirmation, create a new enrollment with distinct reference, course, intake and verifier. Replaying a reference is idempotent. Flag conflicts for review.
3. Re-register shows students with two or more distinct verified, non-voided enrollment records. Show first and latest course, dates, count, current owner and source. Let admins drill into each enrollment. Distinguish unique returning students from additional enrollments.
4. A repeat enquiry, contact edit or spreadsheet retry alone never creates a new enrollment. Record cancellations and corrections as history. Preserve consent across all linked records.

## 6. Employee and campaign dashboards

**FR-14 · Team performance.** Provide team, employee and date selectors. Show active portfolio, fresh, reassigned, callbacks, current Interested, Hot/Cold/Future Prospect, Not Interested, Not Workable, enrolled and overdue. Include last recorded work with channel, outcome, lead, timestamp, remarks and next action. Use event time descending and event ID descending for ties. Display “No recorded work” if empty. Separate last work overall from last work on Interested leads in the selected period. Opening a screen, login, auto-send and receiving an assignment do not count as employee work.

| Question | Calculation |
|---|---|
| How many Interested leads does Vishal have now? | Distinct non-archived leads currently owned by Vishal with status Interested |
| How many did he move to Interested? | Distinct leads where Vishal changed another status to Interested during the selected period |
| How many Interested leads did he work on? | Distinct leads with a qualifying work event by Vishal when status immediately before or after the event was Interested |
| How many employees worked on Interested leads? | Distinct authorized actor IDs from the preceding event set |
| What did he do last? | Latest qualifying event he personally recorded, with IST time and lead link where authorized |
| When did the lead arrive? | First enquiry, CRM creation and current assignment start displayed separately |

Count calls, logged conversations and substantive status updates as work. Store status at event time for manual communications. Where historical status cannot be established, show Unknown and disclose exclusions. Never substitute current status for historical state. Preserve original actor credit after transfer. Report unique leads separately from total calls. Employee sums may exceed team-wide distinct leads. Clicking a historical metric opens matching event history, even when live ownership has changed, subject to access controls.

**Worked example.** Vishal moves lead A to Hot and logs two later calls. He receives lead B and marks it Cold. Admin transfers A to Rahul. Vishal now owns one Interested lead, worked two Interested leads and moved two to Interested during the period. Rahul sees A as Reassigned Untouched. The administrator still sees all four work events.

**FR-15 · Acquisition connections.** Admin connects approved website forms, ad lead forms, referral links, inbound numbers or imports. Provide authorize, test, field mapping, sync status, last success, failures, retry and disconnect. Proposed initial integrations are website forms and CSV with platform metadata, followed by Meta and Google lead forms after account approval. Preserve platform, external account, campaign ID and name, ad set/group, ad or creative ID, form, landing page, UTM source/medium/campaign/content/term, external enquiry ID and source timestamp where supplied. Strip unnecessary or sensitive URL parameters. Never identify campaigns by name alone.

Deduplicate by connector account and external enquiry ID. Repeated delivery returns the original result. A genuine later enquiry appends a touch and preserves first-touch source. Capture the latest touch separately. Keep Unknown visible for unmapped sources. A CSV import is an intake method and may carry an independent marketing platform. Show source and campaign on the lead, timeline and enrollment.

**FR-16 · Campaign dashboard.** Separate acquisition performance from outbound message delivery. Filter by date, platform, account, campaign, course, team and employee. Allow drill-down to authorized leads and events. Show last sync, delayed data and missing attribution.

- Acquisition funnel — valid enquiries, unique leads, assigned, contacted, Interested, callbacks, verified enrollments, returning students and rejected duplicates. Show both event-date activity and enquiry-date cohorts with explicit labels.
- Default attribution — first identifiable acquisition touch for the enquiry. Associate each verified enrollment with one enquiry. Proposed conversion window is 30 days from that enquiry. Show later conversions separately. Never attribute an enrollment twice in a single model. Show unmatched conversions separately.
- Conversion rate — unique leads enrolled within the window divided by unique leads in the selected acquisition cohort. Label incomplete cohorts. Show unavailable when the denominator is zero.
- Cost per lead and cost per enrollment — verified spend divided by the respective cohort counts. Display unavailable if spend is missing, currencies differ or count is zero.
- Outbound engagement — eligible, queued, attempted, provider-confirmed sent, delivered, failed, suppressed, opted out, attributed replies and linked enrollments. A WhatsApp shortcut alone provides no delivery evidence. Maintain consent checks at approval and dispatch.

## 7. Security and operational requirements

These are release requirements. No production security assessment is implied.

| ID | Required control | Release evidence |
|---|---|---|
| SEC-01 | Deny by default. Resolve role, memberships, owner and event team from authenticated server state on every request. Apply scope before search, aggregation, pagination, export, notification and live-event delivery. | Automated matrix for admin, two teams, manager, employee, inactive user and unassigned records |
| SEC-02 | Require MFA for privileged roles, secure password storage, HTTPS, HttpOnly Secure SameSite cookies, CSRF protection, session expiration and revocation on role or team changes. Rate-limit login, uploads and calling. | Session and role-change tests, deployment configuration review |
| SEC-03 | Require signed provider callbacks using the provider’s documented validation method, replay checks and durable event deduplication. Keep secrets server-side in a secret store. Scope and rotate credentials per account. | Invalid, expired, duplicate and wrong-account events cause zero unauthorized changes |
| SEC-04 | Use parameterized queries, strict input allowlists, bounded spreadsheet processing, safe output encoding and spreadsheet formula escaping. Recheck every selected ID at bulk commit. | Import, export, mixed-scope bulk and stale-update tests |
| SEC-05 | Record actor, team, target, old/new values, reason, UTC time and request ID for privileged actions, transfers, enrollment corrections, consent and connector changes. Limit audit access. Exclude credentials, unnecessary personal data and audio from logs. | Trace a sample transfer and export to the responsible actor |
| SEC-06 | Encrypt transport, stored databases and backups. Restrict exports, mask sensitive notification content, and define retention, deletion, consent evidence and recording rules with the organization before launch. | Data inventory, approved retention schedule, backup restore exercise |
| SEC-07 | Recheck permissions and contact restrictions before dialing or dispatch. Block automated outreach on opt-out, invalid number or archive. Cap call rates and campaign volume. Provide an admin pause switch. | Queued and in-flight state tests, stop and recovery demonstration |

**Privacy default.** Notifications, aggregate counts and search suggestions must not reveal an out-of-scope lead. On revoked access, clear cached records and dismiss stale alerts. The public repository must contain only synthetic test data and placeholder configuration. Keep operational secrets, student records, access tokens and real provider payloads outside Git.

## 8. Engineering plan

| Entity | Minimum additions |
|---|---|
| Team and membership | Stable team ID, role, manager scope, valid-from/to, active flag and assignment permission |
| Lead and assignment | Team ID, owner, assignment sequence, receipt time, first work time, previous assignment, disposition snapshot and version |
| Work event and callback | Actor and team at event time, before/after status, channel, direction, outcome, timestamps, task owner and completion reason |
| Student and enrollment | Verified student ID, enquiry ID, unique enrollment reference, course, intake, verifier, state and corrections |
| Call and provider event | Provider account, call, leg and event identifiers, source of evidence, state, processing status and timestamps |
| Source touch and campaign | External connector/account IDs, platform, campaign identifiers, source timestamp, attribution and sync state |
| Notification and audit | Recipient, event key, read time, scope, delivery state, actor and correlation ID |

**API changes.** Extend lead listing with receipt range, freshness, attempt scope and platform filters. Extend team performance and employee activity routes with authorized manager scope and event-time interest filters. Add team membership, allocation preview/commit, enrollment verification, returning students, voice session, signed call events, authenticated notifications and acquisition analytics endpoints. Require idempotency keys on side-effecting creation operations and optimistic versions for ownership changes. Return actionable row errors with no out-of-scope names or phone numbers.

**Migration.** Back up and restore-test a copy first. The current user role constraint admits admin and agent only. Migrate it explicitly before enabling managers. Map team text to reviewed stable IDs, grant no implicit manager rights and quarantine ambiguous memberships. Derive assignment receipt from assignment start. Preserve legacy Converted, unknown work times, date-only callbacks and old reason labels for review. Do not manufacture historical calls or verified enrollments. Reconcile counts, ownership, open callbacks and event IDs. Pilot behind feature switches. On failure pause writes and integrations, reconcile queued events, then revert to a verified recovery point with a plan to replay intervening writes.

**Performance targets for validation.** Pilot with 10,000 leads and 25 concurrent users. Aim for p95 under two seconds for scoped lists and dashboards and under one second for ordinary writes, excluding external provider latency. Index team/owner/status, assignment receipt, task due time, actor/event time and provider deduplication keys. Measure query latency, failed imports, missed alerts, retries and connector lag. Test recovery before production.

## 9. Acceptance tests

| Test | Scenario and expected result |
|---|---|
| AC-01 | First assignment appears in Fresh with correct IST receipt and exactly one alert. Replaying the request changes neither count nor receipt. |
| AC-02 | A transfer starts Reassigned Untouched with zero current attempts. Lifetime work, pending callback and source survive. Old owner access ends. |
| AC-03 | Hot, Cold and Future Prospect filters match only Interested records. Changing parent filter clears incompatible selections. |
| AC-04 | Today and Tomorrow split at midnight IST. An overdue callback remains visible. A reschedule stores both times and the reason. |
| AC-05 | Each loss and eligibility reason saves and filters independently. Missing required reasons fail server validation. |
| AC-06 | Three unanswered attempts trigger review. A connected inbound call and duplicate provider events add zero outbound attempts. |
| AC-07 | Test 9, 10 and 11 attempts against all comparison operators. Only admin can archive or restore. Restore preserves opt-out. |
| AC-08 | Team A manager sees Team A leads. Team B records remain unavailable through detail, totals, search, filters, exports, alerts and reports. Peers see only their own leads. |
| AC-09 | Allocate 40, 35 and 15 out of 100. Exactly 10 remain. A stale preview or changed membership forces revalidation before commit. |
| AC-10 | A manager works an individually assigned lead. Their call is credited to them. Viewing a teammate’s lead creates no work credit. |
| AC-11 | A returning enquiry alone creates no second enrollment. A verified second reference adds the student once to Re-register. A retry adds nothing. |
| AC-12 | A website call with permission produces one session, one attempt and one wrap-up. Denied microphone or failed setup shows recovery and no counted attempt. |
| AC-13 | Incoming ringing produces one scoped alert. Two devices answering yield one winner. A missed call creates exactly one task. Unknown callers enter restricted intake. |
| AC-14 | An invalid provider signature creates no activity. A late ringing event cannot reopen a completed call. Reconnect restores unread alerts. |
| AC-15 | Run the Vishal example in FR-14. Verify counts before and after transfer, last activity, inclusive IST date boundaries and authorized drill-down. |
| AC-16 | Two platforms with identical campaign names remain distinct. Duplicate deliveries do not increase enquiries. A genuine repeat adds a touch. Missing spend displays unavailable. |
| AC-17 | A manager is removed during an active session. Subsequent reads and stream events reveal no former team data. |
| AC-18 | Restore a pre-upgrade backup in isolation, migrate, reconcile totals and verify historical access, callback dates and role restrictions. |

## 10. Rollout and open decisions

1. **P0 — Core and permissions.** Implement team isolation, manager ownership, custom allocation, fresh and callback queues, receipt filters, disposition taxonomy, attempt thresholds, audited Dump, employee reporting and assignment alerts. Require AC-01–10, AC-15, AC-17 and AC-18.
2. **P1 — Student and acquisition tracking.** Add verified re-registration, platform connections and campaign cohort reports. Require AC-11 and AC-16 plus permission tests on all new endpoints.
3. **P1 — Voice pilot.** Choose a provider, business number, call routing and spending limits. Test in a sandbox before live traffic. Require AC-12–14, credential rotation, outage recovery and notification latency checks.

**Decisions awaiting approval.** Confirm delegated manager transfers, cross-team coverage, the three-attempt review and ten-attempt archive-review defaults, qualifications for individual courses, eligible re-enrollment types, provider and budget, platform priorities and attribution window. Until approved, use restrictive manager permissions, manual archive decisions, human enrollment verification and disabled external calling.

**Definition of done.** A phase is releasable when its acceptance tests pass, scope and migration checks are documented, unresolved defects are recorded, operational owners are assigned and the product owner approves the pilot. Publishing this specification does not enable features or certify the deployment.
