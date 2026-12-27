// Synthetic examples only. Replace these arrays with rows authorized by your application.
export const orders = [
  { id: "A1", account: "Ada", market: "US", amount: 1600 },
  { id: "A2", account: "Ada", market: "GB", amount: 1400 },
  { id: "A3", account: "Ada", market: "US", amount: 1000 },
  { id: "B1", account: "Ben", market: "US", amount: 5200 },
  { id: "B2", account: "Ben", market: "GB", amount: 3800 },
];
export const plans = [
  { id: "s1", plan: "Pro", price: 860, interval: "month", active: true },
  { id: "s2", plan: "Pro", price: 6240, interval: "year", active: true },
  { id: "s3", plan: "Team", price: 1240, interval: "month", active: true },
  { id: "s4", plan: "Team", price: 390, interval: "month", active: false },
] as const;
// Net cash receipts. These are separate from the subscription snapshot.
export const receipts = [
  { plan: "Pro", amounts: [720, 960, 870, 1150, 1220, 1540] },
  { plan: "Team", amounts: [580, 720, 890, 760, 1230, 1320] },
];
export const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun"];
export const steps = ["Visit", "Signup", "Pay"];
const timeline = ["A0", "A1", "A2", "A2", "B0", "B1", "C0", "D2", "D0"];
export const events = timeline.map(([user, i], n) => ({
  user,
  step: steps[Number(i)],
  at: new Date(Date.UTC(2026, 0, 5, n)).toISOString(),
}));
export const activity = ["A", "B", "C", "A", "A"].map((user, i) => ({
  user,
  kind: i < 3 ? ("signup" as const) : ("active" as const),
  at: i < 2 ? "2026-01-05" : "2026-01-12",
}));
// Example USD per million tokens. These are fictional rates, not vendor prices.
export const prices = {
  Swift: { input: 2, output: 8 },
  Atlas: { input: 5, output: 15 },
};
export const requests = [
  { id: "r1", model: "Swift", day: "Mon", input: 300000, output: 50000 },
  { id: "r1", model: "Swift", day: "Mon", input: 300000, output: 50000 },
  { id: "r2", model: "Atlas", day: "Tue", input: 200000, output: 100000 },
  { id: "r3", model: "Swift", day: "Wed", input: 480000, output: 120000 },
  { id: "r4", model: "Atlas", day: "Thu", input: 440000, output: 80000 },
  { id: "r5", model: "Swift", day: "Fri", input: 620000, output: 180000 },
  { id: "r6", model: "Atlas", day: "Sat", input: 640000, output: 160000 },
  { id: "r7", model: "Swift", day: "Sun", input: 900000, output: 120000 },
] as const;
