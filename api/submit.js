import { getSupabase, readBody } from './_lib/db.js';
import { getSessionUser } from './_lib/auth.js';

export const config = {
  api: {
    bodyParser: {
      sizeLimit: '4mb'
    }
  }
};

function normalizeAnswer(str) {
  return String(str || '')
    .replace(/\s+/g, '')
    .replace(/\\left|\\right/g, '')
    .replace(/^\$+|\$+$/g, '')
    .toLowerCase();
}

async function recognizeHandwriting(dataUrl) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return '';
  const base64 = dataUrl.replace('data:image/png;base64,', '');
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: '이미지에서 학생이 최종적으로 적은 정답(숫자, 수식, 단어)만 간결한 LaTeX 또는 텍스트로 출력하세요. 풀이 과정은 제외하세요.' },
            { inline_data: { mime_type: 'image/png', data: base64 } }
          ]
        }
      ]
    })
  });
  if (!res.ok) return '';
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
}

async function buildAiReport(exam, breakdown, score, avgScore) {
  const apiKey = process.env.GEMINI_API_KEY;
  const fallback = {
    summary: '채점이 완료되었어요. 틀린 문항의 유형을 중심으로 복습해 보세요.',
    weakTypes: [...new Set(breakdown.filter((b) => !b.isCorrect).map((b) => b.qType))],
    strengthTypes: [...new Set(breakdown.filter((b) => b.isCorrect).map((b) => b.qType))],
    studyTips: ['오답 노트에 핵심 개념을 정리하고 유사 유형을 다시 풀어보세요.']
  };
  if (!apiKey) return fallback;

  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
  const prompt = [
    `과목: ${exam.subject}, 시험지: ${exam.title}`,
    `학생 점수: ${score}점, 전체 평균: ${avgScore}점`,
    `문항별 결과: ${JSON.stringify(breakdown)}`,
    `학생에게 친절한 해요체(~요)로 취약 유형, 강점 유형, 종합 분석, 구체적 학습 전략 3가지를 JSON으로 작성하세요.`
  ].join('\n');

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: 'OBJECT',
          properties: {
            summary: { type: 'STRING' },
            weakTypes: { type: 'ARRAY', items: { type: 'STRING' } },
            strengthTypes: { type: 'ARRAY', items: { type: 'STRING' } },
            studyTips: { type: 'ARRAY', items: { type: 'STRING' } }
          },
          required: ['summary', 'weakTypes', 'strengthTypes', 'studyTips']
        }
      }
    })
  });

  if (!res.ok) return fallback;
  const data = await res.json();
  try {
    return JSON.parse(data.candidates[0].content.parts[0].text);
  } catch {
    return fallback;
  }
}

export default async function handler(req, res) {
  const session = getSessionUser(req);
  if (!session) {
    return res.status(401).json({ error: '로그인이 필요해요.' });
  }

  const supabase = getSupabase();

  if (req.method === 'GET') {
    const { data: records } = await supabase
      .from('submissions')
      .select('id, mode, score, total_count, correct_count, ai_report, created_at, exams(id, title, subject, topic_tag)')
      .eq('user_id', session.id)
      .order('created_at', { ascending: false })
      .limit(30);

    return res.status(200).json({ records: records || [] });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
  }

  const body = readBody(req);
  const { examId, mode, answers } = body;
  if (!examId || !['exam', 'study'].includes(mode) || !Array.isArray(answers)) {
    return res.status(400).json({ error: '제출 데이터가 올바르지 않아요.' });
  }

  const { data: exam } = await supabase
    .from('exams')
    .select('id, title, subject, topic_tag')
    .eq('id', examId)
    .single();

  if (!exam) {
    return res.status(404).json({ error: '시험지를 찾을 수 없어요.' });
  }

  const { data: questions } = await supabase
    .from('questions')
    .select('id, q_number, q_type, answer, explanation_latex')
    .eq('exam_id', examId)
    .order('q_number', { ascending: true });

  const answerMap = new Map(answers.map((a) => [a.questionId, a]));
  let correctCount = 0;
  const graded = [];

  for (const q of questions || []) {
    const submitted = answerMap.get(q.id) || {};
    let userAns = String(submitted.textAnswer || '').trim();
    if (!userAns && submitted.drawingData) {
      userAns = await recognizeHandwriting(submitted.drawingData);
    }
    const isCorrect = normalizeAnswer(userAns) !== '' && normalizeAnswer(userAns) === normalizeAnswer(q.answer);
    if (isCorrect) correctCount += 1;

    graded.push({
      questionId: q.id,
      qNumber: q.q_number,
      qType: q.q_type,
      userAnswer: userAns,
      correctAnswer: q.answer,
      explanationLatex: q.explanation_latex,
      drawingData: submitted.drawingData || null,
      isCorrect
    });
  }

  const totalCount = questions.length || 1;
  const score = Number(((correctCount / totalCount) * 100).toFixed(1));

  const { data: existingScores } = await supabase
    .from('submissions')
    .select('score')
    .eq('exam_id', examId)
    .eq('mode', 'exam');

  const allScores = [...(existingScores || []).map((r) => Number(r.score)), score];
  const overallAverage = Number((allScores.reduce((a, b) => a + b, 0) / allScores.length).toFixed(1));

  const aiReport = mode === 'exam'
    ? await buildAiReport(
        exam,
        graded.map((g) => ({ qNumber: g.qNumber, qType: g.qType, isCorrect: g.isCorrect })),
        score,
        overallAverage
      )
    : null;

  const { data: submission } = await supabase
    .from('submissions')
    .insert({
      exam_id: examId,
      user_id: session.id,
      mode,
      score,
      total_count: totalCount,
      correct_count: correctCount,
      ai_report: aiReport
    })
    .select('id')
    .single();

  if (submission) {
    await supabase.from('submission_answers').insert(
      graded.map((g) => ({
        submission_id: submission.id,
        question_id: g.questionId,
        user_answer: g.userAnswer,
        drawing_data: g.drawingData,
        is_correct: g.isCorrect
      }))
    );
  }

  return res.status(200).json({
    score,
    overallAverage,
    correctCount,
    totalCount,
    aiReport,
    details: graded
  });
}
