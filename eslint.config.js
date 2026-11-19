import security from 'eslint-plugin-security';
// Static security checks for the server code. Run: npm run lint
export default [
  security.configs.recommended,
  { files: ['src/**/*.js', 'scripts/**/*.js'], languageOptions: { ecmaVersion: 2023, sourceType: 'module', globals: { process: 'readonly', Buffer: 'readonly', console: 'readonly', fetch: 'readonly', AbortSignal: 'readonly', URL: 'readonly', setTimeout: 'readonly', clearTimeout: 'readonly' } } },
];
