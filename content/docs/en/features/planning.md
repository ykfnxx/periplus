---
title: Trip planner
description: Query places, travel times, trains, and flights, apply option cards, undo changes, and protect recorded entries.
---

# Trip planner

Open **Trip planner** at the bottom of any journey and enter your destinations, dates, or preferences. The planner queries real places, travel times, trains, and flights, then presents options you can preview and apply to the itinerary.

## Supported lookups

| Lookup type | What it covers |
| --- | --- |
| Place search | Resolves domestic and international places by English or local names with accurate map coordinates |
| Routes and travel times | Calculates road distances and durations for walking, driving, taxi, rental car, or cycling, and compares stop ordering |
| Trains | Queries actual intercity rail schedules |
| Flights | Queries flight schedules; when live schedules are unavailable, estimates or empty results are labeled clearly |

> Hotel search and urban bus/subway routing are not supported. When real schedules or places are unavailable, the planner reports that clearly rather than inventing coordinates, train numbers, or flight numbers.

## Option cards and undo

When multiple routes or departures are available, the planner displays structured **Options** cards:

1. Switch between options to compare stops and preview the route directly on the map.
2. Click **Apply** to commit all stops in the selected option as one atomic update (up to 100 changes per apply).
3. Click **Undo changes** to restore the journey to the exact state before that option was applied. If other manual edits happened afterward, Periplus protects the newer edits instead of overwriting them.

## Planned stops and protection for recorded entries

- Stops added by **Trip planner** start as **Planned**, distinct from manually created entries.
- The planner may edit, reorder, or remove **Planned** stops, but by default does not modify or delete entries that have already been recorded.
- Clicking **Arrived**—or adding a photo, receipt, or saved body text—converts a planned stop into a recorded entry. Unwanted planned stops can be marked **Skip** and restored anytime from **Skipped stops**.

## Comparing plans and finishing a journey

- Once a planned itinerary begins turning into recorded entries, Periplus pins your original plan so you can switch the map’s plan layer to **Compare plans** and see planned vs. actual routes side by side.
- Changing status to **Finished** in **Journey details** while planned stops remain prompts you to choose **Keep plans and finish** or **Clear plans and finish**.
- Clicking **Clear chat** resets the conversation history only and keeps every stop already written to the journey.
