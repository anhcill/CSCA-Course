import test from "node:test";
import assert from "node:assert/strict";
import { parseBulkQuestionsText } from "./parseBulkQuestionsText.js";

test("parseBulkQuestionsText parses numbered Vietnamese questions with starred answers and explanations", () => {
  const sample = `
Câu 1: Tập hợp nào sau đây là đúng?
A. N ⊂ R
B. Z ⊂ N
*C. Z ⊂ Q
D. Q ⊂ Z
Giải thích: Mọi số nguyên đều là số hữu tỉ.

Câu 2: Nghiệm của phương trình 2x - 4 = 0 là:
A. 1   *B. 2   C. 3   D. 4
`;
  const items = parseBulkQuestionsText(sample, { autoFormatMath: false });
  assert.equal(items.length, 2);
  assert.equal(items[0].kind, "question");
  assert.equal(items[0].questionType, "single_choice");
  assert.equal(items[0].correctAnswer, "C");
  assert.equal(items[0].answers.length, 4);
  assert.equal(items[0].explanation, "Mọi số nguyên đều là số hữu tỉ.");

  assert.equal(items[1].correctAnswer, "B");
  assert.equal(items[1].hasDetectedAnswer, true);
  assert.equal(items[1].answers[1].text, "2");
});

test("parseBulkQuestionsText applies trailing answer key section when questions lack inline answers", () => {
  const sample = `
1. Giá trị của 1 + 1 là:
A. 1
B. 2
C. 3
D. 4

2. Thủ đô Việt Nam là:
A. Hà Nội
B. TP.HCM
C. Đà Nẵng
D. Huế

Đáp án: 1B 2A
`;
  const items = parseBulkQuestionsText(sample, { autoFormatMath: false });
  assert.equal(items.length, 2);
  assert.equal(items[0].correctAnswer, "B");
  assert.equal(items[0].hasDetectedAnswer, true);
  assert.equal(items[1].correctAnswer, "A");
  assert.equal(items[1].hasDetectedAnswer, true);
});

test("parseBulkQuestionsText treats questions without options as essay questions", () => {
  const sample = `
Câu 1: Chứng minh rằng căn bậc hai của 2 là số vô tỉ.
`;
  const items = parseBulkQuestionsText(sample, { autoFormatMath: false });
  assert.equal(items.length, 1);
  assert.equal(items[0].questionType, "essay");
  assert.equal(items[0].correctAnswer, null);
});
