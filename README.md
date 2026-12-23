# Guest Ready™

Vacation Rental Pool Service Scheduling Platform

## Features

- Property Management
- iCal Reservation Sync
- Guest Ready Turnover Scheduling
- Weekly Service Scheduling
- Same-Day Turnover Alerts
- Task Tracking
- Invoice Tracking
- Calendar View
- List View

## Tech Stack

- HTML
- CSS
- JavaScript
- Supabase
- GitHub

## Invoice Numbers

When a new invoice draft is saved, the app checks existing invoice numbers in the database for the current year and retries if another save claims the same number. Existing draft and finalized invoice numbers are not changed. The database unique constraint remains the final safeguard; a failed check or repeated collision is reported instead of saving a duplicate.

## Admin, Manager, and Staff Access

Guest Ready Engine uses Supabase Auth for sign-in and `public.app_user_roles` for application authorization. Supported roles are `admin`, `manager`, and `staff`; authenticated users without an active role are signed out and receive no application data.

Before enabling role-based access, run the existing schema migrations used by the application, including the cleaning-task labor tracking, paid labor classification, chemical usage, invoice/expense, and Lawn Service migrations. Then run `supabase_setup_role_based_access.sql`, `supabase_fix_staff_operational_views.sql`, `supabase_setup_manager_role.sql`, and `supabase_setup_manager_reconciliation.sql` manually in that order in the Supabase SQL Editor. Review the bootstrap email near the top of the role-based migration before running it; it currently preserves `warren.l.fair@gmail.com` as an active admin.

To add the first staff account:

1. Create or invite the user in Supabase Dashboard under Authentication > Users.
2. Sign in with an Admin account and open Settings > Authorized Users.
3. Set the user's role to Staff, leave Active enabled, and save.

Staff can use Pool Service, Lawn, and Maintenance Today/Week operations and start and complete tasks. Pool tasks retain checklist and chemical-quantity tools. Financial tables remain protected by admin-only row-level security; staff reads use restricted views that omit financial columns, and staff writes use role-checked RPC functions.

Managers can use Pool Service, Lawn, and Maintenance Today, Week, Month, and Properties views. The Properties view is limited to Current Month and Next Month. Manager reads use dedicated operational-only views, and task assignments, service levels, notes, starts, completions, and completed-task reconciliation use role-checked RPC functions. Reconciliation eligibility is exposed only as boolean fields; configured charges and invoice data remain server-side, Manager views expose no financial columns, and Managers cannot access the Invoices page.

## Needs Reconciliation report

Review and manually run `supabase_setup_reconciliation_report.sql` after `supabase_setup_manager_reconciliation.sql` and `supabase_setup_weekly_contract_task_billing.sql`, then run `supabase_setup_reconciliation_report_hidden_items.sql`. The admin-only Reports dashboard includes a Needs Reconciliation report with date and property filters. It loads completed tasks in pages, showing task charges and same-day surcharges separately. Items already reconciled or linked to an invoice are excluded; tasks with no service date appear unless a date filter is used. Items for which the administrator screen and server disagree on eligibility or amount are labeled Needs review and cannot be reconciled in the report. View Task opens the existing task card. Remove hides only the selected charge from this report, without deleting the task or changing its billing status; use Show only removed items and Restore to bring an item back. Removed items remain subject to the same eligibility filters, and hiding does not prevent reconciliation or invoicing elsewhere. Checkboxes allow selected visible items to be removed or reconciled after confirmation. Bulk actions process each item separately, skip items needing review for reconciliation, and report individual failures; they are not atomic. Changing filters or refreshing clears the selection. Other items can be confirmed individually; the server locks the task and rechecks eligibility and amount before updating it. Reconciliation makes a charge eligible for invoicing; it does not create or finalize an invoice. This report does not include separate VP2 review charges. Verify role access, eligibility parity, pagination, and concurrent updates against a test database before use.

## Projects

The Projects navigation opens an independent, administrator-only workspace. Projects reference existing properties; archiving removes them from the active list and revokes their customer link. Completion is the rounded percentage of scheduled customer-visible tasks marked Completed, or 0% when there are none. The schedule shows all calendar dates in 45-day pages, including shaded weekends and tasks scheduled on weekends. It includes concurrent tasks and numbers working days from the project start, excluding weekends from that count. Jump to today opens the page containing today when it falls within the schedule. The internal schedule shows each task's assigned contractor or crew beneath its name when provided; assignments remain private from the customer portal.

