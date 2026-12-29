import { listen } from "./server.mjs";
const relay = await listen();
console.log("Relay • " + relay.url);
