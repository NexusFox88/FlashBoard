# Explore, undo and return to a useful view

Development source only: public npm and container **0.1.3 do not include selection history**. Update the renderer together with the development service and CLI. History uses the existing chart query endpoint; saved drill definitions require metadata format 19.

Suppose you select **US**, narrow the reporting period, then want to compare the result with the view you had a moment ago. Use the **Current selection** bar below the dashboard controls. You can undo one step, redo it, or return to an earlier selection without rebuilding the dashboard.

## Try a short exploration

Start with a dashboard that has [shared dimension controls](DIMENSION_FILTERS.md) and a [date control](DATE_CONTROLS.md).

1. Type `US` into Market. Charts bound to that control update; unrelated charts retain their results.
2. Choose another reporting period and click **Apply dates**. Draft date edits do not create history entries or run queries.
3. Click **Undo**. The previous reporting period returns, while Market remains US.
4. Click **Redo** to reapply the dates.
5. Click **Reset all** to clear dimension selections and restore all author-defined date/comparison defaults. You can undo this reset too.

The Current selection chips describe the applied viewer controls. They do not list or replace fixed query conditions, semantic policies or signed tenant restrictions. The existing **Clear filters** button clears dimension controls only; an individual **Reset dates** restores that date control's default.

Typing in one focused input is one history step, while each keystroke retains the existing live-query behavior. Leaving the input ends that editing step. A chart category click creates a separate selection step. Normal text-editing keyboard shortcuts retain their browser behavior; the history buttons are ordinary keyboard-accessible controls.

## Return to an earlier selection

Expand **Selection history** and choose an entry. Dimension, applied date/comparison selections and per-chart drill paths are restored together. There is no intermediate query with half of the restored selection. A comparison's current range and baseline move together.

**Initial view** returns to the author's default controls, even after older history has been discarded. Undo and redo move through retained selections. Making a new selection while viewing an earlier step removes the abandoned redo branch.

History retains the initial view and up to **50 recent changes**. It is a local exploration aid, not a complete audit log. The entry number indicates its position in the retained list. Full source definitions, query results, credentials and signed permission claims are not stored in this list.

## What renewal and reload do

A session renewal for the same dashboard and identical control definitions preserves the history and current position. Restoring a selection always queries with the **current** client/session. It never restores an old credential or cached query result. Late responses from an abandoned selection cannot replace the current chart or its CSV.

Switching dashboards or changing dimension/date controls or saved chart query/drill definitions clears the combined history. Reloading/unmounting the dashboard also clears it: nothing is written to local storage, session storage, browser history or URL parameters. The host should clear or unmount the embed on logout and identity changes, as described in the [embedding guide](EMBEDDING.md).

Relative and current-period entries restore the range specification, not an earlier timestamp. For example, returning to “Current month” on a later day queries through the new service cutoff. The chart's resolved date-window annotation is the authority for the actual bounds.

## Export and integration behavior

Download CSV after the restored query has completed. It uses the current displayed result and retains the restored controls, signed identity and ordinary row/byte limits. Resetting or undoing a viewer filter never broadens the host-issued permission scope.

React's existing `onFilterChange(filters)` and `onDateFilterChange(values)` callbacks report the restored effective selections. Moving through history is not an extra API request: only charts whose effective inputs changed re-query, using the existing chart endpoint. A dimension-only change does not notify an unchanged date selection. Renewal and opening the history panel do not add history steps.

Iframe chart-status and calendar notifications follow the same existing protocol. They report query state and active date-control count without sending selection values or the history list to the parent. The host owns authentication and session renewal; the history UI adds no token acceptance authority.

## Verify in your application

Check this with two users whose source rows differ:

- Select a category and reporting period, undo, redo, and download CSV; each result should match an independent expected total for that user.
- Renew the session with a selection active; the controls and history position should remain unchanged.
- Keep one chart unbound to the changed control and confirm it does not issue another query.
- Return to an earlier step and make a new selection; Redo should become unavailable.
- Reset all, then undo the reset. Both controls should return together while tenant restrictions remain in force.
- Log out and sign in as another user through your host. The embed must be cleared/remounted, with no prior user's history remaining.

History covers viewer dimension and date/comparison controls. Table pagination, legend visibility, chart-detail expansion and future drill paths are not history entries in this increment; lower-level drill navigation remains separate roadmap work.

Declared category paths and source-row navigation now participate in this history. See [category drill and source rows](DRILLDOWN.md). Changes to shared controls clear paths only on affected charts; undo restores the previous controls and paths atomically. Table page numbers and legend visibility are not history entries.
