# Add task analytics to a React app

Use the tasks your signed-in user can already see. The component groups them locally and renders three charts with CSV downloads. It has no endpoint, credentials, telemetry or separate dashboard service.

In a React 19 app configured for shadcn, run this command from your project root.

```sh
npx shadcn@4.24.1 add https://nexusfox88.github.io/FlashBoard/r/task-analytics.json
```

Or copy [the renderer](task-analytics.tsx) and [the aggregation function](task-summary.ts) into the same folder and install `@flash_board/react`. Import the component from your configured components directory.

```tsx
import { TaskAnalytics } from "@/components/task-analytics";

export function Report() {
  const tasks = [
    {
      assignedTo: "designer",
      importance: "important",
      kanban: "in-progress",
      createdAt: new Date().toISOString(),
      completedAt: null,
    },
  ];
  return <TaskAnalytics tasks={tasks} />;
}
```

Replace the sample with a new array on each update. Pass `dark` for a dark host. The parent owns authentication, refresh and pagination. Supply all authorized rows, including completed history. Never send private records to a browser to filter there. For customer data that requires server-side enforcement, [issue a scoped session instead](../../docs/embed/create-embed-session.md).

Weeks start on Monday UTC. The current week can be partial. Only tasks marked `done` with a valid completion timestamp count as completions. The open count uses creation and completion dates, so it cannot reconstruct prior reopenings. Assignment counts include tasks active at any point in the period, grouped by current owner. Deleted tasks are excluded. Long histories use wider time buckets.

Use the time selector, then export the weekly series. Moving a task to done with a completion date today should add one completion and remove one open task. [Aggregation tests](../../tests/task-summary.test.ts) include UTC boundaries and missing dates.
