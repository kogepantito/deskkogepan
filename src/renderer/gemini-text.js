/**
 * Compact Gemini Text Client for DeskKogepan
 * Uses Gemini REST API (default: gemini-3.8-flash) with concise 2-line output framing
 * and a friendly offline demo fallback when API Key is not yet configured.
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

const DEMO_REPLIES = [
  '反正我都燒焦咗…不過你未填 Gemini API Key 呀，按右邊 ⚙ 貼上免費 Key 我就真係幫你上網查！',
  '好似未連上 Gemini 喎…按 ⚙ 填返 Google AI Studio 免費 API Key，仲可以開 Live 語音同我傾計！',
  '我而家喺離線試玩模式咋～按 ⚙ 設定 Gemini API Key 之後，任何問題我都兩行內幫你答掂！',
];

class GeminiTextClient {
  constructor() {
    this.history = [];
    this.demoIdx = 0;
  }

  clearHistory() {
    this.history = [];
  }

  async ask(question, settings) {
    const trimmed = (question || '').trim();
    if (!trimmed) return '';

    const apiKey = (settings.apiKey || '').trim();
    if (!apiKey) {
      // Friendly local demo response so user can try the 2-line UI immediately
      await new Promise((r) => setTimeout(r, 420));
      const reply = DEMO_REPLIES[this.demoIdx % DEMO_REPLIES.length];
      this.demoIdx += 1;
      return reply;
    }

    const model = (settings.textModel || 'gemini-3.8-flash').trim();
    const systemText = buildSystemInstruction(settings.persona, false);

    const contents = [
      ...this.history.slice(-6),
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

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    let res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    // If search tool isn't supported on a selected model/tier, retry seamlessly without tools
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

    this.history.push({ role: 'user', parts: [{ text: trimmed }] });
    this.history.push({ role: 'model', parts: [{ text: answer }] });
    if (this.history.length > 8) {
      this.history = this.history.slice(-8);
    }

    return answer;
  }
}

window.buildKogepanSystemInstruction = buildSystemInstruction;
window.GeminiTextClient = GeminiTextClient;