Within a project, use the section menu to switch between overview, schedule, active tasks, planning backlog, completed tasks, risks, updates, photographs, and customer portal settings. The menu becomes horizontally scrollable on smaller screens. Task edits from the backlog or completed list open the shared task form; switching sections does not discard unsaved form entries.

The internal My Fee section shows the total fees recorded for the current project, including fees on paid and unpaid spending and existing project-wide entries. A fee covering multiple tasks is counted once. This is the total charged, not a record of fees received, and it is not shown in the customer portal.

Review and manually run `supabase_setup_project_phases.sql` after the project budget migration. Administrators can create and rename project-specific phases in Task management and select an optional phase when creating or editing a task. Scheduled active tasks, backlog tasks, and completed tasks are grouped by phase; existing tasks remain unassigned until edited. Move tasks out of a phase before deleting it. Phases do not change the schedule or customer portal and are internal. Verify admin-only access, task assignment, and portal isolation in Supabase before use.

If the phases setup was applied before the phase assignment fix, review and manually run `supabase_fix_project_phase_assignment.sql` to replace the task save function without changing existing data. The corrected phases setup already includes the fix for new installations.

The internal Budget section tracks a separate spending budget and manual task spending, showing task totals, total spent, remaining budget, and percentage used. Costs are not synchronized with invoices or expenses, so enter them once and reconcile them manually. Existing project-wide spending is included in totals and shown separately; existing allocations, contingency values, and spending dates and descriptions are preserved but not displayed. A legacy contingency may prevent setting the budget below that reserve. Tasks with spending or nonzero allocations cannot be deleted until their budget records are reviewed; deletion of empty budget records requires confirmation. Review and manually run `supabase_setup_project_budget.sql` after `supabase_setup_projects.sql` if not already applied. `supabase_setup_project_budget_optional_details.sql` is not required for shared-spending entries; it retains any existing dates and descriptions if previously applied. Verify RLS and portal field isolation on the deployed database before use.

Review and manually run `supabase_setup_project_shared_spending.sql` after the project budget migration. New spending can cover one or multiple checked tasks; a multi-task cost is recorded and counted once in the project budget, displayed as a shared entry, and not split or added to individual task totals. Existing spending remains separate and can still be edited or deleted. A task referenced by a shared entry cannot be deleted until the entry is edited or deleted. The shared-spending tables are admin-only and their save/delete RPCs validate access and project membership. Verify these permissions and portal isolation in the deployed database before use.

The spending form shows tasks without an existing spending entry. When editing a shared entry, its assigned tasks remain available alongside unassigned tasks; removing a task from its last spending entry or deleting that entry makes it available again. Existing overlapping entries are preserved. Legacy spending entries retain their original task when edited.

Review and manually run `supabase_setup_project_spending_fees.sql` after the shared-spending migration. Each spending entry can include an optional fee; the cost and fee together count toward internal budget totals. Existing entries have no fee until one is added, and legacy entry dates and descriptions are retained. The customer portal displays only the combined project-wide spending total, including all recorded costs and fees (including project-wide and unscheduled-task spending), alongside the approved project amount. It does not expose the internal budget or the individual costs or fees. Verify the token-validated aggregate and admin-only permissions in the deployed database before sharing links.

Review and manually run `supabase_setup_project_spending_paid.sql` after the spending-fees migration. Use the Paid checkbox in spending history for a contractor or credit card payment; uncheck it to mark the entry unpaid. Existing entries initially appear unpaid and no payment date is recorded. A shared entry has one status for the entire cost. The status is internal, does not alter spending totals, and is not included in the customer portal. Verify the admin-only permissions and portal isolation in the deployed database before use.

Review and manually run `supabase_setup_project_spending_notes.sql` after the spending-paid migration. Each spending entry has an internal note, saved with its own Save note button; clear and save to remove it. Notes can describe partial payments, but do not calculate a balance or change Paid status or project totals. Shared costs have one note for the whole entry. Notes are not shown to customers; verify admin-only access and portal isolation on the deployed database before use.

