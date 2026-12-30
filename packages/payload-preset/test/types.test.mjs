import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

import ts from 'typescript';

const root = fileURLToPath(new URL('../', import.meta.url));

/** The errors of a strict NodeNext consumer, as `line: TScode`. The file lives in memory, inside the package. */
function check(source) {
  const file = path.join(root, 'test/consumer.mts');
  const options = {
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    noEmit: true,
    // The usual setting of an application. With it, a type that does not resolve becomes `any` without an error.
    skipLibCheck: true,
    strict: true,
    target: ts.ScriptTarget.ES2022,
    typeRoots: [path.join(root, 'node_modules/@types')],
    types: ['node'],
  };
  const host = ts.createCompilerHost(options);
  const { fileExists, readFile } = host;
  host.fileExists = (name) => name === file || fileExists(name);
  host.readFile = (name) => (name === file ? source : readFile(name));
  const program = ts.createProgram([file], options, host);

  assert.deepEqual(program.getOptionsDiagnostics(), []);

  return ts.getPreEmitDiagnostics(program, program.getSourceFile(file)).map(({ code, start }) =>
    `${source.slice(0, start).split('\n').length}: TS${code}`,
  );
}

test('the types resolve under NodeNext', { timeout: 120_000 }, () => {
  assert.deepEqual(
    check(`import type { Plugin } from "payload";
import logger from "@nexload-sdk/logger";
import { nexloadPreset, payloadLoggerPlugin, persianPlugin } from "@nexload-sdk/payload-preset";
import type { AfterCommitPluginOptions, AuditPluginOptions } from "@nexload-sdk/payload-preset";

const afterCommit: AfterCommitPluginOptions = { logger };
const audit: AuditPluginOptions = { globals: false, skipDrafts: true };
export const plugins: Plugin[] = [
  ...nexloadPreset({ afterCommit, audit, fields: { generateSlugAccess: () => true } }),
  ...nexloadPreset({ afterCommit: true }),
  ...nexloadPreset({ afterCommit: false }),
  persianPlugin(),
  payloadLoggerPlugin(),
];
`),
    [],
  );

  assert.deepEqual(
    check(`import { nexloadPreset, payloadLoggerPlugin, persianPlugin } from "@nexload-sdk/payload-preset";
persianPlugin().notAThing;
payloadLoggerPlugin().notAThing;
nexloadPreset({ afterCommit: { logger: 1 } });
nexloadPreset({ afterCommit: "yes" });
nexloadPreset({ audit: { notAnOption: 1 } });
nexloadPreset({ fields: { notAnOption: 1 } });
`),
    ['2: TS2339', '3: TS2339', '4: TS2322', '5: TS2322', '6: TS2353', '7: TS2353'],
  );
});
