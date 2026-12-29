/**
 * @jest-environment node
 *
 * Whether everything on the screen can be said in Indonesian. It reads the source, so that
 * a new text is missed here and not by whoever sees it in the wrong language.
 */
import { readdirSync, readFileSync } from "fs"
import { join } from "path"
import ts from "typescript"
import { INDONESIAN } from "@/lib/i18n/indonesian"

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return entry.name === "__tests__" || entry.name === "i18n" ? [] : files(path)
    return /\.tsx?$/.test(path) ? [path] : []
  })

/** Said the same in both. */
const SAME = new Set(["FocusFlow", "English", "Bahasa Indonesia", "GROQ_API_KEY", "Ctrl K"])
const ATTRIBUTES = new Set(["aria-label", "placeholder", "title", "alt", "label", "unit"])
const hasWords = (text: string) => /\p{L}{2,}/u.test(text) && !SAME.has(text.trim())

/** What is given to `t()` and `t.count()`, and what is on the screen without either. */
const said = new Map<string, string>()
const bare: string[] = []
/** What a server action or a service answers when it could not do it. */
const errors = new Map<string, string>()

for (const path of files("src")) {
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const at = (node: ts.Node) => `${path}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const visit = (node: ts.Node) => {
    if (ts.isCallExpression(node)) {
      const by = node.expression.getText()
      const texts = by === "t" || by === "clientT()" || by === "titled" ? node.arguments.slice(0, 1) : by === "t.count" || by === "clientT().count" ? node.arguments.slice(1, 3) : []
      // Both sides of `t(open ? "Hide" : "Show")`.
      const literals = (arg: ts.Node): string[] =>
        ts.isStringLiteralLike(arg)
          ? [arg.text]
          : ts.isConditionalExpression(arg)
            ? [...literals(arg.whenTrue), ...literals(arg.whenFalse)]
            : ts.isParenthesizedExpression(arg)
              ? literals(arg.expression)
              : []
      texts.forEach((arg, i) =>
        literals(arg).forEach((text) => {
          // The first of the two of `t.count` is only for English.
          if (!(by.endsWith("count") && i === 0)) said.set(text, at(node))
        }),
      )
    }
    // What goes wrong is said by the server, in English, and translated where it is shown.
    const isError =
      (ts.isPropertyAssignment(node) && node.name.getText() === "error" && node.initializer) ||
      (ts.isCallExpression(node) && /^(notFound|badRequest|unauthorized|tooManyRequests)$/.test(node.expression.getText()) && node.arguments[0]) ||
      (ts.isNewExpression(node) && node.expression.getText() === "ApiError" && node.arguments?.[1])
    // Or by a name, for several places: `export const TOO_LARGE = "The file is larger than 20 MB."`
    if (ts.isVariableDeclaration(node) && node.initializer && ts.isStringLiteralLike(node.initializer)) {
      const { text } = node.initializer
      if (/^[A-Z_]+$/.test(node.name.getText()) && /^[A-Z].* .*\.$/.test(text)) errors.set(text, at(node))
    }
    if (isError && /src\/(app\/actions|lib)\//.test(path)) {
      const look = (n: ts.Node): void => {
        if (ts.isStringLiteralLike(n) && hasWords(n.text)) errors.set(n.text, at(n))
        else if (ts.isConditionalExpression(n)) [n.whenTrue, n.whenFalse].forEach(look)
      }
      look(isError)
    }
    if (ts.isJsxText(node) && hasWords(node.text)) bare.push(`${at(node)}  ${node.text.trim().slice(0, 60)}`)
    if (ts.isJsxAttribute(node) && ATTRIBUTES.has(node.name.getText()) && node.initializer) {
      if (ts.isStringLiteral(node.initializer) && hasWords(node.initializer.text)) {
        bare.push(`${at(node)}  ${node.name.getText()}="${node.initializer.text}"`)
      }
      if (ts.isJsxExpression(node.initializer) && node.initializer.expression && ts.isTemplateExpression(node.initializer.expression)) {
        bare.push(`${at(node)}  ${node.name.getText()}={${node.initializer.expression.getText().slice(0, 60)}}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
}

const names = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()

it("has everything on the screen go through t()", () => expect(bare).toEqual([]))

it("can say all of it in Indonesian", () => {
  expect([...said].filter(([text]) => !(text in INDONESIAN) && !SAME.has(text)).map(([text, where]) => `${where}  ${text}`)).toEqual([])
})

it("can say in Indonesian what went wrong", () => {
  expect([...errors].filter(([text]) => !(text in INDONESIAN)).map(([text, where]) => `${where}  ${text}`)).toEqual([])
})

it("puts the same things into both", () => {
  const wrong = Object.entries(INDONESIAN).filter(([english, indonesian]) => {
    const own = names(english)
    return names(indonesian).some((name) => !own.includes(name)) || own.some((name) => !names(indonesian).includes(name))
  })
  expect(wrong).toEqual([])
})
