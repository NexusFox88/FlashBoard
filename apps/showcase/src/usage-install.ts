export const npmUsageVersion = "0.1.1";
export const npmUsageCommand =
  "npm install @flash_board/ai-usage@" + npmUsageVersion;
export const usageVersion = "0.1.0";
export const usageArchive = "r/ai-usage-" + usageVersion + ".tgz";
export const usageExample = `import { AIUsageDashboard } from "@flash_board/ai-usage";
import "@flash_board/ai-usage/styles.css";

export function Usage() {
  const event = { id: "r1", model: "Swift", day: "Mon",
    input: 300000, output: 50000 };
  return <AIUsageDashboard requests={[event, event]}
    prices={{ Swift: { input: 2, output: 8 } }} />;
}`;
