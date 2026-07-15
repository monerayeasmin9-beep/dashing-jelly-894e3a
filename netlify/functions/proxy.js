exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return {
      statusCode: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Allow-Methods': 'POST, OPTIONS'
      },
      body: ''
    };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method not allowed' };
  }

  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Content-Type': 'application/json'
  };

  let body;
  try { body = JSON.parse(event.body); } catch(e) {
    return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Invalid JSON body' }) };
  }

  const { provider, system, messages, useSearch } = body;

  try {
    // ── GEMINI ──────────────────────────────────────────────
    if (provider === 'gemini') {
      if (!process.env.GEMINI_API_KEY) return {
        statusCode: 500, headers: corsHeaders,
        body: JSON.stringify({ error: 'GEMINI_API_KEY not set in Netlify environment variables' })
      };

      const contents = messages.map(m => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content }]
      }));

      const payload = {
        ...(system ? { system_instruction: { parts: [{ text: system }] } } : {}),
        contents,
        ...(useSearch ? { tools: [{ google_search: {} }] } : {})
      };

      const model = 'gemma-3-27b-it';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await response.json();

      if (!response.ok) {
        return { statusCode: response.status, headers: corsHeaders, body: JSON.stringify({ error: data?.error?.message || 'Gemini API error' }) };
      }

      const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ text }) };
    }

    // ── OPENAI via aivaii.com ────────────────────────────────
    if (provider === 'openai') {
      if (!process.env.OPENAI_API_KEY) return {
        statusCode: 500, headers: corsHeaders,
        body: JSON.stringify({ error: 'OPENAI_API_KEY not set in Netlify environment variables' })
      };

      const oaiMessages = [];
      if (system) oaiMessages.push({ role: 'system', content: system });
      messages.forEach(m => oaiMessages.push({ role: m.role, content: m.content }));

      const response = await fetch('https://api.aivaii.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${process.env.OPENAI_API_KEY}`
        },
        body: JSON.stringify({
          model: 'gpt-4.1-mini',
          messages: oaiMessages,
          max_tokens: 1500
        })
      });

      const raw = await response.text();
      let data;
      try { data = JSON.parse(raw); } catch(e) {
        console.error('aivaii non-JSON:', raw.substring(0, 300));
        return { statusCode: 502, headers: corsHeaders, body: JSON.stringify({ error: 'aivaii.com returned non-JSON: ' + raw.substring(0, 200) }) };
      }

      if (!response.ok) {
        return { statusCode: response.status, headers: corsHeaders, body: JSON.stringify({ error: data?.error?.message || 'OpenAI/aivaii API error', detail: data }) };
      }

      const text = data?.choices?.[0]?.message?.content || '';
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ text }) };
    }

    return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Unknown provider. Use "gemini" or "openai".' }) };

  } catch (err) {
    console.error('Proxy error:', err);
    return { statusCode: 500, headers: corsHeaders, body: JSON.stringify({ error: err.message }) };
  }
};
