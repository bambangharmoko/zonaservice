import postgres from "postgres";
import { config } from "./config";

export const sql = postgres(config.databaseUrl, {
  max: 10,
  idle_timeout: 20,
  onnotice: () => {},
});

export type Db = ReturnType<typeof postgres>;

/**
 * Runs a callback inside a transaction with the acting user set for DB triggers/functions
 * (public.current_user_id() reads current_setting('app.user_id', true)).
 */
export async function withUserContext<T>(
  userId: string | null | undefined,
  fn: (tx: postgres.TransactionSql) => Promise<T>
): Promise<T> {
  return sql.begin(async (tx) => {
    if (userId) {
      await tx`SELECT set_config('app.user_id', ${userId}, true)`;
    }
    return fn(tx);
  }) as Promise<T>;
}

export async function closeDb() {
  await sql.end({ timeout: 5 });
}
