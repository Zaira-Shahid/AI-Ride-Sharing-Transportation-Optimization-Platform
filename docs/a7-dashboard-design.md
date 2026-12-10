# A7 design note: company dashboard statistics

Status: draft for review. Nothing in this note is built. It covers requirements D1 to D4 and the privacy constraint in
`docs/product-a-corporate-requirements.md` (section 4.3). D5 (settings and employee management) was built in A4.

## 1. What A7 delivers

A **Statistics** screen in the company console (`apps/corporate`) for a company's administrators: who is using the service, how many
rides happened, and what is waiting now. Numbers only. No new data is collected; everything is counted from what the system already
stores. The Overview screen stays as it is.

## 2. The figures, and exactly what each one means

A period switch offers the **last 7 days**, **last 30 days** (default) and **last 12 weeks**.

| Group              | Figure             | Definition                                                                                       |
| ------------------ | ------------------ | ------------------------------------------------------------------------------------------------ |
| Employees (D1)     | Invited            | Invitations still waiting to be accepted                                                         |
|                    | Joined             | Active members                                                                                   |
|                    | Active             | Active members who asked for a ride or offered one in the last 30 days, whatever period is shown |
| Ride activity (D2) | Rides offered      | Driver journeys created in the period                                                            |
|                    | Rides requested    | Ride requests created in the period                                                              |
|                    | Completed          | Requests that reached completed, counted on the day they ended                                   |
|                    | Cancelled          | Requests that were cancelled, counted on the day they ended                                      |
|                    | Seats filled       | Riders actually carried: the completed requests                                                  |
| Waiting now (D3)   | Pending requests   | Requests not yet matched, right now                                                              |
|                    | Available rides    | Open journeys with a free seat, right now                                                        |
|                    | When people travel | Requests in the period by hour of requested departure                                            |
| Transport (D4)     | Shared journeys    | Completed journeys that carried at least one colleague                                           |
|                    | Average occupancy  | People per shared journey, the driver included                                                   |
|                    | Distance shared    | Sum of the estimated road distance of completed rides (an estimate, labelled as one)             |

**Emissions are not shown.** The requirement allows them only with an agreed method, and none is agreed.

Rides offered, requested, completed and cancelled are also shown per day (per week for the 12-week period).

## 3. Privacy

- The server returns **numbers only**: no names, no ids, no places, no coordinates, no individual times. A test checks the whole
  response for them.
- Only an active administrator of that company can ask, checked from the membership document, as the other console functions do.
  Another company's data is never counted.
- **Small numbers can identify people.** In a company of five, "one request at 07:00" is probably one known person. So "When people
  travel" is shown only when the period has at least **10 requests**; below that the screen says there is not enough data yet.
- Firestore rules are not changed: the console still cannot read trips.

## 4. How it is built

- One new function, `getCompanyStatistics({ period, timeZone })`, in `functions/src/companyStatistics.ts`, rate limited like the other
  console calls.
- It reads the company's requests and journeys for the period, selecting only status, dates, distance and the ids it needs to count
  distinct people, which never leave the server.
- **A limit on reading:** at most 5,000 requests and 5,000 journeys per call. Beyond that the screen says the figures cover only the
  most recent ones, instead of showing a wrong total.
- Days and hours are worked out in the administrator's time zone, sent by the browser and checked by the server.
- New Firestore indexes on `companyId` with the date, added to `firestore.indexes.json`. Nothing is deployed.
- The response schema is shared through `packages/tenancy`; a client wrapper goes in `packages/firebase`.

## 5. The screen

Number tiles for each group, a bar chart of rides per day or week, and a bar chart of departure hours. Charts are drawn with plain
HTML and CSS, so **no chart library is added**. Each chart has the same figures as a table for screen readers. States: loading, error
with retry, "no rides yet" with what to do next, not enough data, and the reading limit notice. Works on a phone and a desktop.

## 6. Tests

| Layer       | What                                                                                                                         |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Unit        | Day and hour bucketing across time zones and clock changes, each definition, the 10-request threshold, the reading limit     |
| Integration | Who may call; counts match seeded data; a second company's rides are never counted; the response has no names, ids or places |
| Browser     | The screen with data, with none and below the threshold; period switch; phone width; accessibility scan                      |
| Gate        | As for every module: existing consumer tests unmodified, other apps and golden files untouched, mutation checks, full suite  |

## 7. Questions for review

1. Are the definitions in section 2 right, in particular "active" (asked for or offered a ride in 30 days) and occupancy counting
   the driver?
2. Is hiding "When people travel" below 10 requests acceptable?
3. Leave emissions out? Recommended: yes.
4. Is a CSV download needed? Recommended: not in this version.
