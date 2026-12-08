import { z, type ZodError } from "zod";

export const validationIssueSchema = z
  .object({
    code: z.string().min(1).max(64),
    path: z
      .array(z.union([z.string().max(128), z.number().int().nonnegative()]))
      .max(40),
    pointer: z.string().max(8192),
    message: z.string().max(512),
  })
  .strict();
export const validationIssuesSchema = z.array(validationIssueSchema).max(51);
export type ValidationIssue = z.infer<typeof validationIssueSchema>;

/** Public diagnostics for owned schemas. Never include Zod input, union trees or unknown keys. */
export function validationIssues(error: ZodError): ValidationIssue[] {
  const issues: ValidationIssue[] = error.issues.slice(0, 50).map((issue) => {
    const path = validationIssueSchema.shape.path.safeParse(issue.path);
    const parts = path.success ? path.data : [];
    return {
      code: issue.code,
      path: parts,
      pointer: parts
        .map(
          (part) => "/" + String(part).replace(/~/g, "~0").replace(/\//g, "~1"),
        )
        .join(""),
      message:
        issue.code === "unrecognized_keys"
          ? "Unexpected properties; consult the input schema for allowed fields"
          : issue.message.slice(0, 512),
    };
  });
  if (error.issues.length > 50)
    issues.push({
      code: "issues_truncated",
      path: [],
      pointer: "",
      message:
        "More validation issues exist; correct the reported fields and validate again",
    });
  return issues;
}
