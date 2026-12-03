# A5 design note: the employee app (`apps/employee`)

Status: draft for review. Nothing in this note is built. It follows the module plan in `docs/product-architecture.md` (section 8) and
uses everything A1 to A4 built: companies and members (A1), invitations (A2a), driver applications (A2b), data rights (A2c),
company-only matching (A3a), the driver's decline window (A3b) and the company console that invites and approves people (A4).

## 1. What A5 delivers

An Expo app (iOS, Android and web, like the passenger and driver apps) for **employees of a company**. One account does both jobs:
an employee can request a ride and, once their administrator approves them, offer rides. Everything runs through the functions that
already exist; A5 adds screens and a small client layer, and no new server code is expected (see section 5).

| In A5                                                                                      | Not in A5                                                                      |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| Sign up, verify email, sign in, reset password                                             | Voice (A6). A5 only leaves the seam for it, see section 7                      |
| Join a company with an invitation code (name, phone)                                       | Push notifications to the phone (needs device and push credentials, section 9) |
| **Ride:** request a ride, see its live status, cancel                                      | Recurring commutes (v1 decision Q6)                                            |
| **Drive:** apply, add a vehicle, ask for review, then offer rides once approved            | Home and work addresses saved on the profile (section 9, question 4)           |
| **Matches:** Accept or Decline a company match inside the company's window (A3b)           | Fares and payments: company rides are free, there is no Wallet                 |
| Trips (upcoming and past), Updates (in-app notices), Profile with data export and deletion | Anything about other companies, or about consumers                             |

## 2. Rules the app lives by

These are decisions already taken. The app does not reopen them.

- One account, one company, both jobs (Q1). A person is never shown a "driver app" and a "rider app", only two tabs.
- Matching is within the company only (A3a). The app never shows, and the server never returns, a person from another company.
- Company rides are free. No fare, price or Wallet appears anywhere.
- Silence confirms a match (A3b). Accept is optional, Decline is the only action that changes anything.
- Voice is free and on-device only, and arrives in A6.
- Privacy: the app shows a rider's first name and pickup address to the matched driver only, exactly as the driver app does today. It adds
  no new place data and no other person's location.

## 3. Screens

One stack with three states (signed out, joining, signed in). The signed-in state is five tabs.

| Screen            | Where             | What it does                                                                                                                                                                                      | Empty, error and success                                                                                                    |
| ----------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Welcome           | signed out        | App name, "Sign in" and "Create account"                                                                                                                                                          |                                                                                                                             |
| Sign in           | signed out        | Email and password. Accepts an employee account, and an account that has no role yet (it is still joining). Refuses a passenger, driver, staff or administrator-only account with a plain message | Field errors; "This account cannot be used in this app."                                                                    |
| Create account    | signed out        | Name, email, password; sends the verification email. Never assigns a role (the invitation does that)                                                                                              | Resumes a half-finished sign-up with the same password, like the console                                                    |
| Verify email      | unverified        | "I have verified", "Send again", "Use a different account"                                                                                                                                        | Same screen as the passenger app, reused                                                                                    |
| Join your company | verified, no role | The invitation code and the person's name and phone (optional). Calls `acceptInvitation`, then refreshes the token                                                                                | "This invitation is not valid or has expired." (the server's words); an account that already has a role is told so          |
| **Ride** (tab)    | employee          | The passenger Home screen, as is: destination, pickup, time and flexibility, request, live status, cancel                                                                                         | Existing states, including "searching"; a decline sends the rider back to searching and the existing notice appears         |
| **Drive** (tab)   | employee          | A switch at the top: **Today** and **Matches**. Today is the driver Home screen once approved, or the setup flow below until then                                                                 | See the five states below                                                                                                   |
| Trips (tab)       | employee          | The existing Trips list (the rider's own requests)                                                                                                                                                | Existing empty state                                                                                                        |
| Updates (tab)     | employee          | The person's notices, newest first, from the `notifications` collection the server already writes (matched, route changed, released to searching, driver delayed)                                 | "No updates yet." Unread marker kept on the device, because the server does not let a client mark a notice read (section 9) |
| Profile (tab)     | employee          | Name and phone, the company's name, export my data, delete my account (with the A2c rules in plain words), sign out                                                                               | Server refusals shown as written, for example "you have a ride in progress"                                                 |

**The Drive tab's states.** The membership document (the person's own, which they can read) and their driver and vehicle documents decide:

