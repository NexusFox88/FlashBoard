// In-memory store with synthetic orders. Each team has its own order IDs.
import { DatabaseSync } from "node:sqlite";
const db = new DatabaseSync(":memory:");
db.exec(`create table orders(team text,id text,day text,region text,product text,amount int,cost int,private_note text);
insert into orders values
 ('a','1','2026-12-01','West','Basic',1000,500,'secret'),
 ('a','1','2026-12-01','West','Basic',1000,500,'secret'),
 ('a','2','2026-12-03','West','Pro',9000,8100,'secret'),
 ('a','3','2026-12-06','East','Basic',2000,NULL,'secret'),
 ('a','4','2027-01-01','East','Pro',100,0,'secret'),
 ('b','1','2026-12-01','Private','Pro',700,300,'secret');`);
const members = new Map([
  ["Ada", "a"],
  ["Bob", "b"],
]);
// A real application resolves identity from the server session.
export const stats = { reads: 0, checks: 0 };
export function revoke(user) {
  members.delete(user);
}
export function authorize(user) {
  stats.checks++;
  const team = members.get(user);
  return team ? { team } : null;
}
export async function orders(team, limit = 5001) {
  stats.reads++;
  return db
    .prepare("select * from orders where team=? order by id limit ?")
    .all(team, limit);
}
export const totals = {
  revenue: (rows) => rows.reduce((s, r) => s + r.amount, 0),
  count: (rows) => rows.length,
  costs: (rows) => rows.reduce((s, r) => s + (r.cost ?? 0), 0),
  missing: (rows) => rows.filter((r) => r.cost == null).length,
  free: (rows) => rows.filter((r) => r.cost === 0).length,
  eligible: (rows) => totals.revenue(rows.filter((r) => r.cost != null)),
  profit: (rows) => totals.eligible(rows) - totals.costs(rows),
  margin: (rows) =>
    totals.eligible(rows) ? totals.profit(rows) / totals.eligible(rows) : null,
};
export function conflict() {
  db.exec(
    "insert into orders values ('a','1','2026-12-01','West','Basic',1001,500,'secret')",
  );
}