The planning backlog contains tasks with no dates. Add both dates to move a task to the schedule, or clear both dates to return it to the backlog. A task marked customer-visible remains internal and is excluded from completion until scheduled. Review and manually run `supabase_setup_project_backlog.sql` after `supabase_setup_projects.sql` and before using the backlog; it modifies task date constraints and updates the customer portal RPC to exclude unscheduled tasks. Existing tasks and links are retained. Before sharing, test scheduled and unscheduled task visibility and completion against the deployed database.

Admins can open Project Settings from the Projects list to rename and recolor six shared task presets. The first preset is the default for new tasks; tasks may still use a custom color. Saving settings does not rename tasks or change existing task colors. Settings are shared in the database, and conflicting edits must be reloaded before saving. Review and manually run `supabase_setup_project_color_settings.sql` after `supabase_setup_projects.sql`; it does not change existing projects or tasks. Until the settings migration is applied, the app reports that settings are unavailable and continues to show the original built-in presets.

Project risks & considerations lets admins create, edit, and delete risks, constraints, dependencies, blockers, issues, critical-path considerations, and contingencies. Each has a status, optional target date, description, and response/next steps. Entries are internal by default; selecting “Share with customer” publishes those fields in the portal. Review them for private information before sharing. “Critical Path” is a manual label, not a calculated dependency network, and entries do not change the schedule or task completion. Review and manually run `supabase_setup_project_items.sql` after `supabase_setup_projects.sql`; it adds an admin-only table and a separate token-validated customer RPC without replacing existing portal functions. Until applied, the new section reports an error while the rest of the project and portal remain available. Verify admin/non-admin access, field allowlisting, per-project isolation, visibility changes, and link revocation against the actual Supabase configuration before sharing.

The customer portal is read-only and has no internal navigation. Only project name, property name, status, approved amount, dates, customer-visible task names/descriptions/statuses/colors/dates, updates, photo captions, and Guest Ready branding/contact details are returned. Crew assignments and project descriptions are internal. Review task descriptions, updates, photos (including embedded metadata), and captions before sharing: anyone with the link can forward it. Tokens are held in the URL fragment and should be treated as passwords. Revoking, regenerating, or archiving prevents subsequent portal and photo requests; information or photos already downloaded cannot be recalled.

The customer portal section provides a short `/p#t=...` link on the deployed site, plus copy buttons for a named rich-text email hyperlink and a text message containing the link. Plain-text email and SMS show the URL; when rich clipboard access is unavailable, the email button copies a message with the URL instead. The Netlify `_redirects` rewrite must be deployed with the page; simple localhost servers use the original page URL instead. Existing links remain valid, and shortening the path does not change or shorten the secure token. Verify the short link on the deployed site before sharing.

**Database and function review:** Review `supabase_setup_projects.sql` separately before running it manually on the existing Supabase project, after the role-based access and company profile migrations. It creates new project tables, a private `project-photos` bucket, admin-only RLS, Vault-backed tokens, and narrow portal functions; it does not modify existing business tables or their policies. The migration deliberately fails if the bucket already exists, or if pgcrypto is not installed in the `extensions` schema. Inspect existing storage policies for any broad access that could override the new bucket policy before running it. No sample project is created.

The private-photo endpoint is `supabase/functions/project-photo/index.ts`. It needs the standard Supabase server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment variables; never put the service-role key in the browser. The endpoint validates the portal token for every photo request and must be deployed with JWT verification disabled (for example, `supabase functions deploy project-photo --no-verify-jwt`), because customers have no account. Its own token validation is mandatory. Deploy it only after review and approval; the frontend, SQL, and function are not automatically deployed or executed. A local static server can serve the HTML, but end-to-end testing against the existing project requires the reviewed migration and function to be available there first.

Before sharing links, verify admin/non-admin permissions, anonymous access to base tables and private storage, allowlisted portal fields, photo isolation across projects, link copying, revocation/regeneration, and archive behavior against the actual Supabase configuration. The function checks authorization again after downloading a photo and uses `Cache-Control: no-store`; revocation cannot recall an in-flight or previously delivered response. Run `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tests/projects.test.js` for focused completion and calendar tests.

## Guest Ready Command Center

