import api, { route } from "@forge/api";
import Resolver from "@forge/resolver";
import { report } from "./report.mjs";
import config from "../portal.json";

const resolver = new Resolver();
resolver.define("serviceReport", async ({ context }) => {
  try {
    return await report({
      context,
      config,
      token: process.env.FLASHBOARD_ISSUER,
      fetcher: (url, options) => api.fetch(url, options),
      page: async (desk, start, limit) => {
        const response = await api
          .asUser()
          .requestJira(
            route`/rest/servicedeskapi/request?serviceDeskId=${desk}&start=${start}&limit=${limit}`,
            { headers: { Accept: "application/json" } },
          );
        if (!response.ok) throw new Error("Jira unavailable");
        return response.json();
      },
    });
  } catch {
    return { error: true };
  }
});
export const handler = resolver.getDefinitions();
