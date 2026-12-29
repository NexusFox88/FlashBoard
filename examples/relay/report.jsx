import { AIUsageDashboard } from "@flash_board/ai-usage";
import "@flash_board/ai-usage/styles.css";

export function Report({ workspace, rows, prices }) {
  return <AIUsageDashboard key={workspace} requests={rows} prices={prices} />;
}
