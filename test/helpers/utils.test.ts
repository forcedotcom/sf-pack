import path from 'node:path';
import { promises as fs } from 'node:fs';
import { expect } from 'chai';
import sinon from 'sinon';
import Utils, { RestAction, RestResult, HttpResponse } from '../../src/helpers/utils.js';
import Constants from '../../src/helpers/constants.js';
import Setup from './setup.js';

const testObject = { test: true };
const utilsTmp = Setup.suiteTmp('utils');
const sourceRoot = path.join(utilsTmp, 'source_folder');
const destinationRoot = path.join(utilsTmp, 'destination_folder');

let testName = 'RestResult';
describe(testName + ' Tests', () => {
  it(testName + ' Test Methods', async () => {
    const restResult = new RestResult();
    restResult.id = 'id';
    restResult.code = Constants.HTTP_STATUS_REDIRECT[0];
    restResult.body = { results: true, message: 'body_message' };
    restResult.isError = true;
    restResult.contentType = 'json';
    restResult.isBinary = false;
    restResult.headers = { location: 'redirect' };

    expect(restResult.isRedirect).to.be.true;
    expect(restResult.throw.bind(restResult)).to.throw();
    // expect(restResult.getContent()).to.equal(restResult.body);

    restResult.isError = false;
    expect(restResult.getContent()).to.equal(restResult.body);
    expect(restResult.throw()).to.be.undefined;

    expect(restResult.redirectUrl).to.equal('redirect');

    restResult.code = 200;
    expect(restResult.isRedirect).to.be.false;
    expect(restResult.redirectUrl).to.be.undefined;
  });
});

