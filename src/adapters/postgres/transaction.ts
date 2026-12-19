import type { Pool, PoolClient } from "pg";

// Runs work as one transaction: all of what it writes is stored, or, when it
// throws, none of it. The repositories lock a row and then read: they need
// each statement to see what was committed before it, which is what READ
// COMMITTED gives.
export async function transaction<T>(
  pool: Pool,
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL READ COMMITTED");
    const result = await work(client);
    await client.query("COMMIT");
    client.release();
    return result;
  } catch (error) {
    // Closes the connection, which makes the database undo the transaction.
    // A ROLLBACK could fail on a broken connection and hide this error.
    client.release(true);
    throw error;
  }
}
