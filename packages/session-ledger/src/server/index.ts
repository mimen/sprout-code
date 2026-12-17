import type * as SqlClient from "effect/sql/SqlClient";

const REMEMBERED = 4096;

/** Group commits and prompt hints for one database, shared by every store that appends to it. */
export function open(name: string, sql: SqlClient.SqlClient, options: { readonly format: 3 }) {
  const hints = new Map<string, number>();
  const commit: SqlClient.SqlClient["batch"] = (statements) => sql.batch(statements);
  return {
    name,
    format: options.format,
    commit,
    recall: (key: string) => hints.get(key),
    remember(key: string, sequence: number) {
      hints.delete(key);
      hints.set(key, sequence);
      const oldest = hints.size > REMEMBERED ? hints.keys().next().value : undefined;
      if (oldest !== undefined) hints.delete(oldest);
    },
    reset: () => hints.clear(),
  };
}
