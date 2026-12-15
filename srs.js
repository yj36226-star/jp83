/* 언제 다시 보여 줄지 정하는 규칙과 30일 계획. 화면(index.html)과 시험(tests/test_srs.js)이 같이 쓴다. */
const SRS = (() => {
  const LADDER = [3, 7, 14, 30];   // 알았어요를 누를 때마다 점점 멀어지는 날 수
  const AGAIN = 1, HARD = 2;        // 몰랐어요 = 내일, 헷갈렸어요 = 2일 뒤
  const HARD_AFTER = 2;             // 몰랐어요를 이만큼 누르면 어려운 문장에 저절로 넣는다

  const pad = n => String(n).padStart(2, "0");
  const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d, 12); };
  const today = () => ymd(new Date());
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

  const blank = () => ({ v: 2, start: null, cards: {}, days: {}, hard: {}, seenPat: {} });

  /* 계획 시작일: 처음 공부한 날로 고정. 아직이면 계획 시작일과 오늘 중 늦은 날 */
  const startOf = (s, plan, day) => s.start || (day > plan.start ? day : plan.start);
  const dayNo = (s, plan, day) => diffDays(startOf(s, plan, day), day) + 1;
  function begin(s, plan, day) { if (!s.start) s.start = startOf(s, plan, day); }

  function grade(card, g, day) {
    const c = card ? { ...card } : { step: 0, due: day, seen: 0, lapses: 0, last: null };
    if (g === "again") { c.step = 0; c.lapses += 1; c.due = addDays(day, AGAIN); }
    else if (g === "hard") { c.due = addDays(day, HARD); }
    else { c.step += 1; c.due = addDays(day, LADDER[Math.min(c.step, LADDER.length) - 1]); }
    c.seen += 1; c.last = day;
    return c;
  }

  const dayOf = (s, day) => (s.days[day] ||= { new: 0, done: 0, again: 0, hard: 0, good: 0, missed: [], added: [] });

  /* 그날 처음 바뀌기 직전 상태를 한 벌 남긴다 ('오늘 처음부터 다시'에 씀) */
  function snap(s, day) {
    if (s.snap && s.snap.day === day) return;
    s.snap = { day, start: s.start, cards: JSON.parse(JSON.stringify(s.cards)), hard: { ...s.hard }, seenPat: { ...s.seenPat } };
  }
  /* 오늘 한 것을 모두 되돌려 그날을 처음부터 (대표님: "1일차 다시 하고 싶은데") */
  function restartDay(s, day) {
    if (s.snap && s.snap.day === day) {
      Object.assign(s, { start: s.snap.start, cards: s.snap.cards, hard: s.snap.hard, seenPat: s.snap.seenPat });
    } else if (day === s.start) {          // 남겨 둔 것이 없는 첫날(예전 기록): 첫날은 모두 오늘 한 것
      Object.assign(s, { cards: {}, hard: {}, seenPat: {} });
    } else return false;
    delete s.days[day]; s.snap = null;
    return true;
  }

  /* 채점을 기록하고, 되돌릴 때 쓸 표(token)를 돌려준다
     extra: 복습할 문장이 모자라 오늘 배운 문장을 한 번 더 푼 것 → 복습 날짜는 그대로, 푼 개수만 센다 */
  function record(s, id, g, day, isNew, extra) {
    snap(s, day);
    if (extra) {
      const newDay = !s.days[day], d = dayOf(s, day);
      (d.extra ||= []).push(id); d.done += 1; d[g] += 1;
      return { id, g, extra: true, newDay };
    }
    const tok = { id, g, isNew, prev: s.cards[id] ? { ...s.cards[id] } : null, newDay: !s.days[day], missed: false, hard: false };
    s.cards[id] = grade(s.cards[id], g, day);
    const d = dayOf(s, day);
    d.done += 1; d[g] += 1;
    if (isNew) d.new += 1;
    if (g === "again" && !d.missed.includes(id)) { d.missed.push(id); tok.missed = true; }
    if (g === "again" && s.cards[id].lapses >= HARD_AFTER && !s.hard[id]) {
      s.hard[id] = true; tok.hard = true;
      (d.added ||= []).push(id);
    }
    return tok;
  }

  /* '이전'으로 돌아가 다시 누를 때: 그 채점 하나를 처음 상태로 되돌린다 */
  function unrecord(s, day, tok) {
    const { id, g } = tok, d = s.days[day];
    if (tok.extra) { const k = (d.extra || []).indexOf(id); if (k >= 0) d.extra.splice(k, 1); }
    else {
      if (tok.prev) s.cards[id] = tok.prev; else delete s.cards[id];
      if (tok.hard) { delete s.hard[id]; d.added = d.added.filter(x => x !== id); }
      if (tok.missed) d.missed = d.missed.filter(x => x !== id);
      if (tok.isNew) d.new -= 1;
    }
    d.done -= 1; d[g] -= 1;
    /* 이 답 때문에 생긴 빈 기록이면 지운다 (다른 답이나 본 기록이 있으면 남긴다) */
    if (tok.newDay && !d.done && !(d.shown || []).length && !d.missed.length && !(d.added || []).length && !(d.repeat || []).length && !(d.extra || []).length) delete s.days[day];
  }

  /* 틀려서 같은 날 '한 번 더' 볼 문장: 홈에 갔다 와도 남도록 그날 기록에 둔다 */
  function addRepeat(s, day, id) { (dayOf(s, day).repeat ||= []).push(id); }
  function dropRepeat(s, day, id) {
    const r = (s.days[day] || {}).repeat || [], k = r.indexOf(id);
    if (k >= 0) r.splice(k, 1);
  }

  /* 새 문장 '처음 보기'를 본 것을 그날 기록에 남긴다 (문제 전에 나가도 다시 보기부터 하지 않게) */
  function markShown(s, id, day) {
    snap(s, day);
    const d = dayOf(s, day);
    (d.shown ||= []).includes(id) || d.shown.push(id);
  }
  /* 남은 문장 수: 문제 하나가 1문장 (새 문장의 '처음 보기'는 세지 않는다) */
  const pagesLeft = x => x.fresh.length + (x.pending || []).length + x.review.length + (x.extra || []).length;

  /* 문장 수: '처음 보기', '이제 복습!' 신호, '한 번 더'는 세지 않는다 (대표님: "무조건 10, 복습 포함해서") */
  function pages(items, i) {
    const counted = e => e.kind !== "break" && e.kind !== "again" && e.kind !== "learn";
    return { pos: items.slice(0, i + 1).filter(counted).length, total: items.filter(counted).length };
  }

  function setHard(s, id, on) { if (on) s.hard[id] = true; else delete s.hard[id]; }
  const hardIds = (s, phrases) => phrases.filter(p => s.hard[p.id]).map(p => p.id);

  /* 오늘 할 문장: 하루 plan.pages문장 = 새 문장 + 복습 (대표님: "무조건 10, 복습 포함해서")
     - 새 문장은 '처음 보기'를 먼저 보고(문장 수에 안 셈) 문제 1개, 복습은 문제 1개
     - 새 문장: 그날 계획한 만큼 (빠진 날을 따라잡을 때는 하루 plan.catchUp개까지)
     - 복습: 날짜가 된 문장부터, 남으면 어려운 문장 > 오래 못 본 문장으로 채움
     - 그래도 모자라면(1·2일차) 오늘 배운 문장을 한 번 더 (extra, 복습 날짜는 안 바꿈)
     - 오늘 이미 한 만큼 줄어듦 */
  const LEGACY_UNTIL = "2026-12-15";   // 보기 기록을 남기기 시작한 날
  function todayQueue(s, phrases, plan, day) {
    const n = dayNo(s, plan, day), out = { n, done: 0, fresh: [], pending: [], review: [], extra: [] };
    if (n < 1) return out;
    const card = p => s.cards[p.id], d = s.days[day] || {}, byOrd = (a, b) => a.ord - b.ord;
    const shown = new Set(d.shown || []), extraDone = new Set(d.extra || []);
    out.pending = phrases.filter(p => !card(p) && shown.has(p.id)).sort(byOrd).map(p => p.id);
    const doneToday = phrases.filter(p => card(p) && card(p).last === day);
    /* 오늘 시작한 새 문장 = 오늘 '처음 보기'를 본 것 + 오늘 처음 문제를 푼 것 */
    const started = new Set([...shown, ...doneToday.filter(p => card(p).seen === 1).map(p => p.id)]);
    out.done = doneToday.length + (d.extra || []).length;   // 오늘 푼 문제 수
    let room = plan.pages - out.done - out.pending.length;   // 보기 끝난 새 문장은 문제 1개 남음
    if (room <= 0) return out;
    const limit = Math.max(phrases.filter(p => p.day === n).length, plan.catchUp) - started.size;
    const unseen = phrases.filter(p => !card(p) && !shown.has(p.id) && p.day <= n).sort(byOrd);
    const seen = phrases.filter(p => card(p) && card(p).last !== day);   // 복습 후보
    const most = Math.min(room, unseen.length);
    /* f개를 새로 넣으면 몇 문장이 되나: 새 + 복습 + 오늘 배운 문장 한 번 더 */
    const fill = f => { const r = Math.min(seen.length, room - f); return f + r + Math.min(room - f - r, started.size + f - extraDone.size); };
    let f = Math.max(0, Math.min(limit, most));
    while (f < most && fill(f) < room) f++;          // 그래도 모자라면 밀린 새 문장을 더 (전날 덜 하고 넘어간 경우)
    out.fresh = unseen.slice(0, f).map(p => p.id);
    room -= out.fresh.length;
    /* 보기 기록(shown)이 없던 예전 날(2026-12-15까지): 그날 문제를 하나라도 풀었으면
       그 판의 '처음 보기'는 문제 전에 이미 다 본 것 → 남은 새 문장은 문제만 */
    if (d.shown === undefined && day <= LEGACY_UNTIL && started.size && out.fresh.length) {
      out.pending = out.fresh; out.fresh = [];
    }
    const hard = p => (s.hard[p.id] ? 0 : 1);
    const due = seen.filter(p => card(p).due <= day)
      .sort((a, b) => card(a).due.localeCompare(card(b).due) || hard(a) - hard(b) || card(b).lapses - card(a).lapses || a.ord - b.ord);
    const rest = seen.filter(p => card(p).due > day)
      .sort((a, b) => hard(a) - hard(b) || card(a).last.localeCompare(card(b).last) || a.ord - b.ord);
    out.review = [...due, ...rest].slice(0, room).map(p => p.id);
    room -= out.review.length;
    const mine = new Set([...started, ...out.fresh, ...out.pending]);
    out.extra = phrases.filter(p => mine.has(p.id) && !extraDone.has(p.id)).sort(byOrd).slice(0, room).map(p => p.id);
    return out;
  }

  function tomorrow(s, phrases, plan, day) {
    const x = todayQueue(s, phrases, plan, addDays(day, 1));
    return { n: x.n, fresh: x.fresh.length, review: x.review.length + x.pending.length + x.extra.length };
  }

  function streak(days, day) {
    let d = (days[day] && days[day].done) ? day : addDays(day, -1), n = 0;
    while (days[d] && days[d].done) { n++; d = addDays(d, -1); }
    return n;
  }

  const learned = c => !!c && c.step >= 2;

  /* 매번 새로 섞기 */
  function shuffle(list) {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  /* 틀린 문장을 같은 날 조금 뒤(gap칸 뒤)에 한 번 더 넣기 */
  function requeue(list, i, entry, gap = 3) {
    const a = [...list];
    a.splice(Math.min(i + 1 + gap, a.length), 0, entry);
    return a;
  }

  /* 하루 공부 순서 (대표님: "문장 5개 나오고 그 다음에 순서 섞어서 복습, 이제 복습! 신호")
     1) 새 문장을 차례로 보여 주기(learn) 2) '이제 복습!' 신호(break) 3) 새 문장 + 복습 문장을 섞어서 문제로 */
  /* 30일 달력 'N일차 연습': 그날 계획처럼 새 문장 + 전에 나온 문장 = plan.pages문장 (모자라면 그날 문장 한 번 더) */
  /* 전에 나온 문장은 어려운 문장 → 공부한 문장(복습 날짜 빠른 순) → 안 본 문장(가까운 날부터) */
  function dayPractice(s, phrases, plan, k) {
    const fresh = phrases.filter(p => p.day === k).sort((a, b) => a.ord - b.ord).map(p => p.id);
    const room = Math.max(0, plan.pages - fresh.length);
    const rank = p => (s.hard[p.id] ? 0 : 2) + (s.cards[p.id] ? 0 : 1);
    const due = p => s.cards[p.id].due;
    const review = phrases.filter(p => p.day < k).sort((a, b) => rank(a) - rank(b)
      || (s.cards[a.id] ? (due(a) < due(b) ? -1 : due(a) > due(b) ? 1 : a.ord - b.ord) : b.ord - a.ord))
      .slice(0, room).map(p => p.id);
    return { fresh, review, extra: fresh.slice(0, room - review.length) };
  }

  /* extra(오늘 배운 문장 한 번 더)는 맨 뒤에, 같은 문장이 바로 이어지지 않게 */
  function lesson(fresh, others, extra = []) {
    const quiz = shuffle([...fresh, ...others]), more = shuffle(extra), last = quiz[quiz.length - 1];
    if (more.length && last && more[0].id === last.id) {
      if (more.length > 1) more.push(more.shift()); else if (quiz.length > 1) quiz.splice(quiz.length - 2, 0, quiz.pop());
    }
    if (!fresh.length) return [...quiz, ...more];
    return [...fresh.map(e => ({ ...e, kind: "learn" })), { kind: "break" }, ...quiz, ...more];
  }

  return { LADDER, HARD_AFTER, today, addDays, diffDays, blank, startOf, dayNo, begin, grade, record,
           setHard, hardIds, todayQueue, tomorrow, streak, learned, shuffle, requeue, lesson, unrecord, pages, markShown, pagesLeft, addRepeat, dropRepeat, snap, restartDay, dayPractice };
})();
if (typeof module !== "undefined") module.exports = SRS;
