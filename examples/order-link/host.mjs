// Mount this in the signed-in application. The destination must authorize the
// order again, including on refresh or when opened in a new tab.
export function attachOrderLink(controller, { navigate, onDenied, readOrder }) {
  let active = true;
  let latest = 0;
  const off = controller.on("action", async (event) => {
    if (!active || event?.name !== "openOrder") return;
    const id = event.payload?.orderId;
    if (typeof id !== "string" || !/^[1-9][0-9]{0,18}$/.test(id)) return;
    const request = ++latest;
    try {
      const order = await readOrder(id);
      if (!active || request !== latest) return;
      if (String(order?.id) !== id) return onDenied();
      navigate("/orders/" + encodeURIComponent(id));
    } catch {
      if (active && request === latest) onDenied();
    }
  });
  return () => {
    active = false;
    off();
  };
}

// For a PostgreSQL orders table with bigint IDs. Derive principal.tenantId
// from the verified login. Bind values separately from the SQL.
export async function findOrder(db, principal, id) {
  if (!principal?.tenantId) return { status: 401 };
  if (typeof id !== "string" || !/^[1-9][0-9]{0,18}$/.test(id))
    return { status: 404 };
  const { rows } = await db.query(
    "SELECT id FROM sales WHERE tenant_id = $1 AND id::text = $2 LIMIT 1",
    [principal.tenantId, id],
  );
  return rows.length ? { status: 200, order: rows[0] } : { status: 404 };
}