describe('Utils Test', () => {
  after(async () => {
    await Setup.removeSuiteTmp('utils');
  });

  let testItemCount = 0;
  let testFolderCount = 0;
  let testFilePath: string;

  beforeEach(async () => {
    testItemCount = 0;
    testFolderCount = 0;
    const folders = new Set();
    for await (const testFile of Setup.createTestFiles(sourceRoot, 5, utilsTmp)) {
      // Do test specific stuff here?
      testItemCount++;
      if (!testFilePath) {
        testFilePath = testFile;
      }
      const dir = path.dirname(testFile);
      if (!folders.has(dir)) {
        folders.add(dir);
      }
    }
    testFolderCount = folders.size;
  });

  const bogusPath = 'bogus_path';

  testName = 'getFiles';
  describe(testName + ' Test', () => {
    it(testName + 'Can handle nulls', async () => {
      for await (const file of Utils.getFiles(null as unknown as string)) {
        expect(file).to.be.null;
      }
    });
    it(testName + ' can find files', async () => {
      const files = [];
      for await (const file of Utils.getFiles(sourceRoot)) {
        files.push(file);
      }
      expect(files.length).equal(testItemCount);
    });
    it(testName + ' can Handle Missing Folders', async () => {
      const files = [];
      for await (const file of Utils.getFiles(bogusPath)) {
        files.push(file);
      }
      expect(files.length).equal(0);
    });
    it(testName + ' can Handle File Path', async () => {
      const files = [];
      for await (const file of Utils.getFiles(testFilePath)) {
        files.push(file);
      }
      expect(files.length).equal(1);
    });
    it(testName + ' can Handle GLOB', async () => {
      const files = [];
      for await (const file of Utils.getFiles(path.join(sourceRoot, '*.*'))) {
        files.push(file);
      }
      expect(files.length).not.equal(0);
    });
  });

  testName = 'getFolders';
  describe(testName + ' Test', () => {
    it(testName + 'Can handle nulls', async () => {
      for await (const file of Utils.getFolders(null as unknown as string)) {
        expect(file).to.be.null;
      }
    });
    it(testName + ' can find folders', async () => {
      const folders = [];
      for await (const file of Utils.getFolders(sourceRoot, false)) {
        folders.push(file);
      }
      expect(folders.length).equal(2);
    });
    it(testName + ' can find folders recursively', async () => {
      const folders = [];
      for await (const file of Utils.getFolders(sourceRoot, true)) {
        folders.push(file);
      }
      expect(folders.length).equal(testFolderCount);
    });
    it(testName + ' Can Handle Missing Folders', async () => {
      const folders = [];
      for await (const file of Utils.getFolders(bogusPath)) {
        folders.push(file);
      }
      expect(folders.length).equal(0);
    });
  });

  describe('readFileLines Test', () => {
    const testFilePathTest = `${sourceRoot}/readFileLinesTest.txt`;
    const testFileLineCount = 25;
    beforeEach(async () => {
      for (let index = 0; index < testFileLineCount; index++) {
        await fs.appendFile(testFilePathTest, `${index}${Constants.EOL}`);
      }
    });
    it('Can read file', async () => {
      const lines = [];
      for await (const file of Utils.readFileLines(testFilePathTest)) {
        lines.push(file);
      }
      expect(lines.length).equal(testFileLineCount);
    });
    it('Can Handle Missing Files', async () => {
      const lines = [];
      for await (const file of Utils.readFileLines(bogusPath)) {
        lines.push(file);
      }
      expect(lines.length).equal(0);
    });
  });

  testName = 'readFile';
  describe(testName + ' Test', () => {
    const testFilePathTest = `${sourceRoot}/readFileLinesTest.txt`;
    const testFileLineCount = 25;
    beforeEach(async () => {
      for (let index = 0; index < testFileLineCount; index++) {
        await fs.appendFile(testFilePathTest, `${index}${Constants.EOL}`);
      }
    });
    it(testName + ' can handle Nulls', async () => {
      const fileLines = await Utils.readFile(null as unknown as string);
      expect(fileLines).to.be.null;
    });
    it(testName + ' can read file', async () => {
      const fileLines = await Utils.readFile(testFilePathTest);
      expect(fileLines).to.be.a('string');
      expect(fileLines!.length).greaterThan(0);
    });
    it(testName + ' can Handle Missing Files', async () => {
      const fileLines = await Utils.readFile(bogusPath);
      expect(fileLines).to.be.null;
    });
  });

  testName = 'pathExists';
  describe(testName + ' Test', () => {
    it(testName + ' can handle null', async () => {
      expect(await Utils.pathExists(null as unknown as string)).to.be.false;
    });
    it(testName + ' can find file', async () => {
      expect(await Utils.pathExists(testFilePath)).to.be.true;
    });
    it(testName + ' can Handle Missing Files', async () => {
      expect(await Utils.pathExists(bogusPath)).false;
    });
  });

  testName = 'isENOENT';
  describe(testName + ' Test', () => {
    it(testName + ' can handle null', async () => {
      try {
        await fs.open(bogusPath, 'r');
        expect.fail('Should not see this.');
      } catch {
        expect(Utils.isENOENT(null)).false;
      }
    });
    it(testName + ' works', async () => {
      try {
        await fs.open(bogusPath, 'r');
        expect.fail('Should not see this.');
      } catch (err) {
        expect(Utils.isENOENT(err)).true;
      }
    });
  });

  testName = 'copyFile';
  describe(testName + ' Test', () => {
    let destination: string = null as unknown as string;
    beforeEach(async () => {
      destination = path.join(destinationRoot, path.basename(testFilePath));
      if (destination && (await Utils.pathExists(destination))) {
        await fs.unlink(destination);
      }
    });
    it(testName + ' can handle null', async () => {
      await Utils.copyFile(null as unknown as string, null as unknown as string);
      const isSuccess = await Utils.pathExists(destination);
      expect(isSuccess).false;
    });
    it(testName + ' can copy file', async () => {
      await Utils.copyFile(testFilePath, destination);
      const isSuccess = await Utils.pathExists(destination);
      expect(isSuccess).true;
    });
    it(testName + ' can handle missing file', async () => {
      await Utils.copyFile(bogusPath, destination);
      const isSuccess = await Utils.pathExists(destination);
      expect(isSuccess).false;
    });
  });

  describe('getPathStat Test', () => {
    it('Can can handle null', async () => {
      expect(await Utils.getPathStat(null as unknown as string)).null;
    });
    it('Can Handle Missing Path', async () => {
      expect(await Utils.getPathStat(bogusPath)).null;
    });
    it('Can Handle Files', async () => {
      const stats = await Utils.getPathStat(testFilePath);
      expect(stats).to.be.an('object');
      expect(stats.isFile()).true;
    });
    it('Can Handle Folders', async () => {
      const stats = await Utils.getPathStat(sourceRoot);
      expect(stats).to.be.an('object');
      expect(stats.isDirectory()).true;
    });
  });

  describe('sortArray Test', () => {
    it('Can handle null', () => {
      const sortedArray = Utils.sortArray(null as unknown as any[]);
      expect(sortedArray).equal(null);
    });
    it('Can Handle Numbers', () => {
      const sortedArray = Utils.sortArray([4, 3, 2, 1, 0]);
      expect(sortedArray.join(',')).equal([0, 1, 2, 3, 4].join(','));
    });
    it('Can Handle Strings', () => {
      const sortedArray = Utils.sortArray(['4', '3', '2', '1', '0']);
      expect(sortedArray.join(',')).equal(['0', '1', '2', '3', '4'].join(','));
    });
    it('Can Handle Empty', () => {
      const sortedArray = Utils.sortArray([]);
      expect(sortedArray.join(',')).equal([].join(','));
    });
  });

  describe('selectXPath Tests', () => {
    const xml = "<root><node index='0'>data0</node><node1 index='0'>data0</node1><node index='1'>data1</node></root>";
    const xpath = '//root/node/text()';
    it('Can handle nulls', () => {
      expect(Utils.selectXPath(null as unknown as string, null as unknown as string[])).to.be.undefined;
      expect(Utils.selectXPath(xml, null as unknown as string[])).to.be.undefined
      expect(Utils.selectXPath(null as unknown as string, [])).to.be.undefined
      expect(Utils.selectXPath(xml, [])).to.be.undefined
      expect(Utils.selectXPath(xml, [xpath])).to.be.instanceOf(Map);
      expect(Utils.selectXPath(xml, [null as unknown as string, xpath])).to.be.instanceOf(Map);
    });
    it('Can find nodes', () => {
      const xpath2 = "//node[@index='1']";
      const results = Utils.selectXPath(xml, [xpath2]);
      expect(results!.size).to.equal(1);
      expect(results!.get(xpath2)!.length).to.equal(1);
      expect(results!.get(xpath2)![0]).to.equal('<node index="1">data1</node>');
    });
    it('Can find node values', () => {
      const results = Utils.selectXPath(xml, [xpath]);
      expect(results!.size).to.equal(1);
      expect(results!.get(xpath)!.length).to.equal(2);
      expect(results!.get(xpath)![0]).to.equal('data0');
      expect(results!.get(xpath)![1]).to.equal('data1');
    });
    it('Can handle missing nodes', () => {
      const xpath2 = "//node[@bogus='1']";
      const results = Utils.selectXPath(xml, [xpath2]);
      expect(results!.size).to.equal(1);
      expect(results!.get(xpath2)).to.be.null;
    });
  });

  testName = 'deleteFile';
  describe(testName + ' Test', () => {
    let testDeleteFilePath: string = null as unknown as string;
    beforeEach(async () => {
      for await (const testFile of Utils.getFiles(sourceRoot)) {
        if (!testDeleteFilePath) {
          testDeleteFilePath = testFile;
        }
      }
    });

    it(testName + ' can handle null', async () => {
      const isSuccess = await Utils.deleteFile(null as unknown as string);
      expect(isSuccess).false;
    });
    it(testName + ' can delete file', async () => {
      const isSuccess = await Utils.deleteFile(testFilePath);
      expect(isSuccess).true;
    });
    it(testName + ' can handle missing file', async () => {
      const isSuccess = await Utils.deleteFile(bogusPath);
      expect(isSuccess).false;
    });
  });

  testName = 'sleep';
  describe(testName + ' Test', () => {
    it(testName + ' can handle null', async () => {
      await Utils.sleep(null as unknown as number | undefined);
      await Utils.sleep(-3000);
    });
    it(testName + ' can sleep', async () => {
      const start = process.hrtime();
      await Utils.sleep(3000);
      const elapsed = process.hrtime(start)[0] * 1000;
      // This test can fail sometimes on some platforms when an exact elapsed time of 3000 is used
      // Its sufficient just to check if a reasonable amount of time has elapsed since sleep was called
      expect(elapsed).to.be.greaterThanOrEqual(1000);
    });
  });

  testName = 'getFieldValues';

  describe('unmaskEmail Tests', () => {
    it('Can handle nulls', () => {
      expect(Utils.unmaskEmail(null as unknown as string)).to.be.undefined;
    });
    it('Can unmaskEmail', () => {
      expect(Utils.unmaskEmail('test.user@aie.army.com.soqldev.invalid')).to.equal('test.user@aie.army.com.soqldev');
    });
    it('Does not change unmasked email', () => {
      expect(Utils.unmaskEmail('test.user@aie.army.com.soqldev')).to.equal('test.user@aie.army.com.soqldev');
    });
  });

  testName = 'writeObjectToXmlFile';
  describe(testName + ' Test', () => {
    const testFilePathTest = `${sourceRoot}/writeObjectToXmlFileTest.txt`;
    beforeEach(async () => {
      await Utils.deleteFile(testFilePathTest);
    });
    it('Can Handle Null', async () => {
      let result = await Utils.writeObjectToXmlFile(null as unknown as string, null, null as unknown as undefined);
      expect(result).to.be.undefined;

      result = await Utils.writeObjectToXmlFile(null as unknown as string, null);
      expect(result).to.be.undefined;

      result = await Utils.writeObjectToXmlFile(null as unknown as string, {});
      expect(result).to.be.undefined;
    });
    it('Can Write File', async () => {
      const result = await Utils.writeObjectToXmlFile(testFilePathTest, testObject);
      expect(result).to.equal(testFilePathTest);
      const exists = await Utils.pathExists(result!);
      expect(exists).to.be.true;
    });
  });

  testName = 'writeObjectToXml';
  describe(testName + ' Test', () => {
    const testFilePathTest = `${sourceRoot}/writeObjectToXmlFileTest.txt`;
    beforeEach(async () => {
      await Utils.deleteFile(testFilePathTest);
    });
    it(testName + ' can Handle Null', async () => {
      expect(Utils.writeObjectToXml(null, null as unknown as undefined)).to.be.undefined;
      expect(Utils.writeObjectToXml(null, Utils.defaultXmlOptions)).to.be.undefined;
    });
    it(testName + '  can Write Xml', async () => {
      const result = Utils.writeObjectToXml(testObject);
      expect(result).to.be.a('string').that.contains('<?xml');
    });
  });

  describe('readObjectFromXmlFile Test', () => {
    const testFilePathTest = `${sourceRoot}/readObjectFromXmlFileTest.txt`;
    beforeEach(async () => {
      await fs.appendFile(
        testFilePathTest,
        `<?xml version='1.0' encoding='UTF-8' standalone='yes'?><root><test>true</test></root>`
      );
    });
    it('Can Handle Null', async () => {
      let result = await Utils.readObjectFromXmlFile(null as unknown as string, null as unknown as undefined);
      expect(result).equal(null);

      result = await Utils.readObjectFromXmlFile(null as unknown as string);
      expect(result).equal(null);
    });
    it('Can Read File', async () => {
      const result = await Utils.readObjectFromXmlFile(testFilePathTest);
      expect(result).to.have.property('root');
      expect(result.root.test[0]).to.equal('true');
    });
  });

  describe('setCwd Test', () => {
    let lkgCwd: string = null as unknown as string;
    before(async () => {
      lkgCwd = process.cwd();
    });
    after(async () => {
      process.chdir(lkgCwd);
    });
    it('Can Handle Null', () => {
      expect(Utils.setCwd(null as unknown as string)).to.be.undefined;
    });
    it('Can Set Absolute Current Working Directory', () => {
      const testCwd = path.resolve(path.dirname(testFilePath));
      const cwd = process.cwd();
      const result = Utils.setCwd(testCwd);
      expect(result).equal(cwd);
      expect(process.cwd()).equal(testCwd);
    });
    it('Can Set Relative Current Working Directory', () => {
      const testCwd = path.dirname(testFilePath);
      const fillTestCwd = path.resolve(testCwd);
      const cwd = process.cwd();
      const result = Utils.setCwd(testCwd);
      expect(result).equal(path.resolve(cwd));
      expect(process.cwd()).equal(fillTestCwd);
    });
    it('Does not change Current Working Directory is same', () => {
      const cwd = process.cwd();
      const result = Utils.setCwd(cwd);
      expect(result).equal(cwd);
    });
  });

  testName = 'deleteDirectory';
  describe(testName + ' Test', () => {
    let testFolderPath: string = null as unknown as string;
    testFilePath = null as unknown as string;
    beforeEach(async () => {
      testFolderPath = null as unknown as string;
      testFilePath = null as unknown as string;
      for await (const testFile of Utils.getFiles(sourceRoot)) {
        if (!testFilePath) {
          testFilePath = testFile;
          testFolderPath = path.dirname(testFile);
        }
      }
    });
    it(testName + ' can Handle Null', async () => {
      expect(await Utils.deleteDirectory(null as unknown as string)).to.be.false;
    });
    it(testName + ' can delete directory', async () => {
      expect(await Utils.pathExists(testFolderPath)).to.be.true;
      expect(await Utils.deleteDirectory(testFolderPath)).to.be.true;
      expect(await Utils.pathExists(testFolderPath)).to.be.false;
    });

    it(testName + ' can handle file', async () => {
      expect(await Utils.pathExists(testFilePath)).to.be.true;
      expect(await Utils.deleteDirectory(testFilePath)).to.be.false;
      expect(await Utils.pathExists(testFilePath)).to.be.true;
    });

    it(testName + ' can handle missing directory', async () => {
      expect(await Utils.pathExists(bogusPath)).to.be.false;
    });
  });

  describe('mkDirPath Test', () => {
    const testDirPath = path.join(utilsTmp, 'testDir1', 'testDir2');
    const testDirFilePath = path.join(`${testDirPath}`, 'testFile.txt');
    afterEach(async () => {
      await Utils.deleteDirectory(testDirPath);
    });
    it('Can Handle Null', async () => {
      expect(await Utils.mkDirPath(null as unknown as string)).to.be.undefined;
      expect(await Utils.mkDirPath(null as unknown as string, null as unknown as boolean | undefined)).to.be.undefined;
      expect(await Utils.mkDirPath(null as unknown as string, true)).to.be.undefined;
    });
    it('Can Make Absolute Directory Path', async () => {
      const fullPath = path.join(process.cwd(), testDirPath);

      let exists = await Utils.pathExists(fullPath);
      expect(exists).to.be.false;

      await Utils.mkDirPath(fullPath);

      exists = await Utils.pathExists(fullPath);
      expect(exists).to.be.true;
    });
    it('Can Make Relative Directory Path', async () => {
      const fullPath = path.join(process.cwd(), testDirPath);

      let exists = await Utils.pathExists(fullPath);
      expect(exists).to.be.false;

      await Utils.mkDirPath(testDirPath);

      exists = await Utils.pathExists(fullPath);
      expect(exists).to.be.true;
    });
    it('Can Handle Paths with File Names', async () => {
      const fullPath = path.join(process.cwd(), testDirFilePath);

      let exists = await Utils.pathExists(fullPath);
      expect(exists).to.be.false;

      await Utils.mkDirPath(fullPath, true);

      // The file does not exist
      exists = await Utils.pathExists(fullPath);
      expect(exists).to.be.false;

      // but the folder does
      exists = await Utils.pathExists(path.dirname(fullPath));
      expect(exists).to.be.true;
    });
  });
  describe('normalizePath Test', () => {
    it('Can handle nulls', () => {
      const filePath: string = null as unknown as string;
      expect(Utils.normalizePath(filePath)).to.equal(filePath);
    });
    it('Can Normalize Paths', () => {
      const unixSep = '/';
      const winSep = '\\';
      const pathParts = ['one', 'two', 'three', 'four', 'five'];
      const isWin = path.sep === '\\';

      const filePath = pathParts.join(isWin ? unixSep : winSep);
      const normFilePath = Utils.normalizePath(filePath);

      expect(normFilePath).to.not.include(isWin ? unixSep : winSep);
    });
  });
  describe('parseDelimitedLine Test', () => {
    it('Can handle nulls', () => {
      expect(Utils.parseDelimitedLine(null as unknown as string)).to.be.undefined;
    });
    it('Can handle empty strings', () => {
      expect(Utils.parseDelimitedLine('')).to.deep.equal([]);
    });
    it('Can handle empty lines', () => {
      expect(Utils.parseDelimitedLine('\r\n')).to.deep.equal([]);
    });
    it('Can pare delimited strings', () => {
      expect(Utils.parseDelimitedLine('one,two,three')).to.deep.equal(['one', 'two', 'three']);
      expect(Utils.parseDelimitedLine(',two,three')).to.deep.equal([null, 'two', 'three']);
      expect(Utils.parseDelimitedLine('one,two,')).to.deep.equal(['one', 'two', null]);
      expect(Utils.parseDelimitedLine('"one,two",three')).to.deep.equal(['one,two', 'three']);
      expect(Utils.parseDelimitedLine('    ,three')).to.deep.equal(['    ', 'three']);
      expect(Utils.parseDelimitedLine('"",two,three1')).to.deep.equal(['', 'two', 'three1']);
      expect(Utils.parseDelimitedLine(`one,"Mike's Command, two",,,three`)).to.deep.equal([
        'one',
        `Mike's Command, two`,
        null,
        null,
        'three',
      ]);
    });
  });
  describe('parseDelimitedLine escaped quotes', () => {
    it('Can handle escaped quotes', () => {
      expect(Utils.parseDelimitedLine('"He said ""hi""",two')).to.deep.equal(['He said "hi"', 'two']);
      expect(Utils.parseDelimitedLine('"""quoted""",x')).to.deep.equal(['"quoted"', 'x']);
      expect(Utils.parseDelimitedLine('"a,""b"",c",d')).to.deep.equal(['a,"b",c', 'd']);
      expect(Utils.parseDelimitedLine('"""",x')).to.deep.equal(['"', 'x']);
    });
    it('Still handles empty quoted fields', () => {
      expect(Utils.parseDelimitedLine('"","",x')).to.deep.equal(['', '', 'x']);
    });
  });
  describe('parseCSVFile Test', () => {
    it('Can handle nulls', async () => {
      for await (const csvObj of Utils.parseCSVFile(null as unknown as string)) {
        expect(csvObj).to.be.undefined;
      }
    });
    it('Can handle empty strings', async () => {
      for await (const csvObj of Utils.parseCSVFile('')) {
        expect(csvObj).to.be.undefined;
      }
    });
    it('Can parse CSV File', async () => {
      let counter = 0;
      const results = [
        {
          first: 'mike',
          middle: null,
          last: 'smith',
          street: '123 Main St.',
          city: ' Sterling',
          state: ' VA',
          zip: ' 20166',
        },
        {
          first: 'matt',
          middle: 'james',
          last: 'perlish',
          street: '321 King, common, way',
          city: 'Doublin',
          state: 'ME',
          zip: ' 55321',
        },
        { first: 'Julie', middle: null, last: 'Smith', street: null, city: null, state: null, zip: null },
      ];
      const csvFilePath = path.resolve(Setup.csvTestFilePath);
      for await (const csvObj of Utils.parseCSVFile(csvFilePath)) {
        expect(csvObj).to.deep.equal(results[counter]);
        counter++;
      }
    });
    it('Can strip a BOM and handle escaped quotes', async () => {
      const csvFilePath = path.join(utilsTmp, 'bom.csv');
      await Utils.mkDirPath(csvFilePath, true);
      await Utils.writeFile(csvFilePath, '\uFEFFname,note\r\n"Smith","He said ""hi"""\r\n');
      try {
        const rows: any[] = [];
        for await (const row of Utils.parseCSVFile(csvFilePath)) {
          rows.push(row);
        }
        expect(rows).to.deep.equal([{ name: 'Smith', note: 'He said "hi"' }]);
      } finally {
        await Utils.deleteFile(csvFilePath);
      }
    });
  });

  describe('getMIMEType Test', () => {
    it('Can handle nulls', () => {
      expect(Utils.getMIMEType(null as unknown as string)).to.be.false;
    });
    it('Can handle empty strings', () => {
      expect(Utils.getMIMEType('')).to.be.false;
    });
    it('Can lookup MIME Types', () => {
      expect(Utils.getMIMEType('mime.json')).to.equal(Constants.MIME_JSON);
    });
  });

  testName = 'getRestResult';
  describe(testName + ' Test', () => {
    it(testName + ' can Handle Null', async () => {
      expect(await Utils.getRestResult(null as unknown as RestAction, null as unknown as string)).to.be.undefined;
      expect(await Utils.getRestResult(RestAction.GET, null as unknown as string)).to.be.undefined;
    });
    it(testName + ' can GET', async () => {
      const stub = sinon.stub(Utils, 'httpTransport').resolves({
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: Buffer.from(JSON.stringify(testObject)),
      });
      try {
        const results = await Utils.getRestResult(RestAction.GET, 'https://example.my.salesforce-sites.com/services/apexrest/report');
        expect(results!.isError).to.be.false;
        expect(results!.body).to.deep.equal(testObject);
        expect(stub.firstCall.args[1]).to.equal('https://example.my.salesforce-sites.com/services/apexrest/report');
      } finally {
        stub.restore();
      }
    });
    it(testName + ' can handle bad URL', async () => {
      const stub = sinon.stub(Utils, 'httpTransport').resolves({
        statusCode: 404,
        headers: {},
        errorMessage: 'Not Found',
      });
      try {
        const results = await Utils.getRestResult(RestAction.GET, bogusPath);
        expect(results!.isError).to.be.true;
      } finally {
        stub.restore();
      }
    });
  });
});

