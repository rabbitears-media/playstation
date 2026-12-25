// @vitest-environment node
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: new URL("..", import.meta.url).pathname });

// The no-restricted-syntax findings for code at path, which need not exist.
const findings = async (code: string, path = "src/ui/plant.tsx") =>
  (await eslint.lintText(code, { filePath: path }))[0].messages.filter(
    (m) => m.ruleId === "no-restricted-syntax",
  ).length;

// Each lint loads the TypeScript parser, which can take seconds on a busy machine.
describe("naive possessives", { timeout: 60_000 }, () => {
  it.each([
    ["a template", "export const t = (name: string) => `${name}’s household`;"],
    ["a template with ASCII", "export const t = (name: string) => `${name}'s household`;"],
    ["JSX text", "export const T = ({ name }: { name: string }) => <p>Enter {name}’s PIN</p>;"],
    [
      "JSX text on the next line",
      "export const T = ({ name }: { name: string }) => (\n  <p>\n    Enter {name}\n    ’s PIN\n  </p>\n);",
    ],
    ["a concatenation", 'export const t = (name: string) => name + "’s household";'],
  ])("fail lint in %s", async (_, code) => {
    expect(await findings(code)).toBe(1);
    expect(await findings(code, "e2e/plant.tsx")).toBe(1);
  });

  it.each([
    ["possessive()", "export const t = (name: string) => `${possessive(name)} household`;"],
    ["a word's own ’s", "export const t = () => `Who’s watching?`;"],
    ["a test", "export const t = (name: string) => `${name}’s household`;", "src/ui/a.test.ts"],
  ])("pass lint for %s", async (_, code, path?: string) => {
    expect(await findings(code, path)).toBe(0);
  });
});
