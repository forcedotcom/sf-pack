import { CommandBase } from '../../helpers/command-base.js';
export type XPathViolation = {
    file: string;
    rule: string;
    xPath: string;
    value: string;
};
export type XPathResult = {
    violations: XPathViolation[];
};
export default class XPath extends CommandBase<XPathResult> {
    static description: string;
    static defaultOptionsFileName: string;
    static examples: string[];
    static readonly flags: {
        options: import("@oclif/core/interfaces").OptionFlag<string | undefined, import("@oclif/core/interfaces").CustomOptions>;
    };
    protected runInternal(): Promise<XPathResult | undefined>;
}
