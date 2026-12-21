// This standalone check also runs in a subprocess with a deliberately wrong reference.
const [expected, actual] = process.argv.slice(2);
if (
  !expected ||
  !actual ||
  !Number.isFinite(Number(expected)) ||
  Number(actual) !== Number(expected)
) {
  console.error(`G00.2 current expected=${expected} actual=${actual}`);
  process.exitCode = 1;
}