`command-center.html` is a read-only display, and `command-center-manage.html` is the special-task editor for active admins and managers. The Command Center link in the application opens a new tab; managers can use the separate Command Center Tasks link. Display accounts have no task or note write access. The dashboard never runs scheduling or iCal synchronization.

Before deploying, test and run `supabase_setup_command_center.sql` in a staging Supabase project after the role, VP², reservation, and task migrations. This migration adds separate task/note tables and narrow role-checked RPCs. To provision a display, create a dedicated Supabase Auth user and insert its UUID into `public.command_center_display_accounts` using the Supabase SQL Editor as a database administrator. Set `active` to false to revoke display access. Do not assign the kiosk an admin or manager role. Sign in on the kiosk; Supabase retains and refreshes the session when the browser supports persistent storage. The dashboard clears data if authorization expires or is revoked and displays stale data during temporary network failures. Kiosk and main-app tabs on the same origin share a browser session, so use a separate browser profile or device for the display account.

Run `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tests/command_center.test.js` for focused date and counter tests. Verify authorization, migrations, live refresh, overflow, and display readability in staging on the target kiosk browser before production deployment.

The overdue counter separates today's unfinished carried-forward service tasks, overdue VP² reviews, and overdue special tasks. Historical service tasks outside today's route are not counted. Overdue VP² reviews are limited to the current Monday–Sunday week, matching the main VP² dashboard's default week; outstanding reviews from earlier weeks remain unchanged and can be found by browsing prior weeks there. The Command Center also shows upcoming reviews through six days after today. After updating an existing Command Center installation, rerun the updated `supabase_setup_command_center.sql` before deploying the matching frontend.

Today's and tomorrow's services appear in the schedule. Guest arrivals are shown in the check-in counter and seven-day outlook rather than separate arrivals panels.
The Command Center display and task editor do not show pinned notes. Existing notes remain stored in the database.
The dashboard refreshes data every five minutes and updates the clock every second. It also refreshes on reconnection and at the Eastern midnight rollover. The footer shows the connection status and the date and time of the last successful data update in Eastern Time; a stale connection retains that last successful timestamp.

## Customer Communications

Before deploying, test and run `supabase_setup_customer_communications.sql` in a staging Supabase project after `supabase_setup_role_based_access.sql`, `supabase_setup_manager_role.sql`, and `supabase_setup_properties_client_name.sql`. It adds templates, published greeting snapshots, recipients, opaque links, and manual-send history in separate tables. Direct access is revoked for application roles; admin-only RPCs manage the feature, and a narrow public RPC exposes only the published greeting and, if selected, the reviewed first name. Supabase Vault and pgcrypto must be available. Test the migration, Vault token recovery, anonymous and non-admin access, and link revocation against staging before production deployment.

Admins open Customer Communications from the main navigation. Active customers are approximated by the exact trimmed client/owner name on active properties, not by a verified customer ID. Multiple properties with the same name are grouped; different people with an identical name cannot be distinguished, spelling variants may produce duplicate entries, and unnamed properties are omitted. Review the list and edit recipient labels and first names before publishing; these edits do not change customer or property records. First names are never guessed. The original source name is retained for audit. If a distinct customer cannot be represented safely by these groups, resolve the underlying records through the normal customer-management workflow before sending.

Templates can be edited without changing published snapshots. Preview before publishing; generic greetings use one shared link, while personalized greetings use one link per selected customer. The first name on a personalized greeting is visible to anyone possessing that link. Banner URLs must be publicly accessible HTTPS images; their provider can see visitors' IP addresses, so do not include private data in an image URL. Public links contain opaque tokens in the URL fragment; anyone with a link can forward it. Avoid putting private information in greeting content. Archiving or deactivating a greeting both immediately make all its links unavailable and preserve its history; neither action sends a message. Copying a text does not record a send. Use “Record manual send” only after sending independently; each entry is a manual record, not proof of delivery. No delivery service is integrated.

Newly copied links use `/g` and a compact representation of the same 256-bit token; existing `greeting.html#t=...` links remain valid. The `/g` rewrite in `_redirects` must be deployed with the frontend; local preview uses `greeting.html` instead. Neither link format requires a database migration.

