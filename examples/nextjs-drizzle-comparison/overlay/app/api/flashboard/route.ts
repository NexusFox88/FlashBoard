import { report } from "../../../flashboard/server";
export const runtime = "nodejs";
export async function POST(request: Request) {
  return report.handle(request, "");
}