describe('writeCSVFile Tests', () => {
  const data = [
    ['header1', 'header2'],
    ['value1', 'value2'],
    ['value3', 'value4'],
  ];

  const csvFilePath = `${sourceRoot}/writeCSVFile.csv`;

  before(async () => {
    // so this describe also passes when run alone (--grep)
    await Utils.mkDirPath(sourceRoot);
  });

  after(async () => {
    await Setup.removeSuiteTmp('utils');
  });

  beforeEach(async () => {
    await Utils.deleteFile(csvFilePath);
  });

  it('Can Handle Nulls', async () => {
    const result = await Utils.writeCSVFile(null as unknown as string,null as unknown as any[][]);
    expect(result).is.undefined;
  });
  
  it('Can Handle Null File Path', async () => {
    const result = await Utils.writeCSVFile(null as unknown as string, data);
    expect(result).is.undefined;
  });

  it('Can Handle Null Data', async () => {
    const result = await Utils.writeCSVFile(csvFilePath, null as unknown as any[][]);
    expect(result).is.undefined;
  });

  it('Can Write CSV File', async () => {
    const result = await Utils.writeCSVFile(csvFilePath, data);
    expect(result).to.be.undefined;

    const exists = await Utils.pathExists(csvFilePath);
    expect(exists).to.be.true;
    // The file is fully written by the time the promise resolves
    expect(await Utils.readFile(csvFilePath)).to.equal('"header1","header2"\r\n"value1","value2"\r\n"value3","value4"\r\n');
  });

  it('Rejects when the file cannot be written', async () => {
    let error: Error | undefined;
    try {
      await Utils.writeCSVFile(`${sourceRoot}/no-such-dir/x/writeCSVFile.csv`, data);
    } catch (err) {
      error = err as Error;
    }
    expect(error).to.be.instanceOf(Error);
  });
});