For test links, run `supabase_setup_communication_test_links.sql` after `supabase_setup_customer_communications.sql` and validate it in staging before deployment. Select “Create a test link instead,” optionally enter a first name, preview, and select “Create test link.” Copy or open the link from communication history. Test links are real public links, remain available until archived or deactivated, and anyone with the link can forward it. They are identified separately in history and do not record customer sends; no customer selection or customer record is needed.

Run `supabase_setup_communication_snippets.sql` after the role-based access migration to enable shared, admin-only saved message snippets. Name and save a snippet, select it, and insert it into the message at the cursor. Selected text is replaced, while the rest of the draft remains intact. Snippets can be edited or deleted without changing previously recorded messages.

Write a message or insert a snippet, then select “Copy message” and paste it into Google Voice or another messaging app. “Open Messages app” uses an `sms:` link to ask the device to open its default messaging app; device and browser support vary, so open the app manually if needed. The button does not copy or prefill the message or recipient. If the message contains `{first_name}`, enter and review the first name before copying. Paste any greeting or invoice link into the message manually, and choose the recipient in the messaging app. The helper does not send messages, add links, or record a send. If copying fails, select and copy the displayed message manually. Google says Voice is for interactive conversations and may block repeated messages and links; see [Google Voice messaging guidance](https://support.google.com/voice/answer/115116?hl=en).

The former Google Voice recipient queue, manual contact editor, and “Mark as Sent” controls are no longer in the helper. Existing phone numbers, manual contacts, and manual message history remain in the database; previously recorded messages can be viewed under “Previous manual message history” when `supabase_setup_google_voice_helper.sql` was installed. The separate greeting-publishing and greeting-history workflows remain available.

Greeting pages serve static Open Graph metadata and a public 1200×630 holiday banner at `https://guest-ready-engine.netlify.app/assets/holiday-preview.png`. Previews are generic, not the custom greeting or recipient name: link-preview crawlers do not receive the token in the URL fragment. Some messaging apps cache previews, omit them, or treat the generic `og:url` as the destination; test both the preview and the actual tapped link with supported apps after deployment. If the deployment domain changes, update the absolute `og:image` and `og:url` values in `greeting.html`.

To attach a card instead, select “Open greeting / save image” for a recipient in communication history, then “Save Greeting Image.” The resulting PNG contains the greeting text and any personalized first name, so verify it before sending. The card includes the configured banner when its host permits cross-origin image access; a host that does not permit it produces an explicit error. Very long greetings may need shortening to fit browser canvas limits. A saved image is a standalone copy and cannot be revoked when its link is deactivated.

Run `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tests/customer_communications.test.js` and `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tests/customer_voice.test.js` for focused client tests. Test a generic and a personalized greeting on mobile, multiple-property and ambiguous names, preview, copying, repeated manual records, admin/non-admin/anonymous permissions, token recovery, and both archive and deactivate in staging. For snippets, test saving, editing, personalization, copying and clipboard failure on desktop and mobile, and verify admin-only access in staging. No live migration or deployment is performed automatically.

## Maintenance Branch Setup

Run `supabase_setup_maintenance_branch.sql` in the Supabase SQL Editor before deploying the three-branch frontend. This additive migration allows `maintenance` in existing branch constraints and updates Manager task creation and Pipeline scheduling to preserve it. It does not update or reclassify historical rows; existing `lawn` tasks and recurring Lawn generation remain Lawn.

## Month Task Rescheduling

Run `supabase_setup_month_task_rescheduling.sql` in the Supabase SQL Editor before deploying Month View drag-and-drop. The migration adds a role-checked Admin/Manager RPC and a non-financial Manager eligibility flag. Rescheduling updates only the existing task's `service_date`, `scheduled_date`, and `manually_modified` fields; it never inserts or duplicates a task. Completed, historical, reconciled, and invoice-linked tasks remain locked. Operational "today" is evaluated in the `America/New_York` business timezone so work scheduled for the current local date remains movable after UTC midnight.

## VP² Enhanced Monitoring Billing

Run `supabase_setup_vp2e_billing.sql` after the existing invoice, Same-Day Surcharge, and VP² invoice migrations, then deploy the matching frontend. The additive migration defaults existing properties to VP²E disabled with a $15.00 weekly fee and enforces one VP²E invoice line per property and Monday-start billing week. VP²E has no separate reconcile control: its line is added only when a billable Weekly Standard or weekly contract-obligation task for that property and week is reconciled. Charges use the existing invoice workflow and are retained as invoice line-item snapshots.

## Foul Weather Fee

Run `supabase_setup_foul_weather_fee.sql` after the invoice, role-based access, SDS, and VP²E billing migrations before deploying the matching frontend. Admins and managers can mark completed Guest Ready pool tasks in the task editor; the selection saves immediately and is locked once the task is on a finalized invoice. A marked task adds a separate $20 Foul Weather Fee immediately after its billable Guest Ready invoice line. Included/no-charge Guest Ready visits do not incur the fee, and staff cannot change the selection. If a selection changes after a draft was created, regenerate the draft before finalizing it.

On macOS, run `/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc tests/foul_weather_fee.test.js` from the repository root for the focused invoice-line test. The migration and role/finalization workflows must also be tested against a staging Supabase database.

## Heavy Debris Fee

Run `supabase_setup_heavy_debris_fee.sql` after `supabase_setup_foul_weather_fee.sql` before deploying the matching frontend. Admins and managers can select a Heavy Debris Fee in the editor for a completed Guest Ready pool task. The amount defaults to $20.00 and can be adjusted from $20.00 to $50.00; changes save immediately and are locked after invoice finalization. The fee applies only when the Guest Ready task is billable and appears as a separate property-labeled invoice line. When both fees apply, their order is Guest Ready, Foul Weather Fee, then Heavy Debris Fee. Regenerate drafts after changing a selection or amount.

The focused JavaScriptCore test above also covers heavy debris fees. Test both migrations, permissions, invoice finalization, and reporting against a staging Supabase database before deployment.

## Existing Task Branch Editing

Run `supabase_setup_task_service_branch_editing.sql` in the Supabase SQL Editor before deploying existing-task branch editing. Its role-checked Admin/Manager RPC updates only `cleaning_tasks.service_branch` on the existing task ID. Completed, historical, reconciled, and invoice-linked tasks remain locked; Staff receives no branch-edit control or write permission.

Run `supabase_setup_task_carry_forward.sql` in the Supabase SQL Editor before deploying automatic unfinished-task carry-forward. It adds permanent original-date/count/timestamp audit fields and an authenticated role-checked RPC that moves eligible unfinished rows to the current `America/New_York` business date without inserting, deleting, or changing task IDs. Completed, cancelled, reconciled, invoice-linked, and all Guest Ready/check-in-sensitive tasks are excluded. Guest Ready tasks remain historical for manual review because the iCal workflow owns their reservation-derived dates. Carried rows are marked modified so the existing iCal workflow cannot suppress or reposition them; the dedicated carry-forward audit fields distinguish that system action from an ordinary manual reschedule.

## Pipeline Setup

Run `supabase_setup_pipeline_jobs.sql` in the Supabase SQL Editor after the role-based access and cleaning-task parts/labor migrations. Pipeline is Admin-only: its table RLS policy and scheduling RPC both require `is_active_app_admin()`, and no Pipeline columns are added to Staff or Manager views.

Approving a Pipeline job calls `approve_and_schedule_pipeline_job`, which atomically creates one normal `cleaning_tasks` row and stores its ID in `pipeline_jobs.scheduled_task_id`. The potential revenue becomes the task `charge`; projected parts and paid labor become the normal task cost fields. Pipeline records themselves are not read by invoice, forecast, or P&L reporting code.

For customer approval links, run `supabase_setup_pipeline_approvals.sql` after `supabase_setup_pipeline_jobs.sql`. Approval records contain an immutable customer-facing snapshot and a SHA-256 token hash; the raw 256-bit token is returned once to Admin and cached only in that Admin browser for copying. Public visitors use `proposal.html?token=...`, which calls narrow anonymous RPCs that return only the snapshot fields and accept a write-once Approved or Declined response. Links expire after 30 days and can be revoked by Admin.

The standalone proposal page can be exercised locally after the SQL migration is applied. A customer-accessible URL requires deploying `proposal.html`, `proposal.js`, and `proposal.css` to the same Netlify site as the application. No Supabase Edge Function is required.

## Status

Active Development
