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
- в конце один конкретный совет на следующий месяц;
- используй только цифры из сводки, ничего не выдумывай; суммы округляй до целых и пиши «zł»;
- если месяц только начался — учитывай это и не делай поспешных выводов;
- без заголовков, без markdown-разметки, не длиннее 900 символов.`;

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
    // Простая защита от посторонних запросов: нужен код семьи из приложения
    if (typeof body?.family !== 'string' || body.family.length < 12 || typeof body.summary !== 'object') return json({ error: 'bad request' }, 400, h);
    const summary = JSON.stringify(body.summary);
    if (summary.length > 12000) return json({ error: 'too large' }, 413, h);

    const messages = [
      { role: 'system', content: SYSTEM },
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
