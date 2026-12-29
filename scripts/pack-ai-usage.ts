import { buildUsage } from "../apps/showcase/build-usage";
if (!process.argv[2]) throw Error("Supply an output directory");
await buildUsage(process.argv[2], true);
