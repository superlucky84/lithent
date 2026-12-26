import ts from 'typescript';
import { join } from 'node:path';
import { format } from 'prettier';

// Use the same inference as the editor's "Infer parameter types from usage".
// Only edit the candidate route in memory. Other errors must still fail strict tsc.
export async function checkRoute(root, path, source) {
  const config = ts.readConfigFile(
    join(root, 'tsconfig.json'),
    ts.sys.readFile
  );
  if (config.error)
    throw new Error(
      ts.flattenDiagnosticMessageText(config.error.messageText, '\n')
    );
  const { fileNames, options, errors } = ts.parseJsonConfigFileContent(
    config.config,
    ts.sys,
    root
  );
  if (!fileNames.includes(path))
    throw new Error('Route excluded from tsconfig');
  let version = 0;
  const service = ts.createLanguageService({
    ...ts.sys,
    useCaseSensitiveFileNames: () => ts.sys.useCaseSensitiveFileNames,
    getCurrentDirectory: () => root,
    getScriptFileNames: () => fileNames,
    getScriptVersion: file => (file === path ? String(version) : '0'),
    getScriptSnapshot(file) {
      const value = file === path ? source : ts.sys.readFile(file);
      if (value !== undefined) return ts.ScriptSnapshot.fromString(value);
    },
    getCompilationSettings: () => options,
    getDefaultLibFileName: ts.getDefaultLibFilePath,
  });
  try {
    if (service.getSemanticDiagnostics(path).some(d => d.code === 7006)) {
      const { changes } = service.getCombinedCodeFix(
        { type: 'file', fileName: path },
        'inferFromUsage',
        {},
        {}
      );
      const edits = changes.find(c => c.fileName === path)?.textChanges ?? [];
      for (const { span, newText } of [...edits].reverse()) {
        source =
          source.slice(0, span.start) +
          newText +
          source.slice(span.start + span.length);
      }
      source = await format(source, {
        parser: 'typescript',
        singleQuote: true,
        trailingComma: 'es5',
      });
      version++;
    }
    const diagnostics = [
      ...errors,
      ...ts.getPreEmitDiagnostics(service.getProgram()),
    ];
    if (diagnostics.length)
      throw new Error(
        ts.formatDiagnostics(diagnostics, {
          getCurrentDirectory: () => root,
          getCanonicalFileName: f => f,
          getNewLine: () => '\n',
        })
      );
    return source;
  } finally {
    service.dispose();
  }
}
