# CHASE INDIA — Special Abilities Player Guide

Every player receives **1 charge per ability per match** (except **Team Search**, which is **1 shared charge** for the entire Detective team).

## Fugitive Abilities
| Ability | Target | Effect | Duration | Key Rules |
|---|---|---|---|---|
| **Smoke Screen** | None | Your next scheduled reveal shows your **previous** legitimately revealed location instead of your actual location. | Until next reveal | Cannot undo an already-emitted reveal or hide a capture/escape. |
| **Decoy** | Non-escape node | Plants a suspicious sighting marker at the chosen location to mislead Detectives. | 1 round | Never moves you; cannot trigger false capture or escape. |
| **Shortcut** | None | Grants a legal **2-edge path** on this turn. | Current turn | Normal ticket costs apply to each step; capture/escape checked after each step. Separate from `double` tickets. |
| **Disguise** | None | Masks the transport type in your next public movement clue as `Black Ticket (Hidden)`. | Next movement clue | Private route history remains accurate; does not conceal location reveals. |

## Detective Abilities
| Ability | Target | Effect | Duration | Key Rules |
|---|---|---|---|---|
| **Roadblock** | Map edge | Temporarily blocks movement across one edge. | End of next Fugitive turn | Cannot cut off escape routes or trap any node with 0 exits. |
| **Surveillance** | None | Reports the **district** (not exact node) of the Fugitive’s most recent movement. | Instant | Never reveals exact hidden node ID. |
| **Team Search** | District | **1 shared team charge:** checks whether the Fugitive’s recent trace is in the selected district. | Instant | Shared across all Detectives; bounded district result prevents node enumeration. |
| **Rapid Response** | None | Grants **1 extra legal move** on your turn. | Current turn | Normal edge/ticket/capture rules apply; preserves turn order & round count. |
