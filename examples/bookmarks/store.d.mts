import type Database from "better-sqlite3";
import type { ViewerBookmark } from "@flash_board/schema";
type Principal = { tenantId: string; userId: string } | null;
export function privateBookmarks(db: Database.Database): {
  save(principal: Principal, id: string, input: unknown): string;
  load(principal: Principal, id: string, ref: string): ViewerBookmark | null;
};
