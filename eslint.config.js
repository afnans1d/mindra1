import esbuild from 'esbuild';
import * as espree from 'espree';
import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

const tsEsbuildParser = {
  meta: {
    name: 'mindra-esbuild-ts-parser',
    version: '1.0.0',
  },
  parseForESLint(code, options = {}) {
    const filePath = typeof options.filePath === 'string' ? options.filePath : 'file.ts';
    const isTsx = filePath.endsWith('.tsx') || filePath.endsWith('.jsx');
    const transformed = esbuild.transformSync(code, {
      loader: isTsx ? 'tsx' : 'ts',
      jsx: 'automatic',
      format: 'esm',
      target: 'esnext',
    });

    const ast = espree.parse(transformed.code, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      range: true,
      loc: true,
      comment: true,
      tokens: true,
    });

    return {
      ast,
      visitorKeys: espree.VisitorKeys,
    };
  },
};

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.ts'],
    languageOptions: {
      parser: tsEsbuildParser,
      ecmaVersion: 'latest',
      sourceType: 'module',
    },
    rules: {
      'no-cond-assign': 'error',
      'no-constant-condition': ['error', { checkLoops: false }],
      'no-debugger': 'error',
      'no-dupe-keys': 'error',
      'no-duplicate-case': 'error',
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-extra-boolean-cast': 'error',
      'no-loss-of-precision': 'error',
      'no-self-assign': 'error',
      'no-self-compare': 'error',
      'no-unreachable': 'error',
      'no-unsafe-finally': 'error',
      'no-unused-labels': 'error',
      'no-unused-vars': [
        'error',
        {
          args: 'after-used',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-useless-catch': 'error',
      'prefer-const': 'error',
      eqeqeq: ['error', 'always'],
      'use-isnan': 'error',
      'valid-typeof': 'error',
    },
  },
];
