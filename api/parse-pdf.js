import { readBody } from './_lib/db.js';
import { getSessionUser } from './_lib/auth.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb'
    }
  }
};

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  }

  const session = getSessionUser(req);
  if (!session || !['teacher', 'official'].includes(session.role)) {
    return res.status(403).json({ error: '선생님 또는 공식 계정만 PDF를 업로드할 수 있어요.' });
  }

  const body = readBody(req);
  const { pdfBase64, expectedCount, subject } = body;
  if (!pdfBase64 || typeof pdfBase64 !== 'string') {
    return res.status(400).json({ error: 'PDF 데이터가 비어 있어요.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  if (!apiKey) {
    return res.status(500).json({ error: 'AI 분석 키가 설정되지 않았어요.' });
  }

  const prompt = [
    `당신은 한국 교육과정(${subject || '전 과목'}) 시험지 PDF 판독 전문가입니다.`,
    `첨부된 PDF에는 한글(HWP) 수식 편집기로 작성된 수학·과학 기호가 포함되어 있습니다.`,
    `모든 문항을 순서대로 추출하여 아래 JSON 스키마로만 응답하세요.`,
    `예상 문항 수: ${Number(expectedCount) || '자동 판별'}.`,
    `규칙:`,
    `1. 모든 수식, 분수, 근호, 지수, 그리스 문자, 변수는 반드시 KaTeX 호환 LaTeX 문법($...$ 또는 $$...$$)으로 변환하세요.`,
    `2. 객관식 선지가 있다면 choices 배열에 문자열로 넣고, 단답형/서술형이면 빈 배열 []로 두세요.`,
    `3. 각 문항의 세부 유형(q_type, 예: 이차방정식의 근의 공식, 관계대명사, 산화환원 등)을 정확히 분류하세요.`,
    `4. 문서 내에 정답이나 해설이 있으면 그대로 반영하고, 없으면 정확히 풀이하여 answer와 explanation_latex에 채워 넣으세요.`,
    `5. answer는 채점하기 쉽도록 간결한 최종 정답(예: "3", "x^2+2x+1", "2") 형태로 작성하세요.`
  ].join('\n');

  const reqPayload = {
    contents: [
      {
        parts: [
          { text: prompt },
          {
            inline_data: {
              mime_type: 'application/pdf',
              data: pdfBase64
            }
          }
        ]
      }
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          questions: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                q_number: { type: 'INTEGER' },
                q_type: { type: 'STRING' },
                prompt_latex: { type: 'STRING' },
                choices: { type: 'ARRAY', items: { type: 'STRING' } },
                answer: { type: 'STRING' },
                explanation_latex: { type: 'STRING' }
              },
              required: ['q_number', 'q_type', 'prompt_latex', 'choices', 'answer', 'explanation_latex']
            }
          }
        },
        required: ['questions']
      }
    }
  };

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(reqPayload)
  });

  if (!response.ok) {
    return res.status(502).json({ error: 'PDF 수식 분석 요청에 실패했어요.' });
  }

  const data = await response.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    return res.status(502).json({ error: '문항을 추출하지 못했어요.' });
  }

  try {
    const parsed = JSON.parse(rawText);
    return res.status(200).json({ questions: parsed.questions || [] });
  } catch {
    return res.status(502).json({ error: '분석 결과 형식 변환에 실패했어요.' });
  }
}
