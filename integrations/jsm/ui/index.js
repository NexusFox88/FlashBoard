import { invoke, router } from "@forge/bridge";
import { mount } from "./screen.mjs";

mount(
  () => invoke("serviceReport"),
  (url) => router.open(url),
);
