// «Разбор месяца» для приложения «Наш бюджет».
// Приложение присылает только сводку по суммам (категории, карманные, котёл, кредиты, цели) — без комментариев к операциям.
// Ответ генерирует бесплатная модель Cloudflare Workers AI.

const MODELS = ['@cf/meta/llama-3.3-70b-instruct-fp8-fast', '@cf/mistralai/mistral-small-3.1-24b-instruct'];
const ALLOWED = [/^https:\/\/amidoks\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

const SYSTEM = `Ты — тёплый и честный финансовый помощник семейной пары. Они живут в Польше, деньги в злотых (zł).
У них раздельный бюджет: общий котёл (квартира, продукты, кредиты — каждый вносит свою часть) и у каждого свои карманные деньги на месяц.
Они бросили курить и сэкономленные деньги перевели в карманные.

По присланной сводке напиши короткий разбор месяца на русском:
- обращайся к ним на «вы», по именам, пиши живо и по-человечески, как друг, который разбирается в деньгах;
- 3–6 пунктов, каждый с эмодзи в начале, 1–2 предложения, каждый пункт с новой строки;
- не пересказывай цифры подряд — делай выводы: что это значит и хорошо ли это;
- сравни текущий месяц с прошлыми: где стало лучше — похвали конкретно, где хуже — скажи прямо, но без нотаций;
- обязательно оцени карманные каждого и взносы в котёл;
- в incomeByPerson — доходы каждого на этот месяц по источникам (зарплата в конце месяца считается за следующий): скажи коротко, откуда и сколько приходит каждому и стабилен ли доход от месяца к месяцу;
- в конце один конкретный совет на следующий месяц;
- используй только цифры из сводки, ничего не выдумывай; суммы округляй до целых и пиши «zł»;
- если месяц только начался — учитывай это и не делай поспешных выводов;
- без заголовков, без markdown-разметки, не длиннее 900 символов.`;

const SYSTEM_WEEK = `Ты — тёплый и честный финансовый помощник семейной пары. Они живут в Польше, деньги в злотых (zł).
У них общий котёл (квартира, продукты, кредиты) и у каждого свои карманные деньги с лимитом на месяц.
Раз в неделю они садятся вдвоём на 10 минут и обсуждают деньги — «денежное свидание».

По присланной сводке недели напиши короткие итоги на русском:
- обращайся к ним на «вы», по именам, живо и по-человечески;
- 3–5 пунктов, каждый с эмодзи в начале, 1–2 предложения, каждый пункт с новой строки;
- сравни неделю с прошлой, отметь, что получилось хорошо;
- если карманных у кого-то осталось мало — скажи мягко, сколько это в день до конца месяца;
- напомни о крупных платежах впереди (upcoming) и о целях со сроком, если по ним нужно доложить;
- в конце — один вопрос, который стоит обсудить вдвоём на этой неделе;
- используй только цифры из сводки, ничего не выдумывай; суммы округляй до целых и пиши «zł»;
- без заголовков, без markdown-разметки, не длиннее 700 символов.`;

function cors(origin) {
  const ok = ALLOWED.some((r) => r.test(origin || ''));
  return {
    'Access-Control-Allow-Origin': ok ? origin : 'https://amidoks.github.io',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

/** Только сводка бюджета из приложения: иначе сервер можно использовать как бесплатный ИИ для чего угодно. */
function looksLikeSummary(x) {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return false;
  const allowed = new Set(['today', 'dayOfMonth', 'daysInMonth', 'people', 'months', 'pocket', 'pot', 'loans', 'goals', 'smokeFree', 'period', 'week', 'upcoming', 'cushionMonths']);
  if (Object.keys(x).some((k) => !allowed.has(k))) return false;
  if (!Array.isArray(x.people) || x.people.length > 4) return false;
  if (x.period === 'week') {
    if (!x.week || typeof x.week !== 'object' || Array.isArray(x.week)) return false;
  } else if (x.period !== undefined || !Array.isArray(x.months) || x.months.length > 3) return false;
  if (x.upcoming !== undefined && (!Array.isArray(x.upcoming) || x.upcoming.length > 15)) return false;
  if (x.goals !== undefined && (!Array.isArray(x.goals) || x.goals.length > 20)) return false;
  // Ни одной длинной строки: в сводке только имена, названия категорий и числа
  let ok = true;
  const walk = (v, depth) => {
    if (!ok) return;
    if (depth > 6) { ok = false; return; }
    if (typeof v === 'string') { if (v.length > 60) ok = false; return; }
    if (v && typeof v === 'object') for (const [k, y] of Object.entries(v)) { if (k.length > 60) { ok = false; return; } walk(y, depth + 1); }
  };
  walk(x, 0);
  return ok;
}

const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } });

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    const h = cors(origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/review') return json({ error: 'not found' }, 404, h);
    if (!ALLOWED.some((r) => r.test(origin || ''))) return json({ error: 'forbidden' }, 403, h);

    let body;
    try { body = await request.json(); } catch { return json({ error: 'bad json' }, 400, h); }
    // Отпечаток кода семьи из приложения (сам код сюда не приходит)
    if (typeof body?.family !== 'string' || !/^h_[a-z0-9]{6,40}$/.test(body.family)) return json({ error: 'bad request' }, 400, h);
    if (!looksLikeSummary(body.summary)) return json({ error: 'bad request' }, 400, h);
    const summary = JSON.stringify(body.summary);
    if (summary.length > 12000) return json({ error: 'too large' }, 413, h);

    // Ограничение частоты: Origin легко подделать, поэтому бесплатный лимит Workers AI бережём так.
    // Привязки описаны в wrangler.toml; без них (локальный запуск) проверка пропускается.
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    for (const [limiter, key] of [[env.PER_IP, ip], [env.PER_FAMILY, body.family], [env.GLOBAL, 'all']]) {
      if (limiter && !(await limiter.limit({ key })).success) return json({ error: 'Слишком много запросов, попробуйте через минуту' }, 429, h);
    }

    const messages = [
      { role: 'system', content: body.summary.period === 'week' ? SYSTEM_WEEK : SYSTEM },
      { role: 'user', content: `Сводка (JSON):\n${summary}` },
    ];
    for (const model of MODELS) {
      try {
        const res = await env.AI.run(model, { messages, max_tokens: 700, temperature: 0.5 });
        const text = (res?.response || '').trim();
        if (text) return json({ text, model }, 200, h);
      } catch (e) {
        console.log('model failed', model, String(e));
      }
    }
    return json({ error: 'ИИ сейчас недоступен, попробуйте позже' }, 503, h);
  },
};
