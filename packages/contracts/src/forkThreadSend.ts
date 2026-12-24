import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";

/** What `t3_thread_send` returns. A message left in a bot's inbox starts no run, so it has none. */
export const forkThreadSendResult = <
  Fields extends Schema.Struct.Fields & {
    readonly runId: Schema.Top;
    readonly status: Schema.Top;
    readonly delivery: Schema.Top;
  },
>(
  fields: Fields,
) =>
  Schema.Struct(fields).mapFields(
    Struct.assign({
      runId: Schema.optional(fields.runId),
      status: Schema.optional(fields.status),
      delivery: Schema.Literals(["started", "queued", "steered", "restarted", "inbox"]),
    }),
  );
