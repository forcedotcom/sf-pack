import salesforceTypescript from 'eslint-config-salesforce-typescript';
import sfPlugin from 'eslint-plugin-sf-plugin';
import globals from 'globals';

export default [
  ...salesforceTypescript,
  ...sfPlugin.configs.recommended,
  {
    rules: {
      'header/header': 'off',

      // Lots of 'any' in the code
      '@typescript-eslint/no-unsafe-return': 0,
      '@typescript-eslint/no-unsafe-assignment': 0,
      '@typescript-eslint/no-unsafe-member-access': 0,
      '@typescript-eslint/no-unsafe-call': 0,
      '@typescript-eslint/no-explicit-any': 0,
      '@typescript-eslint/prefer-nullish-coalescing': 0,
      'sf-plugin/only-extend-SfCommand': 0,
      'no-param-reassign': 0,
      'class-methods-use-this': 0,
      'arrow-body-style': 0,
      'no-await-in-loop': 0,

      // would need a bunch of refactoring
      complexity: 0,
    },
  },
  {
    files: ['test/**/*.ts'],
    languageOptions: {
      // Allow describe and it
      globals: { ...globals.mocha },
    },
    rules: {
      // MJM mocha uses function () notation
      'prefer-arrow-callback': 'off',
    },
  },
];
