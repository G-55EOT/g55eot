const vscode = require("vscode");
const WORDS = "show ask open wait serve page static import as write return break continue repeat while for each in if else try catch func class extends new switch case default const throw every command start_bot len upper lower split join round sqrt min max push keys read fetch escape replace contains trim sort reverse remove number type now between range slice super finally format_date await_all sum unique find shuffle pick pad starts_with ends_with add_days env write_csv daily welcome admin_command csrf_field csrf_check enum matches find_all parse_csv seed clock to_json from_json save load get assert map filter secret discord hash_password check_password session_create session_user session_end".split(" ");
const { parse } = require("./lang");
exports.activate = (context) => {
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
