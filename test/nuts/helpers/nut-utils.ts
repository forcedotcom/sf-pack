import { Connection } from '@salesforce/core';

// Small helpers shared by the NUTs (create/remove throw-away records via the org connection)
export async function createRecord(conn: Connection, sobject: string, fields: Record<string, unknown>): Promise<string> {
  const result = await conn.sobject(sobject).create(fields);
  if (!result.success) {
    throw new Error(`Unable to create ${sobject}: ${JSON.stringify(result.errors)}`);
  }
  return result.id;
}

export async function deleteRecord(conn: Connection, sobject: string, id: string): Promise<void> {
  await conn.sobject(sobject).destroy(id);
}
