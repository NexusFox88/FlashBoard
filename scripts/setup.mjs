import { randomBytes } from "node:crypto";
import { writeFile } from "node:fs/promises";
const args = process.argv.slice(2);
const usage =
  "Usage: node scripts/setup.mjs (no arguments). Creates a new private .env and never overwrites an existing file. No dry-run or force option is supported.";
if (args.length === 1 && ["--help", "-h"].includes(args[0])) {
  console.log(usage);
  process.exit(0);
}
if (args.length) {
  console.error(usage);
  process.exit(1);
}
const secret = () => randomBytes(32).toString("hex");
try {
  await writeFile(
    ".env",
    `ADMIN_TOKEN=${secret()}\nTOKEN_SECRET=${secret()}\nCONNECTION_KEY=${randomBytes(32).toString("base64")}\nDATA_DIR=./.data\nPORT=4170\nPUBLIC_APP_URL=http://localhost:4170\nSTATIC_DIR=./apps/playground/dist\n# Set EMBED_PARENT_ORIGINS to a JSON array of your host origins before public deployment.\n`,
    { flag: "wx", mode: 0o600 },
  );
  console.log(
    "Created .env with independent secrets. Keep it private and stable. Start the API and built UI together with npm start.",
  );
} catch (error) {
  if (error.code === "EEXIST") {
    console.error(".env already exists; left unchanged.");
    process.exitCode = 1;
  } else throw error;
}
