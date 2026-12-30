/* eslint-disable turbo/no-undeclared-env-vars -- Read at runtime, after the package build. */

/**
 * The only place that reads `NODE_ENV`. The expression must stay literal in the browser build, because the bundler of
 * the application replaces it. Without a bundler there can be no `process`, and a `typeof` guard does not help: the
 * browser build replaces `process` there.
 */
export function isProduction(): boolean {
  try {
    return process.env.NODE_ENV === "production";
  } catch {
    return false;
  }
}
