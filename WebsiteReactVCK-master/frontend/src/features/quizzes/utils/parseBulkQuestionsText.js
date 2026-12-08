import { parseSingleQuestionOcr } from "../ocr/parseSingleQuestionOcr.js";
import { parseQuizAnswerKey } from "../../teacher/utils/quizAnswerKey.js";
import { normalizeRichMathText } from "../math/normalizeMath.js";

const QUESTION_START_RE =
  /^\s*(?:(?:câu|cau|bài|bai|question|q)\s*\.?\s*\d{1,3}|\u7b2c\s*\d{1,3}\s*\u9898|\d{1,3}\s*[.)\u3001\uff0e:]\s*(?=\S))/i;
const TRAILING_ANSWER_KEY_HEADER_RE =
  /^\s*(?:\u0111\u00e1p\s*\u00e1n|dap\s*an|b\u1ea3ng\s*\u0111\u00e1p\s*\u00e1n|answer\s*key|answers?|\u7b54\u6848)\s*[:\uff1a]?\s*([\s\S]*)$/i;
const STAR_CORRECT_OPTION_RE = /^\s*\*\s*([A-H])(?=\s*[.)\uff0e\u3001:\uff1a\s])/i;

function splitBlocks(rawText) {
  const text = String(rawText || "").replace(/\r\n?/g, "\n").trim();
  if (!text) return { questionBlocks: [], trailingKeyMap: new Map() };

  const lines = text.split("\n");
  let trailingKeyStart = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    const headerMatch = trimmed.match(TRAILING_ANSWER_KEY_HEADER_RE);
    if (headerMatch) {
      const rest = [headerMatch[1], ...lines.slice(i + 1)].join("\n");
      const parsedKey = parseQuizAnswerKey(rest);
      if (parsedKey.entries.length >= 2) {
        trailingKeyStart = i;
      }
    }
    break;
  }

  let bodyLines = lines;
  const trailingKeyMap = new Map();
  if (trailingKeyStart !== -1) {
    const keyBlock = lines.slice(trailingKeyStart).join("\n");
    const stripped = keyBlock.replace(TRAILING_ANSWER_KEY_HEADER_RE, "$1");
    const parsedKey = parseQuizAnswerKey(stripped);
    parsedKey.answerByQuestion.forEach((ans, num) => trailingKeyMap.set(num, ans));
    bodyLines = lines.slice(0, trailingKeyStart);
  }

  const questionBlocks = [];
  let currentBlock = [];
  for (const line of bodyLines) {
    const trimmed = line.trim();
    if (QUESTION_START_RE.test(trimmed) && currentBlock.length > 0) {
      questionBlocks.push(currentBlock.join("\n").trim());
      currentBlock = [line];
    } else if (trimmed || currentBlock.length > 0) {
      currentBlock.push(line);
    }
  }
  if (currentBlock.length > 0) {
    questionBlocks.push(currentBlock.join("\n").trim());
  }

  return { questionBlocks, trailingKeyMap };
}

function detectStarCorrectOption(block) {
  const lines = block.split("\n");
  let detected = "";
  const cleanedLines = lines.map((line) => {
    const inlineStar = line.replace(/\s+\*([A-H])(?=\s*[.)\uff0e\u3001:\uff1a])/gi, (m, key) => {
      detected = key.toUpperCase();
      return ` ${key}`;
    });
    const leadMatch = inlineStar.match(STAR_CORRECT_OPTION_RE);
    if (leadMatch) {
      detected = leadMatch[1].toUpperCase();
      return inlineStar.replace(/^\s*\*\s*/, "");
    }
    return inlineStar;
  });
  return { cleanedBlock: cleanedLines.join("\n"), starAnswer: detected };
}

/**
 * Parses a pasted multi-question Word / Notepad / AI-chat block into QuizEditor `items`.
 */
export function parseBulkQuestionsText(rawText, { autoFormatMath = true } = {}) {
  const { questionBlocks, trailingKeyMap } = splitBlocks(rawText);
  if (questionBlocks.length === 0) return [];

  const now = Date.now();
  const maybeFormatMath = (str) => {
    const trimmed = String(str || "").trim();
    if (!trimmed) return "";
    return autoFormatMath ? normalizeRichMathText(trimmed) : trimmed;
  };

  return questionBlocks
    .map((rawBlock, index) => {
      const { cleanedBlock, starAnswer } = detectStarCorrectOption(rawBlock);
      const parsed = parseSingleQuestionOcr(cleanedBlock);
      const questionText = maybeFormatMath(parsed.questionText);
      const questionTextCn = maybeFormatMath(parsed.questionTextCn);
      if (!questionText && !questionTextCn) return null;

      const answers = (parsed.answers || []).map((ans) => ({
        text: maybeFormatMath(ans.text),
        textCn: maybeFormatMath(ans.textCn),
        textEn: "",
        imageUrl: "",
      }));

      // If no A/B/C/D options found -> treat as essay item
      if (answers.length < 2) {
        return {
          id: `bulk-essay-${now}-${index}`,
          kind: "question",
          questionType: "essay",
          questionText,
          questionTextCn,
          questionTextEn: "",
          answers: [
            { text: "", textCn: "", textEn: "", imageUrl: "" },
            { text: "", textCn: "", textEn: "", imageUrl: "" },
          ],
          correctAnswer: null,
          explanation: maybeFormatMath(parsed.explanation),
          explanationCn: maybeFormatMath(parsed.explanationCn),
          points: 2,
          difficulty: "medium",
        };
      }

      const explicitOrTrailing = parsed.correctAnswer || starAnswer || trailingKeyMap.get(index + 1) || "";
      const answerKeys = answers.map((_, optIdx) => String.fromCharCode(65 + optIdx));
      const resolvedAnswer = answerKeys.includes(explicitOrTrailing) ? explicitOrTrailing : "";

      return {
        id: `bulk-q-${now}-${index}`,
        kind: "question",
        questionType: "single_choice",
        questionText,
        questionTextCn,
        questionTextEn: "",
        answers,
        correctAnswer: resolvedAnswer || "A",
        hasDetectedAnswer: Boolean(resolvedAnswer),
        explanation: maybeFormatMath(parsed.explanation),
        explanationCn: maybeFormatMath(parsed.explanationCn),
        points: 1,
        difficulty: "medium",
      };
    })
    .filter(Boolean);
}
