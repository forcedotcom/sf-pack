import path from 'node:path';
import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../../helpers/command-base.js';
import { FileBase } from '../../../helpers/file-base.js';
import Utils, { RestResult } from '../../../helpers/utils.js';
import { ApiKind } from '../../../helpers/sf-client.js';


export default class Get extends FileBase {
  public static description = CommandBase.messages.getMessage('api.file.get.commandDescription');
  
  public static examples = [
    `$ sf api file get -u myOrgAlias -r ContentVersions.csv  -f ./output/files
    Downloads the ContentVersion file contents defined in ContentVersions.csv and writes them to './output/files/{Id}'.`,
    'NOTE: the ContentVersion.csv file must have an Id column',
    `$ sf api file get -u myOrgAlias -m Attachment -r attachments.csv  -f ./output/files
    Downloads the Attachment file contents defined in attachments.csv and writes them to './output/files/{Id}'.`,
    'NOTE: the attachments.csv file must have an Id column'
  ];

  public static readonly flags = {
      ext: Flags.string({
        char: 'e',
        description: CommandBase.messages.getMessage('api.file.get.extFlagDescription'),
        required: false,
      }),
      ...FileBase.flags,
    };

  protected override async parseFlags(): Promise<any> {
    this.flags = (await this.parse(Get))?.flags;
  }

  protected async doFileAction(recordRaw: object): Promise<RestResult> {
    this.debug(`GETting: ${this.metadataType} `);
    this.debug(`GETting: ${JSON.stringify(recordRaw)}`);

    const record = recordRaw as Record<string, unknown>;
    const id = record[this.metadataInfo.Id] as string;

    if(!id) {
      this.raiseError('No Id column found in records file');
    }

    const result = await this.sfClient.getById(this.metadataName, id, ApiKind.DEFAULT)
  
    if (result.isError) {
      const errorMessage = `Error GETting: (${this.counter}) ${id} (${result.code as number}) => ${result.body as string}}`;
      this.errors.push(errorMessage);
      this.debug(errorMessage);
      return result;
    }
    
    const content = result.getContent();
    if (!this.filesPath || !result.id) {
      this.raiseError('No files path (-f) or file Id available to write the file.');
    }
    let outFilePath: string = path.join(this.filesPath, result.id);
    if(this.flags.ext) {
      const ext = record[this.flags.ext] as string;
      if(ext) {
        outFilePath += '.' + ext;
      } else {
        const hasColumn = Object.prototype.hasOwnProperty.call(recordRaw, this.flags.ext);
        this.UX.log(
          hasColumn
            ? `Warning: the column named '${this.flags.ext}' has no value for ${id}; no extension appended.`
            : `Error: the column named '${this.flags.ext}' does not exist.`
        );
      }
    }
    // optionally append file ext
    await Utils.writeFile(outFilePath, result.isBinary ? content: JSON.stringify(content));
    
    this.UX.log(`(${this.counter}) ${result.isError ? 'FAILED: ' + result.id : 'wrote: ' + outFilePath}`);
    return result;
  }
}