describe('Utils.toRestResult Tests', () => {
  const json = { 'content-type': 'application/json; charset=UTF-8' };

  it('Can parse json', () => {
    const result = Utils.toRestResult({
      statusCode: 200,
      headers: json,
      body: Buffer.from(JSON.stringify({ a: 1 })),
    });
    expect(result.isError).to.be.false;
    expect(result.isBinary).to.be.false;
    expect(result.code).to.equal(200);
    expect(result.body).to.deep.equal({ a: 1 });
    expect(result.headers).to.deep.equal(json);
  });

  it('Can parse text', () => {
    const result = Utils.toRestResult({
      statusCode: 200,
      headers: { 'content-type': 'text/plain' },
      body: Buffer.from('hello'),
    });
    expect(result.body).to.equal('hello');
    expect(result.isBinary).to.be.false;
  });

  it('Can parse binary', () => {
    const body = Buffer.from([1, 2, 3]);
    for (const type of ['application/octet-stream', 'image/png', 'audio/mpeg', 'video/mp4']) {
      const result = Utils.toRestResult({ statusCode: 200, headers: { 'content-type': type }, body });
      expect(result.isBinary, type).to.be.true;
      expect(Buffer.isBuffer(result.body), type).to.be.true;
      expect(result.body.equals(body), type).to.be.true;
    }
  });

  it('Can default to json for other content types', () => {
    const result = Utils.toRestResult({
      statusCode: 200,
      headers: { 'content-type': 'unknown/thing' },
      body: Buffer.from('{"b":2}'),
    });
    expect(result.body).to.deep.equal({ b: 2 });
  });

  it('Can handle no content', () => {
    const result = Utils.toRestResult({ statusCode: 204, headers: {} });
    expect(result.code).to.equal(204);
    expect(result.body).to.be.undefined;
    expect(result.isError).to.be.false;
  });

  it('Can handle errors', () => {
    const result = Utils.toRestResult({ statusCode: 404, headers: json, errorMessage: 'Not Found' });
    expect(result.isError).to.be.true;
    expect(result.code).to.equal(404);
    expect(result.body).to.equal('Not Found');
    expect(result.headers).to.deep.equal(json);
  });

  it('Keeps the JSON error body', () => {
    const payload = [{ errorCode: 'INVALID_FIELD', message: 'No such column' }];
    const result = Utils.toRestResult({
      statusCode: 400,
      headers: json,
      errorMessage: 'Bad Request',
      body: Buffer.from(JSON.stringify(payload)),
    });
    expect(result.isError).to.be.true;
    expect(result.body).to.deep.equal(payload);
    expect(result.statusMessage).to.equal('Bad Request');
    expect(result.throw.bind(result)).to.throw(/\(400\) Bad Request:.*INVALID_FIELD.*No such column/);
  });

  it('Keeps a non-JSON error body as text', () => {
    const result = Utils.toRestResult({
      statusCode: 500,
      headers: json,
      errorMessage: 'Internal Server Error',
      body: Buffer.from('<html>oops'),
    });
    expect(result.body).to.equal('<html>oops');
    expect(result.throw.bind(result)).to.throw(/\(500\) Internal Server Error:.*oops/);
  });

  it('Keeps the status text when there is no error body', () => {
    const result = Utils.toRestResult({ statusCode: 404, headers: {}, errorMessage: 'Not Found' });
    expect(result.throw.bind(result)).to.throw('(404) "Not Found"');
  });

  it('Can handle redirects', () => {
    const result = Utils.toRestResult({
      statusCode: 301,
      headers: { location: 'http://redirect' },
      errorMessage: 'Found',
    });
    expect(result.isRedirect).to.be.true;
    expect(result.redirectUrl).to.equal('http://redirect');
  });

  it('Can handle unparsable bodies', () => {
    const result = Utils.toRestResult({ statusCode: 200, headers: json, body: Buffer.from('not json') });
    expect(result.isError).to.be.true;
  });
});