1. **Not applied.** A short explanation and one button, "Apply to drive". Calls `applyToDrive`.
2. **Applied, no vehicle.** A vehicle form (type, make, model, plate, then seats). Calls `saveEmployeeVehicle` and `setEmployeeVehicleCapacity`.
3. **Waiting for review.** "Your administrator is reviewing your application", with what is waiting (driver, vehicle).
4. **Rejected.** The reason the administrator gave, what to fix, and "Ask for another review" (`requestEmployeeDriverReview`).
5. **Approved.** The existing driver Home screen: go online, destination, seats, detour, and the passengers card. If the administrator later revokes, the person
   is taken offline by the server and returns to state 1 or 4 with the reason shown.

**Matches.** One card per matched rider (their first name and pickup address, the same facts the driver Home already shows), a live countdown to the
deadline, **Accept** (`confirmMatchedRider`) and **Decline** (`declineMatchedRider`, after a confirmation that says what happens: the rider is told and
finds another driver, and will not be offered to you again). After the deadline, or after a window of 0, the card says "Confirmed" and has no
buttons. Starting the pickup also confirms, as A3b built it, and the card says so. A tab badge counts open matches.

## 4. What it reuses without modifying, and what it cannot

The passenger and driver **apps** (`apps/passenger`, `apps/driver`) are not touched. Most of what they show lives in shared packages, which
the employee app imports. Nothing in those packages changes behaviour: the only edit to a shared package is an **additive export** (section 5).

| Reused as is                                                                                                                                      | From                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Ride request screen, live status, cancel                                                                                                          | `PassengerHomeScreen` in `@ridemesh/mobile-auth`                      |
| Driver Home (online, destination, origin, seats, detour, passengers and their pickup and drop-off steps)                                          | `DriverHomeScreen` in `@ridemesh/mobile-auth`                         |
| Trips list                                                                                                                                        | `TripsScreen`                                                         |
| Forgot password, verify email                                                                                                                     | `ForgotPasswordScreen`, `VerifyEmailScreen` (no role logic in either) |
| Map, place search, location                                                                                                                       | `@ridemesh/map`, `@ridemesh/maps`                                     |
| Firebase client, session, live hooks (`useProfile`, `useDriverProfile`, `useVehicle`, `useJourney`, `useCurrentTripRequest`, `useMyTripRequests`) | `@ridemesh/firebase`                                                  |
| Colours, spacing, type, the in-app building blocks (frame, heading, fields, buttons, dialog, notice)                                              | `@ridemesh/ui`, and `components.tsx` of `mobile-auth`                 |
| The fonts, theme and root layout pattern                                                                                                          | copied from `apps/passenger/app/_layout.tsx`                          |

