import test from "node:test";
import assert from "node:assert/strict";
import { buildVisualTemplateLatex, naturalMathToLatex } from "./naturalMathToLatex.js";

test("naturalMathToLatex converts common fractions, roots, operators, and Greek words", () => {
  assert.equal(naturalMathToLatex("(x^2 + 1)/(x - 2) >= 0"), "\\frac{x^2 + 1}{x - 2} \\geq 0");
  assert.equal(naturalMathToLatex("sqrt(x + 1) + 1/2"), "\\sqrt{x + 1} + \\frac{1}{2}");
  assert.equal(naturalMathToLatex("x^(n+1) <= oo"), "x^{n+1} \\leq \\infty");
  assert.equal(naturalMathToLatex("sin(pi/6) = 1/2"), "\\sin(\\frac{\\pi}{6}) = \\frac{1}{2}");
  assert.equal(naturalMathToLatex("vec(AB) != vec(CD)"), "\\vec{AB} \\neq \\vec{CD}");
});

test("naturalMathToLatex leaves existing LaTeX commands intact", () => {
  assert.equal(naturalMathToLatex("\\(\\frac{a}{b}\\)"), "\\frac{a}{b}");
  assert.equal(naturalMathToLatex("\\int_0^1 x^{2} dx"), "\\int_0^1 x^{2} dx");
});

test("buildVisualTemplateLatex builds visual templates cleanly without requiring raw LaTeX", () => {
  assert.equal(
    buildVisualTemplateLatex("fraction", { numerator: "x^2 + 1", denominator: "x - 1" }),
    "\\frac{x^2 + 1}{x - 1}",
  );
  assert.equal(
    buildVisualTemplateLatex("root", { degree: "3", radicand: "x + 8" }),
    "\\sqrt[3]{x + 8}",
  );
  assert.equal(
    buildVisualTemplateLatex("root", { degree: "", radicand: "2x - 1" }),
    "\\sqrt{2x - 1}",
  );
  assert.equal(
    buildVisualTemplateLatex("integral", { lower: "0", upper: "pi/2", integrand: "sin(x) dx" }),
    "\\int_{0}^{\\frac{\\pi}{2}} \\sin(x) dx",
  );
  assert.equal(
    buildVisualTemplateLatex("limit", { approaches: "x -> +oo", expression: "(2x+1)/(x-3)" }),
    "\\lim_{x \\to +\\infty} \\frac{2x+1}{x-3}",
  );
  assert.equal(
    buildVisualTemplateLatex("system", { row1: "2x + y = 5", row2: "x - y = 1" }),
    "\\begin{cases} 2x + y = 5 \\\\ x - y = 1 \\end{cases}",
  );
});