describe('Utils.getRestResult Tests', () => {
  const originalTransport = Utils.httpTransport;
  let urls: string[];

  beforeEach(() => {
    urls = [];
  });

  afterEach(() => {
    Utils.httpTransport = originalTransport;
  });

  it('Can handle nulls', async () => {
    Utils.httpTransport = () => {
      throw new Error('transport should not be called');
    };
    expect(await Utils.getRestResult(null as unknown as RestAction, 'url')).to.be.undefined;
    expect(await Utils.getRestResult(RestAction.GET, null as unknown as string)).to.be.undefined;
  });

  it('Can follow redirects', async () => {
    Utils.httpTransport = (action, url) => {
      urls.push(url);
      return Promise.resolve<HttpResponse>(
        url === 'http://first'
          ? { statusCode: 301, headers: { location: 'http://second' }, errorMessage: 'Found' }
          : { statusCode: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from('{"done":true}') }
      );
    };
    const result = await Utils.getRestResult(RestAction.GET, 'http://first');
    expect(urls).to.deep.equal(['http://first', 'http://second']);
    expect(result!.isError).to.be.false;
    expect(result!.body).to.deep.equal({ done: true });
  });

  it('Can skip following redirects', async () => {
    Utils.httpTransport = (action, url) => {
      urls.push(url);
      return Promise.resolve({ statusCode: 301, headers: { location: 'http://second' }, errorMessage: 'Found' });
    };
    const result = await Utils.getRestResult(RestAction.GET, 'http://first', null, null, null as unknown as number[] | undefined, false);
    expect(urls).to.deep.equal(['http://first']);
    expect(result!.isRedirect).to.be.true;
    expect(result!.redirectUrl).to.equal('http://second');
  });

  it('Does not send a body with GET', async () => {
    let sent: any = 'unset';
    Utils.httpTransport = (action, url, data) => {
      sent = data;
      return Promise.resolve({ statusCode: 204, headers: {} });
    };
    await Utils.getRestResult(RestAction.GET, 'http://first', { d: 1 });
    expect(sent).to.be.undefined;
  });

  describe('redirect handling', () => {
    const redirectTo = (location: string): HttpResponse => ({
      statusCode: 301,
      headers: { location },
      errorMessage: 'Moved',
    });
    const ok: HttpResponse = { statusCode: 200, headers: { 'content-type': 'application/json' }, body: Buffer.from('{}') };
    const auth = { Authorization: 'Bearer abc', Host: 'first.example', 'X-Other': '1' };
    let sentHeaders: any[];

    beforeEach(() => {
      sentHeaders = [];
    });

    it('Keeps the headers on a same origin redirect', async () => {
      Utils.httpTransport = (action, url, data, headers) => {
        urls.push(url);
        sentHeaders.push(headers);
        return Promise.resolve(url.endsWith('/a') ? redirectTo('/b') : ok);
      };
      await Utils.getRestResult(RestAction.GET, 'https://first.example/a', null, auth);
      expect(urls).to.deep.equal(['https://first.example/a', 'https://first.example/b']);
      expect(sentHeaders[1]).to.deep.equal(auth);
    });

    it('Drops Authorization and Host on a cross origin redirect', async () => {
      Utils.httpTransport = (action, url, data, headers) => {
        urls.push(url);
        sentHeaders.push(headers);
        return Promise.resolve(url.startsWith('https://first.example') ? redirectTo('https://evil.example/x') : ok);
      };
      await Utils.getRestResult(RestAction.GET, 'https://first.example/a', null, auth);
      expect(urls).to.deep.equal(['https://first.example/a', 'https://evil.example/x']);
      expect(sentHeaders[0]).to.deep.equal(auth);
      expect(sentHeaders[1]).to.deep.equal({ 'X-Other': '1' });
      // the caller's headers are untouched
      expect(auth.Authorization).to.equal('Bearer abc');
    });

    it('Drops the headers case insensitively', async () => {
      Utils.httpTransport = (action, url, data, headers) => {
        sentHeaders.push(headers);
        return Promise.resolve(url.startsWith('https://first.example') ? redirectTo('http://first.example/x') : ok);
      };
      await Utils.getRestResult(RestAction.GET, 'https://first.example/a', null, { authorization: 'x', HOST: 'y', a: 'b' });
      expect(sentHeaders[1]).to.deep.equal({ a: 'b' });
    });

    it('Stops after 5 redirects', async () => {
      Utils.httpTransport = (action, url) => {
        urls.push(url);
        return Promise.resolve(redirectTo(`${url}x`));
      };
      let error: Error | undefined;
      try {
        await Utils.getRestResult(RestAction.GET, 'https://first.example/');
      } catch (err) {
        error = err as Error;
      }
      expect(error?.message).to.match(/Too many redirects/);
      // the original request plus 5 redirects
      expect(urls).to.have.length(6);
    });

    it('Follows exactly 5 redirects', async () => {
      Utils.httpTransport = (action, url) => {
        urls.push(url);
        return Promise.resolve(urls.length <= 5 ? redirectTo(`${url}x`) : ok);
      };
      const result = await Utils.getRestResult(RestAction.GET, 'https://first.example/');
      expect(result!.isError).to.be.false;
      expect(urls).to.have.length(6);
    });

    it('Returns the redirect when there is no location', async () => {
      Utils.httpTransport = (action, url) => {
        urls.push(url);
        return Promise.resolve<HttpResponse>({ statusCode: 301, headers: {}, errorMessage: 'Moved' });
      };
      const result = await Utils.getRestResult(RestAction.GET, 'https://first.example/');
      expect(urls).to.have.length(1);
      expect(result!.isRedirect).to.be.true;
    });
  });

  it('Can pass arguments to the transport', async () => {
    let args: any[] | undefined;
    Utils.httpTransport = (...a) => {
      args = a;
      return Promise.resolve({ statusCode: 204, headers: {} });
    };
    const result = await Utils.getRestResult(RestAction.PATCH, 'url', { d: 1 }, { h: 1 }, [204]);
    expect(args).to.deep.equal([RestAction.PATCH, 'url', { d: 1 }, { h: 1 }, [204]]);
    expect(result!.code).to.equal(204);
  });
});

