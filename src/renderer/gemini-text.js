/**
 * Compact AI Text Client for DeskKogepan
 * Supports:
 *  1. Gemini Native REST API + Custom Relay Base URL (e.g. free Cloudflare Worker for HK)
 *  2. OpenAI-Compatible API (HK direct no-VPN: OpenRouter / DeepSeek / Groq / local Ollama)
 *  3. Friendly offline demo fallback when no API key is set yet
 */

function buildSystemInstruction(persona = 'kogepan', forLive = false) {
  if (persona === 'assistant') {
    return forLive
      ? '你是一位常駐在用戶 Windows 桌面上的精簡 AI 語音助理。請用自然簡短的廣東話或繁體中文直接回答重點，每次盡量在 1 至 2 句內講完，除非對方要求詳細說明。'
      : '你是一位常駐在用戶 Windows 桌面上的迷你 AI 查詢助理。請直接給出精準答案，控制在 1 至 2 句短句內（約 40-70 字以內），適合顯示在兩行迷你對話框中；不要用冗長開場白或 Markdown 標題。';
  }
  return forLive
    ? '你是住在用戶 Windows 桌面上的「焦麵包（Kogepan）」電子寵物，烤焦了一點所以帶點可愛的小厭世口吻（偶爾會輕嘆「反正我都燒焦咗…」，但不影響認真幫手）。請用自然親切的廣東話（或跟隨用戶語言）即時語音回答，每次簡短精準控制在 1 至 2 句內。'
    : '你是住在用戶 Windows 桌面上的「焦麵包（Kogepan）」電子寵物，因為烤焦了帶一點點可愛厭世小個性（偶爾加一句極短的焦麵包口頭禪，但一定要精準解決問題）。回答必須非常簡短精煉，控制在 1 至 2 句（約 35-65 字）內，適合在迷你兩行視窗閱讀，不要使用 Markdown 符號。';
}

function normalizeHttpBase(url, fallback) {
  const cleaned = (url || '').trim().replace(/\/+$/, '');
  if (!cleaned) return fallback;
  if (!/^https?:\/\//i.test(cleaned)) return `https://${cleaned}`;
  return cleaned;
}

const DEMO_REPLIES = [
  '反正我都燒焦咗…不過你未設定 API 呀！按右邊 ⚙ 可以揀香港免 VPN 嘅 OpenRouter／DeepSeek，或者填 Cloudflare 中轉！',
  '喺香港用唔到官方 Gemini 直連唔怕㗎～按 ⚙ 填 Cloudflare Worker 中轉網址、轉用 OpenRouter，或者填本機代理就得！',
  '我而家喺離線試玩模式咋～按 ⚙ 設好 AI 通道之後，任何問題我都兩行內幫你答掂！',
];

class GeminiTextClient {
  constructor() {
    this.history = []; // [{ role: 'user'|'assistant', content: string }]
    this.demoIdx = 0;
  }

  clearHistory() {
    this.history = [];
  }

  async ask(question, settings) {
    const trimmed = (question || '').trim();
    if (!trimmed) return '';

    const provider = settings.apiProvider || 'gemini';
    if (provider === 'openai') {
      return this.askOpenAICompatible(trimmed, settings);
    }
    return this.askGemini(trimmed, settings);
  }

  async askGemini(trimmed, settings) {
    const apiKey = (settings.apiKey || '').trim();
    if (!apiKey) {
      await new Promise((r) => setTimeout(r, 380));
      const reply = DEMO_REPLIES[this.demoIdx % DEMO_REPLIES.length];
      this.demoIdx += 1;
      return reply;
    }

    const baseUrl = normalizeHttpBase(settings.geminiBaseUrl, 'https://generativelanguage.googleapis.com');
    const model = (settings.textModel || 'gemini-3.8-flash').trim();
    const systemText = buildSystemInstruction(settings.persona, false);

    const contents = [
      ...this.history.slice(-6).map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }],
      })),
      { role: 'user', parts: [{ text: trimmed }] },
    ];

    const body = {
      systemInstruction: { parts: [{ text: systemText }] },
      contents,
      generationConfig: {
        temperature: 0.7,
        maxOutputTokens: 220,
      },
    };

    if (settings.useGoogleSearch) {
      body.tools = [{ google_search: {} }];
    }

    const endpoint = `${baseUrl}/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok && body.tools) {
      const retryBody = { ...body };
      delete retryBody.tools;
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retryBody),
      });
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || `HTTP ${res.status}`;
      if (/location is not supported/i.test(msg)) {
        throw new Error('香港地區被官方阻擋：請按 ⚙ 填免費 Cloudflare 中轉網址、轉用 OpenRouter 或填本機代理');
      }
      throw new Error(msg);
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const answer = parts
      .map((p) => p.text || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();

    if (!answer) {
      throw new Error('Gemini 沒有回傳文字內容');
    }

    this.pushTurn(trimmed, answer);
    return answer;
  }

  async askOpenAICompatible(trimmed, settings) {
    const baseUrl = normalizeHttpBase(settings.openaiBaseUrl, 'https://openrouter.ai/api/v1');
    const apiKey = (settings.openaiApiKey || '').trim();
    const isLocalOllama = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?/i.test(baseUrl);

    if (!apiKey && !isLocalOllama) {
      await new Promise((r) => setTimeout(r, 380));
      return '請按右邊 ⚙ 填入 OpenRouter / DeepSeek / Groq 嘅 API Key（或改用本機 Ollama 網址）就可以香港免 VPN 直連！';
    }

    const model = (settings.openaiModel || 'google/gemini-2.5-flash').trim();
    const systemText = buildSystemInstruction(settings.persona, false);

    const messages = [
      { role: 'system', content: systemText },
      ...this.history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: trimmed },
    ];

    const headers = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    if (/openrouter\.ai/i.test(baseUrl)) {
      headers['HTTP-Referer'] = 'https://github.com/kogepantito/deskkogepan';
      headers['X-Title'] = 'DeskKogepan';
    }

    const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.7,
        max_tokens: 220,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data?.error?.message || data?.message || `HTTP ${res.status}`;
      throw new Error(msg);
    }

    const rawContent = data?.choices?.[0]?.message?.content;
    const answer = (typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
        ? rawContent.map((c) => c.text || '').join('')
        : ''
    )
      .replace(/\s+/g, ' ')
      .trim();

    if (!answer) {
      throw new Error('模型沒有回傳文字內容');
    }

    this.pushTurn(trimmed, answer);
    return answer;
  }

  pushTurn(q, a) {
    this.history.push({ role: 'user', content: q });
    this.history.push({ role: 'assistant', content: a });
    if (this.history.length > 8) {
      this.history = this.history.slice(-8);
    }
  }
}

window.buildKogepanSystemInstruction = buildSystemInstruction;
window.GeminiTextClient = GeminiTextClient;
