// Synthetic fixture descriptions shared by API and installed-package verification.
// Credentials are read from caller-provided environment, never embedded in artifacts.
export function connectorFixture(environment = process.env) {
  const backend = environment.TEST_CONNECTOR_BACKEND ?? "postgresql";
  const fixtures = {
    postgresql: {
      credential: environment.TEST_DATABASE_URL,
      schema: "public",
      table: "sales",
      tenant: "tenant_id",
      amount: "revenue",
      total: "5400.00",
      filtered: "2400.00",
      schemes: ["postgresql", "postgresql+psycopg2"],
      driver: "psycopg2",
    },
    trino: {
      credential: environment.TEST_TRINO_URL,
      schema: "default",
      table: "events",
      tenant: "tenant",
      amount: "amount",
      total: 3050,
      filtered: 1800,
      schemes: ["trino"],
      driver: "rest",
    },
  };
  const fixture = fixtures[backend];
  if (!fixture) throw new Error("Unknown connector test backend");

  return { backend, ...fixture };
}
