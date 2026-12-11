import {
  datasetRecordSchema,
  semanticViewRecordSchema,
} from "@flash_board/schema";
export function definitions(schema = "main") {
  const source = datasetRecordSchema.parse({
    id: "orders",
    name: "Orders",
    connectionId: "warehouse",
    schema,
    table: "lookup_orders",
    columns: ["id", "tenant", "customer", "amount"],
  });
  const target = datasetRecordSchema.parse({
    id: "customers",
    name: "Customers",
    connectionId: "warehouse",
    schema,
    table: "lookup_customers",
    columns: ["id", "tenant", "industry", "private_note"],
  });
  const customer = semanticViewRecordSchema.parse({
    id: "customers_view",
    name: "Customer segments",
    datasetId: target.id,
    grain: { kind: "rows", keys: ["tenant", "id"] },
    dimensions: [
      { field: "id", type: "number", label: "Customer" },
      { field: "tenant", type: "string", label: "Tenant" },
      { field: "industry", type: "string", label: "Industry" },
      {
        field: "private_note",
        type: "string",
        label: "Note",
        filterable: false,
      },
    ],
    metrics: [
      {
        id: "customers_count",
        kind: "aggregate",
        op: "count",
        label: "Customers",
      },
    ],
  });
  const orders = semanticViewRecordSchema.parse({
    id: "orders_view",
    name: "Revenue",
    datasetId: source.id,
    grain: { kind: "rows", keys: ["tenant", "id"], enforce: false },
    dimensions: [
      { field: "id", type: "number", label: "Order" },
      { field: "tenant", type: "string", label: "Tenant" },
      { field: "customer", type: "number", label: "Customer" },
    ],
    where: { field: "amount", op: "gte", value: 0 },
    metrics: [
      {
        id: "revenue",
        kind: "aggregate",
        op: "sum",
        field: "amount",
        label: "Revenue",
      },
      { id: "orders_count", kind: "aggregate", op: "count", label: "Orders" },
      {
        id: "aov",
        kind: "ratio",
        numerator: "revenue",
        denominator: "orders_count",
        label: "Order value",
      },
    ],
    relationships: [
      {
        id: "customer",
        targetViewId: customer.id,
        cardinality: "many_to_one",
        on: [
          { source: "tenant", target: "tenant" },
          { source: "customer", target: "id" },
        ],
      },
    ],
  });
  return { source, target, orders, customer };
}
