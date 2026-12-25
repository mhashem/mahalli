# Security

The server against the [OWASP API Security Top 10 (2023)](https://owasp.org/API-Security/editions/2023/en/0x11-t10/): the risk here, what stops it, the test that fails when it no longer does, and what remains. Tests of the API are in `backend/crates/api/tests/api/`, those of the program in `backend/crates/server/tests/server/`. Where nothing tests a line, it says so.

## 1. Broken object level authorization

**Risk.** An owner puts the id of another shop's branch, user or till in a request, or a till reads another branch.

**What stops it.** The account comes from the session and the branch from the till's token, never from the request. Store functions take an `Actor`, which only a session makes, and a branch id goes through `branches::check_access`. Another account's id answers 404, the same as an id that does not exist. The schema ties a user's branches to the user's own account.

**Tests.** `route_table::an_id_of_another_account_is_not_found` calls every route that takes an id; `route_table::every_route_is_in_a_table` fails until a new route is in that list. `reports::a_manager_gets_only_the_branches_given`, `devices::a_manager_handles_the_tills_of_given_branches_only`, `devices::a_token_opens_its_branch_until_it_is_revoked`, `sync_rules::an_id_that_another_branch_used_is_new_here`. The schema: `the_database_refuses_what_the_rules_forbid` in `store/tests/rules.rs`.

**Remains.** PostgreSQL's row level security is not used, so a query that forgets the account is caught by review and these tests, not by the database.

## 2. Broken authentication

**Risk.** Guessing passwords, stealing a session or a token, learning which phones are customers.

**What stops it.** Argon2id for passwords. Sessions and till tokens are 256 random bits, and only their SHA-256 is stored. The cookie is `HttpOnly; Secure; SameSite=Strict`, and every change except a till's needs the header `X-Mahalli: 1` (a till sends no cookie, so another site cannot speak for it). Five failures for a phone and 30 for an address in 15 minutes, counted before the password is looked at. An unknown phone costs the same work as a wrong password. A new password ends the other sessions.

**Tests.** All of `login_limit`; `admin_sign_in::admin_guesses_are_limited_and_do_not_lock_the_portal`; `secrets::a_stolen_database_holds_no_password_pin_or_token`; `secrets::an_unknown_phone_costs_as_much_work_as_a_wrong_password`; `accounts::the_session_cookie_is_out_of_reach_of_scripts_and_other_sites`; `accounts::a_session_ends_after_thirty_days`; `accounts::a_new_password_ends_the_other_sessions`; `address::a_forged_address_does_not_get_past_the_limit`.

**Remains.**
- No second factor, for platform admins either.
- Nobody checks that a phone belongs to who signs up with it, and a forgotten password has no way back by itself.
- Someone can keep an owner from signing in to the portal by failing 5 times every 15 minutes. Tills go on.
- Sign-up says when a phone is in use; the limit of 30 for an address makes that slow, not impossible. An owner who adds a person is told the same, and nothing limits that.
- People behind one address of a phone network share its 30 failed sign-ins and its 30 sign-ups, so one of them can use these up for all.
- A till's token has no end. It holds until someone revokes the till.
- A 4-digit pin on a stolen till can be tried out from its stored hash. It says who sells and opens nothing on the server.

## 3. Broken object property level authorization

**Risk.** An answer that holds a hash or a shop's sales for the platform admin; a request that sets a field it should not.

**What stops it.** Requests and answers are types of their own, never a row of the database, so a field that is not written there is neither read nor sent. An owner cannot set their own password without the present one.

**Tests.** `accounts::a_field_that_is_not_the_callers_to_set_changes_nothing`; `admin_privacy::no_admin_answer_holds_what_a_shop_sells` walks every admin answer; `users::an_owner_adds_people_and_no_answer_shows_a_secret`; `users::ones_own_password_changes_only_with_the_current_one`.

**Remains.** Unknown fields in a request are ignored and not refused. A till gets the pin hashes of its own branch, because it checks pins without a network.

## 4. Unrestricted resource consumption

**Risk.** Large bodies, endless lists, slow queries, or many calls take the one machine down for every shop.

**What stops it.** 2 MB for a body, 500 events up and 1,000 or 4 MB down in a sync, 200 rows in a page, 400 days in a report. 20 seconds for a call and for a statement. Four password hashes at once, and the rest wait. A call without a free connection after 2 seconds gets 503 with `Retry-After`; one waiting for a busy branch gets 429. Containers have limits on their logs.

**Tests.** `requests::a_body_over_two_megabytes_is_refused`, `requests::when_every_connection_is_busy_callers_are_told_to_come_back`, `sync_rules::a_call_with_too_many_events_or_a_bad_shape_is_refused`, `sync_rules::a_busy_branch_is_told_to_come_back_and_does_not_hold_up_the_others`, `sync::large_events_come_down_in_smaller_parts`, `reports::a_report_covers_1_to_400_days_that_exist`, `admin_pages::pages_hold_every_account_once`, `a_call_that_takes_too_long_is_given_up` in `server/src/database.rs`, `a_caller_who_hangs_up_still_holds_a_place` in `api/src/secrets.rs`.

**Remains.** There is no limit on calls in general: a linked till or a signed-in user can send without pause, and only the connection pool slows them. An account may hold any number of branches, users, tills and events. The containers have no memory or processor limit.

## 5. Broken function level authorization

**Risk.** A manager changes people, a cashier opens the portal, an owner calls the platform admin.

**What stops it.** The first argument of a handler says who may call it (`SignedIn`, `Owner`, `Platform`, `Device`). Admins and their sessions are in tables of their own with a cookie of their own. Admins are made only on the server.

**Tests.** `route_table::a_route_is_guarded_the_way_its_label_says` and `route_table::without_a_session_every_route_answers_401`, both over every route; `users::a_manager_cannot_see_or_change_people`; `branches::a_manager_sees_given_branches_and_cannot_change_them`; `accounts::a_cashier_cannot_open_the_portal`; `admin_sign_in::a_token_opens_only_its_own_door`.

**Remains.** All platform admins may do the same things. What they do is written down (`admin_privacy::every_change_is_written_down`).

## 6. Unrestricted access to sensitive business flows

**Risk.** A robot opens accounts without end, takes the places of the launch offer, or counts a payment twice.

**What stops it.** 30 sign-ups for an address in 15 minutes, refused ones too. A place in the offer goes to a first payment, which only an admin records, and never to more accounts than there are places. A payment has an id and counts once.

**Tests.** `login_limit::one_address_cannot_sign_up_without_end`, `admin_billing::two_hundred_first_payments_at_once_fill_a_hundred_places`, `admin_billing::a_payment_sent_again_counts_once`.

**Remains.** Someone with many addresses can still open many trials. A code sent to the phone would stop that; it needs WhatsApp or SMS.

## 7. Server side request forgery

**Risk.** A caller makes the server fetch an address inside our network.

**What stops it.** The server makes no outgoing request today, and no request holds an address to fetch. In `compose.yaml` the database's network reaches nothing outside.

**Tests.** None: there is nothing to call. **Remains.** WhatsApp (#6) will call Meta. Its address must be a setting and never come from a message.

## 8. Security misconfiguration

**Risk.** An open metrics page, missing headers, details in errors, personal data in logs, a container that runs as root.

**What stops it.** Strict content security policy and the other headers on every answer, HSTS with https, no CORS, `no-store` on the API. Metrics only on the internal port. Errors have a code and a text for people; the cause goes to the log. The server's logs hold the route and never the path, query, address or body. The image has no shell, runs without rights and is read-only. A wrong setting stops the start and is named without its value.

**Tests.** `headers::every_answer_has_the_security_headers`, `headers::hsts_is_only_for_https`, `headers::answers_of_the_api_are_never_kept`, `metrics::metrics_are_only_on_the_internal_port`, `logs::logs_are_json_and_hold_nothing_personal`, `web::no_path_leads_out_of_the_folder`, `requests::mistakes_of_the_client_have_the_shape_of_every_error`, `requests::a_change_needs_our_header_so_another_site_cannot_send_it`. `scripts/test-compose.sh` checks the image, the user, the network and the logs of the real thing.

**Remains.**
- Backups are not encrypted by our script; [deploy](deploy.md#backup) says to do it when they leave the machine.
- Caddy keeps no log of requests, but when it cannot reach the server it writes an error with the caller's address and the path.

## 9. Improper inventory management

**Risk.** A forgotten route or an old version that nobody guards.

**What stops it.** One version of the API and one list of routes in the code, described in [api.md](api.md).

**Tests.** `route_table::every_route_is_in_a_table`. **Remains.** Nothing compares `api.md` with the routes; a reviewer does.

## 10. Unsafe consumption of APIs

**Risk.** Data from others taken as true. Today that is what a till sends; later, what Meta sends.

**What stops it.** Every event is checked alone (`domain::check`): limits, the total against the lines, the change to the cent. SQL gets its values as parameters. A name that a spreadsheet could run gets a `'` in the CSV.

**Tests.** `sync_rules::one_bad_event_is_named_and_the_others_are_taken`, `reports_csv::no_name_can_run_as_a_formula_or_break_out_of_its_cell`, and the cases in `domain/tests/check.rs`.

**Remains.** A till is believed about prices, times and who sold: `by` is not checked, because a sale is never refused for that. An owner of a till can write false sales into their own shop, and nowhere else.

## Dependencies and secrets

On every pull request CI runs `cargo audit`, `npm audit`, gitleaks over the whole history, CodeQL, and a scan of the finished image for known faults that have a fix. Those of the dependencies and CodeQL also run every Monday.

What we build from is fixed: the lock files of Rust (`--locked`) and npm (`npm ci`), every image in the `Dockerfile` and `compose.yaml` by its digest, and every action in CI by its commit.

**Remains.** Nothing tests that this stays so; a reviewer does.
- In CI itself PostgreSQL and gitleaks are fixed by tag only, and `cargo-audit` by its minor version.
- Only our own image is scanned, and only when code changes. Those of Caddy and PostgreSQL are not.
- Nothing proposes updates by itself, so a fixed version stays until someone changes it.