| Cannot be reused, and why                                                          | What the employee app does instead                                                                                                                                        |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `LoginScreen` and `RegisterScreen` are bound to a passenger or driver role         | Own sign-in and create-account screens, calling the company wrappers (an employee must never be given a consumer role)                                                    |
| `VehicleSection` and `ReviewStatus` call the consumer vehicle and review functions | Own vehicle form and review request, calling the employee functions (an employee's vehicle is reviewed by the administrator, not platform staff)                          |
| `PrivacySection` has passenger and driver wording                                  | Own small section over the same export and delete functions, with the employee rules in words (a removed employee keeps their rights; a ride in progress blocks deletion) |
| `ProfileScreen` shows driver details from the consumer profile                     | Own Profile                                                                                                                                                               |

The shared building blocks in `components.tsx` are not exported from the package today, so A5 adds **exports only** to
`packages/mobile-auth/src/index.ts` (frame, heading, text field, buttons, dialog, notice, theme provider). No existing file's behaviour changes,
and the regression gate (existing consumer suites, golden files, an empty diff for the passenger and driver apps) proves it.

## 5. What is new in code

| Piece                                                                 | Notes                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/employee`                                                       | Expo router app: `(auth)`, `join`, `verify-email`, `(tabs)`. Display name from `APP_DISPLAY_NAMES.employee` (question 1), its own bundle identifier and URL scheme                                                                                                                                                                                                                  |
| `packages/firebase/src/employee.ts`, as `@ridemesh/firebase/employee` | Not in the package index, like the console's, so the passenger and driver bundles do not change. Wrappers: sign up, sign in, accept invitation, apply to drive, vehicle, review request, accept and decline a match. Live reads: the person's membership, their open matches, their notices. Server refusals keep their own words, and the HTTP status suffix is stripped as in A4b |
| Rules, indexes                                                        | None expected for rules: a member reads their own membership, `actsAsDriver` and `actsAsPassenger` already include employees, and a driver already reads the trips matched to them. One **new composite index** for the notices list (recipient, newest first)                                                                                                                      |
| Functions                                                             | None expected. If building shows a gap (for example a member reading their own company name), it is reported before it is fixed                                                                                                                                                                                                                                                     |
| Tests config                                                          | A web server for the app on its own test port (`TEST_PORTS.employee`, 18083) and `tests/ports.test.ts` updated for it, as in A4a                                                                                                                                                                                                                                                    |

Deliberately not built: a copy of any passenger or driver screen, and any change to a function's behaviour for consumers.

## 6. Where the data comes from, and who may read it

| Screen       | Reads                                                                                    | Allowed by                                                            |
| ------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| Drive states | `companies/{id}/members/{uid}`, `drivers/{uid}`, `vehicles/{uid}`                        | A member reads their own membership; own driver and vehicle documents |
| Matches      | `tripRequests` where `matchedDriverId` is the person and the status is `PICKUP_ASSIGNED` | Existing rule: the matched driver reads the trip, for employees too   |
| Updates      | `notifications` where `recipientId` is the person                                        | Existing rule: a person reads their own notices                       |
| Profile      | `users/{uid}`, `companies/{id}` (name only is shown)                                     | Existing rules                                                        |

A query must filter on the very field its rule checks, or Firestore refuses the whole query; the matches and notices queries do. Nothing reads another
person's trip, place or location.

## 7. How voice plugs in later (A6)

A5 builds the seam and nothing visible, so there is no "voice" button that does nothing. Three small pieces, each pure TypeScript with unit tests:

1. **Actions.** Each screen describes what can be done there as data: a name, a label, whether it changes anything, and the same function the
   touch button calls (for example "accept match", "decline match", "cancel ride", "go online"). The touch buttons are drawn from the same list, so a
   voice action cannot exist without a touch twin (requirement V2).
2. **Announcements.** One function, `announce(text)`, called when something worth saying happens (match found, driver delayed, ride released to
   searching, a match waiting for your answer). In A5 it does nothing; in A6 an adapter speaks it and shows it as a caption (V1, V4).
3. **Confirmation.** Actions that change something carry `confirm: true`, so A6's menu knows to ask before running them (V3). The touch path already
   asks through a dialog.

A6 then adds `packages/voice` (the menu engine and the on-device speech adapters), a provider at the root, the caption bar and the on/off setting.
Nothing in the screens needs rewriting: they already expose their actions and call `announce`. If A6's honest spike finds that speech recognition is
unavailable on a device, the app says so and every action stays reachable by touch (V5).

## 8. How it will be tested

| Layer                   | What                                                                                                                                                                                                                                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit                    | The app's pure logic: which Drive state a membership, driver and vehicle give (every combination), the countdown and "Confirmed" wording, the join-code and vehicle form checks, notice text, the action list. Run with the existing suites                                                           |
| Integration (emulators) | The wrappers against the real functions, rules and emulators: join, apply, vehicle, review, accept and decline a match (also late, repeated, by the wrong driver and from another company), the live reads and what a query may and may not return, and "an employee cannot be given a consumer role" |
| Browser end-to-end      | The Expo **web build** in a phone-sized browser (like the passenger and driver specs), with the real functions and emulators. The journey is below                                                                                                                                                    |
| Accessibility           | The automatic scan (axe) on every screen of the web build, and a keyboard-only pass through sign-in and join                                                                                                                                                                                          |
| Native build            | `expo export` for Android, so the app compiles for a phone. Real phones and iOS are not available here, which is stated in the report                                                                                                                                                                 |
| Regression gate         | Unit, typecheck, lint, format, the full integration suite (optimizer files from Docker), existing browser specs, an empty diff for `apps/passenger`, `apps/driver`, `apps/admin`, `apps/corporate` and the A3a golden files; then mutation checks                                                     |

**The browser journey** (company and invitations are set up through the real functions, because the company console has its own journey):

1. A new person is invited by an administrator, creates an account in the app, verifies, and joins with the code and their name. A wrong code is
   refused in the server's words; an account that is a passenger is refused at sign-in.
2. They request a ride in the Ride tab (place search answered by the same mock the other specs use) and see it searching; they cancel it.
3. They apply to drive, add a vehicle, and see "waiting for review". The administrator rejects with a reason (through the real function); the app shows the
   reason; they ask for another review; the administrator approves; the Drive tab becomes the driver Home and they go online.
4. A match is put in place the way the existing specs do it (state seeded straight into the emulator, because the optimizer is not part of browser tests),
   with the **real functions doing everything the screens ask**. The driver sees the card and countdown, declines after a confirmation; the rider's trip is back to
   searching and their Updates tab shows the notice; the decline is audited. A second match is accepted, and a third is left alone until its deadline
   and shows "Confirmed". Declining after pickup has started is refused with the server's words.
5. Updates, Trips and Profile show the right things; export works; sign out and back in finds everything as left; an employee removed by the administrator is signed out
   of use at once.
6. The key screens at a phone width (the default here) and a narrow one, with the axe scan on each.

Every guard gets a mutation check as before (break it, see a test fail, restore it from git), including the sign-in role check, the Drive state rules,
the decline confirmation, the countdown and the query filters.

## 9. Open points and limits

- **Push notifications.** The server already sends them, but no app registers a device token today, and doing so needs a build with push credentials on a
  real device, which cannot be tested here. A5 gives the in-app Updates list instead. Push registration is a separate, later decision (question 5).
- **Unread markers.** The server does not let a client mark a notice read, so "unread" is remembered on the device only.
- **Home and work addresses.** The requirements mention a saved home and work site at onboarding. The ride screen already searches for places each time, and a saved
  home would be a new place held on the profile. I would leave it out of v1 (question 4).
- **Decline countdown and the clock.** The countdown uses the phone's clock against the server's deadline; the server alone decides whether a decline is in time.
- **No offline behaviour.** Like the other apps, the screens need a connection and say so.
- **Real devices.** The browser build and the Android export are tested; iOS and Android hardware are not.

## 10. Splitting A5

| Module  | Content                                                                                                                                                                                        |
| ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A5a** | App skeleton and tests setup; sign up, sign in, verify, reset; Join; the Ride, Trips and Profile tabs (with data rights); Updates; the additive exports; the first half of the browser journey |
| **A5b** | The Drive tab (setup states and the approved driver Home); Matches with Accept, Decline and the countdown; the action list and `announce` seam; the rest of the browser journey                |

## 11. Risks

| Risk                                                                                        | Mitigation                                                                                                                                  |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| The shared passenger and driver screens assume consumer behaviour somewhere I have not seen | They are read-only reused, and the browser journey runs them as an employee; any gap is reported and fixed in the employee app, not in them |
| A shared-package export changes a consumer bundle                                           | Additive exports only, and the passenger and driver web builds run in the full browser suite                                                |
| The driver Home screen cannot show the Accept and Decline card                              | It is its own Matches view beside Today, so the shared screen is never edited                                                               |
| Browser tests of the decline window depend on timing                                        | The deadline is seeded far ahead or already past, never waited for                                                                          |
| Tests cannot cover a real phone                                                             | Stated plainly in the report; the Android export proves it compiles                                                                         |

## 13. As built (modules A5a and A5b)

Built as designed, with these differences:

- **Matches privacy was tightened by the product owner after review.** Before the driver accepts, the Matches view and the driver Home
  show the rider's first name and an approximate area; the exact pickup and coordinates are revealed when the driver accepts, or the
  window ends and the match stands, or the pickup has started. So A5b added one function, `listMyMatches`, and one condition to the trip
  read rule (company rides only), which the design had said it would not.
- The driver Home's list of passengers needed one small change to shared code (a fallback to the server's safe view when a trip read
  is refused); see docs/security.md.
- An approximate circle is returned by the server but not drawn, because the shared map has no circle layer.
- Matches is a switch inside the Drive tab (Today or Matches), with a count on the tab, as agreed.
- The lockfile gained the new workspace only; no existing dependency changed version.

## 12. Questions for review

1. **What is the app called?** `APP_DISPLAY_NAMES` has passenger, driver, admin and company. I would use "RideMesh Work", with the bundle identifiers
   `com.ridemesh.employee`.
2. **Reuse as designed** (shared screens as they are, own screens where a role is baked in, additive exports to `mobile-auth`)? The alternative is to widen the
   shared screens to know about employees, which touches the consumer apps' code and I advise against.
3. **Split into A5a and A5b** (section 10)?
4. **Saved home and work addresses** left out of v1?
5. **Push notifications** deferred, with an in-app Updates list now? Push needs device credentials and a real phone to prove.
6. **Drive and Ride as separate tabs** with Matches inside the Drive tab, rather than a sixth tab?
7. **Accessibility scan** (axe) on the web build, as for the console?
8. **Run the full browser suite** at the end of A5 (not after each half), plus the focused specs after each?
