const vscode = require("vscode");
const WORDS = "abs floor ceil average clamp capitalize repeat_text lines count index_of first last insert flatten chunk zip count_if reduce any all values entries merge delete_key copy days_between weekday args markdown respond unless loop show ask open wait serve page static import as write return break continue repeat while for each in if else try catch func class extends new switch case default const throw every command start_bot secure_password sort_by group_by validate save_upload socket autorole len upper lower split join round sqrt min max push keys read fetch escape replace contains trim sort reverse remove number type now between range slice super finally format_date await_all sum unique find shuffle pick pad starts_with ends_with add_days env write_csv daily welcome admin_command csrf_field csrf_check enum matches find_all parse_csv seed clock to_json from_json save load get assert map filter secret discord hash_password check_password session_create session_user session_end".split(" ");
const { parse, format } = require("./lang");
const DOCS = {
  len: "len(x)", split: "split(text, separator)", join: "join(list, separator)", push: "push(list, value)", round: "round(n, decimals = 0)",
  sum: "sum(list)", map: "map(list, x => x * 2)", filter: "filter(list, x => x > 2)", find: "find(list, x => x > 2)", range: "range(1, 10)",
  save: "save(key, value)", load: "load(key, default)", fetch: "fetch(\"https://...\")", escape: "escape(text)",
  average: "average(list)", clamp: "clamp(n, low, high)", count: "count(textOrList, part)", index_of: "index_of(textOrList, value)",
  insert: "insert(list, index, value)", chunk: "chunk(list, size)", zip: "zip(a, b)", reduce: "reduce(list, func(total, x) { return total + x }, 0)",
  merge: "merge(a, b)", copy: "copy(value)", days_between: "days_between(from, to)", markdown: "markdown(text)",
  respond: "respond(body, status = 200, headers = {})", args: "args()",
};
exports.activate = (context) => {
  context.subscriptions.push(
    vscode.languages.registerHoverProvider("eot", {
      provideHover(doc, position) {
        const range = doc.getWordRangeAtPosition(position);
        const word = range && doc.getText(range);
        return word && Object.hasOwn(DOCS, word) ? new vscode.Hover(new vscode.MarkdownString().appendCodeblock(DOCS[word], "eot"), range) : null;
      },
    }),
    vscode.languages.registerDocumentFormattingEditProvider("eot", {
      provideDocumentFormattingEdits(doc) {
        try {
          const all = new vscode.Range(0, 0, doc.lineCount, 0);
          const out = format(doc.getText());
          return out === doc.getText().replace(/\r/g, "") ? [] : [vscode.TextEdit.replace(all, out)];
        } catch { return []; }
      },
    }),
    vscode.languages.registerDocumentSymbolProvider("eot", {
      provideDocumentSymbols(doc) {
        const found = [];
        for (let i = 0; i < doc.lineCount; i++) {
          const line = doc.lineAt(i);
          const m = line.text.match(/^\s*(func|class)\s+(\w+)/);
          if (m) found.push(new vscode.DocumentSymbol(m[2], "", m[1] === "class" ? vscode.SymbolKind.Class : vscode.SymbolKind.Function, line.range, line.range));
        }
        return found;
      },
    }),
  );
  context.subscriptions.push(vscode.commands.registerCommand("eot.run", async () => {
    const doc = vscode.window.activeTextEditor?.document;
    if (!doc || doc.languageId !== "eot" || doc.isUntitled || !vscode.workspace.isTrusted) return;
    await doc.save();
    // On Windows the g55eot command goes through cmd.exe, so refuse names it would interpret
    if (/[&|<>^%!"]/.test(doc.fileName)) return vscode.window.showErrorMessage("Rename the file or folder: it has a special character");
    const task = new vscode.Task({ type: "process" }, vscode.TaskScope.Workspace, "Run " + doc.fileName.split(/[\\/]/).pop(), "EOT",
      new vscode.ProcessExecution(process.platform === "win32" ? "g55eot.cmd" : "g55eot", [doc.fileName], { cwd: require("path").dirname(doc.fileName) }));
    await vscode.tasks.executeTask(task);
  }));
  // Underline syntax errors (the code is only read, never run)
  const problems = vscode.languages.createDiagnosticCollection("eot");
  const check = (doc) => {
    if (doc.languageId !== "eot") return;
    let list = [];
    try { parse(doc.getText()); }
    catch (err) {
      list = err.message.split("\n").map((m) => {
        const at = m.match(/^Line (\d+), column (\d+)/);
        const line = at ? Math.min(at[1] - 1, doc.lineCount - 1) : 0;
        return new vscode.Diagnostic(new vscode.Range(line, at ? at[2] - 1 : 0, line, 1000), m);
      });
    }
    problems.set(doc.uri, list);
  };
  context.subscriptions.push(problems, vscode.workspace.onDidOpenTextDocument(check), vscode.workspace.onDidChangeTextDocument((e) => check(e.document)));
  vscode.workspace.textDocuments.forEach(check);
  context.subscriptions.push(vscode.languages.registerDefinitionProvider("eot", {
    provideDefinition(doc, position) {
      const word = doc.getText(doc.getWordRangeAtPosition(position));
      if (!/^\w+$/.test(word)) return null;
      const found = new RegExp(`^[ \\t]*(?:(?:func|class|const|enum)\\s+${word}\\b|${word}\\s*=[^=])`, "m").exec(doc.getText());
      return found && new vscode.Location(doc.uri, doc.positionAt(found.index));
    },
  }));
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider("eot", {
    provideCompletionItems(document) {
      const names = document.getText().match(/[A-Za-z_]\w*/g) || [];
      return [...new Set([...WORDS, ...names])].map((w) => new vscode.CompletionItem(w, WORDS.includes(w) ? vscode.CompletionItemKind.Keyword : vscode.CompletionItemKind.Variable));
    },
  }));
};
