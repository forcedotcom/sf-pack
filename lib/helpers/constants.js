import os from 'node:os';
export default class Constants {
    static DEFAULT_XML_NAMESPACE = 'http://soap.sforce.com/2006/04/metadata';
    static SF_PERMISSION_APEX_CLASS = 'ApexClass';
    static SF_PERMISSION_APEX_PAGE = 'PageAccesses';
    static SF_PERMISSION_CUSTOM_APP = 'CustomApplication';
    static SF_PERMISSION_CUSTOM_OBJ = 'CustomObject';
    static SF_PERMISSION_CUSTOM_FIELD = 'CustomField';
    static SF_PERMISSION_CUSTOM_TAB = 'CustomTab';
    static SF_PERMISSION_SET = 'PermissionSet';
    static SF_PERMISSION_PROFILE = 'Profile';
    static SF_PERMISSION_RECORD_TYPE = 'RecordType';
    static SF_PERMISSION_LAYOUT = 'Layout';
    static DEFAULT_SFDC_LOGIN_URL = 'https://login.salesforce.com';
    static DEFAULT_PACKAGE_VERSION = '49.0';
    static ENOENT = 'ENOENT';
    static HEADERS_CONTENT_TYPE = 'content-type';
    static METADATA_FILE_SUFFIX = '-meta.xml';
    static HTTP_STATUS_REDIRECT = [301];
    static EOL = os.EOL;
    static CR = '\r';
    static LF = '\n';
    static CONTENT_VERSION_MAX_SIZE = 37_000_000;
    static MIME_JSON = 'application/json';
    static DEFAULT_CSV_TEXT_WRAPPERS = ['"'];
    static MAX_EXCEL_LENGTH = 32_767;
    static CUSTOM_SUFFIX = '__c';
    static DEFAULT_XML_EOF = '\n';
    static DEFAULT_XML_ENCODING = 'utf-8';
    static DEFAULT_COPY_DIR_LIST = [
        'aura', 'lwc', 'experiences', 'staticresources', 'territory2Models', 'waveTemplates', 'aiAgentDefinitionVersions', 'genAiFunctions'
    ];
}
//# sourceMappingURL=constants.js.map