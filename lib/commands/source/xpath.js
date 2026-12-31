import { Flags } from '@salesforce/sf-plugins-core';
import { CommandBase } from '../../helpers/command-base.js';
import Utils from '../../helpers/utils.js';
import { XPathOptions } from '../../helpers/xpath-options.js';
export default class XPath extends CommandBase {
    static description = CommandBase.messages.getMessage('source.xpath.commandDescription');
    static defaultOptionsFileName = 'xpath-options.json';
    static examples = [
        `$ sf source xpath --options ./xpathOptions.json"
    Validates the project source from the x-path rules specified in '${XPath.defaultOptionsFileName}'`,
    ];
    static flags = {
        options: Flags.file({
            description: CommandBase.messages.getMessage('source.xpath.optionsFlagDescription'),
        }),
        ...CommandBase.commonFlags,
        ...CommandBase.flags,
    };
    async runInternal() {
        const { flags } = await this.parse(XPath);
        // A missing options file is created with the defaults and the command stops
        const options = await this.loadOptionsFile(XPathOptions, flags.options ?? XPath.defaultOptionsFileName);
        if (!options) {
            return undefined;
        }
        const violations = [];
        for (const [sourceFolder, rules] of options.rules) {
            if (!sourceFolder) {
                continue;
            }
            for await (const filePath of Utils.getFiles(sourceFolder)) {
                this.UX.log(`Processing file: '${filePath}`);
                let xml = '';
                for await (const line of Utils.readFileLines(filePath)) {
                    xml += line;
                }
                const xPaths = [];
                for (const rule of rules) {
                    if (rule.xPath) {
                        xPaths.push(rule.xPath);
                    }
                }
                for (const [xPath, values] of Utils.selectXPath(xml, xPaths) ?? []) {
                    for (const rule of rules) {
                        if (rule.xPath === xPath) {
                            for (const ruleValue of rule.values ?? []) {
                                for (const xmlValue of values ?? []) {
                                    if (ruleValue.trim() === xmlValue.trim()) {
                                        // Set the proper exit code to indicate violation/failure
                                        this.gotError = true;
                                        this.UX.log(`${rule.name} - Violation!`);
                                        this.UX.log(`\txpath: ${xPath}`);
                                        this.UX.log(`\tvalue: ${xmlValue}`);
                                        violations.push({ file: filePath, rule: rule.name, xPath, value: xmlValue });
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        return { violations };
    }
}
//# sourceMappingURL=xpath.js.map