describe('Utils.isUnder Tests', () => {
  const source = path.join('proj', 'force-app');
  it('is true for a file inside the source', () => {
    expect(Utils.isUnder(path.join(source, 'main', 'Foo.cls'), source)).to.be.true;
  });
  it('is true for the source itself', () => {
    expect(Utils.isUnder(source, source)).to.be.true;
  });
  it('is false for a look-alike prefix folder', () => {
    expect(Utils.isUnder(path.join('proj', 'force-app2', 'x'), source)).to.be.false;
    expect(Utils.isUnder('force-app2/x', 'force-app')).to.be.false;
  });
  it('handles mixed separators', () => {
    expect(Utils.isUnder('proj\\force-app/main\\Foo.cls', 'proj/force-app')).to.equal(path.sep === '\\');
    expect(Utils.isUnder('proj/force-app/main/Foo.cls', source)).to.be.true;
  });
  it('is false for a path outside the source', () => {
    expect(Utils.isUnder(path.join('proj', 'other', 'Foo.cls'), source)).to.be.false;
    expect(Utils.isUnder(path.join('proj'), source)).to.be.false;
  });
  it('is false for empty values', () => {
    expect(Utils.isUnder('', source)).to.be.false;
    expect(Utils.isUnder(path.join(source, 'x'), '')).to.be.false;
  });
});
