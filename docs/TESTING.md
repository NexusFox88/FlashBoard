# Testing FlashBoard

Use a disposable database and synthetic records. Never load fixtures into a live application database.

## Run the tests

Install the dependencies with `npm ci`, then run `npm run build` before `npm test`. The workspace resolves the compiled packages.

## Real PostgreSQL integration

Create an empty test database. Apply the fixture as the owner.

```sh
psql "$FIXTURE_OWNER_URL" -v ON_ERROR_STOP=1 -f tests/fixture.sql
```

Use a separate login with CONNECT on the test database, USAGE on the public schema, SELECT on its fixture tables and read-only transactions. Run the suite with that login.

```sh
TEST_DATABASE_URL="$FIXTURE_READER_URL" npm test
```

Without `TEST_DATABASE_URL` the PostgreSQL cases are skipped. Use the workflow for your checkout to identify additional database fixtures and the required browser and SQL dependencies.

## Installed packages

Run `npm run pack:release` followed by `TEST_DATABASE_URL="$FIXTURE_READER_URL" npm run test:distribution`. Use an empty consumer directory to verify a published release. Confirm the package versions and image digest before testing login, iframe rendering, filtering, switching tenants and logout.
