import { resolve } from "node:path";
import { verifyRelease } from "./release-manifest.mjs";
try {
  if (process.argv.length > 3)
    throw new Error("Expected zero or one release directory argument");
  const manifest = await verifyRelease(resolve(process.argv[2] ?? "release"));
  process.stdout.write(JSON.stringify({ verified: true, ...manifest }) + "\n");
} catch {
  process.stderr.write(
    JSON.stringify({
      error: {
        code: "RELEASE_INVALID",
        message:
          "Release manifest, checksum list or package integrity is invalid or unavailable.",
      },
    }) + "\n",
  );
  process.exitCode = 1;
}
