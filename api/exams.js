import { getSupabase, readBody } from './_lib/db.js';
import { getSessionUser } from './_lib/auth.js';

export default async function handler(req, res) {
  const session = getSessionUser(req);
  if (!session) {
    return res.status(401).json({ error: '로그인이 필요해요.' });
  }

  const supabase = getSupabase();

  if (req.method === 'GET') {
    const { id, category, subject, mode } = req.query || {};

    if (id) {
      const { data: exam } = await supabase
        .from('exams')
        .select('id, title, subject, category, topic_tag, question_count, created_at')
        .eq('id', id)
        .single();

      if (!exam) {
        return res.status(404).json({ error: '문제지를 찾을 수 없어요.' });
      }

      const isStudy = mode === 'study';
      const isManager = ['teacher', 'official'].includes(session.role);
      const cols = isStudy || isManager
        ? 'id, q_number, q_type, prompt_latex, choices, answer, explanation_latex'
        : 'id, q_number, q_type, prompt_latex, choices';

      const { data: questions } = await supabase
        .from('questions')
        .select(cols)
        .eq('exam_id', id)
        .order('q_number', { ascending: true });

      return res.status(200).json({ exam, questions: questions || [] });
    }

    let query = supabase
      .from('exams')
      .select('id, title, subject, category, topic_tag, question_count, created_at, users(nickname, role)')
      .order('created_at', { ascending: false });

    if (category && ['official', 'teacher', 'type'].includes(category)) {
      query = query.eq('category', category);
    }
    if (subject) {
      query = query.eq('subject', subject);
    }

    const { data: exams, error } = await query;
    if (error) {
      return res.status(500).json({ error: '목록을 불러오지 못했어요.' });
    }
    return res.status(200).json({ exams: exams || [] });
  }

  if (req.method === 'POST') {
    if (!['teacher', 'official'].includes(session.role)) {
      return res.status(403).json({ error: '문제지를 등록할 권한이 없어요.' });
    }

    const body = readBody(req);
    const { title, subject, category, topicTag, questions } = body;
    if (!title || !subject || !topicTag || !Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: '문제지 정보와 문항을 모두 입력해 주세요.' });
    }

    let finalCategory = category;
    if (session.role !== 'official' && finalCategory === 'official') {
      finalCategory = 'teacher';
    }
    if (!['official', 'teacher', 'type'].includes(finalCategory)) {
      finalCategory = session.role === 'official' ? 'official' : 'teacher';
    }

    const { data: exam, error: examError } = await supabase
      .from('exams')
      .insert({
        title: String(title).slice(0, 120),
        subject: String(subject).slice(0, 40),
        category: finalCategory,
        topic_tag: String(topicTag).slice(0, 60),
        question_count: questions.length,
        author_id: session.id
      })
      .select('id, title')
      .single();

    if (examError || !exam) {
      return res.status(500).json({ error: '문제지 저장 중 오류가 발생했어요.' });
    }

    const rows = questions.map((q, idx) => ({
      exam_id: exam.id,
      q_number: Number(q.q_number) || idx + 1,
      q_type: String(q.q_type || topicTag).slice(0, 60),
      prompt_latex: String(q.prompt_latex || ''),
      choices: Array.isArray(q.choices) ? q.choices : [],
      answer: String(q.answer || ''),
      explanation_latex: String(q.explanation_latex || '')
    }));

    const { error: qError } = await supabase.from('questions').insert(rows);
    if (qError) {
      await supabase.from('exams').delete().eq('id', exam.id);
      return res.status(500).json({ error: '문항 저장에 실패했어요.' });
    }

    return res.status(201).json({ exam });
  }

  return res.status(405).json({ error: 'METHOD_NOT_ALLOWED' });
}
