import { registerHooks } from 'node:module';
// Lets Node run the TypeScript sources' extensionless imports, so tests need no extra packages.
registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.')) return next(`${specifier}.ts`, context); throw error; }
} });
