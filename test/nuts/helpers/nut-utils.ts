import { SfClient } from '../../../src/helpers/sf-client.js';
import { RestAction } from '../../../src/helpers/utils.js';

// Small helpers shared by the NUTs (create/remove throw-away records via SfClient)
export async function createRecord(client: SfClient, sobject: string, fields: Record<string, unknown>): Promise<string> {
  const uri = await client.getUri(sobject);
  const result = await client.doAction(RestAction.POST, uri, fields, undefined, [201]);
  if (result.isError) {
    result.throw();
  }
  return result.body.id as string;
}

export async function deleteRecord(client: SfClient, sobject: string, id: string): Promise<void> {
  const uri = await client.getUri(sobject, id);
  await client.doAction(RestAction.DELETE, uri, undefined, undefined, [204]);
}
